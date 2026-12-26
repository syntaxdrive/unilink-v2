import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCheck, Download, FileText, ImagePlus, Paperclip, Plus, Send, Trash2, Users } from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  MessageView,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { realtimeClient } from '../services/ws.ts';
import { appStore, useAppStore } from '../store/appStore.ts';
import { Avatar, ResilientImage } from './Avatar.tsx';

interface MessagesViewProps {
  currentUser: AuthenticatedSessionUser | null;
  initialTargetUserId?: string | null;
  onlineUserIds: string[];
  onRequireAuth: () => void;
  onClearInitialTarget: () => void;
}

const EMPTY_MESSAGES: MessageView[] = [];

export const MessagesView: React.FC<MessagesViewProps> = ({
  currentUser,
  initialTargetUserId,
  onlineUserIds,
  onRequireAuth,
  onClearInitialTarget,
}) => {
  const conversationsById = useAppStore((s) => s.conversationsById);
  const conversationOrder = useAppStore((s) => s.conversationOrder);
  const conversationsFetchedAt = useAppStore((s) => s.conversationsFetchedAt);
  const usersById = useAppStore((s) => s.usersById);
  const studentsDirectoryIds = useAppStore((s) => s.studentsDirectoryIds);

  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const messages = useAppStore((s) =>
    activeConvId ? s.messagesByConvId[activeConvId] ?? EMPTY_MESSAGES : EMPTY_MESSAGES,
  );

  const conversations = useMemo(
    () => conversationOrder.map((id) => conversationsById[id]).filter(Boolean),
    [conversationOrder, conversationsById],
  );
  const directory = useMemo(
    () => studentsDirectoryIds.map((id) => usersById[id]).filter(Boolean),
    [studentsDirectoryIds, usersById],
  );

  const [draft, setDraft] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [showAttachInput, setShowAttachInput] = useState(false);
  const [typingName, setTypingName] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => conversationsFetchedAt === 0);
  const [error, setError] = useState('');

  // New conversation modal/drawer
  const [showNewModal, setShowNewModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');

  const activeConvIdRef = useRef<string | null>(activeConvId);
  activeConvIdRef.current = activeConvId;
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async (force = false) => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    const state = appStore.getState();
    if (!force && appStore.isFresh(state.conversationsFetchedAt, 30_000)) {
      setLoading(false);
      if (!activeConvIdRef.current && state.conversationOrder.length > 0) {
        setActiveConvId(state.conversationOrder[0]);
      }
      return;
    }
    if (state.conversationOrder.length === 0) setLoading(true);
    try {
      const res = await appStore.dedupe('conversations:list', () => api.getConversations());
      appStore.setConversations(res.conversations);
      if (!activeConvIdRef.current && res.conversations.length > 0) {
        setActiveConvId(res.conversations[0].id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load conversations.';
      setError(msg);
      appStore.toast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void loadConversations(false);
  }, [loadConversations]);

  // Auto-open direct message if launched from Explore or Marketplace
  useEffect(() => {
    if (!currentUser || !initialTargetUserId) return;
    api
      .createConversation({ type: 'direct', participantIds: [initialTargetUserId] })
      .then((res) => {
        appStore.upsertConversation(res.conversation);
        setActiveConvId(res.conversation.id);
        onClearInitialTarget();
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Could not open conversation.';
        setError(msg);
        appStore.toast(msg, 'error');
        onClearInitialTarget();
      });
  }, [currentUser, initialTargetUserId, onClearInitialTarget]);

  // Load messages when active conversation changes (guarded against rapid-switch races)
  useEffect(() => {
    setTypingName(null);
    if (!currentUser || !activeConvId) return;
    let cancelled = false;
    const targetConvId = activeConvId;
    appStore.markConversationReadLocal(targetConvId);
    api
      .getMessages(targetConvId)
      .then((res) => {
        if (cancelled || activeConvIdRef.current !== targetConvId) return;
        appStore.setConversationMessages(targetConvId, res.messages);
        void api.markConversationRead(targetConvId).catch(() => {});
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load messages.');
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser, activeConvId]);

  // View-local WS listener (root App.tsx ingests message:new/read/deleted into appStore)
  useEffect(() => {
    if (!currentUser) return;
    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'typing:update' && evt.conversationId === activeConvIdRef.current) {
        setTypingName(evt.isTyping ? evt.displayName : null);
      } else if (
        evt.type === 'message:new' &&
        evt.conversationId === activeConvIdRef.current &&
        evt.message.senderId !== currentUser.id
      ) {
        appStore.markConversationReadLocal(evt.conversationId);
        void api.markConversationRead(evt.conversationId).catch(() => {});
      }
    });
    return unsub;
  }, [currentUser]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activeConvId) return;
    realtimeClient.sendTyping(activeConvId, true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (activeConvIdRef.current) realtimeClient.sendTyping(activeConvIdRef.current, false);
    }, 1500);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || (!draft.trim() && !attachmentUrl.trim())) return;
    try {
      const res = await api.sendMessage(activeConvId, {
        content: draft || (attachmentName ? `Shared ${attachmentName}` : 'Shared attachment'),
        attachmentUrl: attachmentUrl.trim() || undefined,
        attachmentName: attachmentUrl.trim() ? attachmentName || 'Shared attachment' : undefined,
      });
      appStore.appendMessageIdempotent(activeConvId, res.message, currentUser?.id);
      setDraft('');
      setAttachmentUrl('');
      setAttachmentName('');
      setShowAttachInput(false);
      realtimeClient.sendTyping(activeConvId, false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Message failed to send.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleDeleteMsg = async (msgId: string) => {
    if (!activeConvId) return;
    try {
      await api.deleteMessage(msgId);
      appStore.markMessageDeleted(activeConvId, msgId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete message.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const openNewConversationModal = async () => {
    setShowNewModal(true);
    const state = appStore.getState();
    if (appStore.isFresh(state.studentsDirectoryFetchedAt, 60_000) && state.studentsDirectoryIds.length > 0) {
      return;
    }
    try {
      const res = await appStore.dedupe('students:dir', () => api.discoverStudents({}));
      appStore.upsertUsers(res.students, true);
    } catch {
      // Ignore directory fetch error
    }
  };

  const createConversation = async () => {
    if (selectedIds.length === 0) return;
    try {
      const res = await api.createConversation({
        type: selectedIds.length > 1 ? 'group' : 'direct',
        title: selectedIds.length > 1 ? groupTitle || 'Campus Study Group' : undefined,
        participantIds: selectedIds,
      });
      appStore.upsertConversation(res.conversation);
      setActiveConvId(res.conversation.id);
      setShowNewModal(false);
      setSelectedIds([]);
      setGroupTitle('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start conversation.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  if (!currentUser) {
    return (
      <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-3">
        <h2 className="font-display text-lg font-bold text-neutral-950">Campus Real-Time Messaging</h2>
        <p className="text-xs text-neutral-500 max-w-md mx-auto">
          Sign in to send encrypted 1-to-1 and study group messages with live typing indicators and read receipts.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-5 py-2.5 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
        >
          Sign In to Message
        </button>
      </div>
    );
  }

  const activeConv = activeConvId ? conversationsById[activeConvId] ?? null : null;

  return (
    <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[540px]">
      {/* Conversation Sidebar */}
      <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-neutral-200 flex flex-col">
        <div className="p-4 border-b border-neutral-200 flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-neutral-950">Messages</h2>
          <button
            type="button"
            onClick={() => void openNewConversationModal()}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-neutral-900 text-white text-xs font-semibold rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
          {loading ? (
            <div className="p-4 text-xs text-neutral-500">Loading conversations...</div>
          ) : conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-neutral-500">
              No conversations yet. Click <strong>New</strong> to message a student or create a study group.
            </div>
          ) : (
            conversations.map((conv) => {
              const other = conv.participants.find((p) => p.user.id !== currentUser.id)?.user;
              const isOnline = other ? onlineUserIds.includes(other.id) : false;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConvId(conv.id)}
                  className={`w-full text-left p-3.5 flex items-center gap-3 transition-colors ${
                    conv.id === activeConvId ? 'bg-neutral-100' : 'hover:bg-neutral-50'
                  }`}
                >
                  {conv.type === 'group' ? (
                    <div className="w-10 h-10 rounded-full bg-emerald-800 text-white flex items-center justify-center shrink-0">
                      <Users className="w-4 h-4" />
                    </div>
                  ) : (
                    <Avatar name={conv.title} src={other?.avatarUrl} size="md" online={isOnline} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-neutral-950 truncate">{conv.title}</p>
                      {conv.unreadCount > 0 && (
                        <span className="text-[11px] font-mono font-semibold text-emerald-800 tabular-nums">
                          {conv.unreadCount} new
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-500 truncate mt-0.5">
                      {conv.lastMessage ? conv.lastMessage.content : 'Start chatting...'}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Thread */}
      <div className="md:col-span-8 flex flex-col min-h-[420px]">
        {error && (
          <div className="m-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}

        {activeConv ? (
          <>
            <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-neutral-950">{activeConv.title}</h3>
                <p className="text-xs text-neutral-500">
                  {activeConv.type === 'group'
                    ? `${activeConv.participants.length} members`
                    : onlineUserIds.includes(
                        activeConv.participants.find((p) => p.user.id !== currentUser.id)?.user.id ?? '',
                      )
                    ? 'Online now'
                    : 'Direct message'}
                </p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-neutral-50/50">
              {messages.map((m) => {
                const mine = m.senderId === currentUser.id;
                const isReadByOther = m.readByUserIds.some((uid) => uid !== currentUser.id);
                return (
                  <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm ${
                        mine
                          ? 'bg-emerald-800 text-white'
                          : 'bg-white border border-neutral-200 text-neutral-900'
                      }`}
                    >
                      {!mine && activeConv.type === 'group' && (
                        <p className="text-[11px] font-semibold text-emerald-800 mb-0.5">{m.senderName}</p>
                      )}
                      <p className={m.deletedAt ? 'italic opacity-70 text-xs' : 'whitespace-pre-wrap'}>{m.content}</p>
                      {m.attachmentUrl && !m.deletedAt && (
                        <div className="mt-2">
                          {m.attachmentUrl.toLowerCase().endsWith('.pdf') ? (
                            <a
                              href={m.attachmentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border ${
                                mine
                                  ? 'bg-emerald-900 border-emerald-700 text-white'
                                  : 'bg-neutral-50 border-neutral-200 text-neutral-900'
                              }`}
                            >
                              <FileText className="w-4 h-4 shrink-0" />
                              <span className="truncate max-w-[180px]">{m.attachmentName || 'Document.pdf'}</span>
                              <Download className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          ) : (
                            <ResilientImage
                              src={m.attachmentUrl}
                              alt={m.attachmentName ?? 'Attachment'}
                              className="max-h-44 rounded-lg object-cover border border-black/10"
                            />
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-neutral-400">
                      <span className="tabular-nums">
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {mine && !m.deletedAt && (
                        <>
                          <CheckCheck className={`w-3.5 h-3.5 ${isReadByOther ? 'text-emerald-700' : 'text-neutral-400'}`} />
                          <button
                            type="button"
                            onClick={() => void handleDeleteMsg(m.id)}
                            className="hover:text-red-600"
                            aria-label="Delete message"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
              {typingName && (
                <p className="text-xs italic text-neutral-500">{typingName} is typing...</p>
              )}
              <div ref={endRef} />
            </div>

            <form onSubmit={handleSend} className="p-3 border-t border-neutral-200 bg-white space-y-2">
              {showAttachInput && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="url"
                    value={attachmentUrl}
                    onChange={(e) => setAttachmentUrl(e.target.value)}
                    placeholder="Paste https:// image URL or upload file..."
                    className="flex-1 min-w-[180px] px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                  <label className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-300 rounded-lg text-xs font-medium cursor-pointer hover:bg-neutral-50">
                    <ImagePlus className="w-3.5 h-3.5 text-emerald-800" />
                    <span>{uploadingFile ? 'Uploading...' : 'Photo / PDF'}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setUploadingFile(true);
                        setError('');
                        try {
                          const uploaded = await api.uploadMedia(file, file.name);
                          setAttachmentUrl(uploaded.url);
                          setAttachmentName(file.name);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'File upload failed.');
                        } finally {
                          setUploadingFile(false);
                        }
                      }}
                    />
                  </label>
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAttachInput((s) => !s)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                  aria-label="Attach photo or PDF"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder="Write a message..."
                  className="flex-1 min-h-[40px] px-3.5 py-2 text-sm border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-center text-xs text-neutral-500">
            Select a conversation or start a new chat to message peers in real time.
          </div>
        )}
      </div>

      {/* New Conversation Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-md p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-neutral-950">Start Direct or Group Chat</h3>
            {selectedIds.length > 1 && (
              <input
                type="text"
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder="Group name (e.g. CSC 301 Study Circle)"
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            )}
            <div className="max-h-60 overflow-y-auto divide-y divide-neutral-100 border border-neutral-200 rounded-xl">
              {directory.map((st) => {
                const checked = selectedIds.includes(st.id);
                return (
                  <label key={st.id} className="flex items-center gap-3 p-3 cursor-pointer hover:bg-neutral-50">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                        )
                      }
                      className="rounded text-emerald-700"
                    />
                    <Avatar name={st.displayName} src={st.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-neutral-900 truncate">{st.displayName}</p>
                      <p className="text-[11px] text-neutral-500 truncate">
                        {st.universityShortName} · {st.departmentName}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-3.5 py-2 text-xs font-medium text-neutral-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void createConversation()}
                disabled={selectedIds.length === 0}
                className="px-4 py-2 bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl"
              >
                Start Chat ({selectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CloudOff,
  Download,
  Eraser,
  FileText,
  Highlighter,
  Link2,
  Mic,
  PenLine,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Square,
  StopCircle,
  Trash2,
  Type,
  Upload,
  UserPlus,
  Users,
  Wifi,
} from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  PublicUserProfile,
  StudyRoomDoc,
  StudyRoomStroke,
  StudyRoomView,
  StudyTool,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { realtimeClient } from '../services/ws.ts';
import { appStore } from '../store/appStore.ts';
import { Avatar } from './Avatar.tsx';

interface StudyRoomsViewProps {
  currentUser: AuthenticatedSessionUser | null;
  initialRoomId?: string | null;
  onClearInitialRoom?: () => void;
  onRequireAuth: () => void;
  onSharedToFeed?: () => void;
}

const STROKE_COLORS = ['#111827', '#065f46', '#1d4ed8', '#b45309', '#be123c'];

function getRoomCacheKey(roomId: string) {
  return `unilink_studyroom_cache_${roomId}`;
}

function getRoomQueueKey(roomId: string) {
  return `unilink_studyroom_queue_${roomId}`;
}

export const StudyRoomsView: React.FC<StudyRoomsViewProps> = ({
  currentUser,
  initialRoomId,
  onClearInitialRoom,
  onRequireAuth,
  onSharedToFeed,
}) => {
  const [rooms, setRooms] = useState<StudyRoomView[]>([]);
  const [activeRoom, setActiveRoom] = useState<StudyRoomView | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'whiteboard' | 'docs' | 'voicenotes' | 'chat'>('whiteboard');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [queuedStrokeCount, setQueuedStrokeCount] = useState(0);
  const [roomPresenceIds, setRoomPresenceIds] = useState<string[]>([]);

  // Create room form
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCourse, setNewCourse] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPublic, setNewPublic] = useState(true);

  // Invite modal & share to feed
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [peerDirectory, setPeerDirectory] = useState<PublicUserProfile[]>([]);
  const [selectedPeerIds, setSelectedPeerIds] = useState<string[]>([]);
  const [copiedRoomLink, setCopiedRoomLink] = useState(false);

  // Whiteboard canvas state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<StudyTool>('pen');
  const [color, setColor] = useState('#065f46');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [drawing, setDrawing] = useState(false);
  const currentPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const [textModalPoint, setTextModalPoint] = useState<{ x: number; y: number } | null>(null);
  const [textInput, setTextInput] = useState('');

  // Docs state
  const [docTitle, setDocTitle] = useState('Shared Study Notes');
  const [docContent, setDocContent] = useState('');
  const [editingDocId, setEditingDocId] = useState<string | undefined>(undefined);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Voice notes recorder state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceTitle, setVoiceTitle] = useState('');
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Room chat state
  const [chatDraft, setChatDraft] = useState('');

  const persistRoomCache = useCallback((room: StudyRoomView) => {
    try {
      localStorage.setItem(getRoomCacheKey(room.id), JSON.stringify(room));
    } catch {
      // Ignore quota errors
    }
  }, []);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getStudyRooms();
      setRooms(res.rooms);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load study rooms.');
    } finally {
      setLoading(false);
    }
  }, []);

  const openRoom = useCallback(
    async (roomId: string) => {
      setError('');
      try {
        const res = await api.getStudyRoom(roomId);
        setActiveRoom(res.room);
        persistRoomCache(res.room);
        if (res.room.documents[0]) {
          setEditingDocId(res.room.documents[0].id);
          setDocTitle(res.room.documents[0].title);
          setDocContent(res.room.documents[0].content);
        } else {
          setEditingDocId(undefined);
          setDocTitle(`${res.room.courseCode} Study Notes`);
          setDocContent('');
        }
        realtimeClient.joinStudyRoom(roomId);
      } catch {
        // Offline fallback from localStorage cache
        try {
          const cached = localStorage.getItem(getRoomCacheKey(roomId));
          if (cached) {
            const parsed = JSON.parse(cached) as StudyRoomView;
            setActiveRoom(parsed);
            setNotice('Offline mode active: loaded saved whiteboard & documents from your device.');
            return;
          }
        } catch {
          // Ignore parse errors
        }
        setError('Unable to load this study room right now.');
      }
    },
    [persistRoomCache],
  );

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (initialRoomId) {
      void openRoom(initialRoomId);
      onClearInitialRoom?.();
    }
  }, [initialRoomId, openRoom, onClearInitialRoom]);

  // Flush queued offline whiteboard strokes when online
  const flushOfflineQueue = useCallback(
    async (roomId: string) => {
      try {
        const raw = localStorage.getItem(getRoomQueueKey(roomId));
        if (!raw) {
          setQueuedStrokeCount(0);
          return;
        }
        const pending = JSON.parse(raw) as StudyRoomStroke[];
        if (pending.length === 0) {
          setQueuedStrokeCount(0);
          return;
        }
        setQueuedStrokeCount(pending.length);
        if (!navigator.onLine || !currentUser) return;

        await api.addWhiteboardStrokes(
          roomId,
          pending.map((s) => ({
            id: s.id,
            tool: s.tool,
            color: s.color,
            width: s.width,
            points: s.points,
            text: s.text,
          })),
        );
        localStorage.removeItem(getRoomQueueKey(roomId));
        setQueuedStrokeCount(0);
        setNotice(`Synced ${pending.length} offline whiteboard stroke${pending.length === 1 ? '' : 's'}.`);
      } catch {
        // Keep queue for next reconnect
      }
    },
    [currentUser],
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (activeRoom) void flushOfflineQueue(activeRoom.id);
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [activeRoom, flushOfflineQueue]);

  useEffect(() => {
    if (!activeRoom) return;
    void flushOfflineQueue(activeRoom.id);
    return () => {
      realtimeClient.leaveStudyRoom();
    };
  }, [activeRoom?.id, flushOfflineQueue]);

  // Real-time room updates + presence + reconnect reconciliation over WebSocket
  useEffect(() => {
    if (!activeRoom) {
      setRoomPresenceIds([]);
      return;
    }
    const targetRoomId = activeRoom.id;
    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'room:presence' && evt.roomId === targetRoomId) {
        setRoomPresenceIds(evt.userIds);
      } else if (evt.type === 'auth:ok') {
        // Reconcile strokes/docs/chat missed during a brief socket drop
        void api
          .getStudyRoom(targetRoomId)
          .then((res) => {
            setActiveRoom((prev) => (prev && prev.id === targetRoomId ? res.room : prev));
            persistRoomCache(res.room);
          })
          .catch(() => {});
        void flushOfflineQueue(targetRoomId);
      } else if (evt.type === 'room:whiteboard:strokes' && evt.roomId === targetRoomId) {
        setActiveRoom((prev) => {
          if (!prev) return prev;
          const existingIds = new Set(prev.whiteboardStrokes.map((s) => s.id));
          const merged = [...prev.whiteboardStrokes, ...evt.strokes.filter((s) => !existingIds.has(s.id))];
          const next = { ...prev, whiteboardStrokes: merged };
          persistRoomCache(next);
          return next;
        });
      } else if (evt.type === 'room:whiteboard:clear' && evt.roomId === targetRoomId) {
        setActiveRoom((prev) => {
          if (!prev) return prev;
          const next = { ...prev, whiteboardStrokes: [] };
          persistRoomCache(next);
          return next;
        });
      } else if (evt.type === 'room:doc:updated' && evt.roomId === targetRoomId) {
        setActiveRoom((prev) => {
          if (!prev) return prev;
          const rest = prev.documents.filter((d) => d.id !== evt.doc.id);
          const next = { ...prev, documents: [evt.doc, ...rest] };
          persistRoomCache(next);
          return next;
        });
      } else if (evt.type === 'room:voicenote:added' && evt.roomId === targetRoomId) {
        setActiveRoom((prev) => {
          if (!prev) return prev;
          if (prev.voiceNotes.some((v) => v.id === evt.voiceNote.id)) return prev;
          const next = { ...prev, voiceNotes: [evt.voiceNote, ...prev.voiceNotes] };
          persistRoomCache(next);
          return next;
        });
      } else if (evt.type === 'room:chat:message' && evt.roomId === targetRoomId) {
        setActiveRoom((prev) => {
          if (!prev) return prev;
          if (prev.messages.some((m) => m.id === evt.message.id)) return prev;
          const next = { ...prev, messages: [...prev.messages, evt.message] };
          persistRoomCache(next);
          return next;
        });
      }
    });
    return unsub;
  }, [activeRoom?.id, persistRoomCache, flushOfflineQueue]);

  // Render canvas whenever strokes change
  const drawStrokesOnCanvas = useCallback(
    (strokes: StudyRoomStroke[], draftStroke?: { tool: StudyTool; color: string; width: number; points: Array<{ x: number; y: number }> }) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle study dot grid
      ctx.fillStyle = '#e5e7eb';
      for (let gx = 20; gx < canvas.width; gx += 28) {
        for (let gy = 20; gy < canvas.height; gy += 28) {
          ctx.fillRect(gx, gy, 1.5, 1.5);
        }
      }

      const renderSingle = (s: {
        tool: StudyTool;
        color: string;
        width: number;
        points: Array<{ x: number; y: number }>;
        text?: string;
      }) => {
        if (s.points.length === 0) return;
        ctx.save();
        if (s.tool === 'text' && s.text) {
          ctx.fillStyle = s.color;
          ctx.font = '600 15px Inter, system-ui, sans-serif';
          ctx.fillText(s.text, s.points[0].x, s.points[0].y);
          ctx.restore();
          return;
        }
        if (s.tool === 'rect' && s.points.length >= 2) {
          const start = s.points[0];
          const end = s.points[s.points.length - 1];
          ctx.strokeStyle = s.color;
          ctx.lineWidth = s.width;
          ctx.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y);
          ctx.restore();
          return;
        }
        ctx.strokeStyle = s.tool === 'eraser' ? '#ffffff' : s.color;
        ctx.globalAlpha = s.tool === 'highlighter' ? 0.32 : 1;
        ctx.lineWidth = s.tool === 'eraser' ? Math.max(16, s.width * 4) : s.tool === 'highlighter' ? s.width * 3 : s.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x, s.points[i].y);
        }
        if (s.points.length === 1) {
          ctx.lineTo(s.points[0].x + 0.5, s.points[0].y + 0.5);
        }
        ctx.stroke();
        ctx.restore();
      };

      for (const st of strokes) renderSingle(st);
      if (draftStroke) renderSingle(draftStroke);
    },
    [],
  );

  useEffect(() => {
    if (activeRoom && workspaceTab === 'whiteboard') {
      drawStrokesOnCanvas(activeRoom.whiteboardStrokes);
    }
  }, [activeRoom, workspaceTab, drawStrokesOnCanvas]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * canvas.width),
      y: Math.round(((e.clientY - rect.top) / rect.height) * canvas.height),
    };
  };

  const commitStroke = async (strokePayload: {
    tool: StudyTool;
    color: string;
    width: number;
    points: Array<{ x: number; y: number }>;
    text?: string;
  }) => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }

    const optimistic: StudyRoomStroke = {
      id: `stk_loc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...strokePayload,
      authorId: currentUser.id,
      authorName: currentUser.displayName,
      createdAt: new Date().toISOString(),
    };

    setActiveRoom((prev) => {
      if (!prev) return prev;
      const next = { ...prev, whiteboardStrokes: [...prev.whiteboardStrokes, optimistic] };
      persistRoomCache(next);
      return next;
    });

    if (!navigator.onLine) {
      try {
        const raw = localStorage.getItem(getRoomQueueKey(activeRoom.id));
        const existing = raw ? (JSON.parse(raw) as StudyRoomStroke[]) : [];
        const updatedQueue = [...existing, optimistic];
        localStorage.setItem(getRoomQueueKey(activeRoom.id), JSON.stringify(updatedQueue));
        setQueuedStrokeCount(updatedQueue.length);
      } catch {
        // Ignore
      }
      return;
    }

    try {
      await api.addWhiteboardStrokes(activeRoom.id, [strokePayload]);
    } catch {
      try {
        const raw = localStorage.getItem(getRoomQueueKey(activeRoom.id));
        const existing = raw ? (JSON.parse(raw) as StudyRoomStroke[]) : [];
        const updatedQueue = [...existing, optimistic];
        localStorage.setItem(getRoomQueueKey(activeRoom.id), JSON.stringify(updatedQueue));
        setQueuedStrokeCount(updatedQueue.length);
      } catch {
        // Ignore
      }
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const pt = getCanvasPoint(e);
    if (tool === 'text') {
      setTextModalPoint(pt);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawing(true);
    currentPointsRef.current = [pt];
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing || !activeRoom) return;
    const pt = getCanvasPoint(e);
    if (tool === 'rect') {
      currentPointsRef.current = [currentPointsRef.current[0], pt];
    } else {
      currentPointsRef.current.push(pt);
    }
    drawStrokesOnCanvas(activeRoom.whiteboardStrokes, {
      tool,
      color,
      width: strokeWidth,
      points: currentPointsRef.current,
    });
  };

  const handleCanvasPointerUp = () => {
    if (!drawing) return;
    setDrawing(false);
    const pts = [...currentPointsRef.current];
    currentPointsRef.current = [];
    if (pts.length > 0) {
      void commitStroke({ tool, color, width: strokeWidth, points: pts });
    }
  };

  // Create study room
  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setError('');
    try {
      const res = await api.createStudyRoom({
        title: newTitle,
        courseCode: newCourse,
        description: newDesc,
        isPublic: newPublic,
      });
      setRooms((prev) => [res.room, ...prev]);
      setShowCreate(false);
      setNewTitle('');
      setNewCourse('');
      setNewDesc('');
      void openRoom(res.room.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create study room.');
    }
  };

  // Invite peers & Share to feed
  const openInvite = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setShowInviteModal(true);
    const state = appStore.getState();
    if (appStore.isFresh(state.studentsDirectoryFetchedAt, 60_000) && state.studentsDirectoryIds.length > 0) {
      setPeerDirectory(state.studentsDirectoryIds.map((id) => state.usersById[id]).filter(Boolean));
      return;
    }
    try {
      const res = await appStore.dedupe('students:dir', () => api.discoverStudents({}));
      appStore.upsertUsers(res.students, true);
      setPeerDirectory(res.students);
    } catch {
      // Ignore
    }
  };

  const sendInvites = async () => {
    if (!activeRoom || selectedPeerIds.length === 0) return;
    try {
      const res = await api.inviteToStudyRoom(activeRoom.id, selectedPeerIds);
      setActiveRoom(res.room);
      setShowInviteModal(false);
      setSelectedPeerIds([]);
      setNotice(`Sent study room invitations to ${selectedPeerIds.length} peer${selectedPeerIds.length === 1 ? '' : 's'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send invitations.');
    }
  };

  const shareRoomToFeed = async () => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const shareUrl = `${window.location.origin}/?room=${activeRoom.id}`;
    try {
      await api.createPost({
        content: `Join our ${activeRoom.courseCode} study session: "${activeRoom.title}"! Whiteboard, voice notes, and shared docs are live here: ${shareUrl} #StudyRoom #${activeRoom.courseCode.replace(/\s+/g, '')}`,
        studyRoomId: activeRoom.id,
      });
      setNotice('Study room link shared to the Campus Feed!');
      onSharedToFeed?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to share room to feed.');
    }
  };

  // Voice Note recording
  const toggleRecording = async () => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        if (blob.size === 0) return;
        setUploadingVoice(true);
        try {
          const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
          const uploaded = await api.uploadMedia(blob, `voicenote.${ext}`);
          const saved = await api.addStudyRoomVoiceNote(activeRoom.id, {
            title: voiceTitle.trim() || `Study Voice Note (${recordSeconds || 1}s)`,
            audioUrl: uploaded.url,
            durationSeconds: Math.max(1, recordSeconds),
          });
          setVoiceTitle('');
          setActiveRoom((prev) =>
            prev && !prev.voiceNotes.some((v) => v.id === saved.voiceNote.id)
              ? { ...prev, voiceNotes: [saved.voiceNote, ...prev.voiceNotes] }
              : prev,
          );
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to save recorded voice note.');
        } finally {
          setUploadingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission denied or unavailable. You can also upload an audio file instead.');
    }
  };

  // ---------------- ACTIVE STUDY ROOM STUDIO ----------------
  if (activeRoom) {
    return (
      <div className="space-y-4">
        <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <button
                type="button"
                onClick={() => {
                  setActiveRoom(null);
                  void loadRooms();
                }}
                className="text-xs font-semibold text-emerald-800 hover:underline mb-1"
              >
                &larr; All Study Rooms
              </button>
              <h2 className="font-display text-lg font-bold text-neutral-950">{activeRoom.title}</h2>
              <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                {activeRoom.courseCode} · {activeRoom.members.length} members
                {roomPresenceIds.length > 0 ? ` · ${roomPresenceIds.length} active here` : ''} · Hosted by{' '}
                {activeRoom.creator.displayName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border ${
                  isOnline
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
                <span>{isOnline ? 'Synced Live' : `Offline Ready (${queuedStrokeCount} queued)`}</span>
              </span>

              {queuedStrokeCount > 0 && isOnline && (
                <button
                  type="button"
                  onClick={() => void flushOfflineQueue(activeRoom.id)}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 text-white text-xs font-semibold rounded-lg"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sync ({queuedStrokeCount})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void openInvite()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-semibold rounded-xl"
              >
                <UserPlus className="w-3.5 h-3.5 text-emerald-800" />
                <span>Invite</span>
              </button>

              <button
                type="button"
                onClick={() => void shareRoomToFeed()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Post Invite</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  const link = `${window.location.origin}/?room=${activeRoom.id}`;
                  await navigator.clipboard?.writeText(link).catch(() => {});
                  setCopiedRoomLink(true);
                  setTimeout(() => setCopiedRoomLink(false), 1800);
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-semibold rounded-xl"
              >
                {copiedRoomLink ? <Check className="w-3.5 h-3.5 text-emerald-800" /> : <Link2 className="w-3.5 h-3.5" />}
                <span>{copiedRoomLink ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl overflow-x-auto">
            {(
              [
                { id: 'whiteboard', label: 'Whiteboard', icon: PenLine },
                { id: 'docs', label: `Docs (${activeRoom.documents.length})`, icon: FileText },
                { id: 'voicenotes', label: `Voice Notes (${activeRoom.voiceNotes.length})`, icon: Mic },
                { id: 'chat', label: `Room Chat (${activeRoom.messages.length})`, icon: Users },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWorkspaceTab(t.id)}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                    workspaceTab === t.id ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        {notice && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">{notice}</div>
        )}

        {/* 1. SHARED WHITEBOARD (Figma-style offline-capable canvas) */}
        {workspaceTab === 'whiteboard' && (
          <div className="bg-white border border-neutral-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'pen', label: 'Pen', icon: PenLine },
                    { id: 'highlighter', label: 'Highlight', icon: Highlighter },
                    { id: 'rect', label: 'Box', icon: Square },
                    { id: 'text', label: 'Text', icon: Type },
                    { id: 'eraser', label: 'Erase', icon: Eraser },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTool(item.id)}
                      className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border ${
                        tool === item.id
                          ? 'bg-neutral-950 text-white border-neutral-950'
                          : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {STROKE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 rounded-full border-2 ${
                      color === c ? 'border-neutral-950 scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Color ${c}`}
                  />
                ))}
                <select
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="px-2 py-1 text-xs border border-neutral-200 rounded-lg bg-white"
                  aria-label="Stroke size"
                >
                  <option value={2}>Thin</option>
                  <option value={4}>Medium</option>
                  <option value={7}>Bold</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const url = canvasRef.current?.toDataURL('image/png');
                    if (!url) return;
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${activeRoom.courseCode.replace(/\s+/g, '_')}_whiteboard.png`;
                    a.click();
                  }}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 border border-neutral-200 rounded-lg text-xs font-medium hover:bg-neutral-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save PNG</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!currentUser) {
                      onRequireAuth();
                      return;
                    }
                    setActiveRoom((prev) => {
                      if (!prev) return prev;
                      const next = { ...prev, whiteboardStrokes: [] };
                      persistRoomCache(next);
                      return next;
                    });
                    await api.clearStudyWhiteboard(activeRoom.id).catch(() => {});
                  }}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 border border-red-200 text-red-700 rounded-lg text-xs font-medium hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {textModalPoint && (
              <div className="flex items-center gap-2 p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl">
                <input
                  type="text"
                  autoFocus
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Type diagram label or formula..."
                  className="flex-1 px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (textInput.trim()) {
                      void commitStroke({
                        tool: 'text',
                        color,
                        width: strokeWidth,
                        points: [textModalPoint],
                        text: textInput.trim(),
                      });
                    }
                    setTextInput('');
                    setTextModalPoint(null);
                  }}
                  className="px-3 py-1.5 bg-emerald-800 text-white text-xs font-semibold rounded-lg"
                >
                  Place Text
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTextInput('');
                    setTextModalPoint(null);
                  }}
                  className="px-2 py-1.5 text-xs text-neutral-500"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="border border-neutral-200 rounded-xl overflow-hidden bg-white touch-none">
              <canvas
                ref={canvasRef}
                width={960}
                height={520}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerLeave={handleCanvasPointerUp}
                className="w-full h-[360px] sm:h-[460px] cursor-crosshair block"
              />
            </div>
            <p className="text-[11px] text-neutral-500">
              All strokes and notes are stored in the room and cached locally so you can keep sketching even offline and resume anytime.
            </p>
          </div>
        )}

        {/* 2. COLLABORATIVE DOCUMENTS & PDFs */}
        {workspaceTab === 'docs' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 bg-white border border-neutral-200 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider text-neutral-500">
                  Room Docs ({activeRoom.documents.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setEditingDocId(undefined);
                    setDocTitle('New Study Sheet');
                    setDocContent('');
                  }}
                  className="text-xs font-semibold text-emerald-800 hover:underline"
                >
                  + New Doc
                </button>
              </div>
              <div className="space-y-2">
                {activeRoom.documents.map((doc: StudyRoomDoc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      setEditingDocId(doc.id);
                      setDocTitle(doc.title);
                      setDocContent(doc.content);
                    }}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition-colors ${
                      editingDocId === doc.id
                        ? 'bg-emerald-50 border-emerald-700'
                        : 'bg-neutral-50 border-neutral-200 hover:bg-neutral-100'
                    }`}
                  >
                    <p className="font-semibold text-neutral-900 truncate">{doc.title}</p>
                    <p className="text-[11px] text-neutral-500 mt-0.5 truncate">
                      Updated by {doc.updatedByName}
                    </p>
                    {doc.fileUrl && (
                      <a
                        href={doc.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline"
                      >
                        <Download className="w-3 h-3" />
                        <span>{doc.fileName || 'Open PDF / File'}</span>
                      </a>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Document Title"
                  className="flex-1 min-w-[200px] px-3 py-2 text-xs font-semibold border border-neutral-300 rounded-xl"
                />
                <label className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-300 rounded-xl text-xs font-medium cursor-pointer hover:bg-neutral-50">
                  <Upload className="w-3.5 h-3.5 text-emerald-800" />
                  <span>{uploadingDoc ? 'Uploading...' : 'Attach PDF'}</span>
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      setUploadingDoc(true);
                      try {
                        const uploaded = await api.uploadMedia(file, file.name);
                        const saved = await api.saveStudyRoomDoc(activeRoom.id, {
                          title: file.name,
                          content: docContent || `Uploaded study document: ${file.name}`,
                          fileUrl: uploaded.url,
                          fileName: file.name,
                        });
                        setActiveRoom((prev) =>
                          prev ? { ...prev, documents: [saved.doc, ...prev.documents] } : prev,
                        );
                        setNotice(`Attached ${file.name} to room documents.`);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'PDF upload failed.');
                      } finally {
                        setUploadingDoc(false);
                      }
                    }}
                  />
                </label>
              </div>
              <textarea
                rows={10}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Write collaborative lecture summaries, exam outlines, and formulas here..."
                className="w-full p-3 text-xs leading-relaxed border border-neutral-300 rounded-xl font-sans"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    if (!currentUser) {
                      onRequireAuth();
                      return;
                    }
                    const res = await api.saveStudyRoomDoc(activeRoom.id, {
                      id: editingDocId,
                      title: docTitle || 'Shared Notes',
                      content: docContent,
                    });
                    setEditingDocId(res.doc.id);
                    setActiveRoom((prev) => {
                      if (!prev) return prev;
                      const next = {
                        ...prev,
                        documents: [res.doc, ...prev.documents.filter((d) => d.id !== res.doc.id)],
                      };
                      persistRoomCache(next);
                      return next;
                    });
                    setNotice('Document saved to room.');
                  }}
                  className="min-h-[38px] px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl"
                >
                  Save Document
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 3. VOICE NOTES */}
        {workspaceTab === 'voicenotes' && (
          <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-100">
              <div>
                <h3 className="font-display text-sm font-bold text-neutral-950">Study Room Voice Notes</h3>
                <p className="text-xs text-neutral-500">
                  Record quick verbal explanations directly from your mic or upload recorded audio notes.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={voiceTitle}
                  onChange={(e) => setVoiceTitle(e.target.value)}
                  placeholder="Voice note topic (optional)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <button
                  type="button"
                  disabled={uploadingVoice}
                  onClick={() => void toggleRecording()}
                  className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl ${
                    recording ? 'bg-red-700 text-white' : 'bg-emerald-800 text-white'
                  }`}
                >
                  {recording ? <StopCircle className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>
                    {uploadingVoice
                      ? 'Saving...'
                      : recording
                      ? `Stop & Save (${recordSeconds}s)`
                      : 'Record Voice Note'}
                  </span>
                </button>
                <label className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-neutral-300 rounded-xl text-xs font-medium cursor-pointer hover:bg-neutral-50">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Audio</span>
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      setUploadingVoice(true);
                      try {
                        const uploaded = await api.uploadMedia(f, f.name);
                        const saved = await api.addStudyRoomVoiceNote(activeRoom.id, {
                          title: voiceTitle.trim() || f.name,
                          audioUrl: uploaded.url,
                          durationSeconds: 30,
                        });
                        setVoiceTitle('');
                        setActiveRoom((prev) =>
                          prev ? { ...prev, voiceNotes: [saved.voiceNote, ...prev.voiceNotes] } : prev,
                        );
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Audio upload failed.');
                      } finally {
                        setUploadingVoice(false);
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            {activeRoom.voiceNotes.length === 0 ? (
              <p className="text-xs text-neutral-500">No voice notes in this room yet. Record the first explanation!</p>
            ) : (
              <div className="space-y-3">
                {activeRoom.voiceNotes.map((vn) => (
                  <div key={vn.id} className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-neutral-950">{vn.title}</span>
                      <span className="text-neutral-500">
                        {vn.authorName} · {vn.durationSeconds}s
                      </span>
                    </div>
                    <audio controls src={vn.audioUrl} className="w-full h-9" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 4. ROOM GROUP CHAT */}
        {workspaceTab === 'chat' && (
          <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden flex flex-col min-h-[420px]">
            <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[380px] bg-neutral-50/40">
              {activeRoom.messages.map((m) => (
                <div key={m.id} className="flex items-start gap-2.5">
                  <Avatar name={m.senderName} src={m.senderAvatar} size="sm" />
                  <div className="bg-white border border-neutral-200 rounded-xl px-3 py-2 max-w-[85%]">
                    <p className="text-[11px] font-semibold text-emerald-800">{m.senderName}</p>
                    <p className="text-xs text-neutral-800 mt-0.5 whitespace-pre-wrap">{m.content}</p>
                  </div>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                if (!chatDraft.trim()) return;
                const res = await api.sendStudyRoomMessage(activeRoom.id, chatDraft);
                setChatDraft('');
                setActiveRoom((prev) =>
                  prev && !prev.messages.some((m) => m.id === res.message.id)
                    ? { ...prev, messages: [...prev.messages, res.message] }
                    : prev,
                );
              }}
              className="p-3 border-t border-neutral-200 flex gap-2 bg-white"
            >
              <input
                type="text"
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                placeholder="Message study room peers..."
                className="flex-1 min-h-[40px] px-3 text-xs border border-neutral-300 rounded-xl"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>
        )}

        {/* Invite Modal */}
        {showInviteModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-md p-5 space-y-4">
              <h3 className="font-display text-base font-bold text-neutral-950">Invite Peers to Study Room</h3>
              <div className="max-h-60 overflow-y-auto divide-y divide-neutral-100 border border-neutral-200 rounded-xl">
                {peerDirectory.map((st) => {
                  const checked = selectedPeerIds.includes(st.id);
                  return (
                    <label key={st.id} className="flex items-center gap-3 p-3 cursor-pointer hover:bg-neutral-50">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPeerIds((prev) =>
                            checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                          )
                        }
                      />
                      <Avatar name={st.displayName} src={st.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-neutral-900 truncate">{st.displayName}</p>
                        <p className="text-[11px] text-neutral-500 truncate">
                          @{st.handle} · {st.departmentName}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowInviteModal(false)} className="px-3 py-1.5 text-xs text-neutral-600">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedPeerIds.length === 0}
                  onClick={() => void sendInvites()}
                  className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl disabled:opacity-50"
                >
                  Send Invites ({selectedPeerIds.length})
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------- STUDY ROOMS DIRECTORY ----------------
  return (
    <div className="space-y-4">
      <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-neutral-950">Collaborative Study Rooms</h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            Offline-capable whiteboards, shared docs, voice notes, and real-time course chat.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!currentUser) {
              onRequireAuth();
              return;
            }
            setShowCreate((s) => !s);
          }}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Study Room</span>
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

      {showCreate && (
        <form onSubmit={handleCreateRoom} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-neutral-950">Create Study Room</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Room Title (e.g. CSC 301 Graph Algorithms)"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <input
              type="text"
              required
              value={newCourse}
              onChange={(e) => setNewCourse(e.target.value)}
              placeholder="Course Code (e.g. CSC 301)"
              className="px-3 py-2 text-xs font-mono border border-neutral-300 rounded-xl"
            />
          </div>
          <textarea
            rows={2}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="What are we studying together?"
            className="w-full p-2.5 text-xs border border-neutral-300 rounded-xl"
          />
          <label className="inline-flex items-center gap-2 text-xs text-neutral-700">
            <input type="checkbox" checked={newPublic} onChange={(e) => setNewPublic(e.target.checked)} />
            <span>Open to campus peers (uncheck for invite-only)</span>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 text-xs text-neutral-600">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
              Launch Room
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="bg-white border border-neutral-200 rounded-2xl p-6 text-xs text-neutral-500">
          Loading study rooms...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {rooms.map((room) => (
            <div key={room.id} className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div>
                <p className="text-xs font-mono font-semibold text-emerald-800">
                  {room.courseCode} · {room.universityShortName} · {room.members.length} peers
                </p>
                <h3 className="font-display text-base font-bold text-neutral-950 mt-1">{room.title}</h3>
                <p className="text-xs text-neutral-600 mt-1">{room.description}</p>
                <p className="text-[11px] text-neutral-400 mt-2 tabular-nums">
                  {room.whiteboardStrokes.length} board strokes · {room.documents.length} docs · {room.voiceNotes.length} voice notes
                </p>
              </div>
              <button
                type="button"
                onClick={() => void openRoom(room.id)}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold rounded-xl"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Enter Study Room</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

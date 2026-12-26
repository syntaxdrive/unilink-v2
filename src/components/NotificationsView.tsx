import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, SlidersHorizontal } from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  NotificationPreferences,
  NotificationView,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { appStore, useAppStore } from '../store/appStore.ts';

interface NotificationsViewProps {
  currentUser: AuthenticatedSessionUser | null;
  onRequireAuth: () => void;
  onNavigateTab: (tab: string, targetId?: string | null) => void;
  onUnreadCountChange?: (count: number) => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  currentUser,
  onRequireAuth,
  onNavigateTab,
  onUnreadCountChange,
}) => {
  const items = useAppStore((s) => s.notifications);
  const prefs = useAppStore((s) => s.notificationPrefs);
  const fetchedAt = useAppStore((s) => s.notificationsFetchedAt);
  const [showPrefs, setShowPrefs] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (force = false) => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    if (!force && appStore.isFresh(appStore.getState().notificationsFetchedAt, 15_000)) {
      return;
    }
    if (appStore.getState().notificationsFetchedAt === 0) {
      setLoading(true);
    }
    try {
      const res = await appStore.dedupe('notifications:init', () => api.getNotifications());
      appStore.setNotificationsSnapshot(res.notifications, res.unreadCount, res.preferences);
      onUnreadCountChange?.(res.unreadCount);
    } catch (err) {
      appStore.toast(err instanceof Error ? err.message : 'Unable to load notifications.', 'error');
    } finally {
      setLoading(false);
    }
  }, [currentUser, onUnreadCountChange]);

  useEffect(() => {
    void load(false);
  }, [load, fetchedAt]);

  const markAllRead = async () => {
    const prevCount = appStore.getState().unreadNotifications;
    appStore.markAllNotificationsReadLocal();
    onUnreadCountChange?.(0);
    try {
      await api.markAllNotificationsRead();
    } catch (err) {
      onUnreadCountChange?.(prevCount);
      appStore.toast(err instanceof Error ? err.message : 'Failed to mark notifications read.', 'error');
      void load(true);
    }
  };

  const openNotification = async (n: NotificationView) => {
    if (!n.isRead) {
      appStore.markNotificationReadLocal(n.id);
      onUnreadCountChange?.(appStore.getState().unreadNotifications);
      try {
        await api.markNotificationRead(n.id);
      } catch {
        // Reconcile on next sync without blocking navigation
      }
    }
    onNavigateTab(n.targetTab, n.targetId);
  };

  const togglePref = async (key: keyof NotificationPreferences) => {
    const previous = prefs;
    const next = { ...prefs, [key]: !prefs[key] };
    appStore.setNotificationPrefsLocal(next);
    try {
      await api.updateNotificationPrefs(next);
    } catch (err) {
      appStore.setNotificationPrefsLocal(previous);
      appStore.toast(err instanceof Error ? err.message : 'Unable to update preferences.', 'error');
    }
  };

  if (!currentUser) {
    return (
      <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-3">
        <h2 className="font-display text-lg font-bold text-neutral-950">Campus Notifications</h2>
        <p className="text-xs text-neutral-500">Sign in to see real-time replies, follows, marketplace inquiries, and announcements.</p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-5 py-2.5 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
        >
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-neutral-950">Notifications</h1>
          <p className="text-xs text-neutral-500 mt-0.5">Live campus activity, replies, messages, and official notices.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPrefs((s) => !s)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-200 text-xs font-medium text-neutral-700 rounded-xl hover:bg-neutral-50"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Preferences</span>
          </button>
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-neutral-900 text-white text-xs font-semibold rounded-xl"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Mark All Read</span>
          </button>
        </div>
      </div>

      {showPrefs && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-neutral-950">Notification Channels</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                { key: 'social', label: 'Likes, Comments & Follows' },
                { key: 'messages', label: 'Direct & Group Messages' },
                { key: 'marketplace', label: 'Marketplace Activity' },
                { key: 'events', label: 'Campus Events & Announcements' },
                { key: 'challenges', label: 'Campus Challenges & Votes' },
              ] as const
            ).map((item) => (
              <label key={item.key} className="flex items-center justify-between p-3 border border-neutral-200 rounded-xl cursor-pointer">
                <span className="text-xs font-medium text-neutral-800">{item.label}</span>
                <input
                  type="checkbox"
                  checked={prefs[item.key]}
                  onChange={() => void togglePref(item.key)}
                  className="h-4 w-4 text-emerald-700 rounded"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-neutral-200 rounded-2xl divide-y divide-neutral-100">
        {loading ? (
          <div className="p-6 text-xs text-neutral-500">Loading notifications...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center">
            <Bell className="w-6 h-6 text-neutral-400 mx-auto" />
            <p className="text-sm font-semibold text-neutral-900 mt-2">You are all caught up</p>
            <p className="text-xs text-neutral-500 mt-1">New likes, replies, messages, and campus updates will appear here.</p>
          </div>
        ) : (
          items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => void openNotification(n)}
              className={`w-full text-left p-4 flex items-start justify-between gap-3 hover:bg-neutral-50 transition-colors ${
                !n.isRead ? 'bg-emerald-50/40' : ''
              }`}
            >
              <div className="min-w-0">
                <p className={`text-sm ${!n.isRead ? 'font-semibold text-neutral-950' : 'font-medium text-neutral-800'}`}>
                  {n.title}
                </p>
                <p className="text-xs text-neutral-500 mt-0.5 line-clamp-2">{n.body}</p>
              </div>
              <span className="text-[11px] text-neutral-400 whitespace-nowrap shrink-0 tabular-nums">
                {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

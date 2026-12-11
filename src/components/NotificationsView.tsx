import React from 'react';
import {Bell, CheckCheck} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {formatFrenchDate} from '../lib/imageCompression';
import type {NotificationItem} from '../types';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  isOnline: boolean;
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string) => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  isOnline,
  onRefresh,
  onNavigate,
}) => {
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markRead = async (id?: number) => {
    if (!isOnline) return;
    const res = await safeApiFetch('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify(id ? {id} : {}),
    });
    if (res.ok) {
      await onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
            Notifications
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {unreadCount} non lue(s) · Messages, amitiés, commentaires et
            modération
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => markRead()}
            className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <CheckCheck className="h-4 w-4 wb-accent-text" />
            <span>Tout marquer comme lu</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center">
          <Bell className="h-8 w-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm text-slate-500">
            Aucune notification pour le moment.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start justify-between gap-4 ${
                !n.isRead ? 'wb-accent-soft' : ''
              }`}
            >
              <button
                type="button"
                onClick={async () => {
                  if (!n.isRead) await markRead(n.id);
                  if (n.linkPath) onNavigate(n.linkPath);
                }}
                className="text-left flex-1 min-w-0"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {n.title}
                  </span>
                  {!n.isRead && (
                    <span className="text-[11px] font-semibold wb-accent-text">
                      Nouveau
                    </span>
                  )}
                </div>
                {n.body && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    {n.body}
                  </p>
                )}
                <div className="text-[11px] text-slate-500 mt-1.5">
                  {formatFrenchDate(n.createdAt)}
                </div>
              </button>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="text-xs wb-accent-text hover:underline shrink-0 font-medium"
                >
                  Marquer lu
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

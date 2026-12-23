import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { WorkspaceTab } from '../types/research';

export interface ResearchNotification {
  id: string;
  title: string;
  message: string;
  severity: 'success' | 'warning' | 'error' | 'info';
  timestamp: string;
  read: boolean;
  targetTab?: WorkspaceTab;
}

interface NotificationBellProps {
  notifications: ResearchNotification[];
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onMarkRead: (id: string) => void;
  dark?: boolean;
}

function severityIcon(severity: ResearchNotification['severity']) {
  switch (severity) {
    case 'success':
      return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />;
    case 'warning':
      return <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />;
    case 'error':
      return <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />;
    default:
      return <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />;
  }
}

export function NotificationBell({
  notifications,
  onMarkAllRead,
  onClearAll,
  onNavigate,
  onMarkRead,
  dark = false,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications (${unreadCount} unread)`}
        className={`relative p-2 rounded-md transition-colors cursor-pointer ${
          dark
            ? 'text-slate-300 hover:text-white hover:bg-white/10'
            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
        }`}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 flex items-center justify-center rounded-full bg-[#e11d74] text-[10px] font-semibold text-white leading-none tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-4 sm:right-0 top-16 sm:top-11 z-50 w-[min(360px,calc(100vw-2rem))] bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-display text-xs font-semibold text-slate-900">
              Research Notifications
            </h3>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark read
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  aria-label="Clear notifications"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                No notifications yet. You will be alerted when agents finish, retry, fail, or need your approval.
              </div>
            ) : (
              notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    onMarkRead(n.id);
                    if (n.targetTab) {
                      onNavigate(n.targetTab);
                      setOpen(false);
                    }
                  }}
                  className={`w-full text-left px-4 py-3 flex items-start gap-2.5 hover:bg-slate-50 transition-colors cursor-pointer ${
                    n.read ? 'bg-white' : 'bg-blue-50/40'
                  }`}
                >
                  {severityIcon(n.severity)}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-900 truncate">{n.title}</p>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                        {n.timestamp}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5 leading-snug">{n.message}</p>
                    {n.targetTab && (
                      <span className="inline-block text-[11px] font-medium text-blue-700 mt-1">
                        Open module
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface ToastProps {
  notification: ResearchNotification | null;
  onDismiss: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

export function NotificationToast({ notification, onDismiss, onNavigate }: ToastProps) {
  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(onDismiss, 5500);
    return () => window.clearTimeout(timer);
  }, [notification, onDismiss]);

  if (!notification) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 right-5 z-50 w-[min(360px,calc(100vw-2.5rem))] bg-white border border-slate-200 rounded-lg shadow-lg p-3.5 flex items-start gap-2.5"
    >
      {severityIcon(notification.severity)}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-900">{notification.title}</p>
        <p className="text-xs text-slate-600 mt-0.5 leading-snug">{notification.message}</p>
        {notification.targetTab && (
          <button
            type="button"
            onClick={() => {
              onNavigate(notification.targetTab!);
              onDismiss();
            }}
            className="text-[11px] font-medium text-blue-700 hover:underline mt-1 cursor-pointer"
          >
            View details
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

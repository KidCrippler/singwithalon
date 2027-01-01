import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error';
  message: string;
  songName?: string;  // Optional song name for success messages
}

interface ToastProps {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
  duration?: number;  // Duration in ms before auto-dismiss (default 2000)
}

export function Toast({ toast, onDismiss, duration = 2000 }: ToastProps) {
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    // Start exit animation slightly before actual dismiss
    const exitTimer = setTimeout(() => {
      setIsExiting(true);
    }, duration - 300);

    const dismissTimer = setTimeout(() => {
      onDismiss(toast.id);
    }, duration);

    return () => {
      clearTimeout(exitTimer);
      clearTimeout(dismissTimer);
    };
  }, [toast.id, onDismiss, duration]);

  return (
    <div className={`toast toast-${toast.type} ${isExiting ? 'toast-exit' : ''}`}>
      <div className="toast-icon">
        {toast.type === 'success' ? '✓' : '✕'}
      </div>
      <div className="toast-content">
        <span className="toast-message">{toast.message}</span>
        {toast.songName && (
          <span className="toast-song-name">🎵 {toast.songName}</span>
        )}
      </div>
    </div>
  );
}

// Toast container manages multiple toasts
interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-container">
      {toasts.map(toast => (
        <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

interface ToastContextValue {
  showToast: (message: string, type: 'success' | 'error', songName?: string) => void;
  /** Report a failed action, e.g. `showFailure('השיר לא הוחלף', err)`. */
  showFailure: (whatFailed: string, error: unknown) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

// Holds the toasts above the individual screens, so a message survives moving between them.
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback<ToastContextValue['showToast']>((message, type, songName) => {
    setToasts(prev => {
      // Tapping a failing button repeatedly shouldn't stack copies of the same error.
      if (type === 'error' && prev.some(t => t.type === 'error' && t.message === message)) return prev;
      return [...prev, { id: `${Date.now()}-${Math.random()}`, type, message, songName }];
    });
  }, []);

  const showFailure = useCallback<ToastContextValue['showFailure']>((whatFailed, error) => {
    console.error(whatFailed, error);
    // fetch() rejects with a TypeError when it never reached the server.
    const reason = error instanceof TypeError ? 'אין חיבור לשרת' : 'נסה שוב';
    showToast(`${whatFailed} - ${reason}`, 'error');
  }, [showToast]);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const value = useMemo(() => ({ showToast, showFailure }), [showToast, showFailure]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}


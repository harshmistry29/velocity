import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, Info } from 'lucide-react';

interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'info';
}

interface ToastContextVal {
  showToast: (message: string, tone?: 'success' | 'info') => void;
}

const ToastContext = createContext<ToastContextVal>({ showToast: () => {} });

export const useToast = () => useContext(ToastContext);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((message: string, tone: 'success' | 'info' = 'success') => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            style={{
              backgroundColor: 'var(--bg-card)',
              border: 'var(--border-w) solid var(--border-strong)',
              boxShadow: 'var(--shadow-md)',
              color: 'var(--text-main)',
            }}
            className="animate-enter pointer-events-auto flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold"
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
            ) : (
              <Info className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

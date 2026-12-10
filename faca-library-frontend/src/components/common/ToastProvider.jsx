import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { ToastContext } from '../../hooks/useToast';

const TOAST_STYLES = {
    success: {
        icon: <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" />,
        bar: 'bg-emerald-500',
        border: 'border-emerald-200',
    },
    error: {
        icon: <XCircle className="h-5 w-5 shrink-0 text-red-500" />,
        bar: 'bg-red-500',
        border: 'border-red-200',
    },
    warning: {
        icon: <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />,
        bar: 'bg-amber-500',
        border: 'border-amber-200',
    },
    info: {
        icon: <Info className="h-5 w-5 shrink-0 text-sky-500" />,
        bar: 'bg-sky-500',
        border: 'border-sky-200',
    },
};

let toastIdCounter = 0;

export default function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([]);
    const timersRef = useRef(new Map());

    const dismiss = useCallback((id) => {
        setToasts((list) => list.filter((t) => t.id !== id));
        const timer = timersRef.current.get(id);
        if (timer) {
            clearTimeout(timer);
            timersRef.current.delete(id);
        }
    }, []);

    const push = useCallback((type, message, options = {}) => {
        const id = ++toastIdCounter;
        const duration = options.duration ?? 3000;
        setToasts((list) => [...list, { id, type, message }]);
        if (duration > 0) {
            const timer = setTimeout(() => dismiss(id), duration);
            timersRef.current.set(id, timer);
        }
        return id;
    }, [dismiss]);

    const api = useMemo(() => ({
        success: (msg, opts) => push('success', msg, opts),
        error: (msg, opts) => push('error', msg, opts),
        warning: (msg, opts) => push('warning', msg, opts),
        info: (msg, opts) => push('info', msg, opts),
        dismiss,
    }), [push, dismiss]);

    // Lắng nghe sự kiện `app:toast` để các tầng NGOÀI React (Axios interceptor,
    // service, apiClient) cũng bắn được toast — vd 401 "Phiên đăng nhập đã hết hạn".
    useEffect(() => {
        const handler = (event) => {
            const { type = 'info', message, duration } = event.detail || {};
            if (message) push(type, message, { duration });
        };
        window.addEventListener('app:toast', handler);
        return () => window.removeEventListener('app:toast', handler);
    }, [push]);

    return (
        <ToastContext.Provider value={api}>
            {children}
            {/* Vùng hiển thị Toast toàn cục duy nhất — góc phải trên, nằm gọn dưới Header (top: 76px) */}
            <div
                style={{ top: 76, right: 16, zIndex: 9999 }}
                className="pointer-events-none fixed flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2"
            >
                {toasts.map((t) => {
                    const style = TOAST_STYLES[t.type] || TOAST_STYLES.info;
                    return (
                        <div
                            key={t.id}
                            role="status"
                            className={`toast-slide-in pointer-events-auto relative flex items-start gap-2.5 overflow-hidden rounded-xl border ${style.border} bg-white py-3 pl-4 pr-2.5 shadow-lg`}
                        >
                            <span className={`absolute left-0 top-0 h-full w-1 ${style.bar}`} />
                            {style.icon}
                            <p className="m-0 flex-1 break-words text-sm leading-5 text-slate-700">
                                {t.message}
                            </p>
                            <button
                                type="button"
                                onClick={() => dismiss(t.id)}
                                className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                                title="Đóng"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    );
                })}
            </div>
        </ToastContext.Provider>
    );
}

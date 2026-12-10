import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const HIGHLIGHT_CLASS = 'facts-scroll-highlight';
const HIGHLIGHT_MS = 2000;

function scrollAndHighlightElement(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove(HIGHLIGHT_CLASS);
    // Force reflow để animation chạy lại nếu cùng phần tử
    void el.offsetWidth;
    el.classList.add(HIGHLIGHT_CLASS);
    window.setTimeout(() => {
        el.classList.remove(HIGHLIGHT_CLASS);
    }, HIGHLIGHT_MS);
}

function findTargetElement(hash, search) {
    if (hash) {
        const cleanId = decodeURIComponent(hash.replace(/^#/, ''));
        if (cleanId) {
            const byId = document.getElementById(cleanId);
            if (byId) return byId;
        }
    }

    if (search) {
        const params = new URLSearchParams(search);
        const itemId = params.get('id');
        if (itemId) {
            const safeId = CSS.escape(itemId);
            return (
                document.querySelector(`[data-record-id="${safeId}"]`) ||
                document.querySelector(`[data-row-key^="${safeId}-"]`) ||
                document.getElementById(`record-${itemId}`) ||
                null
            );
        }
    }

    return null;
}

/**
 * ScrollToTop — Quản lý cuộn trang tự động khi chuyển route:
 * - Route thông thường: cuộn mượt lên đầu trang & reset container cuộn chính.
 * - Có `#hash` hoặc `?id=...`: tự động cuộn mượt tới đúng phần tử và highlight viền sáng 2 giây.
 */
export default function ScrollToTop() {
    const { pathname, search, hash } = useLocation();

    useEffect(() => {
        const params = new URLSearchParams(search);
        const hasTarget = Boolean(hash) || Boolean(params.get('id'));

        if (!hasTarget) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
            document.documentElement.scrollTop = 0;
            document.body.scrollTop = 0;
            const mainEl = document.querySelector('main');
            if (mainEl && mainEl.scrollTop > 0) {
                mainEl.scrollTop = 0;
            }
            return undefined;
        }

        // Thử tìm phần tử ngay lập tức; nếu trang lazy / dữ liệu đang tải, thử lại tối đa ~1.2s
        let attempts = 0;
        const maxAttempts = 12;
        let timerId = null;

        const tryScrollToTarget = () => {
            const el = findTargetElement(hash, search);
            if (el) {
                scrollAndHighlightElement(el);
                return;
            }
            attempts += 1;
            if (attempts < maxAttempts) {
                timerId = window.setTimeout(tryScrollToTarget, 100);
            }
        };

        timerId = window.setTimeout(tryScrollToTarget, 80);
        return () => {
            if (timerId) window.clearTimeout(timerId);
        };
    }, [pathname, search, hash]);

    return null;
}

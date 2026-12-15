import { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';

const SHOW_THRESHOLD_PX = 350;

/**
 * BackToTopButton — Nút tròn nổi "Lên đầu trang" toàn cục (44×44px, góc dưới bên phải).
 * Chỉ xuất hiện mượt mà khi người dùng cuộn xuống quá 350px.
 */
export default function BackToTopButton() {
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        let ticking = false;
        const update = () => {
            setVisible(window.scrollY > SHOW_THRESHOLD_PX);
            ticking = false;
        };
        const onScroll = () => {
            if (!ticking) {
                ticking = true;
                window.requestAnimationFrame(update);
            }
        };

        update();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    const handleClick = () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    return (
        <button
            type="button"
            onClick={handleClick}
            aria-label="Lên đầu trang"
            title="Lên đầu trang"
            className={`fixed bottom-[84px] right-[26px] z-40 flex h-11 w-11 items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#C8102E] shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C8102E] hover:bg-[#C8102E] hover:text-white focus:outline-none focus:ring-2 focus:ring-[#C8102E]/30 dark:border-slate-700 dark:bg-slate-900 ${
                visible
                    ? 'pointer-events-auto translate-y-0 opacity-100'
                    : 'pointer-events-none translate-y-4 opacity-0'
            }`}
        >
            <ArrowUp className="h-5 w-5" />
        </button>
    );
}

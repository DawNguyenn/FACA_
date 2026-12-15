import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Cpu, FlaskConical, Package } from 'lucide-react';
import { ChipArt, FlaskArt, LeftoverArt, LensArt } from './HeroArt';
import {
    buildBannerOverlayStyle,
    buildSlidesSignature,
    DEFAULT_HERO_SLIDES,
    fetchHeroSlides,
    HERO_BANNER_EVENT,
    resolveBannerImageUrl,
} from '../../services/heroBannerService';

const AUTOPLAY_MS = 4000;
const SYNC_POLL_MS = 30000; // Tự động kiểm tra cập nhật banner mỗi 30 giây

const ICON_MAP = {
    book: BookOpen,
    cpu: Cpu,
    flask: FlaskConical,
    package: Package,
};

/**
 * HeroSlider — vùng banner động phía trên Stat Card:
 * - Đọc danh sách slide trực tiếp từ Backend API (`GET /api/banners` -> `FACA_DB`).
 * - Mỗi slide là một khối hợp nhất (.home-hero-layer) gồm ảnh nền + gradient overlay mượt sang transparent
 *   + blur cục bộ sau vùng chữ + nội dung, chuyển động đồng bộ liền mạch không lệch nhịp.
 * - Tự động đồng bộ mỗi 30 giây và khi người dùng quay lại tab (`visibilitychange` / `focus`).
 */
export default function HeroSlider({ t, children }) {
    const [allSlides, setAllSlides] = useState([]);
    const [loaded, setLoaded] = useState(false);
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(false);
    const signatureRef = useRef('');

    const syncFromServer = useCallback(async ({ fallbackOnError = false } = {}) => {
        try {
            const { slides: remoteSlides, updatedAt } = await fetchHeroSlides();
            const nextList = remoteSlides.length > 0 ? remoteSlides : DEFAULT_HERO_SLIDES;
            const nextSig = buildSlidesSignature(nextList, updatedAt);

            if (nextSig !== signatureRef.current) {
                signatureRef.current = nextSig;
                setAllSlides(nextList);
                setIndex((prev) => (nextList.length > 0 ? prev % nextList.length : 0));
            }
            setLoaded(true);
        } catch (err) {
            console.error('[HeroSlider] Không thể tải Hero Banner từ máy chủ:', err);
            if (fallbackOnError && !signatureRef.current) {
                const fallbackSig = buildSlidesSignature(DEFAULT_HERO_SLIDES, null);
                signatureRef.current = fallbackSig;
                setAllSlides(DEFAULT_HERO_SLIDES);
            }
            setLoaded(true);
        }
    }, []);

    useEffect(() => {
        const initialLoad = window.setTimeout(() => syncFromServer({ fallbackOnError: true }), 0);

        const pollTimer = window.setInterval(() => {
            if (document.visibilityState === 'visible') {
                syncFromServer();
            }
        }, SYNC_POLL_MS);

        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                syncFromServer();
            }
        };
        const onWindowFocus = () => {
            syncFromServer();
        };
        const onManualUpdate = () => {
            syncFromServer();
        };

        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('focus', onWindowFocus);
        window.addEventListener(HERO_BANNER_EVENT, onManualUpdate);

        return () => {
            window.clearTimeout(initialLoad);
            window.clearInterval(pollTimer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('focus', onWindowFocus);
            window.removeEventListener(HERO_BANNER_EVENT, onManualUpdate);
        };
    }, [syncFromServer]);

    const slides = useMemo(() => {
        const active = allSlides.filter((s) => s.enabled !== false);
        return active.length > 0 ? active : allSlides;
    }, [allSlides]);

    const safeIndex = slides.length > 0 ? index % slides.length : 0;

    const goTo = useCallback(
        (i) => {
            if (!slides.length) return;
            setIndex(((i % slides.length) + slides.length) % slides.length);
        },
        [slides.length],
    );
    const next = useCallback(() => goTo(safeIndex + 1), [goTo, safeIndex]);
    const prev = useCallback(() => goTo(safeIndex - 1), [goTo, safeIndex]);

    useEffect(() => {
        if (paused || slides.length <= 1) return undefined;
        const timer = setInterval(() => {
            setIndex((i) => (i + 1) % slides.length);
        }, AUTOPLAY_MS);
        return () => clearInterval(timer);
    }, [paused, slides.length]);

    const onKeyDown = (e) => {
        if (e.key === 'ArrowRight') next();
        if (e.key === 'ArrowLeft') prev();
    };

    if (slides.length === 0) {
        return loaded ? null : (
            <div className={`home-hero-slider${children ? ' home-hero-slider--with-stats' : ''}`} aria-busy="true">
                <div className="home-hero-bg home-hero-bg--faca is-active" aria-hidden />
                <div className="home-hero-grid-overlay" aria-hidden />
                <div className="home-hero-shade" aria-hidden />
                {children}
            </div>
        );
    }

    return (
        <div
            className={`home-hero-slider${children ? ' home-hero-slider--with-stats' : ''}`}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onKeyDown={onKeyDown}
            tabIndex={0}
        >
            {slides.map((s, i) => {
                const isActive = i === safeIndex;
                const Icon = ICON_MAP[s.iconKey] || BookOpen;
                const customImg = resolveBannerImageUrl(s.bgImage, s.updatedAt);
                const hasCustomBg = Boolean(customImg);
                const badgeText =
                    !s.isCustomizedText && s.badgeKey ? t(`home.${s.badgeKey}`) : s.badge;
                const titleText =
                    !s.isCustomizedText && s.titleKey ? t(`home.${s.titleKey}`) : s.title;
                const descText =
                    !s.isCustomizedText && s.descKey ? t(`home.${s.descKey}`) : s.desc;

                return (
                    <div
                        key={s.id}
                        aria-hidden={!isActive}
                        className={`home-hero-layer${isActive ? ' is-active' : ''}`}
                    >
                        {hasCustomBg ? (
                            <>
                                <img
                                    src={customImg}
                                    alt=""
                                    className="home-hero-custom-img"
                                />
                                <div className="home-hero-custom-blur" aria-hidden />
                                <div
                                    className="home-hero-custom-overlay"
                                    style={buildBannerOverlayStyle(s.overlayOpacity)}
                                    aria-hidden
                                />
                            </>
                        ) : (
                            <>
                                <div
                                    className={`home-hero-bg home-hero-bg--${s.key || 'faca'} is-active`}
                                    aria-hidden
                                />
                                <div className="home-hero-grid-overlay" aria-hidden />
                                <div className="home-hero-shade" aria-hidden />
                            </>
                        )}

                        <div className="home-hero-slide">
                            <div className="home-hero-copy">
                                {badgeText && <span className="home-hero-badge">{badgeText}</span>}
                                <h1 className="home-hero-title">{titleText}</h1>
                                <p className="home-hero-desc">{descText}</p>
                            </div>

                            {!hasCustomBg && (
                                <div
                                    className="home-hero-art"
                                    style={{ '--hero-accent': s.accent, '--hero-glow': s.glow }}
                                >
                                    <span className="home-hero-art-halo" aria-hidden />
                                    <span className="home-hero-art-ring home-hero-art-ring--1" aria-hidden />
                                    <span className="home-hero-art-ring home-hero-art-ring--2" aria-hidden />
                                    {s.art === 'lens' && <LensArt />}
                                    {s.art === 'flask' && <FlaskArt />}
                                    {s.art === 'chip' && <ChipArt />}
                                    {s.art === 'leftover' && <LeftoverArt />}
                                    <span className="home-hero-art-chip">
                                        <Icon size={22} />
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                );
            })}

            {slides.length > 1 && (
                <>
                    <button
                        type="button"
                        className="home-hero-arrow home-hero-arrow--prev"
                        onClick={prev}
                        aria-label="Slide trước"
                    >
                        <ChevronLeft size={18} />
                    </button>
                    <button
                        type="button"
                        className="home-hero-arrow home-hero-arrow--next"
                        onClick={next}
                        aria-label="Slide tiếp"
                    >
                        <ChevronRight size={18} />
                    </button>
                    <div className="home-hero-dots" role="tablist" aria-label="Chọn slide banner">
                        {slides.map((s, i) => {
                            const dotTitle =
                                !s.isCustomizedText && s.titleKey
                                    ? t(`home.${s.titleKey}`)
                                    : s.title;
                            return (
                                <button
                                    key={s.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={i === safeIndex}
                                    aria-label={`Slide ${i + 1}: ${dotTitle}`}
                                    className={`home-hero-dot${i === safeIndex ? ' is-active' : ''}`}
                                    onClick={() => goTo(i)}
                                />
                            );
                        })}
                    </div>
                </>
            )}

            {children}
        </div>
    );
}

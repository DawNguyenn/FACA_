import { useCallback, useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Cpu, FlaskConical, Package } from 'lucide-react';
import { ChipArt, FlaskArt, LeftoverArt, LensArt } from './HeroArt';

const AUTOPLAY_MS = 4000;

const SLIDES = [
    {
        key: 'faca',
        badgeKey: 'heroFacaBadge',
        titleKey: 'heroFacaTitle',
        descKey: 'heroFacaDesc',
        icon: BookOpen,
        accent: '#60a5fa',
        glow: 'rgba(96,165,250,0.55)',
        art: 'lens',
    },
    {
        key: 'warehouse',
        badgeKey: 'heroWarehouseBadge',
        titleKey: 'heroWarehouseTitle',
        descKey: 'heroWarehouseDesc',
        icon: Cpu,
        accent: '#34d399',
        glow: 'rgba(52,211,153,0.55)',
        art: 'chip',
    },
    {
        key: 'lab',
        badgeKey: 'heroLabBadge',
        titleKey: 'heroLabTitle',
        descKey: 'heroLabDesc',
        icon: FlaskConical,
        accent: '#fb7185',
        glow: 'rgba(251,113,133,0.55)',
        art: 'flask',
    },
    {
        key: 'leftover',
        badgeKey: 'heroLeftoverBadge',
        titleKey: 'heroLeftoverTitle',
        descKey: 'heroLeftoverDesc',
        icon: Package,
        accent: '#10b981',
        glow: 'rgba(16,185,129,0.55)',
        art: 'leftover',
    },
];

/**
 * HeroSlider — vùng banner động phía trên Stat Card: các slide fade autoplay 4s,
 * dots + mũi tên điều hướng, minh họa SVG công nghệ có glow nổi trên nền tối.
 */
export default function HeroSlider({ t }) {
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(false);

    const goTo = useCallback((i) => {
        setIndex(((i % SLIDES.length) + SLIDES.length) % SLIDES.length);
    }, []);
    const next = useCallback(() => goTo(index + 1), [goTo, index]);
    const prev = useCallback(() => goTo(index - 1), [goTo, index]);

    useEffect(() => {
        if (paused) return undefined;
        const timer = setInterval(() => {
            setIndex((i) => (i + 1) % SLIDES.length);
        }, AUTOPLAY_MS);
        return () => clearInterval(timer);
    }, [paused]);

    // Hỗ trợ phím mũi tên khi focus trong banner
    const onKeyDown = (e) => {
        if (e.key === 'ArrowRight') next();
        if (e.key === 'ArrowLeft') prev();
    };

    const slide = SLIDES[index];
    const Icon = slide.icon;

    return (
        <div
            className="home-hero-slider"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onKeyDown={onKeyDown}
            tabIndex={0}
        >
            {SLIDES.map((s, i) => (
                <div
                    key={s.key}
                    aria-hidden={i !== index}
                    className={`home-hero-bg home-hero-bg--${s.key}${i === index ? ' is-active' : ''}`}
                />
            ))}
            <div className="home-hero-grid-overlay" aria-hidden />
            <div className="home-hero-shade" aria-hidden />

            <div className="home-hero-slide">
                <div className="home-hero-copy">
                    <span className="home-hero-badge">{t(`home.${slide.badgeKey}`)}</span>
                    <h1 className="home-hero-title home-hero-anim" key={`t-${index}`}>
                        {t(`home.${slide.titleKey}`)}
                    </h1>
                    <p className="home-hero-desc home-hero-anim home-hero-anim--d1" key={`d-${index}`}>
                        {t(`home.${slide.descKey}`)}
                    </p>
                </div>

                <div
                    className="home-hero-art home-hero-anim home-hero-anim--d2"
                    key={`a-${index}`}
                    style={{ '--hero-accent': slide.accent, '--hero-glow': slide.glow }}
                >
                    <span className="home-hero-art-halo" aria-hidden />
                    <span className="home-hero-art-ring home-hero-art-ring--1" aria-hidden />
                    <span className="home-hero-art-ring home-hero-art-ring--2" aria-hidden />
                    {slide.art === 'lens' && <LensArt />}
                    {slide.art === 'flask' && <FlaskArt />}
                    {slide.art === 'chip' && <ChipArt />}
                    {slide.art === 'leftover' && <LeftoverArt />}
                    <span className="home-hero-art-chip">
                        <Icon size={22} />
                    </span>
                </div>
            </div>

            <button type="button" className="home-hero-arrow home-hero-arrow--prev" onClick={prev} aria-label="Slide trước">
                <ChevronLeft size={18} />
            </button>
            <button type="button" className="home-hero-arrow home-hero-arrow--next" onClick={next} aria-label="Slide tiếp">
                <ChevronRight size={18} />
            </button>
            <div className="home-hero-dots" role="tablist" aria-label="Chọn slide banner">
                {SLIDES.map((s, i) => (
                    <button
                        key={s.key}
                        type="button"
                        role="tab"
                        aria-selected={i === index}
                        aria-label={`Slide ${i + 1}: ${t(`home.${s.titleKey}`)}`}
                        className={`home-hero-dot${i === index ? ' is-active' : ''}`}
                        onClick={() => goTo(i)}
                    />
                ))}
            </div>
        </div>
    );
}
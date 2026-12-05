export function LensArt() {
    return (
        <svg viewBox="0 0 200 200" className="home-hero-svg" aria-hidden>
            <defs>
                <radialGradient id="heroLensGlass" cx="42%" cy="38%" r="65%">
                    <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.95" />
                    <stop offset="35%" stopColor="#38bdf8" stopOpacity="0.55" />
                    <stop offset="70%" stopColor="#0c4a6e" stopOpacity="0.85" />
                    <stop offset="100%" stopColor="#020617" stopOpacity="1" />
                </radialGradient>
                <linearGradient id="heroLensBody" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#475569" />
                    <stop offset="55%" stopColor="#1e293b" />
                    <stop offset="100%" stopColor="#0b1120" />
                </linearGradient>
            </defs>
            <circle cx="100" cy="100" r="86" fill="url(#heroLensBody)" stroke="#64748b" strokeOpacity="0.5" strokeWidth="1.5" />
            <circle cx="100" cy="100" r="72" fill="none" stroke="#94a3b8" strokeOpacity="0.35" strokeWidth="4" strokeDasharray="10 8" />
            <circle cx="100" cy="100" r="58" fill="url(#heroLensGlass)" stroke="#7dd3fc" strokeOpacity="0.6" strokeWidth="1.5" />
            <circle cx="100" cy="100" r="30" fill="#020617" opacity="0.72" />
            <circle cx="100" cy="100" r="14" fill="#0ea5e9" opacity="0.85" />
            <ellipse cx="78" cy="72" rx="22" ry="10" fill="#e0f2fe" opacity="0.5" transform="rotate(-28 78 72)" />
            <circle cx="136" cy="64" r="5" fill="#f0abfc" opacity="0.9" />
            <circle cx="150" cy="120" r="3" fill="#67e8f9" opacity="0.9" />
        </svg>
    );
}

export function FlaskArt() {
    return (
        <svg viewBox="0 0 200 200" className="home-hero-svg" aria-hidden>
            <defs>
                <linearGradient id="heroLiquid" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fda4af" />
                    <stop offset="100%" stopColor="#e11d48" />
                </linearGradient>
            </defs>
            <rect x="86" y="18" width="28" height="44" rx="6" fill="#1e293b" stroke="#94a3b8" strokeOpacity="0.6" strokeWidth="1.5" />
            <path
                d="M86 62 L52 132 a14 14 0 0 0 12 20 h72 a14 14 0 0 0 12-20 Z"
                fill="#0f172a"
                fillOpacity="0.85"
                stroke="#fda4af"
                strokeOpacity="0.7"
                strokeWidth="1.5"
            />
            <path
                d="M63 110 h74 l6 16 a14 14 0 0 1-12 20 H69 a14 14 0 0 1-12-20 Z"
                fill="url(#heroLiquid)"
                opacity="0.92"
            />
            <circle cx="88" cy="128" r="5" fill="#ffe4e6" opacity="0.85" />
            <circle cx="104" cy="138" r="3.5" fill="#ffe4e6" opacity="0.7" />
            <circle cx="96" cy="118" r="2.5" fill="#fff" opacity="0.8" />
        </svg>
    );
}

export function ChipArt() {
    return (
        <svg viewBox="0 0 200 200" className="home-hero-svg" aria-hidden>
            <defs>
                <linearGradient id="heroChip" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#6ee7b7" />
                    <stop offset="100%" stopColor="#059669" />
                </linearGradient>
            </defs>
            <g stroke="#34d399" strokeOpacity="0.55" strokeWidth="2" fill="none">
                <path d="M30 60 h34 v34 M170 60 h-34 v34 M30 140 h34 v-34 M170 140 h-34 v-34" />
                <circle cx="30" cy="60" r="4" fill="#34d399" stroke="none" />
                <circle cx="170" cy="60" r="4" fill="#34d399" stroke="none" />
                <circle cx="30" cy="140" r="4" fill="#34d399" stroke="none" />
                <circle cx="170" cy="140" r="4" fill="#34d399" stroke="none" />
            </g>
            <rect x="64" y="64" width="72" height="72" rx="10" fill="#0f172a" stroke="#6ee7b7" strokeOpacity="0.7" strokeWidth="1.5" />
            <rect x="78" y="78" width="44" height="44" rx="6" fill="url(#heroChip)" />
            <circle cx="100" cy="100" r="7" fill="#022c22" />
            <circle cx="100" cy="100" r="3" fill="#a7f3d0" />
        </svg>
    );
}

export function LeftoverArt() {
    return (
        <svg viewBox="0 0 200 200" className="home-hero-svg" aria-hidden>
            <defs>
                <linearGradient id="heroLeftoverBox" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#34d399" />
                    <stop offset="100%" stopColor="#047857" />
                </linearGradient>
                <linearGradient id="heroLeftoverTop" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#a7f3d0" />
                    <stop offset="100%" stopColor="#10b981" />
                </linearGradient>
            </defs>
            <circle
                cx="100"
                cy="100"
                r="82"
                fill="none"
                stroke="#34d399"
                strokeOpacity="0.22"
                strokeWidth="1.5"
                strokeDasharray="6 6"
            />
            <polygon
                points="100,44 152,74 100,104 48,74"
                fill="url(#heroLeftoverTop)"
                stroke="#d1fae5"
                strokeOpacity="0.75"
                strokeWidth="1.5"
            />
            <polygon
                points="48,74 100,104 100,158 48,128"
                fill="#0f172a"
                fillOpacity="0.88"
                stroke="#34d399"
                strokeOpacity="0.65"
                strokeWidth="1.5"
            />
            <polygon
                points="152,74 100,104 100,158 152,128"
                fill="url(#heroLeftoverBox)"
                fillOpacity="0.9"
                stroke="#6ee7b7"
                strokeOpacity="0.7"
                strokeWidth="1.5"
            />
            <line
                x1="74"
                y1="59"
                x2="126"
                y2="89"
                stroke="#064e3b"
                strokeOpacity="0.55"
                strokeWidth="4"
            />
            <circle cx="144" cy="134" r="14" fill="#022c22" stroke="#34d399" strokeWidth="1.5" />
            <path
                d="M138 134 l4 4 l8 -8"
                fill="none"
                stroke="#6ee7b7"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}
import apiClient, { API_URL } from './apiClient';

/**
 * heroBannerService — Quản lý dữ liệu Hero Banner trang chủ tập trung qua Backend API (FACA_DB).
 *
 * - Toàn bộ đọc/ghi đều đi qua REST API (`/api/banners`, `/api/banners/upload`, `/api/banners/reset`).
 * - KHÔNG sử dụng localStorage/sessionStorage để lưu cấu hình banner.
 * - Hỗ trợ cache busting (?v=<timestamp>) cho ảnh nền upload lên server.
 */

export const HERO_BANNER_EVENT = 'hero-banners:updated';

export const DEFAULT_OVERLAY_OPACITY = 65; // % (range 40 - 85)
export const MIN_OVERLAY_OPACITY = 40;
export const MAX_OVERLAY_OPACITY = 85;

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const API_ORIGIN = API_URL.replace(/\/api\/?$/i, '');

export const DEFAULT_HERO_SLIDES = [
    {
        id: 'slide-faca',
        key: 'faca',
        badgeKey: 'heroFacaBadge',
        titleKey: 'heroFacaTitle',
        descKey: 'heroFacaDesc',
        badge: 'TRA CỨU TÀI LIỆU KỸ THUẬT',
        title: 'Tra cứu báo cáo FACA & Bài học kinh nghiệm',
        desc: 'Hệ thống tập hợp các báo cáo phân tích lỗi (dạng PPT/tài liệu), giúp các kỹ sư tra cứu, tham khảo và tìm kiếm thông tin nhanh chóng, thuận tiện trong công việc hàng ngày.',
        bgImage: '',
        overlayOpacity: DEFAULT_OVERLAY_OPACITY,
        enabled: true,
        iconKey: 'book',
        accent: '#60a5fa',
        glow: 'rgba(96,165,250,0.55)',
        art: 'lens',
        isCustomizedText: false,
    },
    {
        id: 'slide-warehouse',
        key: 'warehouse',
        badgeKey: 'heroWarehouseBadge',
        titleKey: 'heroWarehouseTitle',
        descKey: 'heroWarehouseDesc',
        badge: 'QUẢN LÝ DỮ LIỆU KHO',
        title: 'Số hóa và tập trung dữ liệu kho vật tư',
        desc: 'Lưu trữ toàn bộ dữ liệu Excel của kho vào một hệ thống chung, hỗ trợ quản lý tập trung, theo dõi số lượng và cho phép chỉnh sửa dữ liệu trực tiếp khi cần thiết.',
        bgImage: '',
        overlayOpacity: DEFAULT_OVERLAY_OPACITY,
        enabled: true,
        iconKey: 'cpu',
        accent: '#34d399',
        glow: 'rgba(52,211,153,0.55)',
        art: 'chip',
        isCustomizedText: false,
    },
    {
        id: 'slide-lab',
        key: 'lab',
        badgeKey: 'heroLabBadge',
        titleKey: 'heroLabTitle',
        descKey: 'heroLabDesc',
        badge: 'QUẢN LÝ DỮ LIỆU LAB',
        title: 'Hệ thống lưu trữ và quản lý mẫu thử Lab',
        desc: 'Tập trung hóa các bảng dữ liệu Lab từ nhiều nguồn Excel vào chung một hệ thống, giúp dễ dàng theo dõi, tra cứu thông tin mẫu và cập nhật dữ liệu một cách hiệu quả.',
        bgImage: '',
        overlayOpacity: DEFAULT_OVERLAY_OPACITY,
        enabled: true,
        iconKey: 'flask',
        accent: '#fb7185',
        glow: 'rgba(251,113,133,0.55)',
        art: 'flask',
        isCustomizedText: false,
    },
    {
        id: 'slide-leftover',
        key: 'leftover',
        badgeKey: 'heroLeftoverBadge',
        titleKey: 'heroLeftoverTitle',
        descKey: 'heroLeftoverDesc',
        badge: 'QUẢN LÝ DỮ LIỆU LEFTOVER',
        title: 'Hệ thống quản lý và theo dõi dữ liệu Leftover',
        desc: 'Tập trung hóa các bảng dữ liệu Leftover Y26-Y27 vào chung một hệ thống, giúp dễ dàng theo dõi, tra cứu thông tin mẫu và cập nhật dữ liệu một cách hiệu quả.',
        bgImage: '',
        overlayOpacity: DEFAULT_OVERLAY_OPACITY,
        enabled: true,
        iconKey: 'package',
        accent: '#10b981',
        glow: 'rgba(16,185,129,0.55)',
        art: 'leftover',
        isCustomizedText: false,
    },
];

const clampOpacity = (val) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return DEFAULT_OVERLAY_OPACITY;
    return Math.min(MAX_OVERLAY_OPACITY, Math.max(MIN_OVERLAY_OPACITY, Math.round(n)));
};

export const normalizeSlide = (slide, index) => {
    const rawBg = slide?.bgImage ?? slide?.ImageUrl ?? slide?.imageUrl ?? '';
    const trimmedBg = typeof rawBg === 'string' ? rawBg.trim() : '';
    const safeBg = /^blob:/i.test(trimmedBg) ? '' : trimmedBg;

    return {
        id: slide?.id || slide?.SlideKey || (slide?.BannerId ? `banner-${slide.BannerId}` : `slide-${Date.now()}-${index}`),
        bannerId: slide?.bannerId ?? slide?.BannerId ?? null,
        key: slide?.key || slide?.ThemeKey || 'faca',
        badgeKey: slide?.badgeKey || slide?.BadgeKey || '',
        titleKey: slide?.titleKey || slide?.TitleKey || '',
        descKey: slide?.descKey || slide?.DescKey || '',
        badge: typeof (slide?.badge ?? slide?.Tag) === 'string' ? (slide?.badge ?? slide?.Tag) : '',
        title: typeof (slide?.title ?? slide?.Title) === 'string' ? (slide?.title ?? slide?.Title) : '',
        desc: typeof (slide?.desc ?? slide?.Description) === 'string' ? (slide?.desc ?? slide?.Description) : '',
        bgImage: safeBg,
        overlayOpacity: clampOpacity(slide?.overlayOpacity ?? slide?.OverlayOpacity),
        sortOrder: Number.isFinite(Number(slide?.sortOrder ?? slide?.SortOrder))
            ? Number(slide?.sortOrder ?? slide?.SortOrder)
            : index + 1,
        enabled: (slide?.enabled ?? slide?.IsActive) !== false,
        iconKey: slide?.iconKey || slide?.IconKey || 'book',
        accent: slide?.accent || slide?.AccentColor || '#60a5fa',
        glow: slide?.glow || slide?.GlowColor || 'rgba(96,165,250,0.55)',
        art: slide?.art || slide?.ArtKey || 'lens',
        isCustomizedText: Boolean(slide?.isCustomizedText ?? slide?.IsCustomizedText),
        updatedAt: slide?.updatedAt || slide?.UpdatedAt || null,
    };
};

/**
 * Chuẩn hóa URL ảnh banner để hiển thị ổn định trên mọi trình duyệt + phá cache (?v=...).
 * - Đường dẫn tương đối `/uploads/banners/...` sẽ được gắn origin của Backend API.
 * - Tuyệt đối không render URL dạng `blob:`.
 */
export function resolveBannerImageUrl(rawUrl, updatedAt = null) {
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmed || /^blob:/i.test(trimmed)) return '';
    if (/^data:/i.test(trimmed)) return trimmed;

    let resolved = trimmed;
    if (trimmed.startsWith('/uploads/') && API_ORIGIN) {
        resolved = `${API_ORIGIN}${trimmed}`;
    }

    // Phá cache ảnh bằng timestamp nếu URL chưa có tham số v=
    if (updatedAt && !/[?&]v=/.test(resolved)) {
        const ts = Date.parse(updatedAt);
        if (Number.isFinite(ts)) {
            const sep = resolved.includes('?') ? '&' : '?';
            resolved = `${resolved}${sep}v=${ts}`;
        }
    }

    return resolved;
}

/**
 * Tạo chữ ký so sánh dữ liệu banner để tránh cập nhật state gây giật UI khi dữ liệu không đổi.
 */
export function buildSlidesSignature(slides, updatedAt = null) {
    const compact = (Array.isArray(slides) ? slides : []).map((s) => ({
        id: s.id,
        key: s.key,
        badge: s.badge,
        title: s.title,
        desc: s.desc,
        bgImage: s.bgImage,
        overlayOpacity: s.overlayOpacity,
        enabled: s.enabled,
        sortOrder: s.sortOrder,
        isCustomizedText: s.isCustomizedText,
    }));
    return JSON.stringify({ updatedAt: updatedAt || null, slides: compact });
}

/**
 * Lấy danh sách Hero Banner mới nhất từ Backend (`GET /api/banners`).
 */
export async function fetchHeroSlides({ includeInactive = false } = {}) {
    const params = { _t: Date.now() };
    if (includeInactive) params.all = 1;

    const { data } = await apiClient.get('/banners', {
        params,
        headers: { 'Cache-Control': 'no-cache' },
        skipAuthRedirect: true,
    });

    const rawList = Array.isArray(data?.data) ? data.data : [];
    const slides = rawList.map((s, idx) => normalizeSlide(s, idx));
    return {
        slides,
        updatedAt: data?.updatedAt || null,
    };
}

/**
 * Lưu toàn bộ cấu hình Hero Banner lên SQL Server (`PUT /api/banners` — chỉ Admin).
 */
export async function saveHeroSlides(slides) {
    const list = Array.isArray(slides) ? slides : [];
    for (const s of list) {
        const rawBg = typeof s?.bgImage === 'string' ? s.bgImage.trim() : '';
        if (/^blob:/i.test(rawBg)) {
            throw new Error(
                'Không thể lưu đường dẫn ảnh dạng blob:. Vui lòng tải ảnh lên máy chủ bằng nút "Upload ảnh".',
            );
        }
    }

    const payload = list.map((s, idx) => ({
        ...normalizeSlide(s, idx),
        sortOrder: idx + 1,
    }));

    const { data } = await apiClient.put('/banners', { banners: payload });
    const saved = (Array.isArray(data?.data) ? data.data : payload).map((s, idx) =>
        normalizeSlide(s, idx),
    );
    window.dispatchEvent(new Event(HERO_BANNER_EVENT));
    return {
        slides: saved,
        updatedAt: data?.updatedAt || null,
    };
}

/**
 * Khôi phục toàn bộ 4 slide mặc định trong Database (`POST /api/banners/reset` — chỉ Admin).
 */
export async function resetHeroSlides() {
    const { data } = await apiClient.post('/banners/reset');
    const defaults = (Array.isArray(data?.data) ? data.data : DEFAULT_HERO_SLIDES).map((s, idx) =>
        normalizeSlide(s, idx),
    );
    window.dispatchEvent(new Event(HERO_BANNER_EVENT));
    return {
        slides: defaults,
        updatedAt: data?.updatedAt || null,
    };
}

/**
 * Upload file ảnh nền banner lên thư mục tĩnh `/uploads/banners/` của Backend (`POST /api/banners/upload`).
 * Trả về đường dẫn HTTP tương đối có kèm cache-busting `?v=<timestamp>`.
 */
export async function uploadBannerImage(file) {
    if (!file) {
        throw new Error('Không tìm thấy file ảnh.');
    }
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        throw new Error('Chỉ hỗ trợ định dạng ảnh JPG, PNG, WebP hoặc GIF.');
    }
    if (file.size > 10 * 1024 * 1024) {
        throw new Error('Dung lượng ảnh tối đa 10MB.');
    }

    const formData = new FormData();
    formData.append('image', file);

    const { data } = await apiClient.post('/banners/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
    });

    if (!data?.success || !data?.imageUrl) {
        throw new Error(data?.message || 'Không thể tải ảnh lên máy chủ.');
    }

    return data.imageUrl;
}

export function createEmptyHeroSlide(count = 0) {
    const presets = [
        { key: 'faca', iconKey: 'book', accent: '#60a5fa', glow: 'rgba(96,165,250,0.55)', art: 'lens' },
        { key: 'warehouse', iconKey: 'cpu', accent: '#34d399', glow: 'rgba(52,211,153,0.55)', art: 'chip' },
        { key: 'lab', iconKey: 'flask', accent: '#fb7185', glow: 'rgba(251,113,133,0.55)', art: 'flask' },
        { key: 'leftover', iconKey: 'package', accent: '#10b981', glow: 'rgba(16,185,129,0.55)', art: 'leftover' },
    ];
    const p = presets[count % presets.length];
    return {
        id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        key: p.key,
        badgeKey: '',
        titleKey: '',
        descKey: '',
        badge: 'THÔNG BÁO HỆ THỐNG',
        title: 'Tiêu đề Hero Banner mới',
        desc: 'Nhập mô tả ngắn hiển thị dưới tiêu đề chính trên trang chủ.',
        bgImage: '',
        overlayOpacity: DEFAULT_OVERLAY_OPACITY,
        enabled: true,
        iconKey: p.iconKey,
        accent: p.accent,
        glow: p.glow,
        art: p.art,
        isCustomizedText: true,
    };
}

/**
 * Tính biến CSS cho lớp phủ Linear-Gradient mượt từ trái (tối, dễ đọc chữ) sang phải (transparent, giữ ảnh sắc nét).
 * Dựa trên thanh trượt overlayOpacity (40% - 85%, mặc định 65%).
 */
export function buildBannerOverlayStyle(overlayOpacity = DEFAULT_OVERLAY_OPACITY) {
    const mid = clampOpacity(overlayOpacity) / 100;
    const start = Math.min(0.97, +(mid + 0.29).toFixed(2));
    const soft = Math.max(0.12, +(mid * 0.42).toFixed(2));
    return {
        '--hero-ov-start': start,
        '--hero-ov-mid': mid,
        '--hero-ov-soft': soft,
    };
}

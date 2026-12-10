import { useEffect, useMemo, useRef, useState } from 'react';
import {
    ArrowDown,
    ArrowUp,
    BookOpen,
    Cpu,
    Crop,
    Eye,
    EyeOff,
    FlaskConical,
    Image as ImageIcon,
    Package,
    Plus,
    RotateCcw,
    Save,
    Sliders,
    Trash2,
    Upload,
} from 'lucide-react';
import {
    PageContainer,
    PageContentCard,
    PageHeaderCard,
} from '../../components/common/PageContainer';
import TableSkeleton from '../../components/common/TableSkeleton';
import { ChipArt, FlaskArt, LeftoverArt, LensArt } from '../../components/home/HeroArt';
import BannerImageCropModal from '../../components/admin/BannerImageCropModal';
import {
    BANNER_ASPECT_RATIO,
    loadImageMetaFromFile,
    loadImageMetaFromUrl,
} from '../../utils/imageCropUtils';
import {
    buildBannerOverlayStyle,
    createEmptyHeroSlide,
    DEFAULT_HERO_SLIDES,
    DEFAULT_OVERLAY_OPACITY,
    fetchHeroSlides,
    MAX_OVERLAY_OPACITY,
    MIN_OVERLAY_OPACITY,
    resetHeroSlides,
    resolveBannerImageUrl,
    saveHeroSlides,
    uploadBannerImage,
} from '../../services/heroBannerService';
import { toErrorMessage } from '../../services/apiClient';
import { useToast } from '../../hooks/useToast';
import '../../styles/Home.css';

const ICON_MAP = {
    book: BookOpen,
    cpu: Cpu,
    flask: FlaskConical,
    package: Package,
};

function SlideLivePreview({ slide, totalCount, activeIndex }) {
    if (!slide) return null;
    const Icon = ICON_MAP[slide.iconKey] || BookOpen;
    const resolvedBg = resolveBannerImageUrl(slide.bgImage, slide.updatedAt);
    const hasCustomBg = Boolean(resolvedBg);
    const overlayStyle = buildBannerOverlayStyle(slide.overlayOpacity);

    return (
        <div className="rounded-2xl border border-slate-200 bg-slate-950/5 p-3">
            <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Xem trước trực tiếp (Live Preview — tỷ lệ Trang chủ)
                </span>
                <span className="text-xs text-slate-500">
                    {hasCustomBg
                        ? `Ảnh tùy chỉnh · Lớp phủ tối ${slide.overlayOpacity}%`
                        : 'Nền công nghệ mặc định'}
                </span>
            </div>

            <div className="home-hero" style={{ height: 280, minHeight: 280, paddingBottom: 0, borderRadius: 14 }}>
                <div
                    className="home-hero-slider"
                    style={{ height: '100%', padding: '1.75rem 2rem 2.5rem' }}
                >
                    {hasCustomBg ? (
                        <>
                            <img
                                src={resolvedBg}
                                alt={slide.title || 'Banner preview'}
                                className="home-hero-custom-img"
                            />
                            <div className="home-hero-custom-blur" aria-hidden />
                            <div
                                className="home-hero-custom-overlay"
                                style={overlayStyle}
                                aria-hidden
                            />
                        </>
                    ) : (
                        <>
                            <div
                                className={`home-hero-bg home-hero-bg--${slide.key || 'faca'} is-active`}
                            />
                            <div className="home-hero-grid-overlay" aria-hidden />
                            <div className="home-hero-shade" aria-hidden />
                        </>
                    )}

                    <div className="home-hero-slide" style={{ minHeight: 190 }}>
                        <div className="home-hero-copy" style={{ paddingLeft: '0.5rem' }}>
                            {slide.badge && (
                                <span className="home-hero-badge">{slide.badge}</span>
                            )}
                            <h1
                                className="home-hero-title"
                                style={{ fontSize: 'clamp(1.35rem, 2.3vw, 2rem)' }}
                            >
                                {slide.title || 'Tiêu đề chính (H1)'}
                            </h1>
                            <p
                                className="home-hero-desc"
                                style={{ fontSize: '0.9rem', marginBottom: '0.75rem' }}
                            >
                                {slide.desc || 'Mô tả ngắn hiển thị bên dưới tiêu đề.'}
                            </p>
                        </div>

                        {!hasCustomBg && (
                            <div
                                className="home-hero-art"
                                style={{
                                    width: 150,
                                    height: 150,
                                    '--hero-accent': slide.accent,
                                    '--hero-glow': slide.glow,
                                }}
                            >
                                <span className="home-hero-art-halo" aria-hidden />
                                <span className="home-hero-art-ring home-hero-art-ring--1" aria-hidden />
                                <span className="home-hero-art-ring home-hero-art-ring--2" aria-hidden />
                                {slide.art === 'lens' && <LensArt />}
                                {slide.art === 'flask' && <FlaskArt />}
                                {slide.art === 'chip' && <ChipArt />}
                                {slide.art === 'leftover' && <LeftoverArt />}
                                <span className="home-hero-art-chip">
                                    <Icon size={18} />
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="home-hero-dots" style={{ left: '2.5rem', bottom: '0.85rem' }}>
                        {Array.from({ length: Math.max(1, totalCount) }).map((_, idx) => (
                            <span
                                key={idx}
                                className={`home-hero-dot${idx === activeIndex ? ' is-active' : ''}`}
                            />
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function AdminBannerManagement() {
    const toast = useToast();
    const fileInputRef = useRef(null);

    const [slides, setSlides] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedId, setSelectedId] = useState('');
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [cropMeta, setCropMeta] = useState(null);

    useEffect(() => {
        let active = true;
        setLoading(true);
        fetchHeroSlides({ includeInactive: true })
            .then(({ slides: list }) => {
                if (!active) return;
                setSlides(list);
                setSelectedId(list[0]?.id || '');
            })
            .catch((err) => {
                if (!active) return;
                console.error('Lỗi tải danh sách Hero Banner:', err);
                toast.error(toErrorMessage(err, 'Không thể tải danh sách Hero Banner từ máy chủ.'));
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [toast]);

    const selectedIndex = useMemo(
        () => slides.findIndex((s) => s.id === selectedId),
        [slides, selectedId],
    );
    const selectedSlide = selectedIndex >= 0 ? slides[selectedIndex] : slides[0] || null;

    const updateSelected = (patch) => {
        if (!selectedSlide) return;
        setSlides((prev) =>
            prev.map((s) => (s.id === selectedSlide.id ? { ...s, ...patch } : s)),
        );
        setDirty(true);
    };

    const handleAddSlide = () => {
        const next = createEmptyHeroSlide(slides.length);
        setSlides((prev) => [...prev, next]);
        setSelectedId(next.id);
        setDirty(true);
    };

    const handleDeleteSlide = (id) => {
        if (slides.length <= 1) {
            toast.error('Cần giữ lại ít nhất 1 slide cho Hero Banner.');
            return;
        }
        const idx = slides.findIndex((s) => s.id === id);
        const remaining = slides.filter((s) => s.id !== id);
        setSlides(remaining);
        if (selectedId === id) {
            const nextSel = remaining[Math.max(0, idx - 1)] || remaining[0];
            setSelectedId(nextSel?.id || '');
        }
        setDirty(true);
    };

    const handleMoveSlide = (idx, delta) => {
        const target = idx + delta;
        if (target < 0 || target >= slides.length) return;
        setSlides((prev) => {
            const copy = [...prev];
            const [item] = copy.splice(idx, 1);
            copy.splice(target, 0, item);
            return copy;
        });
        setDirty(true);
    };

    const handleToggleEnabled = (id) => {
        const target = slides.find((s) => s.id === id);
        if (!target) return;
        const enabledCount = slides.filter((s) => s.enabled).length;
        if (target.enabled && enabledCount <= 1) {
            toast.error('Cần có ít nhất 1 slide đang bật hiển thị.');
            return;
        }
        setSlides((prev) =>
            prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)),
        );
        setDirty(true);
    };

    const handleUploadFile = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || !selectedSlide) return;

        setUploading(true);
        try {
            const meta = await loadImageMetaFromFile(file);
            setCropMeta(meta);
        } catch (err) {
            toast.error(toErrorMessage(err, 'Không thể đọc file ảnh.'));
        } finally {
            setUploading(false);
        }
    };

    const handleReframeCurrentImage = async () => {
        if (!selectedSlide?.bgImage) return;
        const resolvedUrl = resolveBannerImageUrl(selectedSlide.bgImage, selectedSlide.updatedAt);
        if (!resolvedUrl) return;

        setUploading(true);
        try {
            const meta = await loadImageMetaFromUrl(resolvedUrl);
            setCropMeta(meta);
        } catch (err) {
            toast.error(toErrorMessage(err, 'Không thể nạp ảnh hiện tại để căn chỉnh.'));
        } finally {
            setUploading(false);
        }
    };

    const handleConfirmCrop = async ({ file, width, height }) => {
        setUploading(true);
        try {
            const imageUrl = await uploadBannerImage(file);
            updateSelected({ bgImage: imageUrl });
            setCropMeta(null);
            toast.success(
                `Đã cắt & tải ảnh chuẩn ${width}×${height}px lên máy chủ. Bấm "Lưu thay đổi" để đồng bộ!`,
            );
        } catch (err) {
            toast.error(toErrorMessage(err, 'Không thể tải ảnh đã cắt lên máy chủ.'));
            throw err;
        } finally {
            setUploading(false);
        }
    };

    const handleRestoreSlideDefault = () => {
        if (!selectedSlide) return;
        const def = DEFAULT_HERO_SLIDES.find((d) => d.id === selectedSlide.id);
        if (def) {
            updateSelected({
                bgImage: '',
                overlayOpacity: DEFAULT_OVERLAY_OPACITY,
                badge: def.badge,
                title: def.title,
                desc: def.desc,
                isCustomizedText: false,
            });
            toast.info('Đã khôi phục nội dung & nền mặc định cho slide này.');
        } else {
            updateSelected({ bgImage: '', overlayOpacity: DEFAULT_OVERLAY_OPACITY });
            toast.info('Đã xóa ảnh nền tùy chỉnh về nền mặc định.');
        }
    };

    const handleSave = async () => {
        const enabledCount = slides.filter((s) => s.enabled).length;
        if (enabledCount === 0) {
            toast.error('Cần bật hiển thị ít nhất 1 slide trước khi lưu.');
            return;
        }
        setSaving(true);
        try {
            const { slides: saved } = await saveHeroSlides(slides);
            setSlides(saved);
            if (selectedSlide && !saved.some((s) => s.id === selectedSlide.id)) {
                setSelectedId(saved[0]?.id || '');
            }
            setDirty(false);
            toast.success('Đã lưu cấu hình Hero Banner lên hệ thống và đồng bộ cho toàn bộ người dùng!');
        } catch (err) {
            console.error('Lỗi lưu Hero Banner:', err);
            toast.error(toErrorMessage(err, 'Không thể lưu cấu hình Hero Banner lên máy chủ.'));
        } finally {
            setSaving(false);
        }
    };

    const handleResetAll = async () => {
        setSaving(true);
        try {
            const { slides: defaults } = await resetHeroSlides();
            setSlides(defaults);
            setSelectedId(defaults[0]?.id || '');
            setDirty(false);
            toast.success('Đã khôi phục toàn bộ 4 slide mặc định của hệ thống.');
        } catch (err) {
            console.error('Lỗi khôi phục Hero Banner:', err);
            toast.error(toErrorMessage(err, 'Không thể khôi phục cấu hình mặc định.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <PageContainer>
            <PageHeaderCard
                accent="rose"
                icon={<ImageIcon className="h-5 w-5" />}
                title="Quản lý Hero Banner Trang chủ"
                subtitle="Tùy chỉnh nội dung, ảnh nền, độ mờ lớp phủ tối và thứ tự các slide hiển thị ngoài Trang chủ."
                actions={
                    <>
                        <button
                            type="button"
                            onClick={handleAddSlide}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
                        >
                            <Plus className="h-4 w-4" /> Thêm slide
                        </button>
                        <button
                            type="button"
                            onClick={handleResetAll}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
                        >
                            <RotateCcw className="h-4 w-4" /> Khôi phục mặc định
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            disabled={saving}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C8102E] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#A60D26] disabled:opacity-60"
                        >
                            <Save className="h-4 w-4" />
                            {saving ? 'Đang lưu...' : dirty ? 'Lưu thay đổi *' : 'Lưu thay đổi'}
                        </button>
                    </>
                }
            />

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Cột trái: Danh sách slide */}
                <div className="lg:col-span-4">
                    <PageContentCard padded>
                        <div className="mb-3 flex items-center justify-between">
                            <h3 className="m-0 text-sm font-bold text-slate-800">
                                Danh sách Slide ({slides.length})
                            </h3>
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                                Đang bật: {slides.filter((s) => s.enabled).length}
                            </span>
                        </div>

                        <div className="space-y-2.5">
                            {loading ? (
                                <TableSkeleton rows={4} cols={2} compact />
                            ) : slides.map((s, idx) => {
                                const isSelected = selectedSlide?.id === s.id;
                                return (
                                    <div
                                        key={s.id}
                                        onClick={() => setSelectedId(s.id)}
                                        className={`cursor-pointer rounded-xl border p-3 transition ${
                                            isSelected
                                                ? 'border-[#C8102E] bg-rose-50/40 ring-2 ring-rose-100'
                                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                                        } ${!s.enabled ? 'opacity-60' : ''}`}
                                    >
                                        <div className="flex items-start gap-3">
                                            <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                                                {resolveBannerImageUrl(s.bgImage, s.updatedAt) ? (
                                                    <img
                                                        src={resolveBannerImageUrl(s.bgImage, s.updatedAt)}
                                                        alt=""
                                                        className="h-full w-full object-cover object-center"
                                                    />
                                                ) : (
                                                    <div
                                                        className={`h-full w-full home-hero-bg--${s.key || 'faca'}`}
                                                    />
                                                )}
                                                <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                                    #{idx + 1}
                                                </span>
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-[11px] font-bold uppercase tracking-wide text-[#C8102E]">
                                                    {s.badge || 'Chưa có tag'}
                                                </div>
                                                <div className="truncate text-sm font-semibold text-slate-800">
                                                    {s.title || 'Chưa có tiêu đề'}
                                                </div>
                                                <div className="mt-1 flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        title={s.enabled ? 'Đang hiển thị (bấm để ẩn)' : 'Đang ẩn (bấm để bật)'}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleToggleEnabled(s.id);
                                                        }}
                                                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
                                                            s.enabled
                                                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                                        }`}
                                                    >
                                                        {s.enabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                                                        {s.enabled ? 'Hiện' : 'Ẩn'}
                                                    </button>

                                                    <button
                                                        type="button"
                                                        title="Di chuyển lên"
                                                        disabled={idx === 0}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleMoveSlide(idx, -1);
                                                        }}
                                                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                                                    >
                                                        <ArrowUp className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        title="Di chuyển xuống"
                                                        disabled={idx === slides.length - 1}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleMoveSlide(idx, 1);
                                                        }}
                                                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                                                    >
                                                        <ArrowDown className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        title="Xóa slide"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleDeleteSlide(s.id);
                                                        }}
                                                        className="ml-auto rounded p-1 text-red-500 hover:bg-red-50"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </PageContentCard>
                </div>

                {/* Cột phải: Live Preview + Form chỉnh sửa */}
                <div className="space-y-5 lg:col-span-8">
                    {selectedSlide && (
                        <>
                            <SlideLivePreview
                                slide={selectedSlide}
                                totalCount={slides.filter((s) => s.enabled).length}
                                activeIndex={Math.max(
                                    0,
                                    slides.filter((s) => s.enabled).findIndex((s) => s.id === selectedSlide.id),
                                )}
                            />

                            <PageContentCard padded>
                                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                    <h3 className="m-0 text-base font-bold text-slate-800">
                                        Chỉnh sửa Slide #{selectedIndex + 1}
                                    </h3>
                                    <button
                                        type="button"
                                        onClick={handleRestoreSlideDefault}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                                    >
                                        <RotateCcw className="h-3.5 w-3.5" /> Khôi phục mặc định slide này
                                    </button>
                                </div>

                                <div className="space-y-4">
                                    <div>
                                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                                            Tag / Badge đỏ phía trên
                                        </label>
                                        <input
                                            type="text"
                                            value={selectedSlide.badge}
                                            onChange={(e) =>
                                                updateSelected({
                                                    badge: e.target.value,
                                                    isCustomizedText: true,
                                                })
                                            }
                                            placeholder="VD: QUẢN LÝ DỮ LIỆU LEFTOVER"
                                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-rose-100"
                                        />
                                    </div>

                                    <div>
                                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                                            Tiêu đề chính (H1)
                                        </label>
                                        <input
                                            type="text"
                                            value={selectedSlide.title}
                                            onChange={(e) =>
                                                updateSelected({
                                                    title: e.target.value,
                                                    isCustomizedText: true,
                                                })
                                            }
                                            placeholder="VD: Hệ thống quản lý và theo dõi dữ liệu Leftover"
                                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-rose-100"
                                        />
                                    </div>

                                    <div>
                                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                                            Mô tả ngắn
                                        </label>
                                        <textarea
                                            rows={3}
                                            value={selectedSlide.desc}
                                            onChange={(e) =>
                                                updateSelected({
                                                    desc: e.target.value,
                                                    isCustomizedText: true,
                                                })
                                            }
                                            placeholder="Đoạn văn bản mô tả ngắn hiển thị bên dưới tiêu đề..."
                                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-rose-100"
                                        />
                                    </div>

                                    {/* Ảnh nền: Upload hoặc URL */}
                                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                            <label className="text-xs font-semibold text-slate-700">
                                                Ảnh nền (JPG, PNG, WebP hoặc URL)
                                            </label>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    ref={fileInputRef}
                                                    type="file"
                                                    accept="image/jpeg,image/png,image/webp"
                                                    onChange={handleUploadFile}
                                                    className="hidden"
                                                />
                                                <button
                                                    type="button"
                                                    disabled={uploading}
                                                    onClick={() => fileInputRef.current?.click()}
                                                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
                                                >
                                                    <Upload className="h-3.5 w-3.5" />
                                                    {uploading ? 'Đang tải ảnh...' : 'Upload ảnh'}
                                                </button>
                                                {selectedSlide.bgImage && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            disabled={uploading}
                                                            onClick={handleReframeCurrentImage}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C8102E]/30 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-[#C8102E] transition hover:bg-rose-100 disabled:opacity-50"
                                                        >
                                                            <Crop className="h-3.5 w-3.5" /> Căn chỉnh khung hình
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => updateSelected({ bgImage: '' })}
                                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
                                                        >
                                                            <RotateCcw className="h-3.5 w-3.5" /> Xóa ảnh nền
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        <input
                                            type="text"
                                            value={selectedSlide.bgImage}
                                            onChange={(e) => updateSelected({ bgImage: e.target.value })}
                                            placeholder="Dán URL ảnh nền (https://...) hoặc bấm Upload ảnh ở trên"
                                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-rose-100"
                                        />

                                        {/* Thanh trượt độ mờ lớp phủ tối */}
                                        <div className="mt-4">
                                            <div className="mb-1.5 flex items-center justify-between">
                                                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                                    <Sliders className="h-3.5 w-3.5 text-slate-500" />
                                                    Độ mờ lớp phủ tối (Overlay Opacity)
                                                </label>
                                                <span className="rounded bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-700">
                                                    {selectedSlide.overlayOpacity}%
                                                </span>
                                            </div>
                                            <input
                                                type="range"
                                                min={MIN_OVERLAY_OPACITY}
                                                max={MAX_OVERLAY_OPACITY}
                                                step={1}
                                                value={selectedSlide.overlayOpacity}
                                                onChange={(e) =>
                                                    updateSelected({
                                                        overlayOpacity: Number(e.target.value),
                                                    })
                                                }
                                                className="h-2 w-full cursor-pointer accent-[#C8102E]"
                                            />
                                            <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                                                <span>{MIN_OVERLAY_OPACITY}% (Sáng hơn)</span>
                                                <span>65% (Mặc định)</span>
                                                <span>{MAX_OVERLAY_OPACITY}% (Tối hơn — chữ rõ tối đa)</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </PageContentCard>
                        </>
                    )}
                </div>
            </div>

            {cropMeta && selectedSlide && (
                <BannerImageCropModal
                    imageMeta={cropMeta}
                    aspectRatio={BANNER_ASPECT_RATIO}
                    aspectLabel="16:6"
                    title="Căn chỉnh khung hình Hero Banner"
                    exportOptions={{
                        minWidth: 1920,
                        nativeMinWidth: 1440,
                        maxWidth: 2560,
                        quality: 0.92,
                        filePrefix: 'banner',
                    }}
                    previewOverlay={{
                        mode: 'hero',
                        badge: selectedSlide.badge,
                        title: selectedSlide.title,
                        desc: selectedSlide.desc,
                        overlayOpacity: selectedSlide.overlayOpacity,
                    }}
                    onCancel={() => setCropMeta(null)}
                    onConfirm={handleConfirmCrop}
                />
            )}
        </PageContainer>
    );
}

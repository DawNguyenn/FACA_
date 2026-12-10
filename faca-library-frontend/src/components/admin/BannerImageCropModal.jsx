import { useCallback, useEffect, useRef, useState } from 'react';
import {
    AlertTriangle,
    AlignCenter,
    Check,
    Crop,
    Eye,
    EyeOff,
    Maximize2,
    Move,
    RotateCcw,
    X,
    ZoomIn,
} from 'lucide-react';
import {
    BANNER_ASPECT_RATIO,
    computeExportDimensions,
    exportCroppedImageFile,
} from '../../utils/imageCropUtils';
import {
    buildBannerOverlayStyle,
    DEFAULT_OVERLAY_OPACITY,
} from '../../services/heroBannerService';

const MIN_ZOOM = 1; // 100% — phủ kín khung (cover), không bao giờ hở viền trống
const MAX_ZOOM = 2.5; // 250%

/**
 * BannerImageCropModal — Trình chỉnh sửa & căn chỉnh khung hình ảnh trực quan (Interactive Framing & Cropper).
 *
 * Dùng chung cho:
 * - Hero Banner Trang chủ (tỷ lệ 16:6, có xem trước lớp phủ tối + chữ mẫu banner).
 * - Ảnh bìa Trang cá nhân (tỷ lệ 3:1, có xem trước lớp phủ tối + vị trí Avatar).
 */
export default function BannerImageCropModal({
    imageMeta,
    aspectRatio = BANNER_ASPECT_RATIO,
    aspectLabel = '16:6',
    title = 'Căn chỉnh khung hình ảnh nền Hero Banner',
    exportOptions = {
        minWidth: 1920,
        nativeMinWidth: 1440,
        maxWidth: 2560,
        quality: 0.92,
        filePrefix: 'banner',
    },
    previewOverlay = null,
    onCancel,
    onConfirm,
}) {
    const frameRef = useRef(null);
    const [frameSize, setFrameSize] = useState({ width: 720, height: Math.round(720 / aspectRatio) });
    const [zoom, setZoom] = useState(MIN_ZOOM);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [dragging, setDragging] = useState(false);
    const [showOverlayPreview, setShowOverlayPreview] = useState(Boolean(previewOverlay));
    const [processing, setProcessing] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const dragStartRef = useRef({ px: 0, py: 0, ox: 0, oy: 0 });

    // Reset state mỗi khi mở ảnh mới
    useEffect(() => {
        if (!imageMeta) return;
        setZoom(MIN_ZOOM);
        setOffset({ x: 0, y: 0 });
        setErrorMsg('');
        setShowOverlayPreview(Boolean(previewOverlay));
    }, [imageMeta, previewOverlay]);

    // Đo kích thước khung crop thực tế (responsive theo modal)
    useEffect(() => {
        if (!imageMeta) return undefined;
        const measure = () => {
            if (!frameRef.current) return;
            const rect = frameRef.current.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                setFrameSize({ width: rect.width, height: rect.height });
            }
        };
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [imageMeta, aspectRatio]);

    // Tính kích thước ảnh hiển thị khi "cover" vừa khít khung ở mức zoom hiện tại
    const getDisplayedSize = useCallback(
        (z) => {
            if (!imageMeta) return { w: 0, h: 0 };
            const baseScale = Math.max(
                frameSize.width / imageMeta.width,
                frameSize.height / imageMeta.height,
            );
            const scale = baseScale * z;
            return {
                w: imageMeta.width * scale,
                h: imageMeta.height * scale,
            };
        },
        [imageMeta, frameSize],
    );

    const clampOffset = useCallback(
        (ox, oy, z) => {
            const { w, h } = getDisplayedSize(z);
            const maxX = Math.max(0, (w - frameSize.width) / 2);
            const maxY = Math.max(0, (h - frameSize.height) / 2);
            return {
                x: Math.min(maxX, Math.max(-maxX, ox)),
                y: Math.min(maxY, Math.max(-maxY, oy)),
            };
        },
        [getDisplayedSize, frameSize],
    );

    const handleZoomChange = (nextZoom) => {
        const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
        setZoom(clamped);
        setOffset((prev) => clampOffset(prev.x, prev.y, clamped));
    };

    const handleWheel = (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.08 : -0.08;
        handleZoomChange(+(zoom + delta).toFixed(2));
    };

    const handlePointerDown = (e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        dragStartRef.current = {
            px: e.clientX,
            py: e.clientY,
            ox: offset.x,
            oy: offset.y,
        };
    };

    const handlePointerMove = (e) => {
        if (!dragging) return;
        const dx = e.clientX - dragStartRef.current.px;
        const dy = e.clientY - dragStartRef.current.py;
        setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy, zoom));
    };

    const handlePointerUp = () => {
        setDragging(false);
    };

    // Quick Fit Presets
    const handlePresetCover = () => {
        setZoom(MIN_ZOOM);
        setOffset((prev) => clampOffset(prev.x, prev.y, MIN_ZOOM));
    };

    const handlePresetCenter = () => {
        setOffset({ x: 0, y: 0 });
    };

    const handlePresetReset = () => {
        setZoom(MIN_ZOOM);
        setOffset({ x: 0, y: 0 });
    };

    const handleApply = async () => {
        if (!imageMeta) return;
        setProcessing(true);
        setErrorMsg('');
        try {
            const { w: dispW, h: dispH } = getDisplayedSize(zoom);
            const imgLeft = (frameSize.width - dispW) / 2 + offset.x;
            const imgTop = (frameSize.height - dispH) / 2 + offset.y;

            const sx = ((0 - imgLeft) / dispW) * imageMeta.width;
            const sy = ((0 - imgTop) / dispH) * imageMeta.height;
            const sw = (frameSize.width / dispW) * imageMeta.width;
            const sh = (frameSize.height / dispH) * imageMeta.height;

            const result = await exportCroppedImageFile(
                imageMeta.src,
                { sx, sy, sw, sh },
                { ...exportOptions, aspectRatio },
            );

            await onConfirm({
                ...result,
                originalWidth: imageMeta.width,
                originalHeight: imageMeta.height,
                lowResWarning: imageMeta.lowResWarning,
            });
        } catch (err) {
            setErrorMsg(err?.message || 'Không thể cắt và xuất ảnh.');
        } finally {
            setProcessing(false);
        }
    };

    if (!imageMeta) return null;

    const { w: dispW, h: dispH } = getDisplayedSize(zoom);
    const cropSourceWidth = (frameSize.width / Math.max(1, dispW)) * imageMeta.width;
    const estOut = computeExportDimensions(cropSourceWidth, aspectRatio, exportOptions);
    const zoomPercent = Math.round(zoom * 100);
    const hasOverlayConfig = Boolean(previewOverlay);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
            onClick={() => !processing && onCancel()}
        >
            <div
                className="w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                    <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-100 text-[#c00000]">
                            <Crop className="h-5 w-5" />
                        </span>
                        <div>
                            <h3 className="m-0 text-base font-bold text-slate-800">
                                {title} (tỷ lệ {aspectLabel})
                            </h3>
                            <p className="m-0 text-xs text-slate-500">
                                Kéo thả để căn chủ thể · Cuộn chuột hoặc kéo thanh trượt để phóng to (100%–250%)
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={processing}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Body */}
                <div className="space-y-4 p-6">
                    {imageMeta.lowResWarning && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                            <span>
                                {imageMeta.lowResWarning} (Kích thước gốc: {imageMeta.width}×{imageMeta.height}px)
                            </span>
                        </div>
                    )}

                    {errorMsg && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                            {errorMsg}
                        </div>
                    )}

                    {/* Thanh Quick Fit Presets + Overlay Preview Toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={handlePresetCover}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                                <Maximize2 className="h-3.5 w-3.5 text-slate-500" />
                                Vừa khung (Cover)
                            </button>
                            <button
                                type="button"
                                onClick={handlePresetCenter}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                                <AlignCenter className="h-3.5 w-3.5 text-slate-500" />
                                Căn giữa (Center)
                            </button>
                            <button
                                type="button"
                                onClick={handlePresetReset}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                                <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                                Đặt lại (Reset)
                            </button>
                        </div>

                        {hasOverlayConfig && (
                            <button
                                type="button"
                                onClick={() => setShowOverlayPreview((v) => !v)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                                    showOverlayPreview
                                        ? 'border-[#c00000]/40 bg-rose-50 text-[#c00000]'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                            >
                                {showOverlayPreview ? (
                                    <Eye className="h-3.5 w-3.5" />
                                ) : (
                                    <EyeOff className="h-3.5 w-3.5" />
                                )}
                                {showOverlayPreview ? 'Đang bật xem trước lớp phủ chữ' : 'Bật xem trước lớp phủ chữ'}
                            </button>
                        )}
                    </div>

                    {/* Khung Crop đúng tỷ lệ thực tế */}
                    <div
                        ref={frameRef}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                        onWheel={handleWheel}
                        style={{ aspectRatio: String(aspectRatio) }}
                        className={`relative w-full overflow-hidden rounded-xl border-2 border-[#c00000]/80 bg-slate-900 select-none ${
                            dragging ? 'cursor-grabbing' : 'cursor-grab'
                        }`}
                    >
                        <img
                            src={imageMeta.src}
                            alt="Crop preview"
                            draggable={false}
                            style={{
                                position: 'absolute',
                                left: '50%',
                                top: '50%',
                                width: `${dispW}px`,
                                height: `${dispH}px`,
                                maxWidth: 'none',
                                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                                pointerEvents: 'none',
                            }}
                        />

                        {/* Lớp phủ xem trước cho Hero Banner */}
                        {showOverlayPreview && previewOverlay?.mode === 'hero' && (
                            <>
                                <div className="home-hero-custom-blur" aria-hidden />
                                <div
                                    className="home-hero-custom-overlay"
                                    style={buildBannerOverlayStyle(
                                        previewOverlay.overlayOpacity ?? DEFAULT_OVERLAY_OPACITY,
                                    )}
                                />
                                <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-center px-8 py-5">
                                    {previewOverlay.badge && (
                                        <span className="mb-2 inline-flex w-fit rounded-full bg-[#c00000] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                                            {previewOverlay.badge}
                                        </span>
                                    )}
                                    <div className="max-w-[68%] text-xl font-extrabold leading-tight text-white drop-shadow-sm sm:text-2xl">
                                        {previewOverlay.title || 'Tiêu đề Hero Banner'}
                                    </div>
                                    {previewOverlay.desc && (
                                        <p className="mt-1.5 mb-0 line-clamp-2 max-w-[62%] text-xs leading-relaxed text-slate-200">
                                            {previewOverlay.desc}
                                        </p>
                                    )}
                                </div>
                            </>
                        )}

                        {/* Lớp phủ xem trước cho Ảnh bìa Trang cá nhân */}
                        {showOverlayPreview && previewOverlay?.mode === 'profile-cover' && (
                            <>
                                <div
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: 'rgba(15, 23, 42, 0.22)' }}
                                />
                                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center">
                                    <div className="mb-[-26px] flex h-16 w-16 items-center justify-center rounded-full border-4 border-white/90 bg-slate-900/50 text-[10px] font-bold text-white shadow">
                                        Avatar
                                    </div>
                                </div>
                            </>
                        )}

                        {/* Lưới chia 3 (Rule of Thirds) */}
                        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                            {Array.from({ length: 9 }).map((_, idx) => (
                                <div key={idx} className="border border-white/20" />
                            ))}
                        </div>

                        <div className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white">
                            <Move className="h-3 w-3" /> Kéo thả để di chuyển vùng hiển thị
                        </div>
                    </div>

                    {/* Thanh trượt Thu phóng (100% - 250%) + Thông số đầu ra */}
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                        <div className="flex min-w-[240px] flex-1 items-center gap-3">
                            <ZoomIn className="h-4 w-4 shrink-0 text-slate-500" />
                            <span className="text-[11px] font-semibold text-slate-500">100%</span>
                            <input
                                type="range"
                                min={MIN_ZOOM}
                                max={MAX_ZOOM}
                                step={0.01}
                                value={zoom}
                                onChange={(e) => handleZoomChange(Number(e.target.value))}
                                className="h-2 w-full cursor-pointer accent-[#c00000]"
                            />
                            <span className="w-12 text-right text-xs font-bold text-slate-800">
                                {zoomPercent}%
                            </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                            <span>
                                Ảnh gốc: <b className="text-slate-700">{imageMeta.width}×{imageMeta.height}px</b>
                            </span>
                            <span>·</span>
                            <span>
                                Xuất chuẩn: <b className="text-slate-700">{estOut.width}×{estOut.height}px (WebP 92%)</b>
                            </span>
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={processing}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                        Hủy
                    </button>
                    <button
                        type="button"
                        onClick={handleApply}
                        disabled={processing}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#c00000] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#990000] disabled:opacity-50"
                    >
                        <Check className="h-4 w-4" />
                        {processing ? 'Đang cắt & tải lên...' : 'Áp dụng / Cắt ảnh'}
                    </button>
                </div>
            </div>
        </div>
    );
}

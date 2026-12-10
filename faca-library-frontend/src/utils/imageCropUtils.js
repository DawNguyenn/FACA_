/**
 * imageCropUtils.js — Tiện ích đọc metadata ảnh và cắt/xuất ảnh sắc nét bằng HTML5 Canvas.
 *
 * - Khóa cứng tỷ lệ khung hình (không méo ảnh).
 * - Xuất WebP chất lượng 0.92 (fallback JPEG 0.92) với độ phân giải cao chống vỡ nét.
 * - Cảnh báo khi ảnh gốc < 1000px chiều rộng.
 */

export const BANNER_ASPECT_RATIO = 16 / 6; // ~2.667:1
export const PROFILE_COVER_ASPECT_RATIO = 3 / 1; // Khớp khung h-28 trên thẻ 340px
export const LOW_RES_WIDTH_THRESHOLD = 1000;
export const ALLOWED_CROP_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function buildLowResWarning(width) {
    if (width < LOW_RES_WIDTH_THRESHOLD) {
        return 'Ảnh gốc có độ phân giải thấp, có thể hơi mờ trên màn hình lớn.';
    }
    return '';
}

function loadHtmlImage(src, { useCors = false } = {}) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        if (useCors && !src.startsWith('data:') && !src.startsWith('blob:')) {
            img.crossOrigin = 'anonymous';
        }
        img.onload = () => resolve(img);
        img.onerror = () =>
            reject(
                new Error(
                    'Không thể nạp ảnh để căn chỉnh (ảnh không hợp lệ hoặc bị chặn CORS). Hãy tải ảnh mới từ máy tính.',
                ),
            );
        img.src = src;
    });
}

/**
 * Đọc File ảnh cục bộ để mở trong trình căn chỉnh khung hình.
 */
export async function loadImageMetaFromFile(file) {
    if (!file) throw new Error('Không tìm thấy file ảnh.');
    if (!ALLOWED_CROP_IMAGE_TYPES.includes(file.type)) {
        throw new Error('Chỉ hỗ trợ định dạng ảnh JPG, PNG, WebP hoặc GIF.');
    }
    if (file.size > 10 * 1024 * 1024) {
        throw new Error('Dung lượng ảnh tối đa 10MB.');
    }

    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Không thể đọc file ảnh.'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
    });

    const img = await loadHtmlImage(dataUrl);
    return {
        src: dataUrl,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        fileName: file.name || 'image.webp',
        lowResWarning: buildLowResWarning(img.naturalWidth || img.width),
    };
}

/**
 * Nạp ảnh từ URL hiện có (trên server hoặc URL hỗ trợ CORS) để căn chỉnh lại khung hình.
 */
export async function loadImageMetaFromUrl(url) {
    const trimmed = typeof url === 'string' ? url.trim() : '';
    if (!trimmed) throw new Error('Chưa có ảnh để căn chỉnh.');

    const img = await loadHtmlImage(trimmed, { useCors: true });
    return {
        src: trimmed,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        fileName: 'reframed-image.webp',
        lowResWarning: buildLowResWarning(img.naturalWidth || img.width),
    };
}

/**
 * Tính kích thước xuất chuẩn chống vỡ nét:
 * - Nếu vùng cắt nằm trong khoảng [1440px .. 2560px]: giữ nguyên độ phân giải tự nhiên.
 * - Nếu nhỏ hơn 1440px: xuất tối thiểu `minWidth` (mặc định 1920px cho Hero Banner).
 * - Nếu lớn hơn `maxWidth`: giới hạn ở `maxWidth` (2560px).
 */
export function computeExportDimensions(
    cropWidth,
    aspectRatio = BANNER_ASPECT_RATIO,
    { minWidth = 1920, nativeMinWidth = 1440, maxWidth = 2560 } = {},
) {
    const safeCropW = Math.max(1, Math.round(cropWidth));
    let outW;
    if (safeCropW > maxWidth) {
        outW = maxWidth;
    } else if (safeCropW >= nativeMinWidth) {
        outW = safeCropW;
    } else {
        outW = minWidth;
    }
    const outH = Math.max(1, Math.round(outW / aspectRatio));
    return { width: outW, height: outH };
}

/**
 * Cắt ảnh theo tọa độ gốc (sx, sy, sw, sh) bằng HTML5 Canvas chất lượng cao
 * và trả về File WebP/JPEG sẵn sàng upload lên Backend.
 */
export async function exportCroppedImageFile(
    imageSrc,
    { sx, sy, sw, sh },
    {
        aspectRatio = BANNER_ASPECT_RATIO,
        minWidth = 1920,
        nativeMinWidth = 1440,
        maxWidth = 2560,
        quality = 0.92,
        filePrefix = 'banner',
    } = {},
) {
    const img = await loadHtmlImage(imageSrc, { useCors: true });
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;

    // Kẹp tọa độ cắt trong phạm vi ảnh thật
    const clampedSw = Math.min(natW, Math.max(1, sw));
    const clampedSh = Math.min(natH, Math.max(1, sh));
    const clampedSx = Math.min(Math.max(0, sx), Math.max(0, natW - clampedSw));
    const clampedSy = Math.min(Math.max(0, sy), Math.max(0, natH - clampedSh));

    const { width: outW, height: outH } = computeExportDimensions(clampedSw, aspectRatio, {
        minWidth,
        nativeMinWidth,
        maxWidth,
    });

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, clampedSx, clampedSy, clampedSw, clampedSh, 0, 0, outW, outH);

    const toBlobAsync = (mime) =>
        new Promise((resolve) => {
            canvas.toBlob((blob) => resolve(blob), mime, quality);
        });

    let blob = await toBlobAsync('image/webp');
    let mimeType = 'image/webp';
    let ext = 'webp';

    if (!blob || blob.type !== 'image/webp') {
        blob = await toBlobAsync('image/jpeg');
        mimeType = 'image/jpeg';
        ext = 'jpg';
    }

    if (!blob) {
        throw new Error('Không thể xuất ảnh từ Canvas.');
    }

    const file = new File([blob], `${filePrefix}-${Date.now()}.${ext}`, {
        type: mimeType,
    });

    return {
        file,
        blob,
        width: outW,
        height: outH,
        mimeType,
    };
}

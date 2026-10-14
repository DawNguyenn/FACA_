/**
 * Cấu hình dùng chung cho 2 trang Leftover Y26-Y27
 * (/leftover-view chỉ xem, /leftover-management chỉnh sửa).
 *
 * Leftover TÁI SỬ DỤNG backend Warehouse: mỗi sheet Leftover là 1 SourceKey
 * tiền tố "leftover" đã đăng ký trong dbo.Staging_Sources -> dùng chung toàn
 * bộ API CRUD của stagingDataController (GET/PUT/POST/DELETE /warehouse/:source,
 * bulk-save, distinct, thêm/xoá cột). Không cần API riêng cho Leftover.
 */

// Tiền tố nhận diện nguồn Leftover (tách khỏi Warehouse & Lab khi đọc /warehouse/sources).
export const LEFTOVER_KEY_PREFIX = 'leftover';

// Sheet Leftover mặc định (dùng khi backend chưa đăng ký / chưa phản hồi).
// SourceKey theo cùng quy ước "lab_" của Lab: leftover_y26_y27.
export const LEFTOVER_FALLBACK_SOURCES = [
    { key: 'leftover_y26_y27', label: 'Leftover', table: 'Leftover_Y26_Y27' },
];

/** Một SourceKey có phải sheet Leftover không? */
export const isLeftoverSource = (key) =>
    String(key || '').toLowerCase().startsWith(LEFTOVER_KEY_PREFIX);

/** Nhãn cột: "Part_Number" -> "Part Number" (Leftover chưa có từ điển cột riêng). */
export const leftoverColumnLabel = (name) => String(name || '').replace(/_/g, ' ');

// SourceKey hệ thống của Leftover — khóa cố định, không cho xoá nhầm.
export const LEFTOVER_SYSTEM_KEYS = new Set(LEFTOVER_FALLBACK_SOURCES.map((s) => s.key));

/**
 * Chuẩn hoá key sheet Leftover: luôn tiền tố "leftover_", chỉ a-z/0-9/_.
 */
export const normalizeLeftoverKey = (raw) => {
    const cleaned = String(raw || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!cleaned) return '';
    return cleaned.startsWith(LEFTOVER_KEY_PREFIX) ? cleaned : `${LEFTOVER_KEY_PREFIX}_${cleaned}`;
};
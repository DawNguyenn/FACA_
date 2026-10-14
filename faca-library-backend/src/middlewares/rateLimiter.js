// ============================================================
//  rateLimiter.js — Giới hạn tần suất gọi API bằng bộ nhớ trong tiến trình
//  Dùng cho endpoint nhạy cảm (vd: /auth/forgot-password) để chống spam OTP.
//  Không phụ thuộc thư viện ngoài — đủ dùng cho hệ thống nội bộ 1 instance.
// ============================================================
const buckets = new Map();

// Dọn dẹp định kỳ các bucket đã hết hạn để tránh rò rỉ bộ nhớ
const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
        if (now >= entry.resetAt) buckets.delete(key);
    }
}, 60 * 1000);
if (typeof cleanup.unref === 'function') cleanup.unref(); // không giữ process sống

/**
 * @param {object}   opts
 * @param {number}   opts.windowMs  Cửa sổ thời gian (ms). Mặc định 15 phút.
 * @param {number}   opts.max       Số request tối đa trong cửa sổ. Mặc định 5.
 * @param {string}   opts.message   Thông báo khi bị chặn.
 * @param {(req)=>string} opts.keyFn  Hàm sinh key (mặc định IP + email trong body).
 */
module.exports = function rateLimiter(opts = {}) {
    const windowMs = opts.windowMs || 15 * 60 * 1000;
    const max = opts.max || 5;
    const message = opts.message || 'Bạn đã thao tác quá nhiều lần. Vui lòng thử lại sau.';
    const keyFn = opts.keyFn || ((req) => {
        const ip = req.ip || (req.connection && req.connection.remoteAddress) || 'unknown';
        const email = (req.body && (req.body.email || req.body.username)) || '';
        return `${ip}::${String(email).toString().trim().toLowerCase()}`;
    });

    return (req, res, next) => {
        const now = Date.now();
        const key = keyFn(req);
        let entry = buckets.get(key);

        if (!entry || now >= entry.resetAt) {
            entry = { count: 1, resetAt: now + windowMs };
            buckets.set(key, entry);
            res.setHeader('X-RateLimit-Limit', max);
            res.setHeader('X-RateLimit-Remaining', Math.max(0, max - 1));
            return next();
        }

        entry.count += 1;
        res.setHeader('X-RateLimit-Limit', max);
        res.setHeader('X-RateLimit-Remaining', Math.max(0, max - entry.count));

        if (entry.count > max) {
            const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
            res.setHeader('Retry-After', retryAfter);
            return res.status(429).json({
                success: false,
                message: `${message} (Thử lại sau ${retryAfter}s)`
            });
        }

        return next();
    };
};

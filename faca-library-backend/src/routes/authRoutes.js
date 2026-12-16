const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const authMiddleware = require('../middlewares/authMiddleware');
const rateLimiter = require('../middlewares/rateLimiter');

const ipKeyFn = (req) => req.ip || (req.connection && req.connection.remoteAddress) || 'unknown';

const loginLimiter = rateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyFn: ipKeyFn,
    message: 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau.'
});

const registerLimiter = rateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyFn: ipKeyFn,
    message: 'Bạn đã gửi yêu cầu đăng ký quá nhiều lần. Vui lòng thử lại sau.'
});

router.post('/register', registerLimiter, authController.register);
router.post('/login', loginLimiter, authController.login);
router.get('/me', authMiddleware, authController.getMe);

// Cấp short-lived scoped token (5 phút) chỉ dùng cho media (slide/PDF) hoặc SSE
router.post('/scoped-token', authMiddleware, (req, res) => {
    const purpose = String(req.body?.purpose || '').trim().toLowerCase();
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId.trim() : null;
    if (purpose !== 'media' && purpose !== 'sse') {
        return res.status(400).json({
            success: false,
            message: 'Tham số purpose chỉ chấp nhận "media" hoặc "sse".',
        });
    }
    const token = authMiddleware.signScopedToken({
        userId: req.user.userId,
        purpose,
        fileId: purpose === 'media' ? fileId : null,
    });
    return res.json({
        success: true,
        token,
        purpose,
        expiresInSeconds: authMiddleware.SCOPED_TOKEN_TTL_SECONDS,
    });
});

// Giới hạn spam tạo OTP: tối đa 5 lần / 15 phút cho mỗi (IP + email)
const forgotPasswordLimiter = rateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: 'Bạn đã yêu cầu mã xác thực quá nhiều lần.'
});

// Giới hạn spam đổi mật khẩu: tối đa 10 lần / 15 phút cho mỗi (IP + email)
const resetPasswordLimiter = rateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Bạn đã thử đổi mật khẩu quá nhiều lần.'
});

// POST /api/auth/forgot-password — Tạo mã OTP, gửi qua Gmail SMTP (KHÔNG trả OTP về client)
router.post('/forgot-password', forgotPasswordLimiter, authController.forgotPassword);

// POST /api/auth/reset-password — Đổi mật khẩu bằng mã OTP
router.post('/reset-password', resetPasswordLimiter, authController.resetPassword);

module.exports = router;
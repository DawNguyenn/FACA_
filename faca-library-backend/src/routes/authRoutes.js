const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const authMiddleware = require('../middlewares/authMiddleware');
const rateLimiter = require('../middlewares/rateLimiter');

// POST /api/auth/register
router.post('/register', authController.register);

// POST /api/auth/login
router.post('/login', authController.login);

// GET /api/auth/me  (Bảo vệ bằng JWT middleware)
router.get('/me', authMiddleware, authController.getMe);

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
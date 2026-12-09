const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_key_faca_library';
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
    console.error('[SECURITY] JWT_SECRET chưa được cấu hình trong môi trường production!');
}

const authMiddleware = (req, res, next) => {
    const header = req.headers.authorization;

    if (!header || typeof header !== 'string' || !header.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Không tìm thấy token xác thực.',
        });
    }

    const token = header.slice(7).trim();
    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'Token xác thực không hợp lệ.',
        });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
        const userId = Number(decoded?.userId);
        if (!decoded || !Number.isInteger(userId) || userId <= 0) {
            return res.status(401).json({
                success: false,
                message: 'Payload token không hợp lệ.',
            });
        }
        req.user = {
            ...decoded,
            userId,
        };
        next();
    } catch {
        return res.status(401).json({
            success: false,
            message: 'Token không hợp lệ hoặc đã hết hạn.',
        });
    }
};

/**
 * Xac thuc JWT qua header Authorization (Bearer) hoac query ?token=...
 * Dung cho cac endpoint tra anh/file/PDF ma the <img>/<iframe>/<a> khong gui duoc header.
 */
const queryOrHeaderAuth = (req, res, next) => {
    if (req.headers.authorization) return authMiddleware(req, res, next);
    const token = String(req.query.token || '').trim();
    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'Không tìm thấy token xác thực.',
        });
    }
    try {
        const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
        const userId = Number(decoded?.userId);
        if (!decoded || !Number.isInteger(userId) || userId <= 0) {
            return res.status(401).json({
                success: false,
                message: 'Payload token không hợp lệ.',
            });
        }
        req.user = { ...decoded, userId };
        return next();
    } catch {
        return res.status(401).json({
            success: false,
            message: 'Token không hợp lệ hoặc đã hết hạn.',
        });
    }
};

authMiddleware.queryOrHeaderAuth = queryOrHeaderAuth;

module.exports = authMiddleware;

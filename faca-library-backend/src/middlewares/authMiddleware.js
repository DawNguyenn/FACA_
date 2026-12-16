const jwt = require('jsonwebtoken');
require('dotenv').config();

const JWT_SECRET = String(process.env.JWT_SECRET || '').trim();
if (!JWT_SECRET) {
    throw new Error('[SECURITY] Thiếu biến môi trường bắt buộc JWT_SECRET. Vui lòng cấu hình trong .env trước khi khởi động máy chủ.');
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
        if (decoded?.purpose) {
            return res.status(401).json({
                success: false,
                message: 'Token giới hạn phạm vi không được phép dùng cho API này.',
            });
        }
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

const ALLOWED_SCOPED_PURPOSES = new Set(['media', 'sse']);
const SCOPED_TOKEN_TTL_SECONDS = 5 * 60;

const signScopedToken = ({ userId, purpose, fileId = null }) => {
    if (!ALLOWED_SCOPED_PURPOSES.has(purpose)) {
        throw new Error('Phạm vi scoped token không hợp lệ.');
    }
    const payload = { userId: Number(userId), purpose };
    if (fileId && typeof fileId === 'string') {
        payload.fileId = fileId.trim();
    }
    return jwt.sign(payload, JWT_SECRET, {
        algorithm: 'HS256',
        expiresIn: SCOPED_TOKEN_TTL_SECONDS,
    });
};

/**
 * Xac thuc cho endpoint media/SSE:
 * - Header Authorization: chap nhan JWT chinh quy
 * - Query ?token=...: CHI chap nhan short-lived scoped token dung purpose (khong chap nhan full-access JWT)
 */
const scopedQueryOrHeaderAuth = (expectedPurpose, { checkFileId = false } = {}) => (req, res, next) => {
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
        if (decoded.purpose !== expectedPurpose) {
            return res.status(401).json({
                success: false,
                message: 'Token không hợp lệ cho phạm vi truy cập này.',
            });
        }
        if (checkFileId && decoded.fileId) {
            const reqFileId = String(req.query.fileId || '').trim();
            if (!reqFileId || reqFileId !== decoded.fileId) {
                return res.status(403).json({
                    success: false,
                    message: 'Token không khớp với tệp được yêu cầu.',
                });
            }
        }
        req.user = { userId, purpose: decoded.purpose };
        return next();
    } catch {
        return res.status(401).json({
            success: false,
            message: 'Token không hợp lệ hoặc đã hết hạn.',
        });
    }
};

authMiddleware.signScopedToken = signScopedToken;
authMiddleware.scopedQueryOrHeaderAuth = scopedQueryOrHeaderAuth;
authMiddleware.SCOPED_TOKEN_TTL_SECONDS = SCOPED_TOKEN_TTL_SECONDS;
authMiddleware.queryOrHeaderAuth = scopedQueryOrHeaderAuth('media');

module.exports = authMiddleware;

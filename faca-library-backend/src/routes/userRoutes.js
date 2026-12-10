// ================================================================
//  userRoutes.js — /api/users
// ================================================================
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const router = express.Router();
const {
    getUsers,
    getUserById,
    createUser,
    updateUser,
    deleteUser,
    updateMyProfile,
    uploadMyCoverImage,
} = require('../controllers/userController');
const authMiddleware = require('../middlewares/authMiddleware');
const { requireAdmin } = require('../middlewares/roleMiddleware');

const COVER_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'covers');
if (!fs.existsSync(COVER_UPLOAD_DIR)) {
    fs.mkdirSync(COVER_UPLOAD_DIR, { recursive: true });
}

const ALLOWED_COVER_MIMES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
]);

const coverStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        if (!fs.existsSync(COVER_UPLOAD_DIR)) {
            fs.mkdirSync(COVER_UPLOAD_DIR, { recursive: true });
        }
        cb(null, COVER_UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || '.webp';
        const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.webp';
        const userId = req.user?.userId || req.user?.id || 'u';
        const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
        cb(null, `cover-${userId}-${unique}${safeExt}`);
    },
});

const coverUpload = multer({
    storage: coverStorage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (!ALLOWED_COVER_MIMES.has(file.mimetype)) {
            const err = new Error('Chỉ hỗ trợ định dạng ảnh JPG, PNG, WebP hoặc GIF.');
            err.statusCode = 400;
            return cb(err);
        }
        return cb(null, true);
    },
});

// GET /api/users  (hỗ trợ query: ?search=&role=&status= — yêu cầu đăng nhập JWT)
router.get('/', authMiddleware, getUsers);

// PUT /api/users/me — cập nhật thông tin cá nhân (JWT — giữ nguyên quyền tự sửa hồ sơ chính chủ)
// PHẢI đăng ký TRƯỚC '/:id' để không bị nuốt bởi route tham số
router.put('/me', authMiddleware, updateMyProfile);

// POST /api/users/me/cover-upload — upload ảnh bìa trang cá nhân đã căn chỉnh
router.post(
    '/me/cover-upload',
    authMiddleware,
    (req, res, next) => {
        coverUpload.single('image')(req, res, (err) => {
            if (err) {
                const msg =
                    err.code === 'LIMIT_FILE_SIZE'
                        ? 'Dung lượng ảnh tối đa 10MB.'
                        : err.message || 'Lỗi tải ảnh bìa lên máy chủ.';
                return res.status(err.statusCode || 400).json({ success: false, message: msg });
            }
            return next();
        });
    },
    uploadMyCoverImage
);

// GET /api/users/:id (yêu cầu đăng nhập JWT)
router.get('/:id', authMiddleware, getUserById);

// POST /api/users — tạo người dùng mới (chỉ Admin)
router.post('/', authMiddleware, requireAdmin, createUser);

// PUT /api/users/:id — cập nhật thông tin / trạng thái (chỉ Admin)
router.put('/:id', authMiddleware, requireAdmin, updateUser);

// DELETE /api/users/:id — xóa người dùng (chỉ Admin)
router.delete('/:id', authMiddleware, requireAdmin, deleteUser);

module.exports = router;

const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const authMiddleware = require('../middlewares/authMiddleware');
const { requireAdmin } = require('../middlewares/roleMiddleware');
const {
  listBanners,
  updateBanners,
  resetBanners,
  uploadBannerImage,
} = require('../controllers/bannerController');

const router = express.Router();

const BANNER_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'banners');
if (!fs.existsSync(BANNER_UPLOAD_DIR)) {
  fs.mkdirSync(BANNER_UPLOAD_DIR, { recursive: true });
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(BANNER_UPLOAD_DIR)) {
      fs.mkdirSync(BANNER_UPLOAD_DIR, { recursive: true });
    }
    cb(null, BANNER_UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.webp';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.webp';
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    cb(null, `banner-${unique}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      const err = new Error('Chỉ hỗ trợ định dạng ảnh JPG, PNG, WebP hoặc GIF.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

// Public / mọi user đều gọi được để hiển thị Hero Banner trang chủ
router.get('/', listBanners);

// Chỉ Admin mới có quyền chỉnh sửa / upload / khôi phục banner
router.put('/', authMiddleware, requireAdmin, updateBanners);
router.post('/', authMiddleware, requireAdmin, updateBanners);
router.post('/reset', authMiddleware, requireAdmin, resetBanners);
router.post(
  '/upload',
  authMiddleware,
  requireAdmin,
  (req, res, next) => {
    upload.single('image')(req, res, (err) => {
      if (err) {
        const status = err.statusCode || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 400);
        const msg =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Dung lượng ảnh tối đa 10MB.'
            : err.message || 'Lỗi tải ảnh lên máy chủ.';
        return res.status(status).json({ success: false, message: msg });
      }
      return next();
    });
  },
  uploadBannerImage
);

module.exports = router;

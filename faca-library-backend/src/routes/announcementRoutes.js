const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const { requireAdmin } = require('../middlewares/roleMiddleware');
const {
  listPublicAnnouncements,
  listAdminAnnouncements,
  getAnnouncementById,
  createAnnouncement,
  updateAnnouncement,
  togglePinAnnouncement,
  deleteAnnouncement,
} = require('../controllers/announcementController');

const router = express.Router();

// Quản trị (chỉ Admin) — khai báo /admin trước /:id để tránh xung đột param
router.get('/admin', authMiddleware, requireAdmin, listAdminAnnouncements);
router.post('/', authMiddleware, requireAdmin, createAnnouncement);
router.put('/:id', authMiddleware, requireAdmin, updateAnnouncement);
router.patch('/:id/pin', authMiddleware, requireAdmin, togglePinAnnouncement);
router.delete('/:id', authMiddleware, requireAdmin, deleteAnnouncement);

// Người dùng đã đăng nhập — hiển thị bảng tin Trang chủ & đọc chi tiết
router.get('/', authMiddleware, listPublicAnnouncements);
router.get('/:id', authMiddleware, getAnnouncementById);

module.exports = router;

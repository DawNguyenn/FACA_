const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const {
  getNotifications,
  markRead,
  markAllRead,
  deleteAllRead,
  deleteOne,
  streamNotifications,
} = require('../controllers/notificationController');

// SSE stream chỉ chấp nhận Authorization header hoặc short-lived scoped SSE token qua ?token=
router.get('/stream', authMiddleware.scopedQueryOrHeaderAuth('sse'), streamNotifications);

router.use(authMiddleware);

router.get('/', getNotifications);
router.patch('/read-all', markAllRead);
router.patch('/:id/read', markRead);

// Xóa toàn bộ thông báo đã đọc của user hiện tại (đăng ký trước '/:id')
router.delete('/read', deleteAllRead);
router.delete('/', (req, res, next) => {
  if (String(req.query.status || '').toLowerCase() === 'read') {
    return deleteAllRead(req, res, next);
  }
  return res.status(400).json({
    success: false,
    message: 'Chỉ hỗ trợ xóa các thông báo đã đọc (DELETE /api/notifications/read).',
  });
});

// Xóa 1 thông báo đã đọc cụ thể
router.delete('/:id', deleteOne);

module.exports = router;

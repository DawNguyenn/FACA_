// ============================================================================
// controllers/notificationController.js
// API quan ly thong bao cho user dang dang nhap:
//   GET    /api/notifications
//   PATCH  /api/notifications/:id/read
//   PATCH  /api/notifications/read-all
//   DELETE /api/notifications/read
//   DELETE /api/notifications/:id
// ============================================================================
const { poolPromise } = require('../config/db');
const {
  listUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteReadNotifications,
  deleteSingleReadNotification,
  registerSseClient,
  unregisterSseClient,
} = require('../services/notificationService');

const getNotifications = async (req, res) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
    }

    const page = parseInt(req.query.page, 10) || 1;
    const pageSize = parseInt(req.query.pageSize ?? req.query.limit, 10) || 20;
    const unreadOnly = req.query.unreadOnly === 'true' || req.query.unreadOnly === '1';

    const pool = await poolPromise;
    const result = await listUserNotifications(pool, userId, { page, pageSize, unreadOnly });

    return res.json({
      success: true,
      data: result.items,
      unreadCount: result.unreadCount,
      readCount: result.readCount,
      pagination: {
        page: result.page,
        pageSize: result.pageSize,
        totalItems: result.totalItems,
        totalPages: result.totalPages,
      },
    });
  } catch (error) {
    console.error('Lỗi tải danh sách thông báo:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách thông báo.',
    });
  }
};

const markRead = async (req, res) => {
  try {
    const userId = req.user?.userId;
    const notificationId = parseInt(req.params.id, 10);
    if (!notificationId || Number.isNaN(notificationId)) {
      return res.status(400).json({ success: false, message: 'ID thông báo không hợp lệ.' });
    }

    const pool = await poolPromise;
    const updated = await markNotificationAsRead(pool, userId, notificationId);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo.' });
    }

    return res.json({ success: true, message: 'Đã đánh dấu đã đọc.' });
  } catch (error) {
    console.error('Lỗi đánh dấu đã đọc thông báo:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể cập nhật trạng thái thông báo.',
    });
  }
};

const markAllRead = async (req, res) => {
  try {
    const userId = req.user?.userId;
    const pool = await poolPromise;
    const updatedCount = await markAllNotificationsAsRead(pool, userId);

    return res.json({
      success: true,
      updatedCount,
      message: 'Đã đánh dấu tất cả thông báo là đã đọc.',
    });
  } catch (error) {
    console.error('Lỗi đánh dấu tất cả thông báo đã đọc:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể cập nhật trạng thái thông báo.',
    });
  }
};

const deleteAllRead = async (req, res) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
    }

    const pool = await poolPromise;
    const deletedCount = await deleteReadNotifications(pool, userId);

    return res.json({
      success: true,
      deletedCount,
      message:
        deletedCount > 0
          ? `Đã xóa ${deletedCount} thông báo đã đọc.`
          : 'Không có thông báo đã đọc nào để xóa.',
    });
  } catch (error) {
    console.error('Lỗi xóa thông báo đã đọc:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể xóa thông báo đã đọc.',
    });
  }
};

const deleteOne = async (req, res) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
    }

    const notificationId = parseInt(req.params.id, 10);
    if (!notificationId || Number.isNaN(notificationId)) {
      return res.status(400).json({ success: false, message: 'ID thông báo không hợp lệ.' });
    }

    const pool = await poolPromise;
    const result = await deleteSingleReadNotification(pool, userId, notificationId);

    if (result.status === 'NOT_FOUND') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo.' });
    }
    if (result.status === 'UNREAD_FORBIDDEN') {
      return res.status(400).json({
        success: false,
        message: 'Chỉ có thể xóa thông báo đã đọc. Vui lòng đọc thông báo trước khi xóa.',
      });
    }

    return res.json({
      success: true,
      deletedCount: result.deletedCount,
      message: 'Đã xóa thông báo.',
    });
  } catch (error) {
    console.error('Lỗi xóa thông báo:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể xóa thông báo.',
    });
  }
};

// GET /api/notifications/stream — Server-Sent Events (SSE) đẩy thông báo real-time
const streamNotifications = (req, res) => {
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ success: false, message: 'Chưa xác thực người dùng.' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  registerSseClient(userId, res);
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, userId })}\n\n`);
  if (typeof res.flush === 'function') res.flush();

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
      if (typeof res.flush === 'function') res.flush();
    } catch {
      clearInterval(heartbeat);
      unregisterSseClient(userId, res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregisterSseClient(userId, res);
  });
};

module.exports = {
  getNotifications,
  markRead,
  markAllRead,
  deleteAllRead,
  deleteOne,
  streamNotifications,
};

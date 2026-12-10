// ============================================================================
// services/notificationService.js
// Quan ly thong bao he thong FACTS (Yeu cau cap lieu NPI & Nhat mau Lab).
// Moi thao tac ghi thong bao deu duoc boc an toan (safe) de khong bao gio
// lam gian doan giao dich nghiep vu chinh neu xay ra loi phu.
// ============================================================================
const { sql } = require('../config/db');
const { ROLES } = require('../utils/roles');

const NOTIFICATION_TYPES = Object.freeze({
  MATERIAL_REQUEST_NEW: 'MATERIAL_REQUEST_NEW',
  MATERIAL_PM_APPROVED: 'MATERIAL_PM_APPROVED',
  MATERIAL_PM_REJECTED: 'MATERIAL_PM_REJECTED',
  MATERIAL_WAREHOUSE_APPROVED: 'MATERIAL_WAREHOUSE_APPROVED',
  MATERIAL_WAREHOUSE_REJECTED: 'MATERIAL_WAREHOUSE_REJECTED',
  LAB_PICKING_NEW: 'LAB_PICKING_NEW',
  LAB_PM_APPROVED: 'LAB_PM_APPROVED',
  LAB_PM_REJECTED: 'LAB_PM_REJECTED',
  LAB_WAREHOUSE_APPROVED: 'LAB_WAREHOUSE_APPROVED',
  LAB_WAREHOUSE_REJECTED: 'LAB_WAREHOUSE_REJECTED',
  PERMISSION_REQUEST_NEW: 'PERMISSION_REQUEST_NEW',
  PERMISSION_REQUEST_APPROVED: 'PERMISSION_REQUEST_APPROVED',
  PERMISSION_REQUEST_REJECTED: 'PERMISSION_REQUEST_REJECTED',
  LOW_STOCK_ALERT: 'LOW_STOCK_ALERT',
  SLA_OVERDUE_REMINDER: 'SLA_OVERDUE_REMINDER',
});

const REFERENCE_TYPES = Object.freeze({
  MATERIAL_REQUEST: 'MATERIAL_REQUEST',
  LAB_PICKING: 'LAB_PICKING',
  PERMISSION_REQUEST: 'PERMISSION_REQUEST',
  INVENTORY: 'INVENTORY',
});

// ============================================================================
// Server-Sent Events (SSE) Hub — đẩy thông báo real-time tới đúng RecipientUserId
// ============================================================================
const sseClients = new Map(); // Map<number, Set<http.ServerResponse>>

function registerSseClient(userId, res) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return;
  if (!sseClients.has(uid)) sseClients.set(uid, new Set());
  sseClients.get(uid).add(res);
}

function unregisterSseClient(userId, res) {
  const uid = Number(userId);
  const set = sseClients.get(uid);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) sseClients.delete(uid);
}

function pushSseNotification(recipientUserIds, payload) {
  const ids = Array.isArray(recipientUserIds) ? recipientUserIds : [recipientUserIds];
  const serialized = `event: notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const rawId of ids) {
    const uid = Number(rawId);
    const set = sseClients.get(uid);
    if (!set || set.size === 0) continue;
    for (const clientRes of [...set]) {
      try {
        clientRes.write(serialized);
        if (typeof clientRes.flush === 'function') clientRes.flush();
      } catch {
        unregisterSseClient(uid, clientRes);
      }
    }
  }
}

async function ensureNotificationsSchema(pool) {
  await pool.request().query(`
    IF OBJECT_ID(N'dbo.Notifications', N'U') IS NULL
    BEGIN
      CREATE TABLE dbo.Notifications (
        NotificationId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Notifications PRIMARY KEY,
        RecipientUserId INT               NOT NULL,
        SenderUserId    INT               NULL,
        Type            NVARCHAR(50)      NOT NULL,
        ReferenceType   NVARCHAR(50)      NOT NULL,
        ReferenceId     NVARCHAR(100)     NULL,
        Title           NVARCHAR(255)     NOT NULL,
        Message         NVARCHAR(500)     NOT NULL,
        IsRead          BIT               NOT NULL CONSTRAINT DF_Notifications_IsRead DEFAULT (0),
        CreatedAt       DATETIME2(0)      NOT NULL CONSTRAINT DF_Notifications_CreatedAt DEFAULT (GETDATE())
      );
      CREATE NONCLUSTERED INDEX IX_Notifications_Recipient_Created
      ON dbo.Notifications (RecipientUserId, IsRead, CreatedAt DESC)
      INCLUDE (SenderUserId, Type, ReferenceType, ReferenceId, Title, Message);
    END
  `);
}

/** Lay danh sach user_id dang hoat dong theo mang role_id (vd [ROLES.WAREHOUSE]). */
async function getUserIdsByRoles(pool, roleIds = []) {
  const cleanIds = [...new Set(roleIds.map((r) => Number(r)).filter((r) => Number.isInteger(r) && r > 0))];
  if (!cleanIds.length) return [];
  const reqDb = pool.request();
  const placeholders = cleanIds.map((id, i) => {
    reqDb.input(`r${i}`, sql.Int, id);
    return `@r${i}`;
  });
  const rs = await reqDb.query(`
    SELECT user_id
    FROM dbo.users
    WHERE is_active = 1 AND role_id IN (${placeholders.join(', ')})
  `);
  return (rs.recordset || []).map((r) => Number(r.user_id)).filter((id) => id > 0);
}

/** Ghi thong bao cho 1 hoac nhieu nguoi nhan (an toan, khong nem loi lam vo flow chinh). */
async function createNotificationsSafe(pool, recipientUserIds, {
  senderUserId = null,
  type,
  referenceType,
  referenceId = null,
  title,
  message,
}) {
  try {
    if (!pool || !type || !referenceType || !title || !message) return 0;
    const rawList = Array.isArray(recipientUserIds) ? recipientUserIds : [recipientUserIds];
    const recipients = [...new Set(rawList.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
    if (!recipients.length) return 0;

    const refStr = referenceId !== null && referenceId !== undefined ? String(referenceId).slice(0, 100) : null;
    const safeTitle = String(title).trim().slice(0, 255);
    const safeMsg = String(message).trim().slice(0, 500);
    const safeSender = senderUserId && Number.isInteger(Number(senderUserId)) ? Number(senderUserId) : null;

    const reqDb = pool.request();
    reqDb.input('SenderUserId', sql.Int, safeSender);
    reqDb.input('Type', sql.NVarChar(50), String(type).slice(0, 50));
    reqDb.input('ReferenceType', sql.NVarChar(50), String(referenceType).slice(0, 50));
    reqDb.input('ReferenceId', sql.NVarChar(100), refStr);
    reqDb.input('Title', sql.NVarChar(255), safeTitle);
    reqDb.input('Message', sql.NVarChar(500), safeMsg);

    const valuesSql = recipients.map((uid, idx) => {
      reqDb.input(`rec_${idx}`, sql.Int, uid);
      return `(@rec_${idx}, @SenderUserId, @Type, @ReferenceType, @ReferenceId, @Title, @Message, 0, GETDATE())`;
    });

    await reqDb.query(`
      INSERT INTO dbo.Notifications (
        RecipientUserId, SenderUserId, Type, ReferenceType, ReferenceId, Title, Message, IsRead, CreatedAt
      )
      VALUES ${valuesSql.join(', ')};
    `);

    // Đẩy sự kiện real-time qua SSE tới tất cả kết nối đang mở của người nhận (< 1 giây)
    pushSseNotification(recipients, {
      type: String(type).slice(0, 50),
      referenceType: String(referenceType).slice(0, 50),
      referenceId: refStr,
      title: safeTitle,
      message: safeMsg,
      createdAt: new Date().toISOString(),
    });

    return recipients.length;
  } catch (err) {
    console.error('[notificationService] Không thể ghi thông báo:', err.message);
    return 0;
  }
}

/** Lay danh sach thong bao cua user hien tai + tong so chua doc (unreadCount). */
async function listUserNotifications(pool, userId, { page = 1, pageSize = 20, unreadOnly = false } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.max(1, Math.min(50, Number(pageSize) || 20));
  const offset = (safePage - 1) * safeSize;
  const unreadWhere = unreadOnly ? ' AND n.IsRead = 0' : '';

  const [countRes, listRes] = await Promise.all([
    pool.request()
      .input('UserId', sql.Int, Number(userId))
      .query(`
        SELECT
          COUNT(1) AS TotalCount,
          SUM(CASE WHEN IsRead = 0 THEN 1 ELSE 0 END) AS UnreadCount
        FROM dbo.Notifications
        WHERE RecipientUserId = @UserId;
      `),
    pool.request()
      .input('UserId', sql.Int, Number(userId))
      .input('Offset', sql.Int, offset)
      .input('PageSize', sql.Int, safeSize)
      .query(`
        SELECT
          n.NotificationId,
          n.RecipientUserId,
          n.SenderUserId,
          u.full_name AS SenderName,
          n.Type,
          n.ReferenceType,
          n.ReferenceId,
          n.Title,
          n.Message,
          n.IsRead,
          n.CreatedAt
        FROM dbo.Notifications n
        LEFT JOIN dbo.users u ON u.user_id = n.SenderUserId
        WHERE n.RecipientUserId = @UserId${unreadWhere}
        ORDER BY n.CreatedAt DESC, n.NotificationId DESC
        OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;
      `),
  ]);

  const counts = countRes.recordset[0] || {};
  const totalItems = Number(counts.TotalCount || 0);
  const unreadCount = Number(counts.UnreadCount || 0);
  const readCount = Math.max(0, totalItems - unreadCount);
  const items = (listRes.recordset || []).map((r) => ({
    ...r,
    IsRead: Boolean(r.IsRead),
  }));

  return {
    items,
    unreadCount,
    readCount,
    totalItems,
    page: safePage,
    pageSize: safeSize,
    totalPages: Math.max(1, Math.ceil((unreadOnly ? unreadCount : totalItems) / safeSize)),
  };
}

async function markNotificationAsRead(pool, userId, notificationId) {
  const res = await pool.request()
    .input('UserId', sql.Int, Number(userId))
    .input('NotificationId', sql.Int, Number(notificationId))
    .query(`
      UPDATE dbo.Notifications
      SET IsRead = 1
      WHERE NotificationId = @NotificationId AND RecipientUserId = @UserId;
    `);
  return res.rowsAffected[0] > 0;
}

async function markAllNotificationsAsRead(pool, userId) {
  const res = await pool.request()
    .input('UserId', sql.Int, Number(userId))
    .query(`
      UPDATE dbo.Notifications
      SET IsRead = 1
      WHERE RecipientUserId = @UserId AND IsRead = 0;
    `);
  return res.rowsAffected[0] || 0;
}

/** Xoa toan bo thong bao DA DOC (IsRead = 1) cua chinh user dang dang nhap. */
async function deleteReadNotifications(pool, userId) {
  const res = await pool.request()
    .input('UserId', sql.Int, Number(userId))
    .query(`
      DELETE FROM dbo.Notifications
      WHERE RecipientUserId = @UserId AND IsRead = 1;
    `);
  return res.rowsAffected[0] || 0;
}

/** Xoa 1 thong bao cu the: kiem tra quyen so huu va chi cho xoa khi IsRead = 1. */
async function deleteSingleReadNotification(pool, userId, notificationId) {
  const checkRes = await pool.request()
    .input('UserId', sql.Int, Number(userId))
    .input('NotificationId', sql.Int, Number(notificationId))
    .query(`
      SELECT NotificationId, IsRead
      FROM dbo.Notifications
      WHERE NotificationId = @NotificationId AND RecipientUserId = @UserId;
    `);

  if (!checkRes.recordset || checkRes.recordset.length === 0) {
    return { status: 'NOT_FOUND', deletedCount: 0 };
  }

  if (!checkRes.recordset[0].IsRead) {
    return { status: 'UNREAD_FORBIDDEN', deletedCount: 0 };
  }

  const delRes = await pool.request()
    .input('UserId', sql.Int, Number(userId))
    .input('NotificationId', sql.Int, Number(notificationId))
    .query(`
      DELETE FROM dbo.Notifications
      WHERE NotificationId = @NotificationId AND RecipientUserId = @UserId AND IsRead = 1;
    `);

  return { status: 'DELETED', deletedCount: delRes.rowsAffected[0] || 0 };
}

module.exports = {
  ROLES,
  NOTIFICATION_TYPES,
  REFERENCE_TYPES,
  ensureNotificationsSchema,
  getUserIdsByRoles,
  createNotificationsSafe,
  listUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteReadNotifications,
  deleteSingleReadNotification,
  registerSseClient,
  unregisterSseClient,
  pushSseNotification,
};

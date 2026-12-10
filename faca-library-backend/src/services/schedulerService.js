// ============================================================================
// services/schedulerService.js
// Background job nhẹ chạy định kỳ (mỗi 2 giờ + 1 lần sau khi server khởi động 30s):
//   1. Cảnh báo tồn kho tối thiểu (Low-Stock Alert) -> gửi Warehouse Staff & Admin
//   2. Nhắc phiếu NPI / Lab chờ duyệt quá hạn SLA (> 24 giờ) -> gửi PM / Warehouse
// Có chống trùng lặp thông báo trong cùng ngày theo ReferenceId.
// ============================================================================
const { sql, poolPromise } = require('../config/db');
const { ROLES } = require('../utils/roles');
const {
  NOTIFICATION_TYPES,
  REFERENCE_TYPES,
  getUserIdsByRoles,
  createNotificationsSafe,
} = require('./notificationService');

const CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000; // 2 giờ
const STARTUP_DELAY_MS = 30 * 1000; // 30 giây sau khi khởi động
const DEFAULT_LOW_STOCK_THRESHOLD = Number(process.env.LOW_STOCK_THRESHOLD || 5);
const SLA_OVERDUE_HOURS = Number(process.env.SLA_OVERDUE_HOURS || 24);

let schedulerStarted = false;
let isRunningCheck = false;

async function alreadyNotifiedToday(pool, type, referenceId) {
  const rs = await pool
    .request()
    .input('Type', sql.NVarChar(50), type)
    .input('RefId', sql.NVarChar(100), String(referenceId))
    .query(`
      SELECT TOP 1 NotificationId
      FROM dbo.Notifications
      WHERE Type = @Type
        AND ReferenceId = @RefId
        AND CAST(CreatedAt AS DATE) = CAST(GETDATE() AS DATE);
    `);
  return (rs.recordset || []).length > 0;
}

async function checkLowStockAlerts(pool) {
  try {
    const todayKey = `LOWSTOCK-${new Date().toISOString().slice(0, 10)}`;
    if (await alreadyNotifiedToday(pool, NOTIFICATION_TYPES.LOW_STOCK_ALERT, todayKey)) {
      return 0;
    }

    const colCheck = await pool
      .request()
      .query("SELECT COL_LENGTH('dbo.InventoryLots', 'MinStock') AS hasMin");
    const hasMinStock = colCheck.recordset?.[0]?.hasMin != null;
    const thresholdExpr = hasMinStock
      ? `COALESCE(NULLIF(l.MinStock, 0), ${DEFAULT_LOW_STOCK_THRESHOLD})`
      : `${DEFAULT_LOW_STOCK_THRESHOLD}`;

    const rs = await pool.request().query(`
      SELECT TOP 20
        l.LotRecordId,
        l.Lot_ID,
        l.StockQty,
        COALESCE(
          NULLIF(LTRIM(RTRIM(m.MaterialName)), ''),
          NULLIF(LTRIM(RTRIM(l.PartNo)), ''),
          NULLIF(LTRIM(RTRIM(m.Description)), ''),
          NULLIF(LTRIM(RTRIM(l.Lot_ID)), ''),
          CONCAT('Lot #', l.LotRecordId)
        ) AS MaterialLabel
      FROM dbo.InventoryLots l
      LEFT JOIN dbo.Materials m ON l.MaterialID = m.MaterialID
      WHERE l.StockQty IS NOT NULL
        AND l.StockQty > 0
        AND l.StockQty <= ${thresholdExpr}
      ORDER BY l.StockQty ASC, l.LotRecordId ASC;
    `);

    const lowLots = rs.recordset || [];
    if (lowLots.length === 0) return 0;

    const previewNames = lowLots
      .slice(0, 3)
      .map((item) => `${item.MaterialLabel} (còn ${item.StockQty})`)
      .join(', ');
    const extraSuffix = lowLots.length > 3 ? ` và ${lowLots.length - 3} lô khác` : '';

    const recipients = await getUserIdsByRoles(pool, [ROLES.WAREHOUSE, ROLES.ADMIN]);
    return await createNotificationsSafe(pool, recipients, {
      senderUserId: null,
      type: NOTIFICATION_TYPES.LOW_STOCK_ALERT,
      referenceType: REFERENCE_TYPES.INVENTORY,
      referenceId: todayKey,
      title: `Cảnh báo tồn kho tối thiểu (${lowLots.length} lô)`,
      message: `Các lô hàng chạm ngưỡng tồn tối thiểu (<= ${DEFAULT_LOW_STOCK_THRESHOLD}): ${previewNames}${extraSuffix}.`,
    });
  } catch (err) {
    console.warn('[Scheduler] Low-stock check skipped:', err.message);
    return 0;
  }
}

async function checkOverdueSlaReminders(pool) {
  let sentCount = 0;

  // 1. Phiếu NPI chờ PM duyệt > 24h
  try {
    const pmOverdue = await pool
      .request()
      .input('Hours', sql.Int, SLA_OVERDUE_HOURS)
      .query(`
        SELECT RequestID, DocNo, AssignedPmUserID, RequesterName, DATEDIFF(HOUR, CreatedAt, GETDATE()) AS HoursWaiting
        FROM dbo.NPI_MaterialRequests
        WHERE Status = 'PENDING_PM'
          AND DATEDIFF(HOUR, CreatedAt, GETDATE()) >= @Hours;
      `);

    const adminIds = await getUserIdsByRoles(pool, [ROLES.ADMIN]);
    for (const row of pmOverdue.recordset || []) {
      const refKey = `NPI-PM-SLA-${row.RequestID}`;
      if (await alreadyNotifiedToday(pool, NOTIFICATION_TYPES.SLA_OVERDUE_REMINDER, refKey)) {
        continue;
      }
      const recipients = row.AssignedPmUserID
        ? [Number(row.AssignedPmUserID), ...adminIds]
        : await getUserIdsByRoles(pool, [ROLES.PM, ROLES.ADMIN]);

      sentCount += await createNotificationsSafe(pool, recipients, {
        senderUserId: null,
        type: NOTIFICATION_TYPES.SLA_OVERDUE_REMINDER,
        referenceType: REFERENCE_TYPES.MATERIAL_REQUEST,
        referenceId: refKey,
        title: `Nhắc duyệt phiếu NPI quá hạn #${row.DocNo}`,
        message: `Phiếu cấp liệu #${row.DocNo} (${row.RequesterName || 'Kỹ sư'}) đã chờ PM phê duyệt hơn ${row.HoursWaiting} giờ.`,
      });
    }
  } catch (err) {
    console.warn('[Scheduler] NPI PM SLA check skipped:', err.message);
  }

  // 2. Phiếu NPI chờ Kho xuất > 24h
  try {
    const whOverdue = await pool
      .request()
      .input('Hours', sql.Int, SLA_OVERDUE_HOURS)
      .query(`
        SELECT RequestID, DocNo, RequesterName, DATEDIFF(HOUR, COALESCE(PmConfirmedAt, CreatedAt), GETDATE()) AS HoursWaiting
        FROM dbo.NPI_MaterialRequests
        WHERE Status = 'PENDING_WAREHOUSE'
          AND DATEDIFF(HOUR, COALESCE(PmConfirmedAt, CreatedAt), GETDATE()) >= @Hours;
      `);

    const whRecipients = await getUserIdsByRoles(pool, [ROLES.WAREHOUSE, ROLES.ADMIN]);
    for (const row of whOverdue.recordset || []) {
      const refKey = `NPI-WH-SLA-${row.RequestID}`;
      if (await alreadyNotifiedToday(pool, NOTIFICATION_TYPES.SLA_OVERDUE_REMINDER, refKey)) {
        continue;
      }
      sentCount += await createNotificationsSafe(pool, whRecipients, {
        senderUserId: null,
        type: NOTIFICATION_TYPES.SLA_OVERDUE_REMINDER,
        referenceType: REFERENCE_TYPES.MATERIAL_REQUEST,
        referenceId: refKey,
        title: `Nhắc Kho xuất phiếu NPI quá hạn #${row.DocNo}`,
        message: `Phiếu cấp liệu #${row.DocNo} đã được PM duyệt nhưng chờ Kho xuất hơn ${row.HoursWaiting} giờ.`,
      });
    }
  } catch (err) {
    console.warn('[Scheduler] NPI WH SLA check skipped:', err.message);
  }

  // 3. Yêu cầu nhặt mẫu Lab chờ duyệt > 24h
  try {
    const labOverdue = await pool
      .request()
      .input('Hours', sql.Int, SLA_OVERDUE_HOURS)
      .query(`
        SELECT PickingRequestID, RefNo, DATEDIFF(HOUR, CreatedAt, GETDATE()) AS HoursWaiting
        FROM dbo.PickingRequests
        WHERE UPPER(ISNULL(Status, '')) = 'PENDING'
          AND DATEDIFF(HOUR, CreatedAt, GETDATE()) >= @Hours;
      `);

    const whRecipients = await getUserIdsByRoles(pool, [ROLES.WAREHOUSE, ROLES.ADMIN]);
    for (const row of labOverdue.recordset || []) {
      const refKey = `LAB-SLA-${row.PickingRequestID}`;
      if (await alreadyNotifiedToday(pool, NOTIFICATION_TYPES.SLA_OVERDUE_REMINDER, refKey)) {
        continue;
      }
      sentCount += await createNotificationsSafe(pool, whRecipients, {
        senderUserId: null,
        type: NOTIFICATION_TYPES.SLA_OVERDUE_REMINDER,
        referenceType: REFERENCE_TYPES.LAB_PICKING,
        referenceId: refKey,
        title: `Nhắc duyệt mẫu Lab quá hạn #${row.RefNo}`,
        message: `Yêu cầu nhặt mẫu Lab #${row.RefNo} đã chờ Kho xác nhận hơn ${row.HoursWaiting} giờ.`,
      });
    }
  } catch (err) {
    console.warn('[Scheduler] Lab SLA check skipped:', err.message);
  }

  return sentCount;
}

async function runAlertChecksOnce() {
  if (isRunningCheck) return { skipped: true };
  isRunningCheck = true;
  try {
    const pool = await poolPromise;
    const [lowStockSent, slaSent] = await Promise.all([
      checkLowStockAlerts(pool),
      checkOverdueSlaReminders(pool),
    ]);
    return { lowStockSent, slaSent };
  } catch (err) {
    console.error('[Scheduler] Lỗi chạy tác vụ cảnh báo định kỳ:', err.message);
    return { error: err.message };
  } finally {
    isRunningCheck = false;
  }
}

function startAlertScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  setTimeout(() => {
    runAlertChecksOnce();
  }, STARTUP_DELAY_MS);

  setInterval(() => {
    runAlertChecksOnce();
  }, CHECK_INTERVAL_MS);
}

module.exports = {
  startAlertScheduler,
  runAlertChecksOnce,
};

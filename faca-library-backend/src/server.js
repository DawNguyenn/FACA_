require('node:dns').setDefaultResultOrder('ipv4first');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const path = require('path');
require('dotenv').config();

const authMiddleware = require('./middlewares/authMiddleware');
const { requireAdmin } = require('./middlewares/roleMiddleware');

const {
  poolPromise,
  ensureInventoryLotsSchema,
  ensureInventoryTransactionsSchema,
  ensureNPISchema,
  ensureNpiMaterialRequestLogsSchema,
} = require('./config/db');
const { ensureSheetMetaSchema } = require('./services/sheetMetaService');
const { ensureAuditLogsSchema } = require('./services/auditLogService');
const { ensureMbomSchema } = require('./services/mbomSchemaService');
const { ensureNotificationsSchema } = require('./services/notificationService');
const { ensureHomeBannersSchema } = require('./services/bannerService');

const issueRoutes = require('./routes/issueRoutes');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const adminRoutes = require('./routes/adminRoutes');
const pickingRequestRoutes = require('./routes/pickingRequestRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const roleRequestRoutes = require('./routes/roleRequestRoutes');
const inventoryImportRoutes = require('./routes/inventoryImportRoutes');
const inventoryListRoutes = require('./routes/inventoryListRoutes');
const inventoryDataRoutes = require('./routes/warehouseDataRoutes');
const reportRoutes = require('./routes/reportRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const slideRoutes = require('./routes/slideRoutes');
const npiRequestRoutes = require('./routes/npiRequestRoutes');
const mbomRoutes = require('./routes/mbomRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const bannerRoutes = require('./routes/bannerRoutes');
const announcementRoutes = require('./routes/announcementRoutes');
const exportRoutes = require('./routes/exportRoutes');
const assistantRoutes = require('./routes/assistantRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

app.disable('x-powered-by');
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);

const allowedOrigins = String(
  process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:4173'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      const err = new Error('Origin không được phép bởi chính sách CORS.');
      err.statusCode = 403;
      return callback(err);
    },
    credentials: true,
  })
);
app.use(
  compression({
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      if (req.path.includes('/assistant/chat') || req.originalUrl.includes('/assistant/chat')) {
        return false;
      }
      const contentType = String(res.getHeader('Content-Type') || '');
      if (contentType.includes('text/event-stream')) return false;
      return compression.filter(req, res);
    },
  })
);
app.use(express.json({ limit: '64mb', strict: false }));
app.use(express.urlencoded({ extended: true, limit: '64mb' }));

// Return clean 400 JSON on malformed request body instead of leaking stack trace
app.use((err, _req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Dữ liệu JSON gửi lên không hợp lệ.',
    });
  }
  return next(err);
});
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(
  '/cache/slides',
  express.static(path.join(__dirname, '..', 'cache', 'slides'), {
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    },
  })
);

app.use('/api/issues', issueRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/role-requests', roleRequestRoutes);
app.use('/api/warehouse', pickingRequestRoutes);
app.use('/api/warehouse', inventoryDataRoutes);
app.use('/api/npi-requests', npiRequestRoutes);
app.use('/api/mbom', mbomRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/banners', bannerRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/assistant', assistantRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/slides', slideRoutes);
app.use('/api/inventory/workbook', require('./routes/lotWorkbookRoutes'));
app.use('/api/inventory', inventoryImportRoutes);
app.use('/api/inventory', inventoryListRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/operations', require('./routes/operationsRoutes'));

app.get('/', (req, res) => {
  res.json({
    message: 'FACA Library API Service đang hoạt động!',
    timestamp: new Date(),
  });
});

if (process.env.NODE_ENV !== 'production') {
  app.get('/api/test-db', authMiddleware, requireAdmin, async (req, res) => {
    try {
      const pool = await poolPromise;
      const result = await pool.request().query('SELECT GETDATE() AS CurrentTime');

      res.json({
        success: true,
        data: result.recordset[0],
      });
    } catch (error) {
      console.error('[DB] Query error:', error.message);
      res.status(500).json({
        success: false,
        message: 'Không thể kết nối hoặc truy vấn CSDL.',
      });
    }
  });
}

// Global error handler: normalize JSON response and prevent SQL stack trace leaks
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Dữ liệu JSON gửi lên không hợp lệ.',
    });
  }

  const statusCode = Number(err?.statusCode || err?.status) || 500;
  console.error('[Global Error]', {
    statusCode,
    message: err?.message,
    code: err?.code,
  });

  return res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
    success: false,
    message:
      statusCode >= 500
        ? 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.'
        : err?.message || 'Yêu cầu không hợp lệ.',
  });
});

async function initDatabaseSchemas() {
  try {
    const pool = await poolPromise;

    const col = await pool
      .request()
      .query("SELECT COL_LENGTH('dbo.role_requests', 'hidden_by_user') AS c");
    if (col.recordset[0].c == null) {
      await pool.request().query(`
        ALTER TABLE dbo.role_requests
        ADD hidden_by_user BIT NOT NULL CONSTRAINT DF_role_requests_hidden DEFAULT (0)
      `);
    }

    await ensureSheetMetaSchema(pool);
    await ensureAuditLogsSchema(pool);
    await ensureMbomSchema(pool);
    await ensureNotificationsSchema(pool);
    await ensureHomeBannersSchema(pool);
    await ensureInventoryLotsSchema();
    await ensureInventoryTransactionsSchema();
    await ensureNPISchema();
    await ensureNpiMaterialRequestLogsSchema();
  } catch (error) {
    console.error('[Schema Init] Warning:', error.message);
  }
}

initDatabaseSchemas();

if (process.env.DISABLE_SLIDE_CRON !== '1') {
  try {
    const { startSlideCron } = require('./services/cronScanner');
    startSlideCron();
  } catch (error) {
    console.error('[Slide Cron] Startup error:', error.message);
  }
}

if (process.env.DISABLE_ALERT_SCHEDULER !== '1') {
  try {
    const { startAlertScheduler } = require('./services/schedulerService');
    startAlertScheduler();
  } catch (error) {
    console.error('[Alert Scheduler] Startup error:', error.message);
  }
}

if (process.env.SMTP_VERIFY_ON_STARTUP !== '0') {
  try {
    const { verifyConnection } = require('./utils/mailer');
    verifyConnection();
  } catch (error) {
    console.error('[SMTP] Startup error:', error.message);
  }
}

app.listen(PORT, () => {
  console.log(`Server FACA Library Backend running at http://localhost:${PORT}`);
});
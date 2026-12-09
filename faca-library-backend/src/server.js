const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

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

const app = express();
const PORT = process.env.PORT || 5000;

// ==========================================
// 1. MIDDLEWARES
// ==========================================
app.use(cors());
app.use(express.json({ limit: '64mb' }));
app.use(express.urlencoded({ extended: true, limit: '64mb' }));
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

// ==========================================
// 2. API ROUTES
// ==========================================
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
app.use('/api/reports', reportRoutes);
app.use('/api/slides', slideRoutes);
app.use('/api/inventory', inventoryImportRoutes);
app.use('/api/inventory', inventoryListRoutes);
app.use('/api/dashboard', dashboardRoutes);

app.get('/', (req, res) => {
  res.json({
    message: 'FACA Library API Service đang hoạt động!',
    timestamp: new Date(),
  });
});

app.get('/api/test-db', async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .query('SELECT GETDATE() AS CurrentTime, @@VERSION AS SQLVersion');

    res.json({
      success: true,
      data: result.recordset[0],
    });
  } catch (error) {
    console.error('[DB] Query error:', error.message);
    res.status(500).json({
      success: false,
      message: 'Không thể kết nối hoặc truy vấn CSDL.',
      error: error.message,
    });
  }
});

// ==========================================
// 3. KHỞI TẠO SCHEMA & BACKGROUND JOBS
// ==========================================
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

if (process.env.SMTP_VERIFY_ON_STARTUP !== '0') {
  try {
    const { verifyConnection } = require('./utils/mailer');
    verifyConnection();
  } catch (error) {
    console.error('[SMTP] Startup error:', error.message);
  }
}

// ==========================================
// 4. START SERVER
// ==========================================
app.listen(PORT, () => {
  console.log(`Server FACA Library Backend running at http://localhost:${PORT}`);
});
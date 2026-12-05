const sql = require('mssql');
require('dotenv').config();

const dbConfig = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER,
  database: process.env.DB_DATABASE,
  port: parseInt(process.env.DB_PORT, 10) || 1433,
  options: {
    encrypt: false,
    trustServerCertificate: true,
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
  requestTimeout: parseInt(process.env.DB_REQUEST_TIMEOUT || '0', 10),
  connectionTimeout: parseInt(process.env.DB_CONNECTION_TIMEOUT || '30000', 10),
};

const poolPromise = new sql.ConnectionPool(dbConfig)
  .connect()
  .then((pool) => {
    console.log(`✅ DB connected: ${process.env.DB_DATABASE}`);
    return pool;
  })
  .catch((err) => {
    console.error('❌ DB connection failed:', err.message);
    process.exit(1);
  });

const noopTrue = async () => true;

module.exports = {
  sql,
  poolPromise,
  ensureInventoryLotsSchema: noopTrue,
  ensureInventoryTransactionsSchema: noopTrue,
  ensureNPISchema: noopTrue,
  ensureNpiMaterialRequestLogsSchema: noopTrue,
  ensureReferenceTablesSchema: noopTrue,
};
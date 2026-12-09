const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { requireAdmin, requireWarehouseLab } = require('../middlewares/roleMiddleware');

// --- Warehouse Controllers ---
const {
  getMaterials,
  getInventoryLotsPaginated,
  getProjectsPaginated,
  getVendorsPaginated,
  getBuildsPaginated,
} = require('../controllers/warehouseDataController');

const {
  getInventoryTransactions,
} = require('../controllers/pickingRequestController');

const inboundController = require('../controllers/inboundController');
const outboundController = require('../controllers/outboundController');
const stocktakeController = require('../controllers/stocktakeController');
const faCheckoutController = require('../controllers/faCheckoutController');
const postFaController = require('../controllers/postFaController');

// --- Lab Controllers ---
const {
  getLabModelConfigOptions,
} = require('../controllers/warehouseDataController');

const {
  createPickingRequest,
  getPickingRequests,
  getPickingRequestById,
  updatePickingRequest,
  deliverPickingRequest,
  createLabAnalysis,
} = require('../controllers/pickingRequestController');

// --- Staging & Sync Controllers ---
const {
  listStagingSbn27,
  listStagingClo27,
  listStagingSca27,
  listStagingPdx27,
  listStagingPsm27,
  listStagingAtw,
  listStagingReno27,
  listStagingChs,
  listStagingNvlTray,
  listStagingNvlCap,
  listStagingNvlSmt,
  listStagingNvlHtcc,
  listStagingSparePart,
  listStagingTongTon,
  listStagingGeneric,
  listSourcesHandler,
  createSourceHandler,
  deleteSourceHandler,
  updateStagingRowHandler,
  insertStagingRowHandler,
  addStagingColumnHandler,
  deleteStagingRowHandler,
  deleteStagingColumnHandler,
  bulkSaveHandler,
  getSheetMetaHandler,
  updateSheetMetaHandler,
  listAuditLogsHandler,
  listAuditTablesHandler,
  restoreAuditLogHandler,
  deleteAuditLogHandler,
  distinctColumnValuesHandler,
  syncLabToIssuesHandler,
  syncWarehouseToInventoryHandler,
} = require('../controllers/stagingDataController');

const warehouseEditor = requireWarehouseLab;

// ================================================================
// 1A. NGHIỆP VỤ LAB (MẪU LAB / PICKING LAB / LAB-VIEW / PHÂN TÍCH)
// ================================================================
router.get('/lab-options', authMiddleware, getLabModelConfigOptions);

router.post('/picking-request', authMiddleware, createPickingRequest);
router.get('/picking-requests', authMiddleware, getPickingRequests);
router.get('/picking-request/:id', authMiddleware, getPickingRequestById);
router.put('/picking-request/:id', authMiddleware, warehouseEditor, updatePickingRequest);
router.post('/picking-request/:id/deliver', authMiddleware, warehouseEditor, deliverPickingRequest);
router.post('/picking-request/:id/analysis', authMiddleware, warehouseEditor, createLabAnalysis);

// ================================================================
// 1B. NGHIỆP VỤ WAREHOUSE (KHO LÔ / TỒN KHO / NHẬP-XUẤT-KIỂM KÊ / LỊCH SỬ)
// ================================================================
router.get('/materials', authMiddleware, getMaterials);
router.get('/inventory-lots', authMiddleware, getInventoryLotsPaginated);
router.get('/projects', authMiddleware, getProjectsPaginated);
router.get('/vendors', authMiddleware, getVendorsPaginated);
router.get('/builds', authMiddleware, getBuildsPaginated);

router.get('/inventory-transactions', authMiddleware, getInventoryTransactions);

router.post('/inbound', authMiddleware, warehouseEditor, inboundController.createInboundOrder);
router.post('/outbound', authMiddleware, warehouseEditor, outboundController.createOutboundOrder);
router.get('/outbound/:id', authMiddleware, outboundController.getOutboundStatus);
router.post('/stocktake', authMiddleware, warehouseEditor, stocktakeController.createStocktake);
router.post('/fa-checkout', authMiddleware, warehouseEditor, faCheckoutController.createFaCheckout);
router.post('/post-fa', authMiddleware, warehouseEditor, postFaController.createPostFaUpdate);

// ================================================================
// 2. 14 NGUỒN STAGING CỐ ĐỊNH & QUẢN LÝ SOURCES / AUDIT LOGS
// ================================================================
router.get('/sbn27', authMiddleware, listStagingSbn27);
router.get('/clo27', authMiddleware, listStagingClo27);
router.get('/sca27', authMiddleware, listStagingSca27);
router.get('/pdx27', authMiddleware, listStagingPdx27);
router.get('/psm27', authMiddleware, listStagingPsm27);
router.get('/atw', authMiddleware, listStagingAtw);
router.get('/reno27', authMiddleware, listStagingReno27);
router.get('/chs', authMiddleware, listStagingChs);
router.get('/tray', authMiddleware, listStagingNvlTray);
router.get('/cap', authMiddleware, listStagingNvlCap);
router.get('/smt', authMiddleware, listStagingNvlSmt);
router.get('/htcc', authMiddleware, listStagingNvlHtcc);
router.get('/sparepart', authMiddleware, listStagingSparePart);
router.get('/tongton', authMiddleware, listStagingTongTon);

router.get('/sources', authMiddleware, listSourcesHandler);
router.post('/sources', authMiddleware, warehouseEditor, createSourceHandler);
router.delete('/sources/:source', authMiddleware, warehouseEditor, deleteSourceHandler);
router.get('/sources/:source/meta', authMiddleware, getSheetMetaHandler);
router.put('/sources/:source/meta', authMiddleware, warehouseEditor, updateSheetMetaHandler);

router.get('/audit-logs/tables', authMiddleware, listAuditTablesHandler);
router.get('/audit-logs', authMiddleware, listAuditLogsHandler);
router.post('/audit-logs/:id/restore', authMiddleware, requireAdmin, restoreAuditLogHandler);
router.delete('/audit-logs/:id', authMiddleware, requireAdmin, deleteAuditLogHandler);

// Đồng bộ dữ liệu đã staged vào bảng đích (Lab -> dbo.issues / Warehouse -> dbo.InventoryLots)
router.post('/sync/lab/:source', authMiddleware, warehouseEditor, syncLabToIssuesHandler);
router.post('/sync/warehouse/:source', authMiddleware, warehouseEditor, syncWarehouseToInventoryHandler);

// ================================================================
// 3. CÁC ROUTE ĐỘNG THEO :source (LUÔN ĐỂ CUỐI CÙNG)
// ================================================================
router.get('/:source/distinct/:column', authMiddleware, distinctColumnValuesHandler);
router.post('/:source/bulk-save', authMiddleware, warehouseEditor, bulkSaveHandler);
router.get('/:source', authMiddleware, listStagingGeneric);
router.put('/:source/rows/:id', authMiddleware, warehouseEditor, updateStagingRowHandler);
router.post('/:source/rows', authMiddleware, warehouseEditor, insertStagingRowHandler);
router.post('/:source/columns', authMiddleware, warehouseEditor, addStagingColumnHandler);
router.delete('/:source/rows/:id', authMiddleware, warehouseEditor, deleteStagingRowHandler);
router.delete('/:source/columns/:columnName', authMiddleware, warehouseEditor, deleteStagingColumnHandler);

module.exports = router;
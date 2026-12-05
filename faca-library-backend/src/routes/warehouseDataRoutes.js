const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { requireRoles } = require('../middlewares/roleMiddleware');

const {
  getMaterials,
  getInventoryLotsPaginated,
  getProjectsPaginated,
  getVendorsPaginated,
  getBuildsPaginated,
} = require('../controllers/warehouseDataController');

const {
  createPickingRequest,
  getPickingRequests,
  getPickingRequestById,
  updatePickingRequest,
  getInventoryTransactions,
  deliverPickingRequest,
  createLabAnalysis,
} = require('../controllers/pickingRequestController');

const inboundController = require('../controllers/inboundController');
const outboundController = require('../controllers/outboundController');
const stocktakeController = require('../controllers/stocktakeController');
const faCheckoutController = require('../controllers/faCheckoutController');
const postFaController = require('../controllers/postFaController');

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
} = require('../controllers/stagingDataController');

const warehouseEditor = requireRoles([1, 4]);

// ================================================================
// 1. CÁC ROUTE CỐ ĐỊNH / NGHIỆP VỤ KHO & LAB (PHẢI ĐẶT TRƯỚC /:source)
// ================================================================

router.get('/materials', authMiddleware, getMaterials);
router.get('/inventory-lots', authMiddleware, getInventoryLotsPaginated);
router.get('/projects', authMiddleware, getProjectsPaginated);
router.get('/vendors', authMiddleware, getVendorsPaginated);
router.get('/builds', authMiddleware, getBuildsPaginated);

// Lịch sử giao dịch kho
router.get('/inventory-transactions', authMiddleware, getInventoryTransactions);

// Yêu cầu nhặt mẫu / cấp hàng Lab (Picking Requests)
router.post('/picking-request', authMiddleware, createPickingRequest);
router.get('/picking-requests', authMiddleware, getPickingRequests);
router.get('/picking-request/:id', authMiddleware, getPickingRequestById);
router.put('/picking-request/:id', authMiddleware, warehouseEditor, updatePickingRequest);
router.post('/picking-request/:id/deliver', authMiddleware, deliverPickingRequest);
router.post('/picking-request/:id/analysis', authMiddleware, createLabAnalysis);

// Nhập kho / Xuất kho / Kiểm kê / FA
router.post('/inbound', authMiddleware, inboundController.createInboundOrder);
router.post('/outbound', authMiddleware, outboundController.createOutboundOrder);
router.get('/outbound/:id', authMiddleware, outboundController.getOutboundStatus);
router.post('/stocktake', authMiddleware, stocktakeController.createStocktake);
router.post('/fa-checkout', authMiddleware, faCheckoutController.createFaCheckout);
router.post('/post-fa', authMiddleware, postFaController.createPostFaUpdate);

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
router.post('/audit-logs/:id/restore', authMiddleware, requireRoles([1]), restoreAuditLogHandler);
router.delete('/audit-logs/:id', authMiddleware, requireRoles([1]), deleteAuditLogHandler);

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
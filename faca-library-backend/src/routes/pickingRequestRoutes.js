const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { requireWarehouseLab } = require('../middlewares/roleMiddleware');
const {
  createPickingRequest,
  getPickingRequests,
  getPickingRequestById,
  updatePickingRequest,
  deliverPickingRequest,
  createLabAnalysis,
} = require('../controllers/pickingRequestController');

const warehouseEditor = requireWarehouseLab;

router.post('/picking-request', authMiddleware, createPickingRequest);
router.get('/picking-requests', authMiddleware, getPickingRequests);
router.get('/picking-request/:id', authMiddleware, getPickingRequestById);
router.put('/picking-request/:id', authMiddleware, warehouseEditor, updatePickingRequest);
router.post('/picking-request/:id/deliver', authMiddleware, warehouseEditor, deliverPickingRequest);
router.post('/picking-request/:id/analysis', authMiddleware, warehouseEditor, createLabAnalysis);

module.exports = router;
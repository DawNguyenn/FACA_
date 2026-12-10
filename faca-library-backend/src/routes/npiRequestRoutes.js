const express = require('express');
const router = express.Router();
const controller = require('../controllers/npiRequestController');
const authMiddleware = require('../middlewares/authMiddleware');
const { requirePmApproval, requireWarehouseLab } = require('../middlewares/roleMiddleware');
const { poolPromise } = require('../config/db'); // sửa đường dẫn cho khớp vị trí file db.js của bạn

router.use(authMiddleware);

// Đảm bảo pool từ poolPromise luôn sẵn sàng cho controller
router.use(async (req, res, next) => {
  try {
    const pool = await poolPromise;
    req.app.set('dbPool', pool);
    req.dbPool = pool;
    next();
  } catch (err) {
    console.error('Lỗi lấy SQL Server pool trong npiRequestRoutes:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể kết nối SQL Server pool',
    });
  }
});

router.get('/pm-users', controller.getPmUsers);
router.post('/export-excel', controller.exportExcelManual);
router.post('/', controller.createRequest);
router.get('/', controller.listRequests);
router.get('/:id/logs', controller.getRequestLogs);
router.get('/:id', controller.getRequestById);
router.patch('/:id/pm-confirm', requirePmApproval, controller.pmConfirmRequest);
router.patch('/:id/warehouse-confirm', requireWarehouseLab, controller.warehouseConfirmRequest);

module.exports = router;
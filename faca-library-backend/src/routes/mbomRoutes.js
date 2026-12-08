// routes/mbomRoutes.js — /api/mbom
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { requireRoles } = require('../middlewares/roleMiddleware');
const controller = require('../controllers/mbomController');

// Tất cả endpoint MBOM yêu cầu đăng nhập
router.use(authMiddleware);

// Đảm bảo pool SQL Server đã sẵn sàng
router.use(async (req, res, next) => {
  try {
    const pool = await (require('../config/db').poolPromise);
    req.app.set('dbPool', pool);
    req.dbPool = pool;
    next();
  } catch (err) {
    console.error('Lỗi lấy SQL Server pool trong mbomRoutes:', err);
    return res.status(500).json({ success: false, message: 'Không thể kết nối SQL Server pool' });
  }
});

// GET /api/mbom/models — danh sách Model phân biệt (dropdown Model)
router.get('/models', controller.listModels);

// GET /api/mbom/configs — danh sách cấu hình (dropdown Model-Config Name)
router.get('/configs', controller.listConfigs);

// GET /api/mbom/items?mbomId=&config=&materialType=&q= — danh sách vật tư, kèm gợi ý Lot ID
router.get('/items', controller.listItems);

// GET /api/mbom/resolve-part-no — tra cứu nhanh LgPartNo theo Config + MaterialType
router.get('/resolve-part-no', controller.resolvePartNo);

// GET /api/mbom/:mbomId/processes — danh sách công đoạn/spec của cấu hình
router.get('/:mbomId/processes', controller.listProcesses);

// POST /api/mbom/import — import file .xlsx (chỉ Admin), transaction
router.post(
  '/import',
  requireRoles([1]),
  (req, res, next) => {
    controller.upload.single('file')(req, res, (err) => {
      if (err) {
        return res.status(400).json({
          success: false,
          message: err.code === 'LIMIT_FILE_SIZE'
            ? 'Tệp vượt quá giới hạn dung lượng cho phép (tối đa 50MB).'
            : err.message || 'Lỗi tải lên tệp.',
        });
      }
      next();
    });
  },
  controller.importMbom
);

module.exports = router;
// ================================================================
//  inventoryImportRoutes.js — /api/inventory/import
//  Stream-based async Excel import endpoints
// ================================================================

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { requireRoles } = require('../middlewares/roleMiddleware');
const {
    importInventory,
    getImportStatus,
    getImportErrors,
    getInventoryLots,
    upload,
} = require('../controllers/inventoryImportController');

// Chỉ Admin (role_id=1) hoặc Warehouse (role_id=4) mới được IMPORT dữ liệu
const IMPORT_ROLES = [1, 4];

// GET /api/inventory
router.get('/', authMiddleware, getInventoryLots);

// POST /api/inventory/import
router.post(
    '/import',
    authMiddleware,
    requireRoles(IMPORT_ROLES),
    (req, res, next) => {
        upload.single('file')(req, res, (err) => {
            if (err) {
                const isSizeLimit = err.code === 'LIMIT_FILE_SIZE';
                return res.status(400).json({
                    success: false,
                    message: isSizeLimit
                        ? 'Tệp vượt quá giới hạn dung lượng cho phép (tối đa 50MB).'
                        : err.message || 'Lỗi tải lên tệp.',
                });
            }
            next();
        });
    },
    importInventory
);

// GET /api/inventory/import/:importId/status
router.get('/import/:importId/status', authMiddleware, getImportStatus);

// GET /api/inventory/import/:importId/errors
router.get('/import/:importId/errors', authMiddleware, getImportErrors);

module.exports = router;
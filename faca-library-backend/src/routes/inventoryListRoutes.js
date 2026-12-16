// ================================================================
//  inventoryListRoutes.js — /api/inventory/list
//  Phân trang dữ liệu kho từ SQL Server (thay thế đọc file Excel)
// ================================================================
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { getInventoryList } = require('../controllers/inventoryListController');

router.get('/list', authMiddleware, getInventoryList);

module.exports = router;
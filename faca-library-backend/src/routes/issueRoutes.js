const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { requireWarehouseLab } = require('../middlewares/roleMiddleware');
const {
    getIssues,
    getIssueById,
    createIssue,
    updateIssue,
    deleteIssue
} = require('../controllers/issueController');

// Tra cứu danh sách & Tìm kiếm Lỗi (Staff & Admin dùng chung)
// GET /api/issues?search=MIPI&category_id=1&config_name=AA_V2
router.get('/', getIssues);

// Xem chi tiết 1 bài lỗi theo ID
// GET /api/issues/1
router.get('/:id', getIssueById);

// Thêm mới Lỗi (Chỉ Admin & WareHouse/Lab)
// POST /api/issues
router.post('/', authMiddleware, requireWarehouseLab, createIssue);

// Cập nhật Lỗi (hỗ trợ sửa inline trên /lab-view qua PUT hoặc PATCH — chỉ Admin & WareHouse/Lab)
// PUT /api/issues/1
router.put('/:id', authMiddleware, requireWarehouseLab, updateIssue);
router.patch('/:id', authMiddleware, requireWarehouseLab, updateIssue);

// Xóa Lỗi (Chỉ Admin & WareHouse/Lab)
// DELETE /api/issues/1
router.delete('/:id', authMiddleware, requireWarehouseLab, deleteIssue);

module.exports = router;
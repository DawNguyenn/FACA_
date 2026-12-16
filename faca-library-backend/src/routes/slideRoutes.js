const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { requireAdmin } = require('../middlewares/roleMiddleware');
const { scopedQueryOrHeaderAuth } = authMiddleware;
const mediaAuth = scopedQueryOrHeaderAuth('media', { checkFileId: true });
const { searchSlides, getDefectSummary, getSlideImage, streamSlideFile, streamSlidePdf } = require('../controllers/slideController');
const { runSlideScanOnce } = require('../services/cronScanner');

// Trạng thái in-memory (mutex) cho tiến trình quét chỉ mục nền
const reindexState = {
    isRunning: false,
    startedAt: null,
    finishedAt: null,
    totalFiles: 0,
    processedFiles: 0,
    indexedFiles: 0,
    skippedFiles: 0,
    offlineFiles: 0,
    failedFiles: 0,
    totalSlides: 0,
    lastError: null,
    triggeredBy: null,
};

// GET /api/slides/search?keyword=...&page=1&pageSize=30&categoryCode=...
router.get('/search', authMiddleware, searchSlides);

// GET /api/slides/defect-summary -> bản rút gọn danh mục lỗi + thống kê theo nhóm lỗi từ DB
router.get('/defect-summary', authMiddleware, getDefectSummary);

// GET /api/slides/image?fileId=...&reportId=...&slideIndex=N&token=...
router.get('/image', mediaAuth, getSlideImage);

// GET /api/slides/file?fileId=...&token=... -> stream .pptx INLINE
router.get('/file', mediaAuth, streamSlideFile);

// GET /api/slides/pdf?fileId=...&token=... -> convert .pptx sang .pdf thu cong khi user yeu cau
router.get('/pdf', mediaAuth, streamSlidePdf);

// GET /api/slides/reindex/status -> trạng thái tiến trình quét chỉ mục nền
router.get('/reindex/status', authMiddleware, (_req, res) => {
    return res.json({
        success: true,
        data: { ...reindexState },
    });
});

// POST /api/slides/reindex -> kích hoạt quét chỉ mục nền bất đồng bộ (chỉ Admin, 202 Accepted)
router.post('/reindex', authMiddleware, requireAdmin, (req, res) => {
    if (reindexState.isRunning) {
        return res.status(409).json({
            success: false,
            message: 'Tiến trình quét chỉ mục đang chạy. Vui lòng chờ hoàn tất.',
            data: { ...reindexState },
        });
    }

    reindexState.isRunning = true;
    reindexState.startedAt = new Date().toISOString();
    reindexState.finishedAt = null;
    reindexState.totalFiles = 0;
    reindexState.processedFiles = 0;
    reindexState.indexedFiles = 0;
    reindexState.skippedFiles = 0;
    reindexState.offlineFiles = 0;
    reindexState.failedFiles = 0;
    reindexState.totalSlides = 0;
    reindexState.lastError = null;
    reindexState.triggeredBy = req.user?.userId || null;

    // Chạy nền bất đồng bộ (không await chặn HTTP response)
    setImmediate(async () => {
        try {
            const summary = await runSlideScanOnce();
            reindexState.totalFiles = Number(summary?.total || 0);
            reindexState.processedFiles = Number(summary?.total || 0);
            reindexState.indexedFiles = Number(summary?.indexed || 0);
            reindexState.skippedFiles = Number(summary?.skipped || 0);
            reindexState.offlineFiles = Number(summary?.offline || 0);
            reindexState.failedFiles = Number(summary?.failed || 0);
            reindexState.totalSlides = Number(summary?.slides || 0);
            reindexState.lastError = null;
        } catch (err) {
            console.error('[Slide Reindex Background] Lỗi quét chỉ mục:', err);
            reindexState.lastError = err?.message || 'Lỗi không xác định khi quét chỉ mục.';
        } finally {
            reindexState.isRunning = false;
            reindexState.finishedAt = new Date().toISOString();
        }
    });

    return res.status(202).json({
        success: true,
        message: 'Đã khởi chạy tiến trình quét chỉ mục nền. Hệ thống sẽ thông báo khi hoàn tất.',
        data: { ...reindexState },
    });
});

// GET /api/slides/status -> bao cao trang thai index
router.get('/status', authMiddleware, async (req, res) => {
    try {
        const { poolPromise } = require('../config/db');
        const pool = await poolPromise;
        const total = await pool.request().query(
            `SELECT COUNT(*) AS slideRows, COUNT(DISTINCT FileId) AS files,
                    MAX(LastScannedAt) AS lastScan FROM dbo.SlideIndexes WHERE SlideIndex > 0`);
        const files = await pool.request().query(
            `SELECT FileName, COUNT(*) AS slides, MAX(LastScannedAt) AS lastScan
             FROM dbo.SlideIndexes WHERE SlideIndex > 0 GROUP BY FileName ORDER BY FileName`);
        res.json({ success: true, data: { ...(total.recordset[0] || {}), files: files.recordset || [] } });
    } catch (e) {
        res.status(500).json({ success: false, message: 'Loi lay trang thai.', error: e.message });
    }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const { queryOrHeaderAuth } = authMiddleware;
const { searchSlides, getSlideImage, streamSlideFile, streamSlidePdf } = require('../controllers/slideController');
const { runSlideScanOnce } = require('../services/cronScanner');

// GET /api/slides/search?keyword=...&page=1&pageSize=30&categoryCode=...
router.get('/search', authMiddleware, searchSlides);

// GET /api/slides/image?fileId=...&reportId=...&slideIndex=N&token=...
router.get('/image', queryOrHeaderAuth, getSlideImage);

// GET /api/slides/file?fileId=...&token=... -> stream .pptx INLINE
router.get('/file', queryOrHeaderAuth, streamSlideFile);

// GET /api/slides/pdf?fileId=...&token=... -> convert .pptx sang .pdf thu cong khi user yeu cau
router.get('/pdf', queryOrHeaderAuth, streamSlidePdf);

// POST /api/slides/reindex -> kich hoat quet lai (stream yauzl, khong copy tmp)
router.post('/reindex', authMiddleware, async (req, res) => {
    try {
        const summary = await runSlideScanOnce();
        const msg = `Da quet ${summary.total} file: ${summary.indexed} index moi, ` +
            `${summary.skipped} bo qua, ${summary.offline || 0} file OneDrive chua tai ve, ` +
            `${summary.failed} loi. Tong ${summary.slides || 0} slide.`;
        res.json({ success: true, message: msg, data: summary });
    } catch (e) {
        res.status(500).json({ success: false, message: 'Loi quet.', error: e.message });
    }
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

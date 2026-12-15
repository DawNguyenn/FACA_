const router = require('express').Router();
const multer = require('multer');
const { sql, poolPromise } = require('../config/db');
const { requireWarehouseLab } = require('../middlewares/roleMiddleware');
const { template, parseWorkbook, review } = require('../services/lotWorkbook');

router.use(require('../middlewares/authMiddleware'), requireWarehouseLab);
router.get('/template', async (_req,res) => {
  res.attachment('FACTS-Inventory.xlsx').send(Buffer.from(await template()));
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5*1024*1024, files: 1 } });
router.post('/preview', upload.single('file'), async (req,res) => {
  if (!req.file || !/\.xlsx$/i.test(req.file.originalname)) return res.status(400).json({ message: 'Chọn tệp .xlsx.' });
  const rows = await parseWorkbook(req.file.buffer);
  res.json(await review(await poolPromise,sql,rows,req.user.userId));
});
router.post('/validate', async (req,res) => {
  res.json(await review(await poolPromise,sql,req.body?.rows,req.user.userId));
});
router.post('/commit', async (req,res) => {
  const result = await review(await poolPromise,sql,req.body?.rows,req.user.userId,true);
  res.status(result.errors ? 409 : 201).json(result);
});
router.use((err,_req,res,_next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ message: 'Chỉ chọn một tệp Excel tối đa 5 MB.', details: err.code });
  }
  if (err.status === 400) return res.status(400).json({ message: err.message });
  const sqlNumber = err.number ?? err.originalError?.info?.number;
  console.error('Inventory workbook error:', {
    number: sqlNumber,
    code: err.code,
    message: err.message,
  });
  res.status(500).json({
    message: 'Không xử lý được tệp. Kiểm tra tồn kho trước khi thử lại.',
    details: sqlNumber ? `SQL ${sqlNumber}: ${err.message}` : err.message,
  });
});
module.exports = router;

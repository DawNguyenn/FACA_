const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const { exportExcel } = require('../controllers/exportController');

const router = express.Router();

router.post('/excel', authMiddleware, exportExcel);

module.exports = router;

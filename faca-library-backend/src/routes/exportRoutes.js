const express = require('express');
const ExcelJS = require('exceljs');
const authMiddleware = require('../middlewares/authMiddleware');

const router = express.Router();

function sanitizeFilePart(str, fallback = 'Export') {
  const cleaned = String(str || fallback)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

// POST /api/export/excel — Xuất bảng dữ liệu theo bộ lọc hiện tại ra file .xlsx chuẩn chuyên nghiệp
router.post('/excel', authMiddleware, async (req, res, next) => {
  try {
    const {
      filenamePrefix = 'Du_Lieu',
      sheetName = 'Data',
      columns = [],
      rows = [],
    } = req.body || {};

    if (!Array.isArray(columns) || columns.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Danh sách cột xuất Excel không hợp lệ.',
      });
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Không có dữ liệu phù hợp bộ lọc để xuất Excel.',
      });
    }

    // Giới hạn an toàn tối đa 25.000 dòng / lần xuất
    const safeRows = rows.slice(0, 25000);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FACTS System';
    workbook.created = new Date();

    const safeSheet = String(sheetName || 'Data')
      .replace(/[\\/*?:[\]]/g, ' ')
      .trim()
      .slice(0, 31) || 'Data';
    const ws = workbook.addWorksheet(safeSheet, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    // Thiết lập cột & tính độ rộng auto-fit
    const colWidths = columns.map((col) => {
      const headerLen = String(col.label || col.key || '').length;
      let maxLen = headerLen;
      const sampleCount = Math.min(safeRows.length, 300);
      for (let i = 0; i < sampleCount; i += 1) {
        const raw = safeRows[i]?.[col.key];
        if (raw !== null && raw !== undefined) {
          const len = String(raw).length;
          if (len > maxLen) maxLen = len;
        }
      }
      return Math.min(48, Math.max(12, maxLen + 4));
    });

    ws.columns = columns.map((col, idx) => ({
      header: String(col.label || col.key || `Col ${idx + 1}`),
      key: String(col.key || `col_${idx}`),
      width: colWidths[idx],
    }));

    // Style dòng tiêu đề (row 1)
    const headerRow = ws.getRow(1);
    headerRow.height = 26;
    headerRow.eachCell((cell) => {
      cell.font = { name: 'Arial', size: 10.5, bold: true, color: { argb: 'FF1E293B' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    // Ghi dữ liệu các dòng
    for (let rIdx = 0; rIdx < safeRows.length; rIdx += 1) {
      const item = safeRows[rIdx] || {};
      const rowValues = {};
      for (const col of columns) {
        const val = item[col.key];
        rowValues[col.key] = val === undefined || val === null ? '' : val;
      }
      const row = ws.addRow(rowValues);
      row.height = 20;
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } };
        cell.alignment = { vertical: 'middle', wrapText: false };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    }

    const today = new Date().toISOString().slice(0, 10);
    const fileName = `FACTS_${sanitizeFilePart(filenamePrefix)}_${today}.xlsx`;
    const buffer = await workbook.xlsx.writeBuffer();

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Export-Filename', fileName);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return next(err);
  }
});

module.exports = router;

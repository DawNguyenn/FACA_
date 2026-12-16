// ============================================================================
// services/npiExcelExportService.js
// Tao file Excel (.xlsx) ban cung ky tay cho PHIEU CAP PHAT VAT TU - KHO NPI
// bang ExcelJS: Logo LG Innotek (A1:B3), tieu de chuan (A1:P5), 16 cot A6:P6,
// du lieu tu dong 7, o ky tay rong 40pt, in A4 ngang (Landscape, fitToWidth=1).
// ============================================================================
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { toSqlDateOrNull } = require('../utils/dataFormatters');

const LOGO_PATH = path.join(__dirname, '..', 'assets', 'images', 'LG_Innotek_logo.png');
const MAX_LOGO_HEIGHT_PX = 50; // Vua van trong vung A1:C3, khong che dong 5
const MAX_LOGO_WIDTH_PX = 220; // Phu hop logo ngang LG_Innotek_logo (960x177)

/** Dinh dang so cho cot Quantity: so nguyen dung '#,##0' (bo dau cham thua '9.'), so thap phan dung 'General'. */
function getQuantityNumFmt(val) {
  return Number.isInteger(val) ? '#,##0' : 'General';
}

/**
 * Doc kich thuoc pixel goc (naturalWidth, naturalHeight) tu header IHDR cua file PNG
 * de tu dong giu dung ty le (aspect ratio) ke ca khi thay anh logo sau nay.
 */
function readPngDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
  // Kiem tra PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) {
    return null;
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height) return null;
  return { width, height };
}

/** Tinh kich thuoc hien thi px giu nguyen ty le goc, vua khit khung maxWidth x maxHeight. */
function fitLogoDimensions(naturalDims, maxWidth = MAX_LOGO_WIDTH_PX, maxHeight = MAX_LOGO_HEIGHT_PX) {
  const natW = naturalDims?.width || 1;
  const natH = naturalDims?.height || 1;
  const scale = Math.min(maxWidth / natW, maxHeight / natH);
  return {
    width: Math.max(1, Math.round(natW * scale)),
    height: Math.max(1, Math.round(natH * scale)),
  };
}

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } },
};

const HEADERS = [
  'STT',
  'Request Date',
  'Model-Config Name',
  'Material Description \n(Tên NVL_Vendor_Config)',
  'LG PartNo',
  'Config',
  'Lot ID',
  'Quantity',
  'Unit',
  'R&D DRI\n Requester',
  'R&D PM Confirm',
  'R&D \nWarehouse \nStaff',
  'R&D OP \nConfirm',
  'NPI Line Confirm',
  'Ghi chú \n(Qty cả lô hàng\n/Bill-Invoice)',
  'IQC Result',
];

const COL_WIDTHS = [6, 13, 21, 32, 16, 14, 16, 11, 8, 19, 16, 16, 15, 15, 22, 12];

function formatDateDmy(raw) {
  const ymd = toSqlDateOrNull(raw);
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function buildModelConfigDisplay(line) {
  const model = String(line.ModelName ?? line.modelName ?? line.Model ?? line.model ?? '').trim();
  const cfg = String(line.ModelConfigName ?? line.modelConfigName ?? '').trim();
  if (model && cfg) {
    return cfg.toUpperCase().startsWith(model.toUpperCase()) ? cfg : `${model} - ${cfg}`;
  }
  return cfg || model || '';
}

function summarizeByUnit(lines) {
  if (!Array.isArray(lines) || lines.length < 2) return null;
  const map = new Map();
  for (const l of lines) {
    const qty = Number(l.Quantity ?? l.quantity);
    const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
    const unit = String(l.Unit ?? l.unit ?? 'EA').trim().toUpperCase() || 'EA';
    map.set(unit, (map.get(unit) || 0) + safeQty);
  }
  const entries = Array.from(map.entries()).map(([unit, total]) => {
    const rounded = Math.round(total * 10000) / 10000;
    return { unit, total: rounded };
  });
  return entries;
}

/**
 * Sinh Buffer file .xlsx chuan in ky tay tu payload form NPI.
 * @param {{ requestDate?: string, requesterName?: string, pmName?: string, remark?: string, lines: Array }} payload
 * @returns {Promise<{ buffer: Buffer, fileName: string }>}
 */
async function generateNpiIssuanceExcel(payload = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FACA Library (FACTS)';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Phieu_Cap_Phat_NPI', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 },
    },
    views: [{ showGridLines: true }],
  });

  // Thiet lap do rong 16 cot (A -> P)
  COL_WIDTHS.forEach((width, idx) => {
    sheet.getColumn(idx + 1).width = width;
  });

  // Chieu cao cac dong header phia tren (Rows 1-5)
  sheet.getRow(1).height = 20;
  sheet.getRow(2).height = 24;
  sheet.getRow(3).height = 18;
  sheet.getRow(4).height = 10;
  sheet.getRow(5).height = 30;

  // 1. Chen Logo LG Innotek (LG_Innotek_logo.webp -> PNG) vao goc tren trai (A1:C3)
  //    bang OneCellAnchor (tl + ext) giu dung ty le goc 960x177, khong bi meo.
  if (fs.existsSync(LOGO_PATH)) {
    const logoBuffer = fs.readFileSync(LOGO_PATH);
    const naturalDims = readPngDimensions(logoBuffer);
    const { width, height } = fitLogoDimensions(naturalDims);
    const imageId = workbook.addImage({
      buffer: logoBuffer,
      extension: 'png',
    });
    sheet.addImage(imageId, {
      tl: { col: 0.15, row: 0.45 },
      ext: { width, height },
      editAs: 'oneCell',
    });
  }

  // 2. Dong 2: Ten cong ty (merge D2:I2 de khong bi logo o A1:C3 che khuat)
  sheet.mergeCells('D2:I2');
  const companyCell = sheet.getCell('D2');
  companyCell.value = 'Công ty TNHH LG Innotek Việt Nam Hải Phòng';
  companyCell.font = { name: 'Arial', size: 14, bold: true };
  companyCell.alignment = { horizontal: 'center', vertical: 'middle' };

  // 3. Dong 5: Tieu de phieu (merge A5:P5)
  sheet.mergeCells('A5:P5');
  const titleCell = sheet.getCell('A5');
  titleCell.value = 'PHIẾU CẤP PHÁT VẬT TƯ - KHO NPI';
  titleCell.font = { name: 'Arial', size: 18, bold: true };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  // 4. Dong 6: Header 16 cot (A6:P6)
  const headerRow = sheet.getRow(6);
  headerRow.height = 60;
  HEADERS.forEach((text, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = text;
    cell.font = { name: 'Arial', size: 12, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE8EEF5' },
    };
    cell.border = THIN_BORDER;
  });

  // 5. Du lieu tu dong 7 tro di
  const reqDateText = formatDateDmy(payload.requestDate || new Date());
  const requesterName = String(payload.requesterName || '').trim();
  const pmName = String(payload.pmName || '').trim(); // Mac dinh '' de ky tay neu chua chon
  const remark = String(payload.remark || '').trim();
  const lines = Array.isArray(payload.lines) && payload.lines.length > 0 ? payload.lines : [{}];

  lines.forEach((line, idx) => {
    const rowNumber = 7 + idx;
    const row = sheet.getRow(rowNumber);
    row.height = 42; // Du rong de in ra ky ten bang tay

    const rawQty = line.Quantity ?? line.quantity;
    const parsedQty = rawQty !== '' && rawQty !== null && rawQty !== undefined ? Number(rawQty) : null;
    const qtyVal = parsedQty !== null && Number.isFinite(parsedQty) ? parsedQty : '';

    const values = [
      idx + 1,
      reqDateText,
      buildModelConfigDisplay(line),
      String(line.MaterialDescription ?? line.materialDescription ?? '').trim(),
      String(line.LG_PartNo ?? line.lgPartNo ?? '').trim(),
      String(line.Config ?? line.config ?? '').trim(),
      String(line.LotID ?? line.lotId ?? '').trim(),
      qtyVal,
      String(line.Unit ?? line.unit ?? 'EA').trim() || 'EA',
      requesterName,
      pmName, // R&D PM Confirm (trong de ky tay hoac dien ten PM neu da chon)
      '',     // R&D Warehouse Staff (trong de ky tay)
      '',     // R&D OP Confirm (trong de ky tay)
      '',     // NPI Line Confirm (trong de ky tay)
      remark,
      String(line.IQC_Result ?? line.iqcResult ?? '').trim(),
    ];

    values.forEach((val, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      cell.value = val;
      cell.font = { name: 'Arial', size: 11 };
      cell.border = THIN_BORDER;
      cell.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      };
      if (colIdx === 7 && typeof val === 'number') {
        cell.numFmt = getQuantityNumFmt(val);
      }
    });
  });

  // 6. Neu co >= 2 dong vat tu -> them dong Total ngay tai cot Lot ID (cot G)
  const unitSummary = summarizeByUnit(lines);
  if (unitSummary && unitSummary.length > 0) {
    const totalRowIdx = 7 + lines.length;
    const totalRow = sheet.getRow(totalRowIdx);
    totalRow.height = 28;

    // Dat chu 'Total' tai cot G (Lot ID); cac o A..F de trong (khong merge)
    totalRow.getCell(7).value = 'Total';

    if (unitSummary.length === 1) {
      const totalVal = unitSummary[0].total;
      totalRow.getCell(8).value = totalVal;
      totalRow.getCell(8).numFmt = getQuantityNumFmt(totalVal);
      totalRow.getCell(9).value = unitSummary[0].unit;
    } else {
      sheet.mergeCells(`H${totalRowIdx}:I${totalRowIdx}`);
      totalRow.getCell(8).value = unitSummary.map((u) => `${u.total} ${u.unit}`).join(', ');
    }

    for (let c = 1; c <= 16; c++) {
      const cell = totalRow.getCell(c);
      cell.font = { name: 'Arial', size: 11, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER;
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF5F8FC' },
      };
    }
  }

  const ymdStamp = (toSqlDateOrNull(payload.requestDate) || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const fileName = `Phieu_Cap_Phat_Vat_Tu_NPI_${ymdStamp}.xlsx`;
  const buffer = await workbook.xlsx.writeBuffer();

  return { buffer, fileName };
}

module.exports = {
  generateNpiIssuanceExcel,
};

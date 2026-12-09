const Excel = require('exceljs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const { sql, poolPromise } = require('../config/db');
const { toSqlDateOrNull, cleanStrOrNull } = require('../utils/dataFormatters');
const { extractSheetTitle } = require('./sheetMetaService');
const {
    detectLabSheetKind,
    detectLabColumnMap,
    syncStagingLabRowsToIssues,
    normalizeHeaderKey,
} = require('./labSyncService');
const {
    detectWarehouseGroup,
    detectWarehouseColumnMap,
    buildWarehouseRowPayload,
    syncWarehouseRows,
} = require('./warehouseSyncService');
const { runFullEtl } = require('./eltSyncService');

// Column variants for dynamic header mapping (Case-insensitive & Trim)
// Used to match Excel header names against multiple possible variants
const COLUMN_VARIANTS = {
    ProjectName: ['Model', 'Dự án', 'Project', 'ProjectName'],
    BuildCode: ['Build', 'BuildCode'],
    ReceiveDate: ['Received (Date)', 'Received Date', 'ReceiveDate', 'Change Date'],
    MaterialName: ['Material', 'MaterialName', 'Tên NVL'],
    VendorName: ['Vendor', 'VendorName', 'Nhà cung cấp'],
    Description: ['Description', 'Mô tả'],
    Config: ['Config'],
    LotCode: ['Lot ID', 'LotCode', 'Mã Lot'],
    ShipmentQty: ['Shipment Qty', 'ShipmentQty', 'Số lượng nhập'],
    StockQty: ['Qty Tồn Kho', 'Tồn Kho', 'StockQty'],
    BillNo: ['Bill', 'BillNo'],
    InvoiceNo: ['I/V', 'InvoiceNo', 'Invoice'],
    EmployeeCode: ['Mã NV', 'DRI', 'Receiver']
};

// List of header names that indicate a LOT CODE column
const LOT_CODE_HEADERS = ['lot id', 'lot code', 'lot', 'mã lot', 'ma lot'];

// Fixed column positions (fallback when dynamic mapping fails)
// Column A=1, B=2, etc. - positions are 1-indexed for ExcelJS
const FIXED_COLUMN_MAP = {
    2: 'ProjectName',      // Column B: Model/ProjectName
    3: 'BuildCode',        // Column C: Build/BuildCode
    5: 'MaterialName',     // Column E: Material
    6: 'VendorName',       // Column F: Vendor
    9: 'LotCode',          // Column I: Lot ID (CRITICAL - without this, bulk load will fail)
    10: 'ShipmentQty',     // Column J: Shipment Qty
    12: 'StockQty'         // Column L: Stock Qty (Tồn Kho)
};

// Header row to read for column mapping (usually row 1, 2, or 4 depending on Excel structure)
const HEADER_ROW = 4;
const DATA_START_ROW = 5;
const BATCH_SIZE = 1000;

/**
 * Chuẩn hóa ngày tháng từ Excel sang định dạng ISO YYYY-MM-DD.
 * Fallback về ngày hiện tại nếu ô trống (giữ nguyên hành vi cũ của parseExcelDate).
 */
function parseExcelDate(val) {
    const parsed = toSqlDateOrNull(val);
    if (parsed) return parsed;
    if (val === null || val === undefined || String(val).trim() === '') {
        return new Date().toISOString().split('T')[0];
    }
    return String(val).trim();
}

function normalizeDate(value) {
    return toSqlDateOrNull(value) ?? (value == null || String(value).trim() === '' ? null : String(value).trim());
}

function cleanValue(value, maxLength = 255) {
    return cleanStrOrNull(value, maxLength);
}

function isEmptyRow(mapped) {
    const requiredFields = ['projectName', 'materialName', 'lotCode', 'shipmentQty'];
    return requiredFields.every(field => {
        const val = mapped[field];
        return !val || val.trim() === '';
    });
}

/**
 * Reorder zip entries so that xl/workbook.xml comes BEFORE xl/worksheets/*.xml.
 *
 * The ExcelJS writer emits workbook.xml at the END of the zip, which causes
 * the stream-based WorkbookReader to fail (this.model is undefined when
 * _parseWorksheet runs on a deferred worksheet). This function rewrites the
 * zip with a safe entry order so the stream reader works reliably.
 *
 * @param {string} inputPath  - original .xlsx path
 * @returns {string}          - path to a temp file with reordered entries
 */
async function reorderZipForStreamReading(inputPath) {
    const data = fs.readFileSync(inputPath);
    const zip = await JSZip.loadAsync(data);

    // Desired priority order (entries not listed keep their relative order)
    const priority = [
        '[Content_Types].xml',
        '_rels/.rels',
        'xl/_rels/workbook.xml.rels',
        'xl/workbook.xml',
        'xl/sharedStrings.xml',
        'xl/styles.xml',
    ];

    const entries = [];
    zip.forEach((relativePath, file) => {
        entries.push({ path: relativePath, file });
    });

    // Sort: priority entries first (by index), then everything else in original order
    entries.sort((a, b) => {
        const aIdx = priority.indexOf(a.path);
        const bIdx = priority.indexOf(b.path);
        if (aIdx === -1 && bIdx === -1) return 0;
        if (aIdx === -1) return 1;
        if (bIdx === -1) return -1;
        return aIdx - bIdx;
    });

    // Build a new zip with the sorted entries
    const newZip = new JSZip();
    for (const { path: p, file } of entries) {
        if (file.dir) {
            newZip.folder(p);
        } else {
            const content = await file.async('nodebuffer');
            newZip.file(p, content);
        }
    }

    const tmpDir = path.join(os.tmpdir(), 'faca-imports');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }
    const outputPath = path.join(tmpDir, `reordered-${Date.now()}-${Math.round(Math.random() * 1e9)}.xlsx`);
    const buffer = await newZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    fs.writeFileSync(outputPath, buffer);
    return outputPath;
}

/**
 * Build a mssql.Table that mirrors dbo.Staging_InventoryImport for bulk copy.
 * A fresh Table is created per batch because mssql consumes rows during bulk.
 */
function createStagingTable() {
    const table = new sql.Table('dbo.Staging_InventoryImport');
    table.columns.add('ImportID', sql.Int, { nullable: false });
    table.columns.add('RowNumber', sql.Int, { nullable: true });
    table.columns.add('RowIndex', sql.Int, { nullable: true });
    table.columns.add('SheetName', sql.NVarChar(255), { nullable: true });
    table.columns.add('FileName', sql.NVarChar(255), { nullable: false });
    table.columns.add('ProjectName', sql.NVarChar(255), { nullable: true });
    table.columns.add('BuildCode', sql.NVarChar(255), { nullable: true });
    table.columns.add('MaterialName', sql.NVarChar(255), { nullable: true });
    table.columns.add('VendorName', sql.NVarChar(255), { nullable: true });
    table.columns.add('Description', sql.NVarChar(500), { nullable: true });
    table.columns.add('Config', sql.NVarChar(255), { nullable: true });
    table.columns.add('LotCode', sql.NVarChar(100), { nullable: true });
    table.columns.add('ReceiveDate', sql.NVarChar(50), { nullable: true });
    table.columns.add('ShipmentQty', sql.NVarChar(50), { nullable: true });
    table.columns.add('RnD', sql.NVarChar(100), { nullable: true });
    table.columns.add('StockQty', sql.NVarChar(50), { nullable: true });
    table.columns.add('OutputDate', sql.NVarChar(50), { nullable: true });
    table.columns.add('Receiver', sql.NVarChar(255), { nullable: true });
    table.columns.add('EmployeeCode', sql.NVarChar(50), { nullable: true });
    table.columns.add('BillNo', sql.NVarChar(100), { nullable: true });
    table.columns.add('InvoiceNo', sql.NVarChar(100), { nullable: true });
    table.columns.add('Remark', sql.NVarChar(sql.MAX), { nullable: true });
    table.columns.add('IsValid', sql.Bit, { nullable: false });
    table.columns.add('ErrorMessage', sql.NVarChar(1000), { nullable: true });
    return table;
}

/**
 * Flush a batch of accumulated rows into the staging table via mssql bulk copy.
 *
 * @param {object} pool       - connected mssql.ConnectionPool
 * @param {number} importId   - ImportID (FK to FileImportHistory)
 * @param {string} fileName   - uploaded file name (for diagnostics)
 * @param {Array}  rows       - array of mapped row objects
 */
async function flushBatch(pool, importId, fileName, rows) {
    if (!rows.length) return 0;
    const table = createStagingTable();

    for (const row of rows) {
        table.rows.add(
            importId,
            row.rowNumber,
            row.rowIndex,
            row.sheetName || '',
            fileName,
            row.projectName,
            row.buildCode,
            row.materialName,
            row.vendorName,
            row.description,
            row.config,
            row.lotCode,
            row.receiveDate,
            row.shipmentQty,
            row.rnd,
            row.stockQty,
            row.outputDate,
            row.receiver,
            row.employeeCode,
            row.billNo,
            row.invoiceNo,
            row.remark,
            0,
            null
        );
    }

    const request = pool.request();
    await request.bulk(table);
    return rows.length;
}

// ---------------------------------------------------------------
// Main streaming pipeline
// ---------------------------------------------------------------

/**
 * Stream-process an uploaded Excel file, bulk-load into staging,
 * then execute the validation / INSERT stored procedure.
 *
 * @param {string} filePath  - absolute path to the uploaded temp file
 * @param {number} importId  - ImportID from FileImportHistory
 * @param {number} userId    - authenticated user id (for FileImportHistory.ImportBy)
 * @returns {Promise<object>}  result from sp_ProcessInventoryImport
 */
async function processExcelStream(filePath, importId, userId) {
    const fileName = path.basename(filePath);
    const pool = await poolPromise;

    // ---------------------------------------------------------------
    // 1a. Reorder zip entries so xl/workbook.xml comes BEFORE worksheets.
    //     The ExcelJS writer emits workbook.xml at the END of the zip,
    //     which breaks the stream reader (this.model is undefined when
    //     _parseWorksheet runs on a deferred worksheet).
    // ---------------------------------------------------------------
    let reorderedPath = null;
    let fileToStream = filePath;
    try {
        reorderedPath = await reorderZipForStreamReading(filePath);
        fileToStream = reorderedPath;
    } catch (reorderErr) {
        console.warn(`[importService] Zip reordering failed, using original file: ${reorderErr.message}`);
    }

    let batch = [];
    let totalRows = 0;
    const flushPromises = [];
    let streamError = null;

    try {
        // ----------------------------------------------------------------
        // 1. Stream the workbook using exceljs WorkbookReader.read()
        //    Events are emitted synchronously, but file I/O (unzip SAX
        //    parsing) yields between rows, allowing flush promises to
        //    drain.  After the stream ends we await all pending flushes
        //    before calling the SP — keeping memory bounded at ~BATCH_SIZE.
        // ----------------------------------------------------------------
        const workbookReader = new Excel.stream.xlsx.WorkbookReader(fileToStream);

    let hasWorksheets = false;
    const sheetStats = {};
    /** Tiêu đề dòng 1 của từng sheet: { [sheetName]: title } */
    const capturedTitles = {};
    let totalLabSynced = 0;
    let totalWarehouseLotsSynced = 0;
    let totalWarehouseTxInserted = 0;

    // Helper nhận diện dòng header động (quét tối đa 8 dòng đầu, không fix cứng HEADER_ROW = 4)
    // Nhận vào 1 đối tượng worksheet row ({ number, values }) thay vì mảng values thô.
    const isLikelyHeaderRow = (row = {}) => {
        const values = row.values || [];
        const nonEmpty = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
        if (nonEmpty.length < 3) return false;
        const labHits = Object.keys(detectLabColumnMap(row)).length;
        const whMap = detectWarehouseColumnMap(row, 'PROJECT');
        const whHits = Object.keys(whMap.fieldCols).length;
        return labHits >= 3 || whHits >= 3;
    };

    const isSubHeaderRow = (values = []) => {
        const tokens = (values || []).map(normalizeHeaderKey).filter(Boolean);
        const subHits = tokens.filter((t) => ['date', 'ngay xuat', 'dri', 'qty', 'so luong'].includes(t)).length;
        return subHits >= 3;
    };

    workbookReader.on('worksheet', (wsReader) => {
        if (streamError) return;
        hasWorksheets = true;

        let sheetColumnMap = null;
        let sheetName = '';
        let sheetRowCount = 0;
        let sheetSkipped = false;
        let sheetTitle = null;
        let sheetMode = null; // 'LAB' | 'WAREHOUSE_STAGING' | 'WAREHOUSE_DIRECT'
        let labInfo = null;
        let labColMap = null;
        let whInfo = null;
        let whColMap = null;
        let headerDetected = false;
        let dataStartRowNum = DATA_START_ROW;
        const bufferedRows = [];
        let pendingDirectRows = [];

        const processDataRow = (rowNumber, values) => {
            if (sheetMode === 'LAB') {
                const rawObj = {};
                for (const [colIdx, fieldName] of Object.entries(labColMap)) {
                    rawObj[fieldName] = values[Number(colIdx)];
                }
                pendingDirectRows.push(rawObj);
                sheetRowCount++;
                return;
            }

            if (sheetMode === 'WAREHOUSE_DIRECT') {
                const payload = buildWarehouseRowPayload(values, whInfo.group, sheetName, whColMap);
                if (payload.materialName && payload.lotCode) {
                    pendingDirectRows.push(payload);
                    sheetRowCount++;
                }
                return;
            }

            if (sheetMode === 'WAREHOUSE_STAGING' && sheetColumnMap) {
                const map = sheetColumnMap;
                const getVal = (fieldName) => {
                    for (const [colIdx, colName] of Object.entries(map)) {
                        if (colName === fieldName && values[colIdx] !== undefined) {
                            return values[colIdx];
                        }
                    }
                    return '';
                };

                const mapped = {
                    rowNumber: totalRows + batch.length + 1,
                    rowIndex: rowNumber,
                    sheetName: sheetName,
                    projectName: cleanValue(getVal('ProjectName'), 255),
                    buildCode: cleanValue(getVal('BuildCode'), 255),
                    materialName: cleanValue(getVal('MaterialName'), 255),
                    vendorName: cleanValue(getVal('VendorName'), 255),
                    description: cleanValue(getVal('Description'), 500),
                    config: cleanValue(getVal('Config'), 255),
                    lotCode: cleanValue(getVal('LotCode'), 100),
                    receiveDate: parseExcelDate(getVal('ReceiveDate')),
                    shipmentQty: cleanValue(getVal('ShipmentQty'), 50),
                    rnd: cleanValue(getVal('RnD'), 100),
                    stockQty: cleanValue(getVal('StockQty'), 50),
                    outputDate: parseExcelDate(getVal('OutputDate')),
                    receiver: cleanValue(getVal('Receiver'), 255),
                    employeeCode: cleanValue(getVal('EmployeeCode'), 50),
                    billNo: cleanValue(getVal('BillNo'), 100),
                    invoiceNo: cleanValue(getVal('InvoiceNo'), 100),
                    remark: cleanValue(getVal('Remark'), 10000),
                };

                batch.push(mapped);
                sheetRowCount++;

                if (batch.length >= BATCH_SIZE) {
                    const toFlush = batch.splice(0, BATCH_SIZE);
                    const p = flushBatch(pool, importId, fileName, toFlush)
                        .then((count) => { totalRows += count; })
                        .catch((err) => {
                            if (!streamError) streamError = err;
                        });
                    flushPromises.push(p);
                }
            }
        };

        const finalizeHeaderDetection = () => {
            if (headerDetected) return true;
            // Tìm dòng header trong bufferedRows (ưu tiên HEADER_ROW=4 nếu có, hoặc dòng đầu tiên khớp)
            let headerIdx = bufferedRows.findIndex((r) => isLikelyHeaderRow(r));
            if (headerIdx === -1) return false;

            const headerRow = bufferedRows[headerIdx];
            const nextRow = bufferedRows[headerIdx + 1];
            const subValues = nextRow && isSubHeaderRow(nextRow.values) ? nextRow.values : [];
            dataStartRowNum = subValues.length > 0 ? nextRow.number + 1 : headerRow.number + 1;

            sheetName = wsReader.name || 'Unknown';
            labInfo = detectLabSheetKind(sheetName);
            if (labInfo) {
                labColMap = detectLabColumnMap(headerRow);
                if (Object.keys(labColMap).length >= 3) {
                    sheetMode = 'LAB';
                    headerDetected = true;
                    sheetStats[sheetName] = { status: 'PROCESSING', mode: `LAB:${labInfo.kind}`, mapping: labColMap, sheetTitle };
                    for (const r of bufferedRows) {
                        if (r.number >= dataStartRowNum) processDataRow(r.number, r.values);
                    }
                    return true;
                }
            }

            whInfo = detectWarehouseGroup(sheetName);
            if (whInfo) {
                whColMap = detectWarehouseColumnMap(headerRow, whInfo.group);
                if (whInfo.group === 'PROJECT' && whColMap.fieldCols.LotCode !== undefined) {
                    sheetMode = 'WAREHOUSE_STAGING';
                    sheetColumnMap = {};
                    for (const [field, colIdx] of Object.entries(whColMap.fieldCols)) {
                        sheetColumnMap[colIdx] = field;
                    }
                } else {
                    sheetMode = 'WAREHOUSE_DIRECT';
                }
                headerDetected = true;
                sheetStats[sheetName] = { status: 'PROCESSING', mode: `WAREHOUSE:${whInfo.group}`, mapping: whColMap, sheetTitle };
                for (const r of bufferedRows) {
                    if (r.number >= dataStartRowNum) processDataRow(r.number, r.values);
                }
                return true;
            }

            sheetSkipped = true;
            sheetStats[sheetName] = { status: 'SKIPPED', reason: 'Unrecognized sheet headers' };
            return true;
        };

        wsReader.on('row', (row) => {
            if (streamError || sheetSkipped) return;

            const rowNumber = row.number;
            const values = row.values || [];

            if (rowNumber === 1) {
                sheetTitle = extractSheetTitle(values);
            }

            if (!headerDetected) {
                bufferedRows.push({ number: rowNumber, values });
                // Chờ thêm 1 dòng sau khi thấy header để bắt sub-header (Date/DRI/Qty) nếu có
                const hasCandidate = bufferedRows.some((r) => isLikelyHeaderRow(r));
                if ((hasCandidate && bufferedRows.length >= 2 && isLikelyHeaderRow(bufferedRows[bufferedRows.length - 2])) || rowNumber >= 8) {
                    finalizeHeaderDetection();
                }
                return;
            }

            if (rowNumber < dataStartRowNum) return;
            processDataRow(rowNumber, values);
        });

        wsReader.on('end', () => {
            if (!headerDetected && !sheetSkipped && bufferedRows.length > 0) {
                finalizeHeaderDetection();
            }

            if (pendingDirectRows.length > 0) {
                const rowsCopy = pendingDirectRows.splice(0, pendingDirectRows.length);
                if (sheetMode === 'LAB') {
                    const p = syncStagingLabRowsToIssues(
                        pool,
                        sheetName,
                        rowsCopy,
                        userId || 1
                    )
                        .then((r) => { totalLabSynced += Array.isArray(r) ? r.length : (r?.syncedCount || 0); })
                        .catch((err) => { if (!streamError) streamError = err; });
                    flushPromises.push(p);
                } else if (sheetMode === 'WAREHOUSE_DIRECT') {
                    const p = syncWarehouseRows(pool, rowsCopy, userId)
                        .then((r) => {
                            totalWarehouseLotsSynced += r.lotsUpserted;
                            totalWarehouseTxInserted += r.transactionsInserted;
                        })
                        .catch((err) => { if (!streamError) streamError = err; });
                    flushPromises.push(p);
                }
            }

            if (sheetStats[sheetName]) {
                sheetStats[sheetName].rowsProcessed = sheetRowCount;
                if (sheetStats[sheetName].status === 'PROCESSING') {
                    sheetStats[sheetName].status = 'COMPLETED';
                }
            }
            if (sheetTitle) capturedTitles[sheetName] = sheetTitle;
        });

        wsReader.on('error', (err) => {
            console.error(`[importService] Sheet "${sheetName}" error:`, err.message);
            if (!streamError) streamError = err;
        });
    });

    workbookReader.on('error', (err) => {
        streamError = err;
    });

        // Start streaming
    workbookReader.read();

    // Wait for the stream to finish (always listen for 'end')
    await new Promise((resolve, reject) => {
        workbookReader.on('end', resolve);
        workbookReader.on('error', reject);
    });

    // Check for streaming errors
    if (streamError) throw streamError;

    // Wait for all in-flight bulk-insert promises to settle
    if (flushPromises.length > 0) {
        await Promise.allSettled(flushPromises);
    }

    // Re-check for errors that occurred during flush
    if (streamError) throw streamError;

    // Flush any remaining rows
    if (batch.length > 0) {
        totalRows += await flushBatch(pool, importId, fileName, batch);
        batch = [];
    }

    // ----------------------------------------------------------------
    // 2. Call the stored procedure: validate → FK map → INSERT
    //    → update history → clean up staging (khi có dòng staging).
    // ----------------------------------------------------------------
    let spResult = null;
    if (totalRows > 0) {
        const spRequest = pool.request();
        spRequest.input('ImportID', sql.Int, importId);
        spRequest.input('UserID', sql.Int, userId);
        spResult = await spRequest.execute('dbo.sp_ProcessInventoryImport');
    } else {
        await pool.request()
            .input('ImportID', sql.Int, importId)
            .input('TotalRows', sql.Int, totalLabSynced + totalWarehouseLotsSynced)
            .query(`
                UPDATE dbo.FileImportHistory
                SET Status = 'COMPLETED', TotalRows = @TotalRows, ImportDate = GETDATE()
                WHERE ImportID = @ImportID;
            `);
    }

    // ----------------------------------------------------------------
    // 2b. Lưu TIÊU ĐỀ dòng 1 (ô A1, vd "Bảng chi tiết tồn kho ATW") của sheet
    //     đầu tiên vào dbo.FileImportHistory.SheetTitle.
    // ----------------------------------------------------------------
    const sheetTitles = Object.values(capturedTitles).filter(Boolean);
    const primarySheetTitle = sheetTitles[0] || null;
    if (primarySheetTitle) {
        try {
            const colCheck = await pool.request()
                .query(`SELECT COL_LENGTH('dbo.FileImportHistory', 'SheetTitle') AS c;`);
            if (colCheck.recordset[0] && colCheck.recordset[0].c != null) {
                await pool.request()
                    .input('ImportID', sql.Int, importId)
                    .input('SheetTitle', sql.NVarChar(255), primarySheetTitle)
                    .query(`UPDATE dbo.FileImportHistory SET SheetTitle = @SheetTitle WHERE ImportID = @ImportID;`);
            } else {
                console.warn('[importService] Cột FileImportHistory.SheetTitle chưa tồn tại (chạy sql/add_sheet_title_columns.sql).');
            }
        } catch (titleErr) {
            console.warn('[importService] Không lưu được SheetTitle:', titleErr.message);
        }
    }

    // ----------------------------------------------------------------
    // 2c. Tu dong kich hoat ETL tong (EXEC dbo.sp_ETL_RunAll) trong try/catch
    //     de dong bo du lieu tu Staging -> Core + UPDATE STATISTICS ngay lap tuc.
    // ----------------------------------------------------------------
    let etlSummary = null;
    try {
        const etlResult = await runFullEtl(pool);
        etlSummary = etlResult?.summary || null;
    } catch (etlErr) {
        console.error('[importService] Tự động chạy sp_ETL_RunAll sau import thất bại:', etlErr.message);
    }

    // ----------------------------------------------------------------
    // 3. Clean up the uploaded temp file and the reordered copy (if any)
    // ----------------------------------------------------------------
    fs.unlink(filePath, (err) => {
        if (err) {
            console.error(`[importService] Failed to delete temp file ${filePath}:`, err.message);
        }
    });
    if (reorderedPath) {
        fs.unlink(reorderedPath, (err) => {
            if (err) {
                console.error(`[importService] Failed to delete reordered file ${reorderedPath}:`, err.message);
            }
        });
    }

    return {
        totalRows,
        totalLabSynced,
        totalWarehouseLotsSynced,
        totalWarehouseTxInserted,
        spResult: spResult?.recordset?.[0] || null,
        etlSummary,
        sheetStats,
        sheetTitle: primarySheetTitle,
        sheetTitles,
    };
    } catch (err) {
        // Clean up temp files even on error
        fs.unlink(filePath, () => {});
        if (reorderedPath) {
            fs.unlink(reorderedPath, () => {});
        }
        throw err;
    }
}

module.exports = {
    processExcelStream,
    normalizeDate,
    parseExcelDate,
    cleanValue,
    createStagingTable,
    flushBatch,
    isEmptyRow,
    FIXED_COLUMN_MAP,
    BATCH_SIZE,
    HEADER_ROW,
    DATA_START_ROW,
};
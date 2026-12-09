const path = require('path');
const fs = require('fs');
const os = require('os');
const multer = require('multer');
const { sql, poolPromise } = require('../config/db');
const { parsePagination } = require('../utils/pagination');
const { processExcelStream } = require('../services/importService');

const excelStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const tmpDir = path.join(os.tmpdir(), 'faca-imports');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }
        cb(null, tmpDir);
    },
    filename: (req, file, cb) => {
        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `import-${unique}${ext}`);
    },
});

const xlsxFileFilter = (req, file, cb) => {
    const allowed = ['.xlsx', '.xls', '.xlsb'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
        cb(null, true);
    } else {
        cb(new Error('Chỉ hỗ trợ tệp Excel (.xlsx, .xls, .xlsb).'));
    }
};

const upload = multer({
    storage: excelStorage,
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: xlsxFileFilter,
});

async function runBackgroundImport(filePath, importId, userId) {
    try {
        return await processExcelStream(filePath, importId, userId);
    } catch (err) {
        try {
            const pool = await poolPromise;
            await pool.request()
                .input('ImportID', sql.Int, importId)
                .query(
                    `UPDATE dbo.FileImportHistory
                     SET Status = 'FAILED', ImportDate = GETDATE()
                     WHERE ImportID = @ImportID`
                );
        } catch (_) {
            // Bỏ qua nếu cập nhật trạng thái lỗi không thành công
        }
        return null;
    }
}

// POST /api/inventory/import
const importInventory = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Không nhận được tệp tin. Vui lòng chọn một file Excel.',
            });
        }

        const userId = req.user?.userId;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Người dùng chưa xác thực.',
            });
        }

        const pool = await poolPromise;
        const insertResult = await pool.request()
            .input('FileName', sql.NVarChar(255), req.file.originalname)
            .input('ImportBy', sql.Int, userId)
            .input('Status', sql.NVarChar(20), 'PENDING')
            .query(
                `INSERT INTO dbo.FileImportHistory (FileName, ImportDate, ImportBy, Status)
                 OUTPUT INSERTED.ImportID
                 VALUES (@FileName, GETDATE(), @ImportBy, @Status)`
            );

        const importId = insertResult.recordset[0].ImportID;

        runBackgroundImport(req.file.path, importId, userId).catch(() => {});

        return res.status(202).json({
            success: true,
            importId,
            status: 'PROCESSING',
            message: 'File is being processed in background...',
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: 'Không thể khởi tạo quá trình nhập file. Vui lòng thử lại.',
            error: process.env.NODE_ENV === 'development' ? err.message : undefined,
        });
    }
};

// GET /api/inventory/import/:importId/status
const getImportStatus = async (req, res) => {
    try {
        const importId = parseInt(req.params.importId, 10);
        const userId = req.user?.userId;

        const pool = await poolPromise;
        let query = `
            SELECT ImportID, FileName, ImportDate, TotalRows, Status
            FROM dbo.FileImportHistory
            WHERE ImportID = @ImportID
        `;
        const request = pool.request().input('ImportID', sql.Int, importId);

        if (userId && req.user?.roleId !== 1) {
            query += ' AND ImportBy = @UserID';
            request.input('UserID', sql.Int, userId);
        }

        const result = await request.query(query);
        if (result.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy lịch sử nhập file này.',
            });
        }

        const record = result.recordset[0];
        const errorCheck = await pool.request()
            .input('ImportID', sql.Int, importId)
            .query(
                `SELECT COUNT(*) AS ErrorCount
                 FROM dbo.Staging_InventoryImport
                 WHERE ImportID = @ImportID AND IsValid = 0`
            );

        return res.json({
            success: true,
            importId: record.ImportID,
            fileName: record.FileName,
            status: record.Status,
            totalRows: record.TotalRows,
            errorRows: errorCheck.recordset[0]?.ErrorCount || 0,
            processedAt: record.ImportDate,
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: 'Lỗi khi truy vấn trạng thái nhập file.',
            error: process.env.NODE_ENV === 'development' ? err.message : undefined,
        });
    }
};

// GET /api/inventory/import/:importId/errors
const getImportErrors = async (req, res) => {
    try {
        const importId = parseInt(req.params.importId, 10);
        const userId = req.user?.userId;

        const pool = await poolPromise;
        const ownershipCheck = await pool.request()
            .input('ImportID', sql.Int, importId)
            .query('SELECT ImportBy FROM dbo.FileImportHistory WHERE ImportID = @ImportID');

        if (ownershipCheck.recordset.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy lịch sử nhập file này.',
            });
        }

        if (userId && req.user?.roleId !== 1 && ownershipCheck.recordset[0].ImportBy !== userId) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không có quyền xem lỗi của lần nhập này.',
            });
        }

        const errorRows = await pool.request()
            .input('ImportID', sql.Int, importId)
            .query(
                `SELECT RowNumber, RowIndex, SheetName, FileName, LotCode,
                        ProjectName, BuildCode, MaterialName,
                        ReceiveDate, ShipmentQty, EmployeeCode,
                        ErrorMessage
                 FROM dbo.Staging_InventoryImport
                 WHERE ImportID = @ImportID AND IsValid = 0
                 ORDER BY SheetName, RowIndex`
            );

        return res.json({
            success: true,
            importId,
            errorCount: errorRows.recordset.length,
            errors: errorRows.recordset,
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: 'Lỗi khi lấy chi tiết lỗi nhập file.',
            error: process.env.NODE_ENV === 'development' ? err.message : undefined,
        });
    }
};

// GET /api/inventory
const getInventoryLots = async (req, res) => {
    try {
        const pool = await poolPromise;

        const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 });

        const search = (req.query.search || '').trim();
        const project = (req.query.project || '').trim();
        const material = (req.query.material || '').trim();

        const searchParam = search ? `%${search}%` : null;
        const projectParam = project ? `%${project}%` : null;
        const materialParam = material ? `%${material}%` : null;

        const whereConditions = [];
        if (search) {
            whereConditions.push(
                `(v.LotId LIKE @Search
                  OR v.ProjectCode LIKE @Search
                  OR v.ProjectName LIKE @Search
                  OR v.BuildCode LIKE @Search
                  OR v.MaterialName LIKE @Search
                  OR v.VendorName LIKE @Search
                  OR v.Bill LIKE @Search
                  OR v.IV LIKE @Search)`
            );
        }
        if (project) {
            whereConditions.push(`(v.ProjectCode LIKE @Project OR v.ProjectName LIKE @Project)`);
        }
        if (material) {
            whereConditions.push(`v.MaterialName LIKE @Material`);
        }

        const whereClause = whereConditions.length > 0
            ? `WHERE ${whereConditions.join(' AND ')}`
            : '';

        const bindParams = (request) => request
            .input('Offset', sql.Int, offset)
            .input('Limit', sql.Int, limit)
            .input('Search', sql.NVarChar(100), searchParam)
            .input('Project', sql.NVarChar(100), projectParam)
            .input('Material', sql.NVarChar(100), materialParam);

        const countResult = await bindParams(pool.request()).query(
            `SELECT COUNT(*) AS TotalCount
             FROM dbo.vw_Web_InventorySummary v
             ${whereClause}`
        );

        const totalCount = countResult.recordset[0]?.TotalCount || 0;
        const totalPages = Math.ceil(totalCount / limit);

        const query = `
            SELECT v.LotRecordId    AS InventoryLotID,
                   v.LotRecordId,
                   v.LotId          AS LotCode,
                   v.ItemCategory,
                   v.ProjectId,
                   v.ProjectCode,
                   v.ProjectName,
                   v.BuildId,
                   v.BuildCode,
                   v.MaterialID,
                   v.MaterialName,
                   v.VendorId,
                   v.VendorName,
                   v.Config,
                   v.ReceivedDate   AS ReceiveDate,
                   v.ShipmentQty,
                   v.QtyXuatHang,
                   v.IQAScrap       AS IQAScrapQty,
                   v.QtyTonKho      AS StockQty,
                   v.TongQtyTonCaDon,
                   v.Bill           AS BillNo,
                   v.IV             AS InvoiceNo,
                   v.Location,
                   v.IQAResult,
                   v.DRI,
                   v.SourceTable,
                   v.SourceStagingID,
                   v.ImportBatchId,
                   v.CreatedAt      AS CreateDate
            FROM dbo.vw_Web_InventorySummary v
            ${whereClause}
            ORDER BY v.ReceivedDate DESC, v.LotRecordId DESC
            OFFSET @Offset ROWS
            FETCH NEXT @Limit ROWS ONLY
        `;

        const result = await bindParams(pool.request()).query(query);

        return res.json({
            success: true,
            data: result.recordset,
            pagination: {
                page,
                limit,
                totalCount,
                totalPages,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1,
            },
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: 'Không tải được danh sách kho.',
            error: process.env.NODE_ENV === 'development' ? err.message : undefined,
        });
    }
};

module.exports = {
    importInventory,
    getImportStatus,
    getImportErrors,
    getInventoryLots,
    upload,
};
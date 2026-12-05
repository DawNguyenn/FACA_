const path = require('path');
const fs = require('fs');
const os = require('os');
const multer = require('multer');
const { sql, poolPromise } = require('../config/db');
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

        const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
        const offset = (page - 1) * limit;

        const search = (req.query.search || '').trim();
        const project = (req.query.project || '').trim();
        const material = (req.query.material || '').trim();

        const searchParam = search ? `%${search}%` : null;
        const projectParam = project ? `%${project}%` : null;
        const materialParam = material ? `%${material}%` : null;

        const whereConditions = [];
        if (search) {
            whereConditions.push(
                `(il.Lot_ID LIKE @Search
                  OR p.ProjectCode LIKE @Search
                  OR p.ProjectName LIKE @Search
                  OR b.BuildCode LIKE @Search
                  OR m.MaterialName LIKE @Search
                  OR v.VendorName LIKE @Search
                  OR il.BillNo LIKE @Search
                  OR il.InvoiceNo LIKE @Search)`
            );
        }
        if (project) {
            whereConditions.push(`(p.ProjectCode LIKE @Project OR p.ProjectName LIKE @Project)`);
        }
        if (material) {
            whereConditions.push(`m.MaterialName LIKE @Material`);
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
             FROM dbo.InventoryLots il
             LEFT JOIN dbo.Projects  p ON p.ProjectId  = il.ProjectId
             LEFT JOIN dbo.Builds    b ON b.BuildId    = il.BuildId
             LEFT JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
             LEFT JOIN dbo.Vendors   v ON v.VendorId   = il.VendorId
             ${whereClause}`
        );

        const totalCount = countResult.recordset[0]?.TotalCount || 0;
        const totalPages = Math.ceil(totalCount / limit);

        const query = `
            SELECT il.LotRecordId    AS InventoryLotID,
                   il.Lot_ID         AS LotCode,
                   il.ProjectId,
                   p.ProjectCode,
                   p.ProjectName,
                   il.BuildId,
                   b.BuildCode,
                   il.MaterialID,
                   m.MaterialName,
                   il.VendorId,
                   v.VendorName,
                   il.Config,
                   il.ReceivedDate   AS ReceiveDate,
                   il.ShipmentQty,
                   il.IQAScrapQty,
                   il.StockQty,
                   il.BillNo,
                   il.InvoiceNo,
                   il.SourceTable,
                   il.SourceStagingID,
                   il.CreatedAt      AS CreateDate,
            FROM dbo.InventoryLots il
            LEFT JOIN dbo.Projects  p ON p.ProjectId  = il.ProjectId
            LEFT JOIN dbo.Builds    b ON b.BuildId    = il.BuildId
            LEFT JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
            LEFT JOIN dbo.Vendors   v ON v.VendorId   = il.VendorId
            ${whereClause}
            ORDER BY il.ReceivedDate DESC, il.LotRecordId DESC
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
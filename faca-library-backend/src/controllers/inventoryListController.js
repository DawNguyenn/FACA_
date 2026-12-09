// ================================================================
//  inventoryListController.js - Phân trang dữ liệu kho từ SQL Server
//  Thay thế việc đọc file Excel trực tiếp
// ================================================================
const { poolPromise, sql } = require('../config/db');
const { parsePagination } = require('../utils/pagination');

/**
 * GET /api/inventory/list
 * Trả về danh sách InventoryLots đã lưu trong DB, có phân trang.
 * Query params: page, limit, search
 */
async function getInventoryList(req, res) {
    const pool = await poolPromise;
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });
    const search = (req.query.search || '').trim();

    try {
        // Count total rows tu Core SQL View dbo.vw_Web_InventorySummary
        const countSql = search
            ? `SELECT COUNT(*) AS total
               FROM dbo.vw_Web_InventorySummary v
               WHERE v.LotId LIKE @search OR v.ProjectName LIKE @search OR v.MaterialName LIKE @search`
            : 'SELECT COUNT(*) AS total FROM dbo.vw_Web_InventorySummary';

        const countRes = await pool.request()
            .input('search', sql.NVarChar(255), search ? '%' + search + '%' : null)
            .query(countSql);

        const totalRows = countRes.recordset[0].total;
        const totalPages = Math.ceil(totalRows / limit);

        // Data query with pagination tu Core SQL View dbo.vw_Web_InventorySummary
        const dataSql = `SELECT v.LotRecordId AS InventoryLotID,
                                v.LotId AS LotCode,
                                v.ReceivedDate AS ReceiveDate,
                                v.ShipmentQty,
                                v.QtyTonKho AS StockQty,
                                v.IQAScrap AS IQAScrapQty,
                                v.Bill AS BillNo,
                                v.IV AS InvoiceNo,
                                v.CreatedAt AS CreateDate,
                                v.ProjectName,
                                v.BuildCode,
                                v.MaterialName,
                                v.VendorName
                         FROM dbo.vw_Web_InventorySummary v
                         ${search ? 'WHERE v.LotId LIKE @search OR v.ProjectName LIKE @search OR v.MaterialName LIKE @search' : ''}
                         ORDER BY v.LotRecordId DESC
                         OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`;

        const dataReq = pool.request();
        dataReq.input('limit', sql.Int, limit);
        dataReq.input('offset', sql.Int, offset);
        if (search) {
            dataReq.input('search', sql.NVarChar(255), '%' + search + '%');
        }

        const dataResult = await dataReq.query(dataSql);

        // Format data for frontend
        const lots = dataResult.recordset.map(row => ({
            InventoryLotID: row.InventoryLotID,
            LotCode: row.LotCode,
            ProjectName: row.ProjectName,
            BuildCode: row.BuildCode,
            MaterialName: row.MaterialName,
            VendorName: row.VendorName,
            ReceiveDate: row.ReceiveDate ? new Date(row.ReceiveDate).toISOString().split('T')[0] : '',
            ShipmentQty: row.ShipmentQty,
            StockQty: row.StockQty,
            IQAScrapQty: row.IQAScrapQty || 0,
            BillNo: row.BillNo,
            InvoiceNo: row.InvoiceNo,
            CreateDate: row.CreateDate ? new Date(row.CreateDate).toISOString() : '',
        }));

        res.json({
            success: true,
            data: lots,
            pagination: {
                currentPage: page,
                totalPages: totalPages,
                totalRows: totalRows,
                limit: limit,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1,
            }
        });
    } catch (error) {
        console.error('Lỗi khi lấy danh sách InventoryLots:', error);
        res.status(500).json({ success: false, message: 'Không thể tải danh sách kho.', error: error.message });
    }
}

module.exports = { getInventoryList };
const { LOW_STOCK_FILTER } = require('../services/inventoryPolicy');
/**
 * dashboardController.js — số liệu thật cho Trang chủ (Home).
 *  - facaReports  : COUNT dbo.PresentationReports (thư viện báo cáo FACA quét từ OneDrive)
 *  - inventoryLots: COUNT dbo.InventoryLots
 *  - labCount     : COUNT dbo.issues thuộc nhóm LAB (1 query gộp duy nhất)
 *  - leftoverCount: COUNT dbo.issues thuộc nhóm LEFTOVER (1 query gộp duy nhất)
 *  - pendingIssues & totalIssues: thống kê lỗi trên dbo.issues
 * Bảng nào chưa có thì trả 0 chứ không 500, để Home luôn hiển thị được.
 */
const { poolPromise } = require('../config/db');

async function safeCount(pool, table, where = '') {
    try {
        const r = await pool.request().query(`SELECT COUNT(1) AS total FROM ${table} ${where}`);
        return Number(r.recordset[0]?.total || 0);
    } catch (e) {
        console.warn(`Dashboard count ${table} failed:`, e.message);
        return 0;
    }
}

async function safeIssueStats(pool) {
    try {
        const r = await pool.request().query(`
            SELECT
                COUNT(1) AS totalIssues,
                SUM(CASE WHEN UPPER(ISNULL(status, '')) NOT IN ('CLOSED', 'RESOLVED') THEN 1 ELSE 0 END) AS pendingIssues,
                SUM(CASE WHEN LOWER(ISNULL(SourceKey, '')) LIKE 'leftover%' THEN 1 ELSE 0 END) AS leftoverCount,
                SUM(CASE WHEN LOWER(ISNULL(SourceKey, '')) NOT LIKE 'leftover%' THEN 1 ELSE 0 END) AS labCount
            FROM dbo.issues;
        `);
        const row = r.recordset[0] || {};
        return {
            totalIssues: Number(row.totalIssues || 0),
            pendingIssues: Number(row.pendingIssues || 0),
            labCount: Number(row.labCount || 0),
            leftoverCount: Number(row.leftoverCount || 0),
        };
    } catch (e) {
        console.warn('Dashboard issue stats failed:', e.message);
        return { totalIssues: 0, pendingIssues: 0, labCount: 0, leftoverCount: 0 };
    }
}

const getStats = async (req, res) => {
    try {
        const pool = await poolPromise;
        const [facaReports, inventoryLots, issueStats] = await Promise.all([
            safeCount(pool, 'dbo.PresentationReports'),
            safeCount(pool, 'dbo.InventoryLots'),
            safeIssueStats(pool),
        ]);

        res.status(200).json({
            success: true,
            data: {
                facaReports,
                inventoryLots,
                pendingIssues: issueStats.pendingIssues,
                totalIssues: issueStats.totalIssues,
                labCount: issueStats.labCount,
                leftoverCount: issueStats.leftoverCount,
            },
        });
    } catch (error) {
        console.error('Lỗi khi lấy thống kê dashboard:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải thống kê.' });
    }
};

module.exports = { getStats };

module.exports.getSummary = async (_req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT COUNT(*) AS lowStock
            FROM dbo.vw_Web_Inventory_WithOutbounds v
            WHERE ${LOW_STOCK_FILTER}
        `);
        return res.json({ success: true, data: result.recordset[0] });
    } catch (error) {
        console.error('Inventory summary failed', error);
        return res.status(500).json({ success: false, message: 'Không thể thống kê tồn kho.' });
    }
};

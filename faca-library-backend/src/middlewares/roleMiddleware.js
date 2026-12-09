// ================================================================
//  roleMiddleware.js — Kiểm tra phân quyền (RBAC) từ SQL Server
//  Luôn truy vấn role_id + role_name mới nhất trong DB để tránh
//  JWT cũ giữ quyền sau khi Admin đổi vai trò hoặc khóa tài khoản.
// ================================================================
const { sql, poolPromise } = require('../config/db');
const {
    ROLES,
    ADMIN_ROLES,
    PM_APPROVAL_ROLES,
    WAREHOUSE_LAB_ROLES,
    hasPermission,
} = require('../utils/roles');

/**
 * Factory middleware: chỉ cho phép user có role thuộc allowedRoles.
 * Admin (role_id = 1) luôn được phép (bypass).
 *
 * @param {Array<number|string>} allowedRoles - Danh sách role_id hoặc role_name được phép.
 * @param {string} [customMessage] - Thông báo lỗi HTTP 403 tùy chỉnh.
 */
const requireRoles = (allowedRoles = ADMIN_ROLES, customMessage = null) => async (req, res, next) => {
    try {
        const userId = req.user?.userId;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Chưa xác thực người dùng.',
            });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('user_id', sql.Int, userId)
            .query(`
                SELECT u.role_id, u.is_active, r.role_name
                FROM dbo.users u
                LEFT JOIN dbo.roles r ON u.role_id = r.role_id
                WHERE u.user_id = @user_id
            `);

        if (result.recordset.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'Tài khoản không tồn tại.',
            });
        }

        const row = result.recordset[0];
        if (!row.is_active) {
            return res.status(403).json({
                success: false,
                message: 'Tài khoản của bạn đã bị khóa.',
            });
        }

        const currentRoleId = Number(row.role_id);
        const currentRoleName = row.role_name || '';

        // Cập nhật role mới nhất từ DB lên req.user cho các controller phía sau
        req.user.roleId = currentRoleId;
        req.user.role_id = currentRoleId;
        req.user.roleName = currentRoleName;
        req.user.role_name = currentRoleName;

        const actor = { roleId: currentRoleId, roleName: currentRoleName };
        if (!hasPermission(actor, allowedRoles)) {
            return res.status(403).json({
                success: false,
                message: customMessage || 'Bạn không có quyền thực hiện thao tác này.',
            });
        }

        return next();
    } catch (error) {
        console.error('Lỗi roleMiddleware:', error);
        return res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi kiểm tra quyền truy cập.',
        });
    }
};

// Shortcut middlewares chuẩn theo ma trận phân quyền FACA_Library
const requireAdmin = requireRoles(
    ADMIN_ROLES,
    'Chỉ Quản trị viên (Admin) mới có quyền thực hiện thao tác này.'
);

const requirePmApproval = requireRoles(
    PM_APPROVAL_ROLES,
    'Chỉ PM (Leader / Part Leader) hoặc Admin mới có quyền phê duyệt yêu cầu cấp nguyên vật liệu.'
);

const requireWarehouseLab = requireRoles(
    WAREHOUSE_LAB_ROLES,
    'Chỉ nhân viên Kho / Lab (WareHouse) hoặc Admin mới có quyền chỉnh sửa dữ liệu Kho, Lab và LeftOver.'
);

module.exports = {
    ROLES,
    requireAdmin,
    requireRoles,
    requirePmApproval,
    requireWarehouseLab,
};

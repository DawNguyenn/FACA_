const { sql, poolPromise } = require('../config/db');
const { ROLES, isAdmin: isAdminRole } = require('../utils/roles');
const { getRoles: getCachedRoles } = require('../services/masterData.service');
const {
    NOTIFICATION_TYPES,
    REFERENCE_TYPES,
    getUserIdsByRoles,
    createNotificationsSafe,
} = require('../services/notificationService');

async function getUserDisplayInfo(pool, userId) {
    if (!userId) return { fullName: '', employeeCode: '' };
    try {
        const rs = await pool.request()
            .input('uid', sql.Int, Number(userId))
            .query(`
                SELECT TOP 1
                    ISNULL(NULLIF(LTRIM(RTRIM(full_name)), ''), email) AS full_name,
                    ISNULL(employee_code, '') AS employee_code
                FROM dbo.users
                WHERE user_id = @uid
            `);
        const row = rs.recordset[0];
        return {
            fullName: String(row?.full_name || '').trim(),
            employeeCode: String(row?.employee_code || '').trim(),
        };
    } catch {
        return { fullName: '', employeeCode: '' };
    }
}

// 1. GET /api/role-requests/roles — danh sách vai trò (từ MasterData cache)
const getRoles = async (req, res) => {
    try {
        const roles = await getCachedRoles();
        res.status(200).json({ success: true, data: roles });
    } catch (error) {
        console.error('Lỗi khi lấy danh sách vai trò:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải vai trò.', error: error.message });
    }
};

// 2. POST /api/role-requests — gửi yêu cầu đổi vai trò (JWT)
const createRoleRequest = async (req, res) => {
    try {
        const userId = req.user?.userId;
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Không tìm thấy thông tin người dùng trong token.' });
        }

        const { requested_role_id, reason } = req.body || {};
        const roleId = parseInt(requested_role_id, 10);
        if (!roleId) {
            return res.status(400).json({ success: false, message: 'Vui lòng chọn vai trò mong muốn.' });
        }

        const pool = await poolPromise;

        // Vai trò phải tồn tại
        const roleExists = await pool.request()
            .input('role_id', sql.Int, roleId)
            .query('SELECT role_id, role_name FROM dbo.roles WHERE role_id = @role_id');
        if (roleExists.recordset.length === 0) {
            return res.status(400).json({ success: false, message: 'Vai trò không tồn tại.' });
        }
        const requestedRoleName = roleExists.recordset[0].role_name || `Role #${roleId}`;

        // Không gửi trùng yêu cầu đang chờ duyệt cho cùng vai trò
        // (bỏ qua các yêu cầu người dùng đã tự xóa khỏi danh sách của họ → hidden_by_user = 1,
        //  để họ vẫn gửi lại được yêu cầu mới cho cùng vai trò)
        const dupe = await pool.request()
            .input('user_id', sql.Int, userId)
            .input('role_id', sql.Int, roleId)
            .query(`
                SELECT request_id FROM dbo.role_requests
                WHERE user_id = @user_id AND requested_role_id = @role_id AND status = 'pending'
                  AND ISNULL(hidden_by_user, 0) = 0
            `);
        if (dupe.recordset.length > 0) {
            return res.status(400).json({ success: false, message: 'Bạn đã có yêu cầu đang chờ duyệt cho vai trò này.' });
        }

        const inserted = await pool.request()
            .input('user_id', sql.Int, userId)
            .input('role_id', sql.Int, roleId)
            .input('reason', sql.NVarChar, (reason || '').trim().slice(0, 500))
            .query(`
                INSERT INTO dbo.role_requests (user_id, requested_role_id, reason, status, created_at)
                OUTPUT INSERTED.request_id
                VALUES (@user_id, @role_id, @reason, 'pending', GETDATE())
            `);
        const createdRequestId = inserted.recordset[0]?.request_id ?? null;

        // Gửi thông báo tới toàn bộ Admin khi có yêu cầu cấp/đổi quyền mới
        const [adminIds, requesterInfo] = await Promise.all([
            getUserIdsByRoles(pool, [ROLES.ADMIN]),
            getUserDisplayInfo(pool, userId),
        ]);
        const requesterLabel = requesterInfo.fullName || req.user?.fullName || req.user?.email || `User #${userId}`;
        const empSuffix = requesterInfo.employeeCode ? ` (${requesterInfo.employeeCode})` : '';
        await createNotificationsSafe(pool, adminIds, {
            senderUserId: userId,
            type: NOTIFICATION_TYPES.PERMISSION_REQUEST_NEW,
            referenceType: REFERENCE_TYPES.PERMISSION_REQUEST,
            referenceId: createdRequestId,
            title: 'Yêu cầu cấp quyền mới',
            message: `${requesterLabel}${empSuffix} vừa gửi yêu cầu xin cấp/đổi quyền: ${requestedRoleName}.`,
        });

        res.status(201).json({
            success: true,
            requestId: createdRequestId,
            message: 'Đã gửi yêu cầu thay đổi vai trò. Vui lòng chờ quản trị viên duyệt.',
        });
    } catch (error) {
        console.error('Lỗi khi gửi yêu cầu đổi vai trò:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi gửi yêu cầu.', error: error.message });
    }
};

// 3. GET /api/role-requests/me — các yêu cầu của chính người dùng (JWT)
//    Chỉ trả về những yêu cầu người dùng CHƯA xóa khỏi danh sách của mình
//    (hidden_by_user = 0). Yêu cầu đã bị ẩn vẫn còn nguyên trong DB và
//    vẫn hiển thị đầy đủ cho quản trị viên ở GET /api/role-requests/all.
const getMyRequests = async (req, res) => {
    try {
        const userId = req.user?.userId;
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Không tìm thấy thông tin người dùng trong token.' });
        }

        const pool = await poolPromise;
        const result = await pool.request()
            .input('user_id', sql.Int, userId)
            .query(`
                SELECT rr.request_id,
                       rr.requested_role_id,
                       r.role_name   AS requested_role,
                       rr.reason,
                       rr.status,
                       CONVERT(varchar(19), rr.created_at, 120) AS created_at
                FROM dbo.role_requests rr
                INNER JOIN dbo.roles r ON rr.requested_role_id = r.role_id
                WHERE rr.user_id = @user_id
                  AND ISNULL(rr.hidden_by_user, 0) = 0
                ORDER BY rr.created_at DESC
            `);

        res.status(200).json({ success: true, count: result.recordset.length, data: result.recordset });
    } catch (error) {
        console.error('Lỗi khi lấy yêu cầu đổi vai trò:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải yêu cầu.', error: error.message });
    }
};

// 4. GET /api/role-requests/all — ADMIN: danh sách toàn bộ yêu cầu (filtre status)
//    QUAN TRỌNG: KHÔNG lọc hidden_by_user → yêu cầu người dùng tự xóa khỏi
//    danh sách của họ vẫn hiển thị đầy đủ ở đây (kèm cờ hidden_by_user để UI
//    gắn nhãn "Người dùng đã ẩn"). Chỉ khi Admin xóa thì bản ghi mới mất hẳn.
const getAllRequests = async (req, res) => {
    try {
        const { status } = req.query;
        const pool = await poolPromise;

        let query = `
            SELECT rr.request_id,
                   rr.user_id,
                   u.email,
                   ISNULL(u.full_name, u.email) AS full_name,
                   ISNULL(u.department, '')     AS department,
                   rr.requested_role_id,
                   r.role_name                  AS requested_role,
                   rr.reason,
                   rr.status,
                   ISNULL(rr.hidden_by_user, 0) AS hidden_by_user,
                   CONVERT(varchar(19), rr.created_at, 120) AS created_at
            FROM dbo.role_requests rr
            INNER JOIN dbo.users u ON rr.user_id = u.user_id
            INNER JOIN dbo.roles  r ON rr.requested_role_id = r.role_id
            WHERE 1=1
        `;
        const request = pool.request();

        if (status && status.toLowerCase() !== 'all') {
            query += ` AND rr.status = @status`;
            request.input('status', sql.VarChar, status);
        }

        query += ` ORDER BY rr.created_at DESC`;

        const result = await request.query(query);
        res.status(200).json({ success: true, count: result.recordset.length, data: result.recordset });
    } catch (error) {
        console.error('Lỗi khi lấy toàn bộ yêu cầu vai trò:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải yêu cầu.', error: error.message });
    }
};

// 5. GET /api/role-requests/pending-count 
const getPendingCount = async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .query(`SELECT COUNT(*) AS cnt FROM dbo.role_requests WHERE status = 'pending'`);
        res.status(200).json({ success: true, pending: result.recordset[0].cnt });
    } catch (error) {
        console.error('Lỗi khi lấy số lượng yêu cầu chờ duyệt:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống.', error: error.message });
    }
};

// 6. PUT /api/role-requests/:id/approve 
const approveRequest = async (req, res) => {
    try {
        const adminId = req.user?.userId;
        const requestId = parseInt(req.params.id, 10);
        if (!requestId) {
            return res.status(400).json({ success: false, message: 'ID yêu cầu không hợp lệ.' });
        }

        const pool = await poolPromise;

        // 1. Lấy yêu cầu đang chờ duyệt để biết user_id và requested_role_id + tên vai trò
        const row = await pool.request()
            .input('id', sql.Int, requestId)
            .query(`
                SELECT rr.user_id, rr.requested_role_id, ISNULL(r.role_name, '') AS role_name
                FROM dbo.role_requests rr
                LEFT JOIN dbo.roles r ON rr.requested_role_id = r.role_id
                WHERE rr.request_id = @id AND rr.status = 'pending'
            `);
        if (row.recordset.length === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu chờ duyệt.' });
        }
        const { user_id, requested_role_id, role_name } = row.recordset[0];
        const requestedRoleName = role_name || `Role #${requested_role_id}`;

        // 2. Cập nhật role_id trong bảng Users
        await pool.request()
            .input('user_id', sql.Int, user_id)
            .input('role_id', sql.Int, requested_role_id)
            .query(`UPDATE dbo.users SET role_id = @role_id WHERE user_id = @user_id`);

        // 3. Cập nhật trạng thái yêu cầu thành approved
        await pool.request()
            .input('id', sql.Int, requestId)
            .input('admin_id', sql.Int, adminId)
            .query(`
                UPDATE dbo.role_requests
                SET status = 'approved', approved_by = @admin_id, updated_at = GETDATE()
                WHERE request_id = @id
            `);

        // 4. Gửi thông báo cho user đã gửi yêu cầu
        const adminInfo = await getUserDisplayInfo(pool, adminId);
        const adminName = adminInfo.fullName || req.user?.fullName || req.user?.email || 'Quản trị viên';
        await createNotificationsSafe(pool, user_id, {
            senderUserId: adminId,
            type: NOTIFICATION_TYPES.PERMISSION_REQUEST_APPROVED,
            referenceType: REFERENCE_TYPES.PERMISSION_REQUEST,
            referenceId: requestId,
            title: 'Yêu cầu cấp quyền đã được duyệt',
            message: `Admin ${adminName} đã phê duyệt yêu cầu cấp quyền (${requestedRoleName}) của bạn.`,
        });

        res.status(200).json({ success: true, message: 'Đã phê duyệt yêu cầu cấp quyền thành công.' });
    } catch (error) {
        console.error('Lỗi khi duyệt yêu cau vai trò:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi duyệt yêu cau.', error: error.message });
    }
};

// 7. PUT /api/role-requests/:id/reject — ADMIN: respingere yêu cầu (cập nhật role_id trong Users)
const rejectRequest = async (req, res) => {
    try {
        const adminId = req.user?.userId;
        const requestId = parseInt(req.params.id, 10);
        if (!requestId) {
            return res.status(400).json({ success: false, message: 'ID yêu cầu không hợp lệ.' });
        }

        const pool = await poolPromise;
        const pendingRow = await pool.request()
            .input('id', sql.Int, requestId)
            .query(`
                SELECT rr.user_id, rr.requested_role_id, ISNULL(r.role_name, '') AS role_name
                FROM dbo.role_requests rr
                LEFT JOIN dbo.roles r ON rr.requested_role_id = r.role_id
                WHERE rr.request_id = @id AND rr.status = 'pending'
            `);
        if (pendingRow.recordset.length === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu chờ duyệt.' });
        }
        const { user_id } = pendingRow.recordset[0];

        const upd = await pool.request()
            .input('id', sql.Int, requestId)
            .input('admin_id', sql.Int, adminId)
            .query(`
                UPDATE dbo.role_requests
                SET status = 'rejected', approved_by = @admin_id, updated_at = GETDATE()
                WHERE request_id = @id AND status = 'pending'
            `);

        if (upd.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu chờ duyệt.' });
        }

        // Gửi thông báo từ chối cho user đã gửi yêu cầu
        const adminInfo = await getUserDisplayInfo(pool, adminId);
        const adminName = adminInfo.fullName || req.user?.fullName || req.user?.email || 'Quản trị viên';
        const rejectReason = String(req.body?.reason || req.body?.note || '').trim();
        await createNotificationsSafe(pool, user_id, {
            senderUserId: adminId,
            type: NOTIFICATION_TYPES.PERMISSION_REQUEST_REJECTED,
            referenceType: REFERENCE_TYPES.PERMISSION_REQUEST,
            referenceId: requestId,
            title: 'Yêu cầu cấp quyền bị từ chối',
            message: `Admin ${adminName} đã từ chối yêu cầu cấp quyền của bạn.${rejectReason ? ` Lý do: ${rejectReason}.` : ''}`,
        });

        res.status(200).json({ success: true, message: 'Đã từ chối yêu cầu cấp quyền.' });
    } catch (error) {
        console.error('Lỗi khi respinge yêu cau vai trò:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi respinge yêu cầu.', error: error.message });
    }
};

// 8. DELETE /api/role-requests/:id — XÓA yêu cầu cấp quyền
//    - NGƯỜI DÙNG (roleId != 1): chỉ XÓA MỀM (hidden_by_user = 1) yêu cầu của chính mình.
//      → Yêu cầu biến mất khỏi "Yêu cầu của tôi" nhưng vẫn hiển thị đầy đủ
//        cho quản trị viên ở /api/role-requests/all cho tới khi Admin xóa thật.
//    - ADMIN (roleId = 1): XÓA CỨNG bản ghi khỏi dbo.role_requests.
//    - Việc xóa/ẩn KHÔNG ảnh hưởng role hiện tại của user (dù request pending hay đã duyệt).
const deleteMyRequest = async (req, res) => {
    try {
        const userId = req.user?.userId;
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Không tìm thấy thông tin người dùng trong token.' });
        }

        const requestId = parseInt(req.params.id, 10);
        if (!requestId) {
            return res.status(400).json({ success: false, message: 'ID yêu cầu không hợp lệ.' });
        }

        const pool = await poolPromise;
        const isAdmin = isAdminRole(req.user);

        // 1) Quản trị viên: xóa vĩnh viễn (bản ghi mất khỏi cả trang Admin)
        if (isAdmin) {
            const del = await pool.request()
                .input('id', sql.Int, requestId)
                .query(`DELETE FROM dbo.role_requests WHERE request_id = @id`);

            if (del.rowsAffected[0] === 0) {
                return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu để xóa.' });
            }
            return res.status(200).json({
                success: true,
                permanent: true,
                message: 'Đã xóa vĩnh viễn yêu cầu.',
            });
        }

        // 2) Người dùng thường: chỉ ẩn khỏi danh sách của chính họ
        const upd = await pool.request()
            .input('id', sql.Int, requestId)
            .input('user_id', sql.Int, userId)
            .query(`
                UPDATE dbo.role_requests
                SET hidden_by_user = 1
                WHERE request_id = @id
                  AND user_id = @user_id
                  AND ISNULL(hidden_by_user, 0) = 0
            `);

        if (upd.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu để xóa.' });
        }
        return res.status(200).json({
            success: true,
            permanent: false,
            message: 'Đã xóa khỏi danh sách của bạn (quản trị viên vẫn xem được yêu cầu này).',
        });
    } catch (error) {
        console.error('Lỗi khi xóa yêu cầu vai trò:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xóa yêu cầu.', error: error.message });
    }
};

module.exports = { getRoles, createRoleRequest, getMyRequests, getAllRequests, getPendingCount, approveRequest, rejectRequest, deleteMyRequest };

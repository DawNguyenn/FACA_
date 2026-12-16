const { poolPromise, sql } = require('../config/db');
const { ensureUserProfileColumns } = require('../utils/ensureUserProfileColumns');
const { isAdmin } = require('../utils/roles');

const VALID_STATUSES = ['active', 'inactive', 'blocked'];
const VALID_LANGUAGES = ['vi', 'en', 'ko'];
const EMPLOYEE_CODE_REGEX = /^[A-Z]{2}\d{4,6}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SELECT_COLUMNS = `
    u.user_id AS user_id,
    u.full_name,
    u.email,
    u.employee_code,
    u.role_id,
    r.role_name,
    u.department,
    u.is_active,
    u.status,
    ISNULL(u.avatar_url, '') AS avatar_url,
    ISNULL(u.cover_url, '') AS cover_url,
    ISNULL(u.language, 'vi') AS language,
    u.created_at,
    u.last_login_at
`;

const formatUser = (u) => ({
    user_id: u.user_id,
    full_name: u.full_name || '',
    email: u.email || '',
    employee_code: u.employee_code || '',
    role_id: u.role_id || null,
    role_name: u.role_name || '',
    department: u.department || '',
    is_active: u.is_active !== undefined ? u.is_active : true,
    status: u.status || 'active',
    avatar_url: u.avatar_url || '',
    cover_url: u.cover_url || '',
    language: u.language || 'vi',
    created_at: u.created_at || null,
    last_login_at: u.last_login_at || null,
});

const formatPublicUser = (u) => ({
    user_id: u.user_id,
    full_name: u.full_name || '',
    email: u.email || '',
    employee_code: u.employee_code || '',
    role_id: u.role_id || null,
    role_name: u.role_name || '',
    department: u.department || '',
    is_active: u.is_active !== undefined ? u.is_active : true,
    status: u.status || 'active',
    avatar_url: u.avatar_url || '',
    cover_url: u.cover_url || '',
    created_at: u.created_at || null,
    last_login_at: u.last_login_at || null,
});

const getAuthUserId = (req) => req.user?.userId ?? req.user?.id ?? req.user?.user_id;

const normalizeEmployeeCode = (code) => {
    if (code === undefined || code === null) return null;
    const trimmed = String(code).trim().toUpperCase();
    return trimmed || '';
};

const isValidEmployeeCode = (code) => !code || EMPLOYEE_CODE_REGEX.test(code);

async function findRoleId(roleName) {
    if (!roleName) return null;
    const pool = await poolPromise;
    const result = await pool.request()
        .input('role_name', sql.NVarChar, String(roleName).trim())
        .query('SELECT role_id FROM dbo.roles WHERE LOWER(LTRIM(RTRIM(role_name))) = LOWER(@role_name)');
    return result.recordset.length ? result.recordset[0].role_id : null;
}

async function getUserRowById(id) {
    const pool = await poolPromise;
    await ensureUserProfileColumns(pool);
    const result = await pool.request()
        .input('id', sql.Int, id)
        .query(`
            SELECT ${SELECT_COLUMNS}
            FROM dbo.users u
            LEFT JOIN dbo.roles r ON u.role_id = r.role_id
            WHERE u.user_id = @id
        `);
    return result.recordset[0] ? formatUser(result.recordset[0]) : null;
}

async function checkDuplicates({ email, employeeCode, excludeUserId = null }) {
    const pool = await poolPromise;

    if (email) {
        const reqEmail = pool.request().input('email', sql.VarChar, email);
        let sqlEmail = 'SELECT user_id FROM dbo.users WHERE email = @email';
        if (excludeUserId) {
            sqlEmail += ' AND user_id <> @id';
            reqEmail.input('id', sql.Int, excludeUserId);
        }
        const emailRes = await reqEmail.query(sqlEmail);
        if (emailRes.recordset.length) {
            return 'Email này đã được sử dụng.';
        }
    }

    if (employeeCode) {
        const reqEmp = pool.request().input('employee_code', sql.VarChar, employeeCode);
        let sqlEmp = 'SELECT user_id FROM dbo.users WHERE employee_code = @employee_code';
        if (excludeUserId) {
            sqlEmp += ' AND user_id <> @id';
            reqEmp.input('id', sql.Int, excludeUserId);
        }
        const empRes = await reqEmp.query(sqlEmp);
        if (empRes.recordset.length) {
            return 'Mã nhân viên này đã được sử dụng.';
        }
    }

    return null;
}

async function queryUsersList({ search, role, status }, includeDepartmentSearch = false) {
    const pool = await poolPromise;
    await ensureUserProfileColumns(pool);
    let query = `
        SELECT ${SELECT_COLUMNS}
        FROM dbo.users u
        LEFT JOIN dbo.roles r ON u.role_id = r.role_id
        WHERE 1=1
    `;
    const request = pool.request();

    if (search) {
        const searchFields = includeDepartmentSearch
            ? '(u.full_name LIKE @search OR u.email LIKE @search OR u.employee_code LIKE @search OR u.department LIKE @search)'
            : '(u.full_name LIKE @search OR u.email LIKE @search OR u.employee_code LIKE @search)';
        query += ` AND ${searchFields}`;
        request.input('search', sql.NVarChar, `%${search}%`);
    }
    if (role && role !== 'All') {
        query += ' AND r.role_name = @role';
        request.input('role', sql.NVarChar, role);
    }
    if (status && status !== 'All') {
        query += ' AND u.is_active = @status';
        request.input('status', sql.Bit, status === 'active' ? 1 : 0);
    }

    query += ' ORDER BY u.created_at DESC, u.user_id DESC';
    const result = await request.query(query);
    return result.recordset.map(formatUser);
}

// 1. GET /api/users (hỗ trợ tìm kiếm theo họ tên, email, mã nhân viên và bộ phận)
const getUsers = async (req, res) => {
    try {
        const users = await queryUsersList(req.query, true);
        const data = isAdmin(req.user) ? users : users.map(formatPublicUser);
        res.status(200).json({ success: true, count: data.length, data });
    } catch (error) {
        console.error('getUsers error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải danh sách người dùng.' });
    }
};

// 1b. GET /api/admin/users
const getAdminUsers = async (req, res) => {
    try {
        const users = await queryUsersList(req.query, true);
        res.status(200).json({ success: true, count: users.length, data: users });
    } catch (error) {
        console.error('getAdminUsers error:', error);
        res.status(500).json({ success: false, message: 'Lỗi kết nối cơ sở dữ liệu khi tải danh sách người dùng.' });
    }
};

// 1c. GET /api/users/me — Lấy thông tin cá nhân của user đang đăng nhập từ JWT
const getMyProfile = async (req, res) => {
    try {
        const userId = getAuthUserId(req);
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Không tìm thấy thông tin người dùng trong token.' });
        }

        const user = await getUserRowById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        res.status(200).json({ success: true, data: user, user });
    } catch (error) {
        console.error('getMyProfile error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tải thông tin cá nhân.' });
    }
};

// 2. GET /api/users/:id
const getUserById = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) {
            return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
        }

        const user = await getUserRowById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }
        const data = isAdmin(req.user) || getAuthUserId(req) === id ? user : formatPublicUser(user);
        res.status(200).json({ success: true, data });
    } catch (error) {
        console.error('getUserById error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống.' });
    }
};

// 2b. PUT /api/admin/users/:id/toggle-lock
const toggleUserLock = async (req, res) => {
    try {
        const userId = parseInt(req.params.id, 10);
        if (isNaN(userId)) {
            return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
        }
        if (getAuthUserId(req) === userId) {
            return res.status(400).json({ success: false, message: 'Không thể khóa tài khoản của chính mình.' });
        }

        const { is_active } = req.body;
        if (is_active === undefined || is_active === null) {
            return res.status(400).json({ success: false, message: 'Thiếu tham số is_active.' });
        }

        const pool = await poolPromise;
        const activeBit = is_active ? 1 : 0;

        const upd = await pool.request()
            .input('user_id', sql.Int, userId)
            .input('is_active', sql.Bit, activeBit)
            .query(`
                UPDATE dbo.users
                SET is_active = @is_active,
                    status = CASE WHEN @is_active = 1 THEN 'active' ELSE 'inactive' END
                WHERE user_id = @user_id
            `);

        if (upd.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng để cập nhật.' });
        }

        const updated = await getUserRowById(userId);
        res.status(200).json({
            success: true,
            message: is_active ? 'Đã mở khóa tài khoản.' : 'Đã khóa tài khoản.',
            data: updated,
        });
    } catch (error) {
        console.error('toggleUserLock error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi cập nhật trạng thái tài khoản.' });
    }
};

// 3. POST /api/users
const createUser = async (req, res) => {
    try {
        const {
            full_name: name,
            email,
            employee_code: rawEmpCode,
            role_name: role,
            department,
            status,
            avatar_url: avatarUrl,
        } = req.body || {};

        const employeeCode = normalizeEmployeeCode(rawEmpCode) || '';
        const finalStatus = VALID_STATUSES.includes(status) ? status : 'active';

        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: 'Tên người dùng là bắt buộc.' });
        }
        if (!email || !EMAIL_REGEX.test(email)) {
            return res.status(400).json({ success: false, message: 'Email không hợp lệ.' });
        }
        if (!isValidEmployeeCode(employeeCode)) {
            return res.status(400).json({ success: false, message: 'Mã nhân viên không hợp lệ (ví dụ: VH50534, KR50534).' });
        }

        const roleId = await findRoleId(role);
        if (!roleId) {
            return res.status(400).json({ success: false, message: `Vai trò "${role}" không tồn tại.` });
        }

        const duplicateMsg = await checkDuplicates({ email, employeeCode });
        if (duplicateMsg) {
            return res.status(409).json({ success: false, message: duplicateMsg });
        }

        const pool = await poolPromise;
        const ins = await pool.request()
            .input('email', sql.VarChar, email.trim())
            .input('full_name', sql.NVarChar, name.trim())
            .input('employee_code', sql.VarChar, employeeCode || null)
            .input('department', sql.NVarChar, department || '')
            .input('role_id', sql.Int, roleId)
            .input('status', sql.VarChar, finalStatus)
            .input('avatar_url', sql.VarChar, avatarUrl || '')
            .query(`
                INSERT INTO dbo.users
                    (email, full_name, employee_code, department, role_id, is_active, status, avatar_url, created_at)
                OUTPUT INSERTED.user_id
                VALUES
                    (@email, @full_name, @employee_code, @department, @role_id,
                     CASE WHEN @status = 'blocked' THEN 0 ELSE 1 END,
                     @status, @avatar_url, GETDATE())
            `);

        const created = await getUserRowById(ins.recordset[0].user_id);
        res.status(201).json({ success: true, message: 'Tạo người dùng thành công!', data: created });
    } catch (error) {
        console.error('createUser error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi tạo người dùng.' });
    }
};

// 4. PUT /api/users/:id
const updateUser = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) {
            return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
        }

        const existing = await getUserRowById(id);
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng để cập nhật.' });
        }

        const body = req.body || {};
        const name = body.full_name ?? existing.full_name;
        const email = body.email ?? existing.email;
        const normalizedEmp = normalizeEmployeeCode(body.employee_code);
        const employeeCode = normalizedEmp !== null ? normalizedEmp : existing.employee_code;
        const role = body.role_name ?? existing.role_name;
        const department = body.department ?? existing.department;
        const status = VALID_STATUSES.includes(body.status) ? body.status : existing.status;
        const avatarUrl = body.avatar_url !== undefined ? body.avatar_url : existing.avatar_url;

        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: 'Tên người dùng là bắt buộc.' });
        }
        if (!email || !EMAIL_REGEX.test(email)) {
            return res.status(400).json({ success: false, message: 'Email không hợp lệ.' });
        }
        if (!isValidEmployeeCode(employeeCode)) {
            return res.status(400).json({ success: false, message: 'Mã nhân viên không hợp lệ (ví dụ: VH50534, KR50534).' });
        }

        const roleId = await findRoleId(role);
        if (!roleId) {
            return res.status(400).json({ success: false, message: `Vai trò "${role}" không tồn tại.` });
        }

        const duplicateMsg = await checkDuplicates({ email, employeeCode, excludeUserId: id });
        if (duplicateMsg) {
            return res.status(409).json({ success: false, message: duplicateMsg });
        }

        const pool = await poolPromise;
        const upd = await pool.request()
            .input('id', sql.Int, id)
            .input('email', sql.VarChar, email.trim())
            .input('full_name', sql.NVarChar, name.trim())
            .input('employee_code', sql.VarChar, employeeCode || null)
            .input('department', sql.NVarChar, department || '')
            .input('role_id', sql.Int, roleId)
            .input('status', sql.VarChar, status)
            .input('avatar_url', sql.VarChar, avatarUrl || '')
            .query(`
                UPDATE dbo.users
                SET email = @email,
                    full_name = @full_name,
                    employee_code = @employee_code,
                    department = @department,
                    role_id = @role_id,
                    status = @status,
                    avatar_url = @avatar_url,
                    is_active = CASE WHEN @status = 'blocked' THEN 0 ELSE 1 END
                WHERE user_id = @id
            `);

        if (upd.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng để cập nhật.' });
        }

        const updated = await getUserRowById(id);
        res.status(200).json({ success: true, message: 'Cập nhật người dùng thành công!', data: updated });
    } catch (error) {
        console.error('updateUser error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi cập nhật người dùng.' });
    }
};

// 5. DELETE /api/users/:id
const deleteUser = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) {
            return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
        }

        const pool = await poolPromise;
        const del = await pool.request()
            .input('id', sql.Int, id)
            .query('DELETE FROM dbo.users WHERE user_id = @id');

        if (del.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng để xóa.' });
        }

        res.status(200).json({ success: true, message: 'Xóa người dùng thành công!' });
    } catch (error) {
        console.error('deleteUser error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xóa người dùng.' });
    }
};

// 6. PUT /api/users/me
const updateMyProfile = async (req, res) => {
    try {
        const userId = getAuthUserId(req);
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Không tìm thấy thông tin người dùng trong token.' });
        }

        const { full_name, employee_code, department, avatar_url, cover_url, language } = req.body || {};
        const normalizedEmp = normalizeEmployeeCode(employee_code);

        if (full_name !== undefined && !String(full_name).trim()) {
            return res.status(400).json({ success: false, message: 'Họ và tên không được để trống.' });
        }
        if (!isValidEmployeeCode(normalizedEmp)) {
            return res.status(400).json({ success: false, message: 'Mã nhân viên không hợp lệ (ví dụ: VH50534, KR50534).' });
        }
        if (language !== undefined && language !== null && !VALID_LANGUAGES.includes(language)) {
            return res.status(400).json({
                success: false,
                message: `Ngôn ngữ không được hỗ trợ. Các ngôn ngữ khả dụng: ${VALID_LANGUAGES.join(', ')}.`,
            });
        }
        if (avatar_url && String(avatar_url).length > 2048) {
            return res.status(400).json({ success: false, message: 'Đường dẫn ảnh đại diện không hợp lệ.' });
        }
        if (cover_url && String(cover_url).length > 500) {
            return res.status(400).json({ success: false, message: 'Đường dẫn ảnh bìa không hợp lệ (tối đa 500 ký tự).' });
        }

        if (normalizedEmp) {
            const duplicateMsg = await checkDuplicates({ employeeCode: normalizedEmp, excludeUserId: userId });
            if (duplicateMsg) {
                return res.status(409).json({ success: false, message: duplicateMsg });
            }
        }

        const hasAvatarUrl = avatar_url !== undefined ? 1 : 0;
        const cleanAvatarUrl =
            avatar_url !== undefined && avatar_url !== null && String(avatar_url).trim() !== ''
                ? String(avatar_url).trim()
                : null;
        const hasCoverUrl = cover_url !== undefined ? 1 : 0;
        const cleanCoverUrl =
            cover_url !== undefined && cover_url !== null && String(cover_url).trim() !== ''
                ? String(cover_url).trim()
                : null;

        if (cleanCoverUrl && /^blob:/i.test(cleanCoverUrl)) {
            return res.status(400).json({
                success: false,
                message: 'Không được phép lưu đường dẫn ảnh bìa dạng blob:. Vui lòng tải ảnh lên máy chủ.',
            });
        }

        const pool = await poolPromise;
        await ensureUserProfileColumns(pool);
        const upd = await pool.request()
            .input('user_id', sql.Int, userId)
            .input('full_name', sql.NVarChar, full_name !== undefined ? String(full_name).trim() : null)
            .input('employee_code', sql.VarChar, normalizedEmp !== null ? (normalizedEmp || null) : null)
            .input('department', sql.NVarChar, department !== undefined ? String(department).trim() : null)
            .input('has_avatar_url', sql.Bit, hasAvatarUrl)
            .input('avatar_url', sql.NVarChar, cleanAvatarUrl)
            .input('has_cover_url', sql.Bit, hasCoverUrl)
            .input('cover_url', sql.NVarChar(500), cleanCoverUrl)
            .input('language', sql.VarChar, language !== undefined && language !== null ? String(language) : null)
            .query(`
                UPDATE dbo.users
                SET full_name     = COALESCE(@full_name, full_name),
                    employee_code = COALESCE(@employee_code, employee_code),
                    department    = COALESCE(@department, department),
                    avatar_url    = CASE WHEN @has_avatar_url = 1 THEN @avatar_url ELSE avatar_url END,
                    cover_url     = CASE WHEN @has_cover_url = 1 THEN @cover_url ELSE cover_url END,
                    language      = COALESCE(@language, language)
                WHERE user_id = @user_id
            `);

        if (upd.rowsAffected[0] === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng để cập nhật.' });
        }

        const updated = await getUserRowById(userId);
        res.status(200).json({
            success: true,
            message: 'Cập nhật thông tin cá nhân thành công!',
            data: updated,
            user: updated,
        });
    } catch (error) {
        console.error('updateMyProfile error:', error);
        res.status(500).json({ success: false, message: 'Lỗi hệ thống khi cập nhật thông tin cá nhân.' });
    }
};

// 7. POST /api/users/me/cover-upload
const uploadMyCoverImage = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng chọn file ảnh bìa để tải lên.',
            });
        }
        const version = Date.now();
        const imageUrl = `/uploads/covers/${req.file.filename}?v=${version}`;
        return res.json({
            success: true,
            message: 'Tải ảnh bìa thành công.',
            imageUrl,
            filename: req.file.filename,
            version,
        });
    } catch (error) {
        console.error('uploadMyCoverImage error:', error);
        return res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi tải ảnh bìa lên máy chủ.',
        });
    }
};

module.exports = {
    getUsers,
    getAdminUsers,
    toggleUserLock,
    getMyProfile,
    getUserById,
    createUser,
    updateUser,
    deleteUser,
    updateMyProfile,
    uploadMyCoverImage,
};
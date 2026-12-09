// ================================================================
//  roles.js — Hằng số & Helper phân quyền (RBAC) tập trung
//  Khớp trực tiếp bảng dbo.roles trong FACA_DB:
//    1 = Admin     (Quản trị viên toàn hệ thống — luôn bypass)
//    2 = PM        (Leader / Part Leader — duyệt yêu cầu cấp NVL)
//    3 = WareHouse (Kho & Lab — chỉnh sửa dữ liệu Kho, Lab, LeftOver)
//    4 = Engineer  (Kỹ sư)
//    5 = QA        (Kiểm soát chất lượng)
//    6 = User      (Người dùng thông thường)
// ================================================================

const ROLES = Object.freeze({
    ADMIN: 1,
    PM: 2,
    WAREHOUSE: 3,
    ENGINEER: 4,
    QA: 5,
    USER: 6,
});

const ROLE_NAMES = Object.freeze({
    [ROLES.ADMIN]: 'Admin',
    [ROLES.PM]: 'PM',
    [ROLES.WAREHOUSE]: 'WareHouse',
    [ROLES.ENGINEER]: 'Engineer',
    [ROLES.QA]: 'QA',
    [ROLES.USER]: 'User',
});

const ROLE_NAME_TO_ID = Object.freeze({
    admin: ROLES.ADMIN,
    administrator: ROLES.ADMIN,
    pm: ROLES.PM,
    'part leader': ROLES.PM,
    leader: ROLES.PM,
    warehouse: ROLES.WAREHOUSE,
    wh: ROLES.WAREHOUSE,
    'warehouse/lab': ROLES.WAREHOUSE,
    lab: ROLES.WAREHOUSE,
    engineer: ROLES.ENGINEER,
    qa: ROLES.QA,
    qc: ROLES.QA,
    user: ROLES.USER,
});

const ADMIN_ROLES = Object.freeze([ROLES.ADMIN]);
const PM_APPROVAL_ROLES = Object.freeze([ROLES.ADMIN, ROLES.PM]);
const WAREHOUSE_LAB_ROLES = Object.freeze([ROLES.ADMIN, ROLES.WAREHOUSE]);

/**
 * Chuẩn hóa tên role hoặc role_id về chuỗi thường thống nhất:
 * 'admin' | 'pm' | 'warehouse' | 'engineer' | 'qa' | 'user' | ''
 * Xử lý an toàn giá trị 'WareHouse' (chữ H viết hoa trong DB) và các alias phổ biến.
 */
function normalizeRole(role) {
    if (role === null || role === undefined) return '';
    if (typeof role === 'number') {
        return ROLE_NAMES[role] ? ROLE_NAMES[role].toLowerCase() : '';
    }
    const raw = String(role).trim().toLowerCase();
    if (!raw) return '';

    const numericId = Number(raw);
    if (!Number.isNaN(numericId) && ROLE_NAMES[numericId]) {
        return ROLE_NAMES[numericId].toLowerCase();
    }

    if (ROLE_NAME_TO_ID[raw]) {
        return ROLE_NAMES[ROLE_NAME_TO_ID[raw]].toLowerCase();
    }

    if (raw.includes('warehouse')) return 'warehouse';
    return raw;
}

/**
 * Trích xuất role_id số từ user / actor object (hỗ trợ cả snake_case và camelCase).
 * Fallback sang role_name nếu role_id chưa có.
 */
function getUserRoleId(user) {
    if (!user) return null;
    const rawId = user.role_id ?? user.roleId ?? user.RoleId ?? user.RoleID ?? user.roleid;
    if (rawId !== undefined && rawId !== null && rawId !== '') {
        const parsed = Number(rawId);
        if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }

    const rawName = user.role_name ?? user.roleName ?? user.RoleName ?? user.role;
    const normalized = normalizeRole(rawName);
    return normalized && ROLE_NAME_TO_ID[normalized] ? ROLE_NAME_TO_ID[normalized] : null;
}

/**
 * Kiểm tra user có phải Admin (role_id = 1) hay không.
 */
function isAdmin(user) {
    return getUserRoleId(user) === ROLES.ADMIN;
}

/**
 * Kiểm tra quyền của user so với danh sách role cho phép (hỗ trợ cả role_id và tên role).
 * Lưu ý nghiệp vụ: Admin luôn bypass các kiểm tra quyền thông thường.
 */
function hasPermission(user, allowedRoles = []) {
    const roleId = getUserRoleId(user);
    if (!roleId) return false;
    if (roleId === ROLES.ADMIN) return true;

    const normalizedUserRole = normalizeRole(roleId);
    return allowedRoles.some((allowed) => {
        if (typeof allowed === 'number') return roleId === allowed;
        const allowedNorm = normalizeRole(allowed);
        const allowedId = ROLE_NAME_TO_ID[allowedNorm];
        return (allowedId && roleId === allowedId) || (allowedNorm && normalizedUserRole === allowedNorm);
    });
}

/**
 * Quyền phê duyệt yêu cầu cấp nguyên vật liệu (PM = 2, Admin = 1).
 */
function canApproveMaterialRequest(user) {
    return hasPermission(user, PM_APPROVAL_ROLES);
}

/**
 * Quyền chỉnh sửa dữ liệu Kho / Lab / LeftOver (WareHouse = 3, Admin = 1).
 */
function canEditWarehouseLab(user) {
    return hasPermission(user, WAREHOUSE_LAB_ROLES);
}

module.exports = {
    ROLES,
    ROLE_NAMES,
    ROLE_NAME_TO_ID,
    ADMIN_ROLES,
    PM_APPROVAL_ROLES,
    WAREHOUSE_LAB_ROLES,
    normalizeRole,
    getUserRoleId,
    isAdmin,
    hasPermission,
    canApproveMaterialRequest,
    canEditWarehouseLab,
};

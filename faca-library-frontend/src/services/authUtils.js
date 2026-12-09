/**
 * Auth utilities — Hằng số & Helper phân quyền (RBAC) tập trung cho Frontend.
 * Đồng bộ 1-1 với Backend (src/utils/roles.js) và bảng dbo.roles trong FACA_DB:
 *   1 = Admin     (Quản trị viên toàn hệ thống — luôn bypass)
 *   2 = PM        (Leader / Part Leader — duyệt yêu cầu cấp nguyên vật liệu)
 *   3 = WareHouse (Kho & Lab — chỉnh sửa dữ liệu Kho, Lab, LeftOver)
 *   4 = Engineer  (Kỹ sư)
 *   5 = QA        (Kiểm soát chất lượng)
 *   6 = User      (Người dùng thông thường)
 */

export const ROLE_ID = Object.freeze({
    ADMIN: 1,
    PM: 2,
    WAREHOUSE: 3,
    ENGINEER: 4,
    QA: 5,
    USER: 6,
});

// Alias thống nhất tên với Backend
export const ROLES = ROLE_ID;

export const ROLE_NAME = Object.freeze({
    [ROLE_ID.ADMIN]: 'Admin',
    [ROLE_ID.PM]: 'PM',
    [ROLE_ID.WAREHOUSE]: 'WareHouse',
    [ROLE_ID.ENGINEER]: 'Engineer',
    [ROLE_ID.QA]: 'QA',
    [ROLE_ID.USER]: 'User',
});

// Reverse map: tên role chuẩn hóa (lowercase) → role_id
const ROLE_NAME_MAP = Object.freeze({
    admin: ROLE_ID.ADMIN,
    administrator: ROLE_ID.ADMIN,
    pm: ROLE_ID.PM,
    'part leader': ROLE_ID.PM,
    leader: ROLE_ID.PM,
    warehouse: ROLE_ID.WAREHOUSE,
    wh: ROLE_ID.WAREHOUSE,
    'warehouse/lab': ROLE_ID.WAREHOUSE,
    lab: ROLE_ID.WAREHOUSE,
    engineer: ROLE_ID.ENGINEER,
    qa: ROLE_ID.QA,
    qc: ROLE_ID.QA,
    user: ROLE_ID.USER,
});

export const ADMIN_ROLES = Object.freeze([ROLE_ID.ADMIN]);
export const PM_APPROVAL_ROLES = Object.freeze([ROLE_ID.ADMIN, ROLE_ID.PM]);
export const WAREHOUSE_LAB_ROLES = Object.freeze([ROLE_ID.ADMIN, ROLE_ID.WAREHOUSE]);

/**
 * Chuẩn hóa tên role hoặc role_id về chuỗi thường thống nhất:
 * 'admin' | 'pm' | 'warehouse' | 'engineer' | 'qa' | 'user' | ''
 * Xử lý an toàn giá trị 'WareHouse' (chữ H viết hoa trong DB).
 */
export const normalizeRole = (role) => {
    if (role === null || role === undefined) return '';
    if (typeof role === 'number') {
        return ROLE_NAME[role] ? ROLE_NAME[role].toLowerCase() : '';
    }
    const raw = String(role).trim().toLowerCase();
    if (!raw) return '';

    const numericId = Number(raw);
    if (!Number.isNaN(numericId) && ROLE_NAME[numericId]) {
        return ROLE_NAME[numericId].toLowerCase();
    }

    if (ROLE_NAME_MAP[raw]) {
        return ROLE_NAME[ROLE_NAME_MAP[raw]].toLowerCase();
    }

    if (raw.includes('warehouse')) return 'warehouse';
    return raw;
};

/**
 * Read and parse the current user object from localStorage.
 * @returns {object|null}
 */
export const getCurrentUser = () => {
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

/**
 * Extract the numeric role_id from the user object,
 * supporting all field-name variants used across the codebase.
 * @param {object|null} user
 * @returns {number|null}
 */
export const getUserRoleId = (user = null) => {
    if (!user) return null;
    const id = user.role_id ?? user.roleId ?? user.RoleId ?? user.RoleID ?? user.roleid;
    if (typeof id === 'number' && !Number.isNaN(id)) return id;
    if (typeof id === 'string' && id.trim() !== '') {
        const n = parseInt(id, 10);
        if (!Number.isNaN(n)) return n;
    }
    const rawName = user.role_name ?? user.roleName ?? user.RoleName ?? user.role;
    const normalized = normalizeRole(rawName);
    return normalized && ROLE_NAME_MAP[normalized] ? ROLE_NAME_MAP[normalized] : null;
};

/**
 * Check whether a given user object has permission for any of allowedRoles.
 * Admin (role_id === 1) ALWAYS bypasses normal permission checks.
 * @param {object|null} user
 * @param {Array<number|string>} allowedRoles
 * @returns {boolean}
 */
export const hasPermission = (user, allowedRoles = []) => {
    const roleId = getUserRoleId(user);
    if (!roleId) return false;
    if (roleId === ROLE_ID.ADMIN) return true;

    const normalizedUserRole = normalizeRole(roleId);
    return allowedRoles.some((allowed) => {
        if (typeof allowed === 'number') return roleId === allowed;
        const allowedNorm = normalizeRole(allowed);
        const allowedId = ROLE_NAME_MAP[allowedNorm];
        return (allowedId && roleId === allowedId) || (allowedNorm && normalizedUserRole === allowedNorm);
    });
};

/**
 * Check whether a given user object is an Admin (role_id === 1).
 * @param {object|null} user
 * @returns {boolean}
 */
export const isAdminUser = (user) => getUserRoleId(user) === ROLE_ID.ADMIN;

/**
 * Check whether the current logged-in user is an Admin (role_id === 1).
 * @returns {boolean}
 */
export const isAdmin = () => isAdminUser(getCurrentUser());

/**
 * Check whether the current user belongs to one of the allowed roles (Admin bypasses).
 * @param {Array<number|string>} roles
 * @returns {boolean}
 */
export const hasRole = (roles = []) => hasPermission(getCurrentUser(), roles);

/**
 * Quyền phê duyệt yêu cầu cấp nguyên vật liệu: PM (2) và Admin (1).
 * @param {object|null} user
 * @returns {boolean}
 */
export const canApproveMaterialRequestUser = (user) => hasPermission(user, PM_APPROVAL_ROLES);

export const canApproveMaterialRequest = () => canApproveMaterialRequestUser(getCurrentUser());

/**
 * Quyền chỉnh sửa dữ liệu Kho / Lab / LeftOver: WareHouse (3) và Admin (1).
 * @param {object|null} user
 * @returns {boolean}
 */
export const canEditWarehouseUser = (user) => hasPermission(user, WAREHOUSE_LAB_ROLES);

export const canEditWarehouse = () => canEditWarehouseUser(getCurrentUser());

// Alias rõ nghĩa cho các màn hình Lab & LeftOver
export const canEditWarehouseLabUser = canEditWarehouseUser;
export const canEditWarehouseLab = canEditWarehouse;

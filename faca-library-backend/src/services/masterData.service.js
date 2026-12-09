// ============================================================================
// services/masterData.service.js
// Dich vu danh muc Master Data tap trung (Projects, Builds, Vendors, Materials,
// issue_categories, roles) kem bo nho dem ngan han (in-memory TTL cache).
// Tu dong xoa cache qua invalidateMasterDataCache() sau khi chay ETL hoac
// khi co thao tac them/sua danh muc.
// ============================================================================
const { poolPromise } = require('../config/db');

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 phut

const cacheStore = new Map(); // key -> { data, expiresAt }

const getCached = (key) => {
    const entry = cacheStore.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        cacheStore.delete(key);
        return null;
    }
    return entry.data;
};

const setCached = (key, data, ttlMs = DEFAULT_TTL_MS) => {
    cacheStore.set(key, { data, expiresAt: Date.now() + ttlMs });
    return data;
};

/**
 * Xoa cache danh muc Master Data (goi sau khi chay ETL hoac khi them/sua danh muc).
 * Truyen mang keys de xoa cu the (vd ['projects', 'builds']), hoac khong truyen de xoa tat ca.
 */
function invalidateMasterDataCache(keys = null) {
    if (!keys) {
        cacheStore.clear();
        return;
    }
    const list = Array.isArray(keys) ? keys : [keys];
    for (const k of list) {
        cacheStore.delete(String(k).toLowerCase());
    }
}

async function getProjects({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
        const hit = getCached('projects');
        if (hit) return hit;
    }
    const pool = await poolPromise;
    const res = await pool.request().query(`
        SELECT ProjectID, ProjectCode, ProjectName
        FROM dbo.Projects
        ORDER BY ProjectCode ASC, ProjectID DESC;
    `);
    return setCached('projects', res.recordset || []);
}

async function getBuilds({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
        const hit = getCached('builds');
        if (hit) return hit;
    }
    const pool = await poolPromise;
    const res = await pool.request().query(`
        SELECT b.BuildID, b.BuildCode, b.ProjectID, p.ProjectCode, p.ProjectName
        FROM dbo.Builds b
        INNER JOIN dbo.Projects p ON p.ProjectID = b.ProjectID
        ORDER BY b.BuildCode ASC, b.BuildID DESC;
    `);
    return setCached('builds', res.recordset || []);
}

async function getVendors({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
        const hit = getCached('vendors');
        if (hit) return hit;
    }
    const pool = await poolPromise;
    const res = await pool.request().query(`
        SELECT VendorId AS VendorID, VendorName, Country, IsActive
        FROM dbo.Vendors
        ORDER BY VendorName ASC, VendorId DESC;
    `);
    return setCached('vendors', res.recordset || []);
}

async function getMaterials({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
        const hit = getCached('materials');
        if (hit) return hit;
    }
    const pool = await poolPromise;
    const res = await pool.request().query(`
        SELECT m.MaterialID, m.MaterialName, m.Description, m.Config, m.VendorID, v.VendorName
        FROM dbo.Materials m
        LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID
        ORDER BY m.MaterialName ASC, m.MaterialID DESC;
    `);
    return setCached('materials', res.recordset || []);
}

async function getIssueCategories({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
        const hit = getCached('issue_categories');
        if (hit) return hit;
    }
    const pool = await poolPromise;
    const res = await pool.request().query(`
        SELECT category_id, category_name
        FROM dbo.issue_categories
        ORDER BY category_id ASC;
    `);
    return setCached('issue_categories', res.recordset || []);
}

async function getRoles({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
        const hit = getCached('roles');
        if (hit) return hit;
    }
    const pool = await poolPromise;
    const res = await pool.request().query(`
        SELECT role_id AS id, role_name AS name, role_id, role_name
        FROM dbo.roles
        ORDER BY role_id ASC;
    `);
    return setCached('roles', res.recordset || []);
}

module.exports = {
    getProjects,
    getBuilds,
    getVendors,
    getMaterials,
    getIssueCategories,
    getRoles,
    invalidateMasterDataCache,
    DEFAULT_TTL_MS,
};

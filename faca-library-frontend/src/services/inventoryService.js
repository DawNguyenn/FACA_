import apiClient from './apiClient';

/**
 * Upload an Excel file for background processing.
 *
 * @param {File} file — the .xlsx file selected by the user
 * @returns {Promise<{success, importId, status}>}
 */
export const importExcelFile = async (file) => {
    const formData = new FormData();
    formData.append('file', file);

    const { data } = await apiClient.post('/inventory/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
};

/**
 * Poll the import status by importId.
 *
 * @param {string|number} importId
 * @returns {Promise<{importId, fileName, status, totalRows, errorRows}>}
 */
export const getImportStatus = async (importId) => {
    const { data } = await apiClient.get(`/inventory/import/${importId}/status`);
    return data;
};

/**
 * Fetch failed-row diagnostics for a completed import.
 *
 * @param {string|number} importId
 * @returns {Promise<{importId, errorCount, errors}>}
 */
export const getImportErrors = async (importId) => {
    const { data } = await apiClient.get(`/inventory/import/${importId}/errors`);
    return data;
};

/**
 * Fetch the inventory lots list (for useQuery key ['inventoryList']).
 * This is used by the parent page to display inventory data
 * and is invalidated after a successful import.
 *
 * @param {Object} [params] — optional query params { search, project, material }
 * @returns {Promise<Array>} inventory lots
 */
export const getInventoryLots = async (params = {}) => {
    const { data } = await apiClient.get('/inventory', { params });
    return data.data || data || [];
};

/**
 * Fetch paginated inventory lots list from backend SQL Server.
 * Replaces heavy client-side Excel parsing with server-side pagination.
 *
 * @param {Object} params — { page, limit, search }
 * @returns {Promise<{success, data, pagination}>}
 */
export const getPaginatedInventory = async (params = {}) => {
    const { data } = await apiClient.get('/inventory/list', {
        params: {
            page: params.page || 1,
            limit: params.limit || 50,
            search: params.search || '',
        },
    });
    return data;
};

/** R&D Sample Inventory APIs - Đọc từ Core View dbo.vw_Web_Inventory_WithOutbounds */
/** Hỗ trợ phân trang server-side (page, pageSize), lọc và sắp xếp */
export const getPaginatedInventoryRnD = async ({
    page = 1,
    pageSize,
    limit = 50,
    keyword,
    search,
    projectId,
    project,
    buildId,
    buildCode,
    build,
    itemCategory,
    material,
    lotCode,
    lowStock,
    sortBy,
    sortOrder,
    sortDir,
    all,
} = {}) => {
    const resolvedSize = pageSize ?? limit;
    const resolvedKeyword = keyword ?? search;
    const resolvedOrder = sortOrder ?? sortDir;
    const { data } = await apiClient.get('/warehouse/inventory-lots', {
        params: {
            page,
            pageSize: resolvedSize,
            limit: resolvedSize,
            keyword: resolvedKeyword,
            search: resolvedKeyword,
            projectId,
            project,
            buildId,
            buildCode: buildCode ?? build,
            itemCategory,
            material,
            lotCode,
            lowStock: lowStock ? 1 : undefined,
            sortBy,
            sortOrder: resolvedOrder,
            sortDir: resolvedOrder,
            all,
        },
    });
    return data;
};

/** Lấy danh sách Lab FA / LeftOver từ Core View dbo.vw_Web_Issues_Unified có phân trang server-side */
export const getPaginatedIssues = async ({
    page = 1,
    pageSize = 50,
    dataGroup,
    projectId,
    buildId,
    buildCode,
    status,
    keyword,
    sortBy,
    sortOrder,
    all,
} = {}) => {
    const { data } = await apiClient.get('/issues', {
        params: {
            page,
            pageSize,
            dataGroup,
            projectId,
            buildId,
            buildCode,
            status,
            keyword,
            sortBy,
            sortOrder,
            all,
        },
    });
    return data;
};

/** Xuất mẫu FA - Checkout */
/** Tham số: lotId, sourceBucket ('STOCK'|'DEFECT'), quantity, issueId (optional), newSymptom (optional), note */
export const faCheckout = async (payload) => {
    const { data: res } = await apiClient.post('/warehouse/fa-checkout', payload);
    return res;
};

/** Post-FA Update - Cập nhật sau phân tích */
/** Tham số: lotId, quantity, result ('DESTROYED'|'RETURNED'), note */
export const postFaUpdate = async (payload) => {
    const { data: res } = await apiClient.post('/warehouse/post-fa', payload);
    return res;
};

/** Stocktake - Kiểm kê tồn kho thực tế */
/** Tham số: PeriodName, PerformedBy, Lines [{ MaterialID, BuildID, ActualQty, LotCode, Note }] */
export const stocktake = async (payload) => {
    const { data: res } = await apiClient.post('/warehouse/stocktake', payload);
    return res;
};

/** Lấy lịch sử giao dịch cho 1 Lot */
/** Tham số: lotId, page, limit */
export const getInventoryTransactions = async ({ lotId, lotRecordId, trace, page = 1, limit = 50, signal } = {}) => {
    const { data } = await apiClient.get('/warehouse/inventory-transactions', {
        params: { lotId, lotRecordId, trace, page, limit }, signal,
    });
    return data;
};

/** Nhập kho đơn hàng (INBOUND) cho R&D */
/** Tham số: projectId, buildId, materialId, lotCode, initialCondition, quantity, note */
export const createInbound = async (payload) => {
    const { data: res } = await apiClient.post('/warehouse/inbound', payload);
    return res;
};

export default {
    importExcelFile,
    getImportStatus,
    getImportErrors,
    getInventoryLots,
    getPaginatedInventory,
    getPaginatedInventoryRnD,
    faCheckout,
    postFaUpdate,
    stocktake,
    getInventoryTransactions,
    createInbound,
};
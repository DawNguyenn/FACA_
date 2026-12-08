const { sql, poolPromise } = require('../config/db');

async function getPool() {
  return poolPromise;
}

const getMaterials = async (req, res) => {
  try {
    let page = parseInt(req.query.page, 10);
    let limit = parseInt(req.query.limit, 10);
    const search = req.query.search || '';

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;
    const pool = await getPool();
    const searchSql = search
      ? ' AND (m.MaterialName LIKE @search OR m.Description LIKE @search OR m.Config LIKE @search)'
      : '';

    const countSql = 'SELECT COUNT(*) AS TotalCount FROM dbo.Materials m WHERE 1=1' + searchSql;
    const countReq = pool.request().input('search', sql.NVarChar(255), '%' + search + '%');
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT
        m.MaterialID,
        m.MaterialName,
        m.Description,
        m.Config,
        m.VendorID,
        v.VendorName
      FROM dbo.Materials m
      LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID
      WHERE 1=1${searchSql}
      ORDER BY m.MaterialName
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('search', sql.NVarChar(255), '%' + search + '%')
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);

    const dataResult = await dataReq.query(dataSql);

    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching materials:', error);
    res.status(500).json({
      success: false,
      message: 'KhÃ´ng thá»ƒ táº£i danh sÃ¡ch váº­t liá»‡u: ' + error.message,
    });
  }
};

/**
 * GET /api/inventory-lots
 * Query: page, limit, search
 */
const getInventoryLotsPaginated = async (req, res) => {
  try {
    let page = parseInt(req.query.page, 10);
    let limit = parseInt(req.query.limit, 10);
    const search = req.query.search || '';

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;
    const pool = await getPool();
    const searchSql = search
      ? ' AND (il.Lot_ID LIKE @search OR p.ProjectName LIKE @search OR p.ProjectCode LIKE @search OR b.BuildCode LIKE @search OR m.MaterialName LIKE @search OR CAST(il.StockQty AS NVARCHAR(50)) LIKE @search OR CAST(il.ShipmentQty AS NVARCHAR(50)) LIKE @search)'
      : '';

    const countSql =
      'SELECT COUNT(*) AS TotalCount FROM dbo.InventoryLots il INNER JOIN dbo.Projects p ON p.ProjectID = il.ProjectID INNER JOIN dbo.Builds b ON b.BuildID = il.BuildID INNER JOIN dbo.Materials m ON m.MaterialID = il.MaterialID WHERE 1=1' +
      searchSql;
    const countReq = pool.request().input('search', sql.NVarChar(255), '%' + search + '%');
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT
        il.LotRecordId AS InventoryLotID,
        il.Lot_ID AS LotCode,
        il.ReceivedDate AS ReceiveDate,
        il.ShipmentQty,
        il.StockQty,
        il.IQAScrapQty,
        il.BillNo,
        il.InvoiceNo,
        p.ProjectID,
        p.ProjectCode,
        p.ProjectName,
        b.BuildID,
        b.BuildCode,
        m.MaterialID,
        m.MaterialName,
        m.Description AS MaterialDescription
      FROM dbo.InventoryLots il
      INNER JOIN dbo.Projects p ON p.ProjectID = il.ProjectID
      INNER JOIN dbo.Builds b ON b.BuildID = il.BuildID
      INNER JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
      WHERE 1=1${searchSql}
      ORDER BY il.Lot_ID
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('search', sql.NVarChar(255), '%' + search + '%')
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);

    const dataResult = await dataReq.query(dataSql);
    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching inventory lots:', error);
    res.status(500).json({
      success: false,
      message: 'KhÃ´ng thá»ƒ táº£i danh sÃ¡ch kho: ' + error.message,
    });
  }
};

/**
 * GET /api/projects
 * Query: page, limit, search
 */
const getProjectsPaginated = async (req, res) => {
  try {
    let page = parseInt(req.query.page, 10);
    let limit = parseInt(req.query.limit, 10);
    const search = req.query.search || '';

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;

    const pool = await getPool();
    const searchSql = search
      ? ' AND (ProjectCode LIKE @search OR ProjectName LIKE @search)'
      : '';

    const countSql = 'SELECT COUNT(*) AS TotalCount FROM dbo.Projects WHERE 1=1' + searchSql;
    const countReq = pool.request().input('search', sql.NVarChar(255), '%' + search + '%');
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT ProjectID, ProjectCode, ProjectName
      FROM dbo.Projects
      WHERE 1=1${searchSql}
      ORDER BY ProjectCode
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('search', sql.NVarChar(255), '%' + search + '%')
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);

    const dataResult = await dataReq.query(dataSql);
    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching projects:', error);
    res.status(500).json({
      success: false,
      message: 'KhÃ´ng thá»ƒ táº£i danh sÃ¡ch dá»± Ã¡n: ' + error.message,
    });
  }
};

/**
 * GET /api/warehouse/vendors
 * Paginated vendors list with optional search.
 */
const getVendorsPaginated = async (req, res) => {
  try {
    let page = parseInt(req.query.page, 10);
    let limit = parseInt(req.query.limit, 10);
    const search = req.query.search || '';

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;

    const pool = await getPool();
    const searchSql = search
      ? ' AND (VendorName LIKE @search OR Country LIKE @search)'
      : '';

    const countSql = 'SELECT COUNT(*) AS TotalCount FROM dbo.Vendors WHERE 1=1' + searchSql;
    const countReq = pool.request().input('search', sql.NVarChar(255), '%' + search + '%');
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT VendorID, VendorName, Country, ContactName, Phone, Email, IsActive
      FROM dbo.Vendors
      WHERE 1=1${searchSql}
      ORDER BY VendorName
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('search', sql.NVarChar(255), '%' + search + '%')
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);

    const dataResult = await dataReq.query(dataSql);
    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching vendors:', error);
    res.status(500).json({
      success: false,
      message: 'KhÃ´ng thá»ƒ táº£i danh sÃ¡ch nhÃ  cung cáº¥p: ' + error.message,
    });
  }
};

/**
 * GET /api/warehouse/builds
 * Paginated builds list with optional search.
 */
const getBuildsPaginated = async (req, res) => {
  try {
    let page = parseInt(req.query.page, 10);
    let limit = parseInt(req.query.limit, 10);
    const search = req.query.search || '';

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;

    const pool = await getPool();
    const searchSql = search
      ? ' AND (b.BuildCode LIKE @search OR p.ProjectName LIKE @search OR p.ProjectCode LIKE @search)'
      : '';

    const countSql =
      'SELECT COUNT(*) AS TotalCount FROM dbo.Builds b INNER JOIN dbo.Projects p ON p.ProjectID = b.ProjectID WHERE 1=1' +
      searchSql;
    const countReq = pool.request().input('search', sql.NVarChar(255), '%' + search + '%');
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT b.BuildID, b.BuildCode, b.ProjectID, p.ProjectCode, p.ProjectName
      FROM dbo.Builds b
      INNER JOIN dbo.Projects p ON p.ProjectID = b.ProjectID
      WHERE 1=1${searchSql}
      ORDER BY b.BuildCode
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('search', sql.NVarChar(255), '%' + search + '%')
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);

    const dataResult = await dataReq.query(dataSql);
    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching builds:', error);
    res.status(500).json({
      success: false,
      message: 'KhÃ´ng thá»ƒ táº£i danh sÃ¡ch build: ' + error.message,
    });
  }
};

/**
 * GET /api/warehouse/lab-options
 * Lấy danh sách Model và Config độc nhất từ DB để gợi ý ô nhập Lab (Model, Config).
 * Gộp từ:
 *  - models: dbo.issues(Model), dbo.PickingRequestLines(ModelName), dbo.Projects(ProjectCode)
 *  - configs: dbo.issues(Config), dbo.PickingRequestLines(Config), dbo.Materials(Config)
 * Kiểm tra tồn tại bảng/cột trước khi truy vấn để tránh lỗi nếu bảng chưa được tạo.
 */
const getLabModelConfigOptions = async (req, res) => {
  try {
    const pool = await getPool();

    const tableColumnExists = async (table, column) => {
      const checkSql = `
        SELECT COUNT(*) AS Cnt
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = @Table AND COLUMN_NAME = @Column
      `;
      const checkRes = await pool.request()
        .input('Table', sql.VarChar(128), table)
        .input('Column', sql.VarChar(128), column)
        .query(checkSql);
      return (checkRes.recordset?.[0]?.Cnt || 0) > 0;
    };

    // ---------- Models ----------
    const modelParts = [];
    if (await tableColumnExists('issues', 'Model')) {
      modelParts.push(`SELECT LTRIM(RTRIM(Model)) AS val FROM dbo.issues WHERE Model IS NOT NULL AND LTRIM(RTRIM(Model)) <> ''`);
    }
    if (await tableColumnExists('PickingRequestLines', 'ModelName')) {
      modelParts.push(`SELECT LTRIM(RTRIM(ModelName)) AS val FROM dbo.PickingRequestLines WHERE ModelName IS NOT NULL AND LTRIM(RTRIM(ModelName)) <> ''`);
    }
    if (await tableColumnExists('Projects', 'ProjectCode')) {
      modelParts.push(`SELECT LTRIM(RTRIM(ProjectCode)) AS val FROM dbo.Projects WHERE ProjectCode IS NOT NULL AND LTRIM(RTRIM(ProjectCode)) <> ''`);
    }

    // ---------- Configs ----------
    const configParts = [];
    if (await tableColumnExists('issues', 'Config')) {
      configParts.push(`SELECT LTRIM(RTRIM(Config)) AS val FROM dbo.issues WHERE Config IS NOT NULL AND LTRIM(RTRIM(Config)) <> ''`);
    }
    if (await tableColumnExists('PickingRequestLines', 'Config')) {
      configParts.push(`SELECT LTRIM(RTRIM(Config)) AS val FROM dbo.PickingRequestLines WHERE Config IS NOT NULL AND LTRIM(RTRIM(Config)) <> ''`);
    }
    if (await tableColumnExists('Materials', 'Config')) {
      configParts.push(`SELECT LTRIM(RTRIM(Config)) AS val FROM dbo.Materials WHERE Config IS NOT NULL AND LTRIM(RTRIM(Config)) <> ''`);
    }

    const modelsSql = modelParts.length > 0
      ? `SELECT DISTINCT val FROM (${modelParts.join(' UNION ALL ')}) AS t WHERE val IS NOT NULL AND val <> '' ORDER BY val`
      : `SELECT CAST(NULL AS NVARCHAR(255)) AS val WHERE 1 = 0`;

    const configsSql = configParts.length > 0
      ? `SELECT DISTINCT val FROM (${configParts.join(' UNION ALL ')}) AS t WHERE val IS NOT NULL AND val <> '' ORDER BY val`
      : `SELECT CAST(NULL AS NVARCHAR(255)) AS val WHERE 1 = 0`;

    const [modelsRes, configsRes] = await Promise.all([
      pool.request().query(modelsSql),
      pool.request().query(configsSql),
    ]);

    const models = (modelsRes.recordset || []).map((r) => r.val).filter(Boolean);
    const configs = (configsRes.recordset || []).map((r) => r.val).filter(Boolean);

    return res.json({ success: true, models, configs });
  } catch (error) {
    console.error('Error fetching lab model/config options:', error);
    return res.status(500).json({
      success: false,
      message: 'Không tải được danh sách Model/Config Lab: ' + error.message,
    });
  }
};

module.exports = {
  getMaterials,
  getInventoryLotsPaginated,
  getProjectsPaginated,
  getVendorsPaginated,
  getBuildsPaginated,
  getLabModelConfigOptions,
};

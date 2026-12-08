const { sql, poolPromise } = require('../config/db');

async function getPool() {
  return poolPromise;
}

/**
 * Danh sách cột cho phép sort (whitelist) để tránh SQL injection.
 */
const ALLOWED_SORT_COLS = new Set([
  'LotCode', 'ProjectCode', 'ProjectName', 'BuildCode', 'MaterialName',
  'VendorName', 'MaterialDescription', 'ReceiveDate', 'ShipmentQty',
  'StockQty', 'IQAScrapQty', 'QtyBefore', 'QtyAfter', 'CreateDate',
  'DRI',
]);

/**
 * Chuẩn hóa hướng sort.
 */
const normalizeSortDir = (dir) => (String(dir || '').toLowerCase() === 'desc' ? 'DESC' : 'ASC');

/**
 * Ghép mô tả vật liệu chuẩn: [Tên NVL]_[Vendor]_[Config]
 * Tránh thừa dấu '_' hoặc bị 'N/A' / null.
 */
const formatMaterialDescription = (materialName, vendorName, config) => {
  const parts = [materialName, vendorName, config]
    .map((v) => (v == null ? '' : String(v).trim()))
    .filter((v) => v && v.toUpperCase() !== 'N/A');
  return parts.join('_');
};

const getMaterials = async (req, res) => {
  try {
    let page = parseInt(req.query.page, 10);
    let limit = parseInt(req.query.limit, 10);
    const search = (req.query.search || '').trim();

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;
    const pool = await getPool();

    const searchSql = search
      ? ' AND (m.MaterialName LIKE @search OR m.Description LIKE @search OR m.Config LIKE @search OR v.VendorName LIKE @search)'
      : '';
    const searchParam = '%' + search + '%';

    const countSql = `
      SELECT COUNT(*) AS TotalCount
      FROM dbo.Materials m
      LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID
      WHERE 1=1${searchSql}`;
    const countReq = pool.request();
    if (search) countReq.input('search', sql.NVarChar(255), searchParam);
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
      ORDER BY m.MaterialName ASC, m.MaterialID DESC
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);
    if (search) dataReq.input('search', sql.NVarChar(255), searchParam);

    const dataResult = await dataReq.query(dataSql);

    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching materials:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách vật liệu: ' + error.message,
    });
  }
};

/**
 * GET /api/warehouse/inventory-lots
 * Query: page, limit, search, project, build, material, lotCode, sortBy, sortDir
 */
const getInventoryLotsPaginated = async (req, res) => {
  try {
    let page = parseInt(req.query.page, 10);
    let limit = parseInt(req.query.limit, 10);
    const search = (req.query.search || '').trim();
    const project = (req.query.project || '').trim();
    const build = (req.query.build || '').trim();
    const material = (req.query.material || '').trim();
    const lotCode = (req.query.lotCode || '').trim();
    const sortBy = req.query.sortBy || 'CreateDate';
    const sortDir = normalizeSortDir(req.query.sortDir || 'desc');

    const safeSortBy = ALLOWED_SORT_COLS.has(sortBy) ? sortBy : 'CreateDate';

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 50 : limit));
    const offset = (page - 1) * limit;
    const pool = await getPool();

    const reqCount = pool.request();
    const reqData = pool.request();

    // Chỉ khai báo tham số phân trang trên reqData (countSql không dùng OFFSET/FETCH)
    reqData.input('Offset', sql.Int, offset);
    reqData.input('Limit', sql.Int, limit);
    reqData.input('safeSortBy', sql.NVarChar(50), safeSortBy);

    // Khai báo mỗi tham số lọc đúng 1 lần trên reqCount và reqData
    const filterConds = [];

    if (search) {
      const searchLike = '%' + search + '%';
      reqCount.input('search', sql.NVarChar(255), searchLike);
      reqData.input('search', sql.NVarChar(255), searchLike);
      filterConds.push(
        '(il.Lot_ID LIKE @search OR p.ProjectName LIKE @search OR p.ProjectCode LIKE @search ' +
        'OR b.BuildCode LIKE @search OR m.MaterialName LIKE @search OR v.VendorName LIKE @search ' +
        'OR il.Config LIKE @search OR m.Config LIKE @search ' +
        'OR CAST(il.StockQty AS NVARCHAR(50)) LIKE @search OR CAST(il.ShipmentQty AS NVARCHAR(50)) LIKE @search)'
      );
    }

    if (project && project.toLowerCase() !== 'all') {
      reqCount.input('project', sql.NVarChar(100), project);
      reqData.input('project', sql.NVarChar(100), project);
      filterConds.push('(p.ProjectCode = @project OR p.ProjectName = @project)');
    }

    if (build) {
      reqCount.input('build', sql.NVarChar(100), build);
      reqData.input('build', sql.NVarChar(100), build);
      filterConds.push('b.BuildCode = @build');
    }

    if (material) {
      const materialLike = '%' + material + '%';
      reqCount.input('material', sql.NVarChar(255), materialLike);
      reqData.input('material', sql.NVarChar(255), materialLike);
      filterConds.push('(m.MaterialName LIKE @material OR m.Description LIKE @material)');
    }

    if (lotCode) {
      const lotCodeLike = '%' + lotCode + '%';
      reqCount.input('lotCode', sql.NVarChar(100), lotCodeLike);
      reqData.input('lotCode', sql.NVarChar(100), lotCodeLike);
      filterConds.push('il.Lot_ID LIKE @lotCode');
    }

    const whereSql = filterConds.length > 0 ? ' AND ' + filterConds.join(' AND ') : '';

    const countSql = `
      SELECT COUNT(*) AS TotalCount
      FROM dbo.InventoryLots il
      INNER JOIN dbo.Projects p ON p.ProjectID = il.ProjectID
      INNER JOIN dbo.Builds b ON b.BuildID = il.BuildID
      INNER JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
      LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID
      WHERE 1=1${whereSql}`;
    const countResult = await reqCount.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));

    // Lưu ý: InventoryTransactions không có LotRecordId nên không join trực tiếp qua LotRecordId.
    // QtyBefore: số lượng trước yêu cầu cấp liệu (ShipmentQty / tồn nhập ban đầu)
    // QtyAfter: số lượng sau yêu cầu cấp liệu (StockQty / tồn hiện tại)
    const dataSql = `
      SELECT
        il.LotRecordId AS InventoryLotID,
        il.LotRecordId,
        il.Lot_ID AS LotCode,
        il.ReceivedDate AS ReceiveDate,
        il.ShipmentQty,
        il.StockQty,
        il.BillNo,
        il.InvoiceNo,
        il.CreatedAt AS CreateDate,
        il.CreatedAt,
        COALESCE(NULLIF(LTRIM(RTRIM(il.Config)), ''), NULLIF(LTRIM(RTRIM(m.Config)), ''), '') AS LotConfig,
        p.ProjectID,
        p.ProjectCode,
        p.ProjectName,
        b.BuildID,
        b.BuildCode,
        m.MaterialID,
        m.MaterialName,
        m.Description AS MaterialDescRaw,
        v.VendorName,
        CAST(il.ShipmentQty AS FLOAT) AS QtyBefore,
        CAST(il.StockQty AS FLOAT) AS QtyAfter
      FROM dbo.InventoryLots il
      INNER JOIN dbo.Projects p ON p.ProjectID = il.ProjectID
      INNER JOIN dbo.Builds b ON b.BuildID = il.BuildID
      INNER JOIN dbo.Materials m ON m.MaterialID = il.MaterialID
      LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID
      WHERE 1=1${whereSql}
      ORDER BY
        CASE WHEN @safeSortBy = 'CreateDate' THEN il.CreatedAt END ${sortDir},
        CASE WHEN @safeSortBy = 'LotCode' THEN il.Lot_ID END ${sortDir},
        CASE WHEN @safeSortBy = 'ProjectCode' THEN p.ProjectCode END ${sortDir},
        CASE WHEN @safeSortBy = 'ProjectName' THEN p.ProjectName END ${sortDir},
        CASE WHEN @safeSortBy = 'BuildCode' THEN b.BuildCode END ${sortDir},
        CASE WHEN @safeSortBy = 'MaterialName' THEN m.MaterialName END ${sortDir},
        CASE WHEN @safeSortBy = 'VendorName' THEN v.VendorName END ${sortDir},
        CASE WHEN @safeSortBy = 'MaterialDescription' THEN (m.MaterialName + '_' + ISNULL(v.VendorName, '') + '_' + ISNULL(il.Config, '')) END ${sortDir},
        CASE WHEN @safeSortBy = 'ReceiveDate' THEN il.ReceivedDate END ${sortDir},
        CASE WHEN @safeSortBy = 'ShipmentQty' THEN il.ShipmentQty END ${sortDir},
        CASE WHEN @safeSortBy = 'QtyBefore' THEN il.ShipmentQty END ${sortDir},
        CASE WHEN @safeSortBy = 'QtyAfter' THEN il.StockQty END ${sortDir},
        CASE WHEN @safeSortBy = 'StockQty' THEN il.StockQty END ${sortDir},
        il.CreatedAt DESC,
        il.LotRecordId DESC
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataResult = await reqData.query(dataSql);

    const lots = (dataResult.recordset || []).map((row) => {
      const materialDescription = formatMaterialDescription(
        row.MaterialName,
        row.VendorName,
        row.LotConfig
      );

      const qtyBefore = Number(row.QtyBefore) || 0;
      const qtyAfter = Number(row.QtyAfter) || 0;

      return {
        InventoryLotID: row.InventoryLotID,
        LotRecordId: row.LotRecordId,
        LotCode: row.LotCode,
        ProjectName: row.ProjectName,
        ProjectCode: row.ProjectCode,
        BuildCode: row.BuildCode,
        MaterialName: row.MaterialName,
        VendorName: row.VendorName,
        MaterialDescription: materialDescription,
        ReceiveDate: row.ReceiveDate ? new Date(row.ReceiveDate).toISOString().split('T')[0] : '',
        ShipmentQty: row.ShipmentQty ?? 0,
        StockQty: row.StockQty ?? 0,
        BillNo: row.BillNo,
        InvoiceNo: row.InvoiceNo,
        CreateDate: row.CreateDate ? new Date(row.CreateDate).toISOString() : '',
        CreatedAt: row.CreatedAt ? new Date(row.CreatedAt).toISOString() : '',
        QtyBefore: qtyBefore,
        QtyAfter: qtyAfter,
      };
    });

    res.json({
      success: true,
      data: lots,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error('Error fetching inventory lots:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách lô tồn kho: ' + error.message,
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
    const search = (req.query.search || '').trim();

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;

    const pool = await getPool();
    const searchSql = search
      ? ' AND (ProjectCode LIKE @search OR ProjectName LIKE @search)'
      : '';
    const searchParam = '%' + search + '%';

    const countSql = 'SELECT COUNT(*) AS TotalCount FROM dbo.Projects WHERE 1=1' + searchSql;
    const countReq = pool.request();
    if (search) countReq.input('search', sql.NVarChar(255), searchParam);
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT ProjectID, ProjectCode, ProjectName
      FROM dbo.Projects
      WHERE 1=1${searchSql}
      ORDER BY ProjectCode ASC, ProjectID DESC
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);
    if (search) dataReq.input('search', sql.NVarChar(255), searchParam);

    const dataResult = await dataReq.query(dataSql);
    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching projects:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách dự án: ' + error.message,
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
    const search = (req.query.search || '').trim();

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;

    const pool = await getPool();
    const searchSql = search
      ? ' AND (VendorName LIKE @search OR Country LIKE @search)'
      : '';
    const searchParam = '%' + search + '%';

    const countSql = 'SELECT COUNT(*) AS TotalCount FROM dbo.Vendors WHERE 1=1' + searchSql;
    const countReq = pool.request();
    if (search) countReq.input('search', sql.NVarChar(255), searchParam);
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT VendorID, VendorName, Country, ContactName, Phone, Email, IsActive
      FROM dbo.Vendors
      WHERE 1=1${searchSql}
      ORDER BY VendorName ASC, VendorID DESC
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);
    if (search) dataReq.input('search', sql.NVarChar(255), searchParam);

    const dataResult = await dataReq.query(dataSql);
    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching vendors:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách nhà cung cấp: ' + error.message,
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
    const search = (req.query.search || '').trim();

    page = Math.max(1, isNaN(page) ? 1 : page);
    limit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
    const offset = (page - 1) * limit;

    const pool = await getPool();
    const searchSql = search
      ? ' AND (b.BuildCode LIKE @search OR p.ProjectName LIKE @search OR p.ProjectCode LIKE @search)'
      : '';
    const searchParam = '%' + search + '%';

    const countSql =
      'SELECT COUNT(*) AS TotalCount FROM dbo.Builds b INNER JOIN dbo.Projects p ON p.ProjectID = b.ProjectID WHERE 1=1' +
      searchSql;
    const countReq = pool.request();
    if (search) countReq.input('search', sql.NVarChar(255), searchParam);
    const countResult = await countReq.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataSql = `
      SELECT b.BuildID, b.BuildCode, b.ProjectID, p.ProjectCode, p.ProjectName
      FROM dbo.Builds b
      INNER JOIN dbo.Projects p ON p.ProjectID = b.ProjectID
      WHERE 1=1${searchSql}
      ORDER BY b.BuildCode ASC, b.BuildID DESC
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;`;

    const dataReq = pool.request()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);
    if (search) dataReq.input('search', sql.NVarChar(255), searchParam);

    const dataResult = await dataReq.query(dataSql);
    res.json({
      success: true,
      data: dataResult.recordset,
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limit) || 1),
      },
    });
  } catch (error) {
    console.error('Error fetching builds:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách build: ' + error.message,
    });
  }
};

/**
 * GET /api/warehouse/lab-options
 * Lấy danh sách Model và Config độc nhất từ DB để gợi ý ô nhập Lab (Model, Config).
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

    const modelParts = [];
    if (await tableColumnExists('issues', 'Model')) {
      modelParts.push("SELECT LTRIM(RTRIM(Model)) AS val FROM dbo.issues WHERE Model IS NOT NULL AND LTRIM(RTRIM(Model)) <> ''");
    }
    if (await tableColumnExists('PickingRequestLines', 'ModelName')) {
      modelParts.push("SELECT LTRIM(RTRIM(ModelName)) AS val FROM dbo.PickingRequestLines WHERE ModelName IS NOT NULL AND LTRIM(RTRIM(ModelName)) <> ''");
    }
    if (await tableColumnExists('Projects', 'ProjectCode')) {
      modelParts.push("SELECT LTRIM(RTRIM(ProjectCode)) AS val FROM dbo.Projects WHERE ProjectCode IS NOT NULL AND LTRIM(RTRIM(ProjectCode)) <> ''");
    }

    const configParts = [];
    if (await tableColumnExists('issues', 'Config')) {
      configParts.push("SELECT LTRIM(RTRIM(Config)) AS val FROM dbo.issues WHERE Config IS NOT NULL AND LTRIM(RTRIM(Config)) <> ''");
    }
    if (await tableColumnExists('PickingRequestLines', 'Config')) {
      configParts.push("SELECT LTRIM(RTRIM(Config)) AS val FROM dbo.PickingRequestLines WHERE Config IS NOT NULL AND LTRIM(RTRIM(Config)) <> ''");
    }
    if (await tableColumnExists('Materials', 'Config')) {
      configParts.push("SELECT LTRIM(RTRIM(Config)) AS val FROM dbo.Materials WHERE Config IS NOT NULL AND LTRIM(RTRIM(Config)) <> ''");
    }

    const modelsSql = modelParts.length > 0
      ? `SELECT DISTINCT val FROM (${modelParts.join(' UNION ALL ')}) AS t WHERE val IS NOT NULL AND val <> '' ORDER BY val`
      : 'SELECT CAST(NULL AS NVARCHAR(255)) AS val WHERE 1 = 0';

    const configsSql = configParts.length > 0
      ? `SELECT DISTINCT val FROM (${configParts.join(' UNION ALL ')}) AS t WHERE val IS NOT NULL AND val <> '' ORDER BY val`
      : 'SELECT CAST(NULL AS NVARCHAR(255)) AS val WHERE 1 = 0';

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
const { sql, poolPromise } = require('../config/db');
const { parsePagination, normalizeSortDir } = require('../utils/pagination');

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
 * Ghép mô tả vật liệu chuẩn: [Tên NVL]_[Vendor]_[Config]
 * Tránh thừa dấu '_' hoặc bị 'N/A' / null.
 */
const formatMaterialDescription = (materialName, vendorName, config) => {
  const parts = [materialName, vendorName, config]
    .map((v) => (v == null ? '' : String(v).trim()))
    .filter((v) => v && v.toUpperCase() !== 'N/A');
  return parts.join('_');
};

/**
 * Helper phân trang + tìm kiếm dùng chung cho danh mục Master Data
 * (Materials, Projects, Vendors, Builds) — giữ nguyên 100% JSON contract.
 */
async function runPaginatedSearchList(req, res, { countFromSql, selectColsSql, fromSql, searchWhereSql, orderBySql, errorLabel }) {
  try {
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
    const search = (req.query.search || '').trim();
    const pool = await getPool();

    const searchSql = search ? ` AND (${searchWhereSql})` : '';
    const searchParam = '%' + search + '%';

    const countReq = pool.request();
    if (search) countReq.input('search', sql.NVarChar(255), searchParam);
    const countResult = await countReq.query(`SELECT COUNT(*) AS TotalCount FROM ${countFromSql} WHERE 1=1${searchSql}`);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const dataReq = pool.request()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);
    if (search) dataReq.input('search', sql.NVarChar(255), searchParam);

    const dataResult = await dataReq.query(`
      SELECT ${selectColsSql}
      FROM ${fromSql}
      WHERE 1=1${searchSql}
      ORDER BY ${orderBySql}
      OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;
    `);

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
    console.error(`Error fetching ${errorLabel}:`, error);
    res.status(500).json({
      success: false,
      message: `Không thể tải danh sách ${errorLabel}: ` + error.message,
    });
  }
}

const getMaterials = (req, res) => runPaginatedSearchList(req, res, {
  countFromSql: 'dbo.Materials m LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID',
  selectColsSql: 'm.MaterialID, m.MaterialName, m.Description, m.Config, m.VendorID, v.VendorName',
  fromSql: 'dbo.Materials m LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID',
  searchWhereSql: 'm.MaterialName LIKE @search OR m.Description LIKE @search OR m.Config LIKE @search OR v.VendorName LIKE @search',
  orderBySql: 'm.MaterialName ASC, m.MaterialID DESC',
  errorLabel: 'vật liệu',
});

/**
 * GET /api/warehouse/inventory-lots
 * Query: page, limit, search, project, build, material, lotCode, sortBy, sortDir
 */
const getInventoryLotsPaginated = async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 });
    const search = (req.query.search || '').trim();
    const project = (req.query.project || '').trim();
    const build = (req.query.build || '').trim();
    const material = (req.query.material || '').trim();
    const lotCode = (req.query.lotCode || '').trim();
    const sortBy = req.query.sortBy || 'CreateDate';
    const sortDir = normalizeSortDir(req.query.sortDir || 'desc', 'DESC');

    const safeSortBy = ALLOWED_SORT_COLS.has(sortBy) ? sortBy : 'CreateDate';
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
        '(v.LotId LIKE @search OR v.ProjectName LIKE @search OR v.ProjectCode LIKE @search ' +
        'OR v.BuildCode LIKE @search OR v.MaterialName LIKE @search OR v.VendorName LIKE @search ' +
        'OR v.Config LIKE @search OR v.Bill LIKE @search OR v.IV LIKE @search ' +
        'OR CAST(v.QtyTonKho AS NVARCHAR(50)) LIKE @search OR CAST(v.ShipmentQty AS NVARCHAR(50)) LIKE @search)'
      );
    }

    if (project && project.toLowerCase() !== 'all') {
      reqCount.input('project', sql.NVarChar(100), project);
      reqData.input('project', sql.NVarChar(100), project);
      filterConds.push('(v.ProjectCode = @project OR v.ProjectName = @project)');
    }

    if (build) {
      reqCount.input('build', sql.NVarChar(100), build);
      reqData.input('build', sql.NVarChar(100), build);
      filterConds.push('v.BuildCode = @build');
    }

    if (material) {
      const materialLike = '%' + material + '%';
      reqCount.input('material', sql.NVarChar(255), materialLike);
      reqData.input('material', sql.NVarChar(255), materialLike);
      filterConds.push('(v.MaterialName LIKE @material OR v.Description LIKE @material)');
    }

    if (lotCode) {
      const lotCodeLike = '%' + lotCode + '%';
      reqCount.input('lotCode', sql.NVarChar(100), lotCodeLike);
      reqData.input('lotCode', sql.NVarChar(100), lotCodeLike);
      filterConds.push('v.LotId LIKE @lotCode');
    }

    const whereSql = filterConds.length > 0 ? ' AND ' + filterConds.join(' AND ') : '';

    const countSql = `
      SELECT COUNT(*) AS TotalCount
      FROM dbo.vw_Web_InventorySummary v
      WHERE 1=1${whereSql}`;
    const countResult = await reqCount.query(countSql);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));

    // Doc 100% tu Core SQL View dbo.vw_Web_InventorySummary (tinh ton kho dong tu InventoryTransactions)
    const dataSql = `
      SELECT
        v.LotRecordId AS InventoryLotID,
        v.LotRecordId,
        v.LotId AS LotCode,
        v.ItemCategory,
        v.ReceivedDate AS ReceiveDate,
        v.ShipmentQty,
        v.QtyXuatHang,
        v.IQAScrap AS IQAScrapQty,
        v.QtyTonKho AS StockQty,
        v.TongQtyTonCaDon,
        v.Bill AS BillNo,
        v.IV AS InvoiceNo,
        v.Location,
        v.IQAResult,
        v.DRI,
        v.CreatedAt AS CreateDate,
        v.CreatedAt,
        ISNULL(LTRIM(RTRIM(v.Config)), '') AS LotConfig,
        v.ProjectId AS ProjectID,
        v.ProjectCode,
        v.ProjectName,
        v.BuildId AS BuildID,
        v.BuildCode,
        v.MaterialID,
        v.MaterialName,
        v.Description AS MaterialDescRaw,
        v.VendorName,
        CAST(v.ShipmentQty AS FLOAT) AS QtyBefore,
        CAST(v.QtyTonKho AS FLOAT) AS QtyAfter
      FROM dbo.vw_Web_InventorySummary v
      WHERE 1=1${whereSql}
      ORDER BY
        CASE WHEN @safeSortBy = 'CreateDate' THEN v.CreatedAt END ${sortDir},
        CASE WHEN @safeSortBy = 'LotCode' THEN v.LotId END ${sortDir},
        CASE WHEN @safeSortBy = 'ProjectCode' THEN v.ProjectCode END ${sortDir},
        CASE WHEN @safeSortBy = 'ProjectName' THEN v.ProjectName END ${sortDir},
        CASE WHEN @safeSortBy = 'BuildCode' THEN v.BuildCode END ${sortDir},
        CASE WHEN @safeSortBy = 'MaterialName' THEN v.MaterialName END ${sortDir},
        CASE WHEN @safeSortBy = 'VendorName' THEN v.VendorName END ${sortDir},
        CASE WHEN @safeSortBy = 'MaterialDescription' THEN (ISNULL(v.MaterialName, '') + '_' + ISNULL(v.VendorName, '') + '_' + ISNULL(v.Config, '')) END ${sortDir},
        CASE WHEN @safeSortBy = 'ReceiveDate' THEN v.ReceivedDate END ${sortDir},
        CASE WHEN @safeSortBy = 'ShipmentQty' THEN v.ShipmentQty END ${sortDir},
        CASE WHEN @safeSortBy = 'QtyBefore' THEN v.ShipmentQty END ${sortDir},
        CASE WHEN @safeSortBy = 'QtyAfter' THEN v.QtyTonKho END ${sortDir},
        CASE WHEN @safeSortBy = 'StockQty' THEN v.QtyTonKho END ${sortDir},
        CASE WHEN @safeSortBy = 'IQAScrapQty' THEN v.IQAScrap END ${sortDir},
        CASE WHEN @safeSortBy = 'DRI' THEN v.DRI END ${sortDir},
        v.CreatedAt DESC,
        v.LotRecordId DESC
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
const getProjectsPaginated = (req, res) => runPaginatedSearchList(req, res, {
  countFromSql: 'dbo.Projects',
  selectColsSql: 'ProjectID, ProjectCode, ProjectName',
  fromSql: 'dbo.Projects',
  searchWhereSql: 'ProjectCode LIKE @search OR ProjectName LIKE @search',
  orderBySql: 'ProjectCode ASC, ProjectID DESC',
  errorLabel: 'dự án',
});

/**
 * GET /api/warehouse/vendors
 * Paginated vendors list with optional search.
 */
const getVendorsPaginated = (req, res) => runPaginatedSearchList(req, res, {
  countFromSql: 'dbo.Vendors',
  selectColsSql: 'VendorID, VendorName, Country, ContactName, Phone, Email, IsActive',
  fromSql: 'dbo.Vendors',
  searchWhereSql: 'VendorName LIKE @search OR Country LIKE @search',
  orderBySql: 'VendorName ASC, VendorID DESC',
  errorLabel: 'nhà cung cấp',
});

/**
 * GET /api/warehouse/builds
 * Paginated builds list with optional search.
 */
const getBuildsPaginated = (req, res) => runPaginatedSearchList(req, res, {
  countFromSql: 'dbo.Builds b INNER JOIN dbo.Projects p ON p.ProjectID = b.ProjectID',
  selectColsSql: 'b.BuildID, b.BuildCode, b.ProjectID, p.ProjectCode, p.ProjectName',
  fromSql: 'dbo.Builds b INNER JOIN dbo.Projects p ON p.ProjectID = b.ProjectID',
  searchWhereSql: 'b.BuildCode LIKE @search OR p.ProjectName LIKE @search OR p.ProjectCode LIKE @search',
  orderBySql: 'b.BuildCode ASC, b.BuildID DESC',
  errorLabel: 'build',
});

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
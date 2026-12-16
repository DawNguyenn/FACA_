const { LOW_STOCK_FILTER } = require('../services/inventoryPolicy');
const { sql, poolPromise } = require('../config/db');
const { parsePagination, normalizeSortDir, buildPaginatedResponse } = require('../utils/pagination');
const { normalizeRowDatesForApi } = require('../utils/dataFormatters');
const masterData = require('../services/masterDataService');

async function getPool() {
  return poolPromise;
}

/**
 * Whitelist cột cho phép ORDER BY (chống SQL Injection) ánh xạ sang biểu thức cột trên Core View.
 */
const BASE_SORT_MAP = {
  CreateDate: 'lot.CreatedAt',
  CreatedAt: 'lot.CreatedAt',
  ChangeDate: 'lot.ChangeDate',
  LotId: 'lot.Lot_ID',
  LotCode: 'lot.Lot_ID',
  ItemCategory: 'lot.ItemCategory',
  ReceiveDate: 'lot.ReceivedDate',
  ReceivedDate: 'lot.ReceivedDate',
  ShipmentQty: 'lot.ShipmentQty',
  IQAScrapQty: 'lot.IQAScrap',
  QtyBefore: 'lot.ShipmentQty',
  Bill: 'lot.BillNo',
  BillNo: 'lot.BillNo',
  IV: 'lot.InvoiceNo',
  InvoiceNo: 'lot.InvoiceNo',
  DRI: 'lot.DRI',
};

const VIEW_SELECT_COLUMNS = `
  v.LotRecordId, v.ItemCategory, v.SourceKey, v.ProjectId, v.Model, v.ProjectCode, v.ProjectName,
  v.BuildId, v.Build, v.BuildCode, v.ChangeDate, v.ReceivedDate,
  v.MaterialID, v.Material, v.MaterialName, v.PartNo, v.FabricationName,
  v.VendorId, v.Vendor, v.VendorName, v.Description, v.Config, v.UOM,
  v.LotId, v.NoID, v.PONo, v.Bill, v.IV, v.Location, v.IQAResult,
  v.STTPack, v.PackQty, v.DemSoLuongPack, v.ShipmentQty, v.QtyXuatHang,
  v.IQAScrap, v.QtyTonKho, v.StockQty, v.TongQtyTonCaDon,
  v.OutputDate, v.DRI, v.Receiver, v.MaNhanVien, v.SpecialNote, v.GhiChu,
  v.SourceTable, v.SourceStagingID, v.ImportBatchId, v.CreatedAt, v.UpdatedAt,
  v.Xuat_1_Date, v.Xuat_1_DRI, v.Xuat_1_Qty, v.Xuat_1_Note,
  v.Xuat_2_Date, v.Xuat_2_DRI, v.Xuat_2_Qty,
  v.Xuat_3_Date, v.Xuat_3_DRI, v.Xuat_3_Qty,
  v.Xuat_4_Date, v.Xuat_4_DRI, v.Xuat_4_Qty,
  v.Xuat_5_Date, v.Xuat_5_DRI, v.Xuat_5_Qty,
  v.Xuat_6_Date, v.Xuat_6_DRI, v.Xuat_6_Qty,
  v.Xuat_7_Date, v.Xuat_7_DRI, v.Xuat_7_Qty,
  v.Xuat_8_Date, v.Xuat_8_DRI, v.Xuat_8_Qty,
  v.LotRecordId AS InventoryLotID,
  v.LotId AS LotCode,
  v.ReceivedDate AS ReceiveDate,
  v.IQAScrap AS IQAScrapQty,
  v.Bill AS BillNo,
  v.IV AS InvoiceNo,
  v.CreatedAt AS CreateDate,
  ISNULL(LTRIM(RTRIM(v.Config)), '') AS LotConfig,
  v.ProjectId AS ProjectID,
  v.BuildId AS BuildID,
  v.Description AS MaterialDescRaw,
  CAST(v.ShipmentQty AS FLOAT) AS QtyBefore,
  CAST(v.QtyTonKho AS FLOAT) AS QtyAfter
`;

const INVENTORY_SORT_MAP = {
  CreateDate: 'v.CreatedAt',
  CreatedAt: 'v.CreatedAt',
  ChangeDate: 'v.ChangeDate',
  LotId: 'v.LotId',
  LotCode: 'v.LotId',
  ItemCategory: 'v.ItemCategory',
  ProjectCode: 'v.ProjectCode',
  ProjectName: 'v.ProjectName',
  Model: 'v.Model',
  BuildCode: 'v.BuildCode',
  Build: 'v.Build',
  MaterialName: 'v.MaterialName',
  Material: 'v.Material',
  VendorName: 'v.VendorName',
  Vendor: 'v.Vendor',
  MaterialDescription: "(ISNULL(v.MaterialName, '') + '_' + ISNULL(v.VendorName, '') + '_' + ISNULL(v.Config, ''))",
  ReceiveDate: 'v.ReceivedDate',
  ReceivedDate: 'v.ReceivedDate',
  ShipmentQty: 'v.ShipmentQty',
  QtyXuatHang: 'v.QtyXuatHang',
  QtyTonKho: 'v.QtyTonKho',
  TongQtyTonCaDon: 'v.TongQtyTonCaDon',
  StockQty: 'v.QtyTonKho',
  IQAScrapQty: 'v.IQAScrap',
  QtyBefore: 'v.ShipmentQty',
  QtyAfter: 'v.QtyTonKho',
  Bill: 'v.Bill',
  BillNo: 'v.Bill',
  IV: 'v.IV',
  InvoiceNo: 'v.IV',
  DRI: 'v.DRI',
};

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
async function runPaginatedSearchList(req, res, { cacheFetcher, countFromSql, selectColsSql, fromSql, searchWhereSql, orderBySql, errorLabel }) {
  try {
    const { page, pageSize, offset } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 200 });
    const search = (req.query.keyword ?? req.query.search ?? '').trim();

    // Khi khong co search -> doc nhanh tu Master Data in-memory cache
    if (!search && typeof cacheFetcher === 'function') {
      const allRows = await cacheFetcher();
      const pagedRows = allRows.slice(offset, offset + pageSize);
      return res.json(buildPaginatedResponse(pagedRows, { page, pageSize, totalItems: allRows.length }));
    }

    const pool = await getPool();
    const searchSql = search ? ` AND (${searchWhereSql})` : '';
    const searchParam = '%' + search + '%';

    const countReq = pool.request();
    const dataReq = pool.request()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, pageSize);
    if (search) {
      countReq.input('search', sql.NVarChar(255), searchParam);
      dataReq.input('search', sql.NVarChar(255), searchParam);
    }

    const [countResult, dataResult] = await Promise.all([
      countReq.query(`SELECT COUNT(1) AS TotalCount FROM ${countFromSql} WHERE 1=1${searchSql} OPTION (RECOMPILE)`),
      dataReq.query(`
        SELECT ${selectColsSql}
        FROM ${fromSql}
        WHERE 1=1${searchSql}
        ORDER BY ${orderBySql}
        OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY
        OPTION (RECOMPILE);
      `),
    ]);
    const totalCount = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    return res.json(buildPaginatedResponse(dataResult.recordset, { page, pageSize, totalItems: totalCount }));
  } catch (error) {
    console.error(`Error fetching ${errorLabel}:`, error);
    return res.status(500).json({
      success: false,
      message: `Không thể tải danh sách ${errorLabel}: ` + error.message,
    });
  }
}

const getMaterials = (req, res) => runPaginatedSearchList(req, res, {
  cacheFetcher: masterData.getMaterials,
  countFromSql: 'dbo.Materials m LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID',
  selectColsSql: 'm.MaterialID, m.MaterialName, m.Description, m.Config, m.VendorID, v.VendorName',
  fromSql: 'dbo.Materials m LEFT JOIN dbo.Vendors v ON v.VendorID = m.VendorID',
  searchWhereSql: 'm.MaterialName LIKE @search OR m.Description LIKE @search OR m.Config LIKE @search OR v.VendorName LIKE @search',
  orderBySql: 'm.MaterialName ASC, m.MaterialID DESC',
  errorLabel: 'vật liệu',
});

/**
 * GET /api/warehouse/inventory-lots
 * Query: page, pageSize (or limit), all, keyword (or search), projectId, project,
 *        buildId, buildCode (or build), itemCategory, material, lotCode, sortBy, sortOrder (or sortDir)
 * Toi uu 10.000+ dong:
 *   - Chay song song Promise.all:
 *       1) COUNT(1) truc tiep tren bang goc dbo.InventoryLots (tranh OVER PARTITION + pivot 8 cot)
 *       2) SELECT 1 trang tu dbo.vw_Web_Inventory_WithOutbounds + OFFSET/FETCH + OPTION (RECOMPILE)
 */
const getInventoryLotsPaginated = async (req, res) => {
  try {
    const { page, pageSize, offset, isAll } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });
    const keyword = (req.query.keyword ?? req.query.search ?? '').trim();
    const projectId = req.query.projectId ? parseInt(req.query.projectId, 10) : null;
    const project = (req.query.project || '').trim();
    const buildId = req.query.buildId ? parseInt(req.query.buildId, 10) : null;
    const buildCode = (req.query.buildCode ?? req.query.build ?? '').trim();
    const itemCategory = (req.query.itemCategory || '').trim();
    const material = (req.query.material || '').trim();
    const lotCode = (req.query.lotCode ?? req.query.lotId ?? '').trim();
    const sortBy = (req.query.sortBy || 'CreatedAt').trim();
    const sortDir = normalizeSortDir(req.query.sortOrder ?? req.query.sortDir ?? 'desc', 'DESC');

    const sortExpr = INVENTORY_SORT_MAP[sortBy] || 'v.CreatedAt';
    const pool = await getPool();

    const reqCount = pool.request();
    const reqData = pool.request();

    if (!isAll) {
      reqData.input('Offset', sql.Int, offset);
      reqData.input('PageSize', sql.Int, pageSize);
    }

    const baseConds = [];
    const viewConds = [];
    const lowStock = req.query.lowStock === '1';
    if (lowStock) viewConds.push(LOW_STOCK_FILTER);

    if (projectId && !Number.isNaN(projectId)) {
      reqCount.input('ProjectId', sql.Int, projectId);
      reqData.input('ProjectId', sql.Int, projectId);
      baseConds.push('lot.ProjectId = @ProjectId');
      viewConds.push('v.ProjectId = @ProjectId');
    } else if (project && project.toLowerCase() !== 'all') {
      reqCount.input('Project', sql.NVarChar(100), project);
      reqData.input('Project', sql.NVarChar(100), project);
      baseConds.push('(p.ProjectCode = @Project OR p.ProjectName = @Project)');
      viewConds.push('(v.ProjectCode = @Project OR v.ProjectName = @Project)');
    }

    if (buildId && !Number.isNaN(buildId)) {
      reqCount.input('BuildId', sql.Int, buildId);
      reqData.input('BuildId', sql.Int, buildId);
      baseConds.push('lot.BuildId = @BuildId');
      viewConds.push('v.BuildId = @BuildId');
    } else if (buildCode) {
      reqCount.input('BuildCode', sql.NVarChar(100), buildCode);
      reqData.input('BuildCode', sql.NVarChar(100), buildCode);
      baseConds.push('b.BuildCode = @BuildCode');
      viewConds.push('v.BuildCode = @BuildCode');
    }

    if (itemCategory && itemCategory.toLowerCase() !== 'all') {
      reqCount.input('ItemCategory', sql.VarChar(30), itemCategory);
      reqData.input('ItemCategory', sql.VarChar(30), itemCategory);
      baseConds.push("COALESCE(lot.ItemCategory, 'NVL') = @ItemCategory");
      viewConds.push('v.ItemCategory = @ItemCategory');
    }

    if (material) {
      const materialLike = '%' + material + '%';
      reqCount.input('Material', sql.NVarChar(255), materialLike);
      reqData.input('Material', sql.NVarChar(255), materialLike);
      baseConds.push('(m.MaterialName LIKE @Material OR m.Description LIKE @Material OR lot.PartNo LIKE @Material)');
      viewConds.push('(v.MaterialName LIKE @Material OR v.Description LIKE @Material OR v.PartNo LIKE @Material)');
    }

    if (lotCode) {
      const lotCodeLike = '%' + lotCode + '%';
      reqCount.input('LotCode', sql.NVarChar(100), lotCodeLike);
      reqData.input('LotCode', sql.NVarChar(100), lotCodeLike);
      baseConds.push('lot.Lot_ID LIKE @LotCode');
      viewConds.push('v.LotId LIKE @LotCode');
    }

    if (keyword) {
      const searchLike = '%' + keyword + '%';
      reqCount.input('Keyword', sql.NVarChar(255), searchLike);
      reqData.input('Keyword', sql.NVarChar(255), searchLike);
      baseConds.push(
        '(lot.Lot_ID LIKE @Keyword OR p.ProjectName LIKE @Keyword OR p.ProjectCode LIKE @Keyword ' +
        'OR b.BuildCode LIKE @Keyword OR m.MaterialName LIKE @Keyword OR ven.VendorName LIKE @Keyword ' +
        'OR COALESCE(lot.Config, m.Config) LIKE @Keyword OR lot.BillNo LIKE @Keyword OR lot.InvoiceNo LIKE @Keyword ' +
        'OR lot.PartNo LIKE @Keyword OR lot.Location LIKE @Keyword)'
      );
      viewConds.push(
        '(v.LotId LIKE @Keyword OR v.ProjectName LIKE @Keyword OR v.ProjectCode LIKE @Keyword ' +
        'OR v.BuildCode LIKE @Keyword OR v.MaterialName LIKE @Keyword OR v.VendorName LIKE @Keyword ' +
        'OR v.Config LIKE @Keyword OR v.Bill LIKE @Keyword OR v.IV LIKE @Keyword ' +
        'OR v.PartNo LIKE @Keyword OR v.Location LIKE @Keyword)'
      );
    }

    const baseWhereSql = baseConds.length > 0 ? ' AND ' + baseConds.join(' AND ') : '';
    const viewWhereSql = viewConds.length > 0 ? ' AND ' + viewConds.join(' AND ') : '';

    // Only join dimension tables when active filters actually reference them
    const needsProjectJoin = Boolean((!projectId && project && project.toLowerCase() !== 'all') || keyword);
    const needsBuildJoin = Boolean((!buildId && buildCode) || keyword);
    const needsMaterialJoin = Boolean(material || keyword);
    const needsVendorJoin = Boolean(keyword);
    const baseJoinsSql = [
      needsProjectJoin ? 'LEFT JOIN dbo.Projects p ON lot.ProjectId = p.ProjectId' : '',
      needsBuildJoin ? 'LEFT JOIN dbo.Builds b ON lot.BuildId = b.BuildId' : '',
      needsMaterialJoin ? 'LEFT JOIN dbo.Materials m ON lot.MaterialID = m.MaterialID' : '',
      needsVendorJoin ? 'LEFT JOIN dbo.Vendors ven ON COALESCE(lot.VendorId, m.VendorId) = ven.VendorId' : '',
    ]
      .filter(Boolean)
      .join('\n      ');

    const countSql = lowStock
      ? `SELECT COUNT(1) AS TotalCount FROM dbo.vw_Web_Inventory_WithOutbounds v WHERE 1=1${viewWhereSql};`
      : `SELECT COUNT(1) AS TotalCount FROM dbo.InventoryLots lot ${baseJoinsSql} WHERE 1=1${baseWhereSql};`;

    const baseSortExpr = BASE_SORT_MAP[sortBy];
    const canTwoStagePaginate = !lowStock && !isAll && Boolean(baseSortExpr);

    let countResult;
    let dataResult;

    if (canTwoStagePaginate) {
      // Stage 1: paginate LotRecordId directly on dbo.InventoryLots, then fetch only those IDs from the pivot view
      const pageIdsSql = `
        SELECT lot.LotRecordId
        FROM dbo.InventoryLots lot
        ${baseJoinsSql}
        WHERE 1=1${baseWhereSql}
        ORDER BY ${baseSortExpr} ${sortDir}, lot.LotRecordId DESC
        OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;`;

      const [cRes, idRes] = await Promise.all([reqCount.query(countSql), reqData.query(pageIdsSql)]);
      countResult = cRes;
      const pageIds = (idRes.recordset || [])
        .map((r) => Number(r.LotRecordId))
        .filter((id) => Number.isInteger(id) && id > 0);

      if (pageIds.length === 0) {
        dataResult = { recordset: [] };
      } else {
        const viewSql = `
          SELECT ${VIEW_SELECT_COLUMNS}
          FROM dbo.vw_Web_Inventory_WithOutbounds v
          WHERE v.LotRecordId IN (${pageIds.join(',')})
          ORDER BY ${sortExpr} ${sortDir}, v.LotRecordId DESC;`;
        dataResult = await pool.request().query(viewSql);
      }
    } else {
      const pagingClause = isAll ? '' : 'OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY';
      const dataSql = `
        SELECT ${VIEW_SELECT_COLUMNS}
        FROM dbo.vw_Web_Inventory_WithOutbounds v
        WHERE 1=1${viewWhereSql}
        ORDER BY ${sortExpr} ${sortDir}, v.LotRecordId DESC
        ${pagingClause};`;

      [countResult, dataResult] = await Promise.all([reqCount.query(countSql), reqData.query(dataSql)]);
    }

    const totalItems = (countResult.recordset[0] && countResult.recordset[0].TotalCount) || 0;

    const lots = (dataResult.recordset || []).map((rawRow) => {
      const row = normalizeRowDatesForApi(rawRow);
      const materialDescription = formatMaterialDescription(
        row.MaterialName,
        row.VendorName,
        row.LotConfig
      );

      const qtyBefore = Number(row.QtyBefore) || 0;
      const qtyAfter = Number(row.QtyAfter) || 0;
      const receivedIso = row.ReceivedDate || '';
      const createdIso = row.CreatedAt ? new Date(row.CreatedAt).toISOString() : '';

      return {
        ...row,
        InventoryLotID: row.InventoryLotID,
        LotRecordId: row.LotRecordId,
        LotId: row.LotId,
        LotCode: row.LotCode,
        Bill: row.Bill,
        BillNo: row.BillNo,
        IV: row.IV,
        InvoiceNo: row.InvoiceNo,
        MaterialDescription: materialDescription,
        ReceivedDate: receivedIso,
        ReceiveDate: receivedIso,
        ShipmentQty: row.ShipmentQty ?? 0,
        QtyXuatHang: row.QtyXuatHang ?? 0,
        QtyTonKho: row.QtyTonKho ?? 0,
        TongQtyTonCaDon: row.TongQtyTonCaDon ?? 0,
        StockQty: row.QtyTonKho ?? row.StockQty ?? 0,
        CreateDate: createdIso,
        CreatedAt: createdIso,
        QtyBefore: qtyBefore,
        QtyAfter: qtyAfter,
      };
    });

    res.json(buildPaginatedResponse(lots, { page, pageSize, totalItems, isAll }));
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
  cacheFetcher: masterData.getProjects,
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
  cacheFetcher: masterData.getVendors,
  countFromSql: 'dbo.Vendors',
  selectColsSql: 'VendorId AS VendorID, VendorName, Country, IsActive',
  fromSql: 'dbo.Vendors',
  searchWhereSql: 'VendorName LIKE @search OR Country LIKE @search',
  orderBySql: 'VendorName ASC, VendorId DESC',
  errorLabel: 'nhà cung cấp',
});

/**
 * GET /api/warehouse/builds
 * Paginated builds list with optional search.
 */
const getBuildsPaginated = (req, res) => runPaginatedSearchList(req, res, {
  cacheFetcher: masterData.getBuilds,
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
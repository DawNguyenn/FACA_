-- ============================================================================
-- PHASE 4 (UNIFIED CORE + INDEXES + ETL): 04_core_indexes_and_unified_views.sql
-- Muc tieu:
--   1. Kiem tra rang buoc Schema & kieu du lieu khoa ngoai chuan (Vendors,
--      issue_audit_logs.issue_id BIGINT, PickingRequests.AnalysisIssueId BIGINT,
--      issues.BuildId INT, cot mo rong InventoryLots & InventoryTransactions).
--   2. Tao Covering & Filtered Indexes toi uu cho quy mo 10.000+ dong.
--   3. Luu tru idempotent cac ham lam sach (fn_ParseExcelDate, fn_ParseDecimal).
--   4. Tao/dong bo 4 Core Views chuan:
--        - dbo.vw_Web_Issues_Unified
--        - dbo.vw_Web_Inventory_Master
--        - dbo.vw_Web_Inventory_WithOutbounds
--        - dbo.vw_Web_TransactionHistory
--   5. Cap nhat dbo.sp_ETL_RunAll kem UPDATE STATISTICS ... WITH FULLSCAN.
-- Quy tac: 100% Idempotent (chay lai nhieu lan khong loi).
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- ============================================================================
-- 1. KIEM TRA RANG BUOC SCHEMA & COT MO RONG (IDEMPOTENT)
-- ============================================================================
IF OBJECT_ID(N'dbo.Vendors', N'U') IS NULL
    RAISERROR(N'Thieu bang chuan dbo.Vendors trong FACA_DB.', 16, 1);

IF OBJECT_ID(N'dbo.issues', N'U') IS NOT NULL AND COL_LENGTH('dbo.issues', 'BuildId') IS NULL
    ALTER TABLE dbo.issues ADD BuildId INT NULL;

IF OBJECT_ID(N'dbo.PickingRequests', N'U') IS NOT NULL AND COL_LENGTH('dbo.PickingRequests', 'AnalysisIssueId') IS NULL
    ALTER TABLE dbo.PickingRequests ADD AnalysisIssueId BIGINT NULL;

IF OBJECT_ID(N'dbo.InventoryLots', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.InventoryLots', 'Location') IS NULL        ALTER TABLE dbo.InventoryLots ADD Location NVARCHAR(100) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'NoID') IS NULL            ALTER TABLE dbo.InventoryLots ADD NoID NVARCHAR(100) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'IQA_Result') IS NULL      ALTER TABLE dbo.InventoryLots ADD IQA_Result NVARCHAR(50) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'PackNo') IS NULL          ALTER TABLE dbo.InventoryLots ADD PackNo NVARCHAR(50) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'PackQty') IS NULL         ALTER TABLE dbo.InventoryLots ADD PackQty DECIMAL(18, 2) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'PackCount') IS NULL       ALTER TABLE dbo.InventoryLots ADD PackCount INT NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'PartNo') IS NULL          ALTER TABLE dbo.InventoryLots ADD PartNo NVARCHAR(100) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'FabricationName') IS NULL ALTER TABLE dbo.InventoryLots ADD FabricationName NVARCHAR(255) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'UOM') IS NULL             ALTER TABLE dbo.InventoryLots ADD UOM NVARCHAR(30) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'PONo') IS NULL            ALTER TABLE dbo.InventoryLots ADD PONo NVARCHAR(100) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'DRI') IS NULL             ALTER TABLE dbo.InventoryLots ADD DRI NVARCHAR(100) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'Receiver') IS NULL        ALTER TABLE dbo.InventoryLots ADD Receiver NVARCHAR(150) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'EmployeeCode') IS NULL    ALTER TABLE dbo.InventoryLots ADD EmployeeCode NVARCHAR(50) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'SpecialNote') IS NULL     ALTER TABLE dbo.InventoryLots ADD SpecialNote NVARCHAR(500) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'Note') IS NULL            ALTER TABLE dbo.InventoryLots ADD Note NVARCHAR(MAX) NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'ChangeDate') IS NULL      ALTER TABLE dbo.InventoryLots ADD ChangeDate DATE NULL;
    IF COL_LENGTH('dbo.InventoryLots', 'ItemCategory') IS NULL    ALTER TABLE dbo.InventoryLots ADD ItemCategory VARCHAR(30) NULL;
END

IF OBJECT_ID(N'dbo.InventoryTransactions', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.InventoryTransactions', 'LotRecordId') IS NULL  ALTER TABLE dbo.InventoryTransactions ADD LotRecordId BIGINT NULL;
    IF COL_LENGTH('dbo.InventoryTransactions', 'ProjectId') IS NULL    ALTER TABLE dbo.InventoryTransactions ADD ProjectId INT NULL;
    IF COL_LENGTH('dbo.InventoryTransactions', 'BuildID') IS NULL      ALTER TABLE dbo.InventoryTransactions ADD BuildID INT NULL;
    IF COL_LENGTH('dbo.InventoryTransactions', 'MaterialID') IS NULL   ALTER TABLE dbo.InventoryTransactions ADD MaterialID INT NULL;
    IF COL_LENGTH('dbo.InventoryTransactions', 'DRI_Name') IS NULL     ALTER TABLE dbo.InventoryTransactions ADD DRI_Name NVARCHAR(100) NULL;
    IF COL_LENGTH('dbo.InventoryTransactions', 'EmployeeCode') IS NULL ALTER TABLE dbo.InventoryTransactions ADD EmployeeCode NVARCHAR(50) NULL;
    IF COL_LENGTH('dbo.InventoryTransactions', 'ExportSeq') IS NULL    ALTER TABLE dbo.InventoryTransactions ADD ExportSeq TINYINT NULL;
END
GO

-- ============================================================================
-- 2. COVERING & FILTERED INDEXES CHO QUY MO 10.000+ DONG
-- ============================================================================

-- 2A. dbo.issues
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.issues') AND name = N'IX_Issues_Web_List')
BEGIN
    CREATE NONCLUSTERED INDEX IX_Issues_Web_List
    ON dbo.issues (category_id, ProjectId, Received_Date DESC, issue_id DESC)
    INCLUDE (
        BuildId, BuildCode, STT, Sample_Type, Model, Barcode, VCM_ID, Config,
        Process_Stage, Failure_Type, Error_No, Receiver, Analysis_Status,
        Failure_Status, status, DRI_FA, Delivery_Date, Time_Hour, Return_Date,
        SourceKey, CreatedAt
    );
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.issues') AND LOWER(name) = N'ix_issues_barcode')
BEGIN
    CREATE NONCLUSTERED INDEX IX_Issues_Barcode
    ON dbo.issues (Barcode)
    WHERE Barcode IS NOT NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.issues') AND name = N'IX_Issues_ETL_Source')
BEGIN
    CREATE NONCLUSTERED INDEX IX_Issues_ETL_Source
    ON dbo.issues (SourceTable, SourceStagingID);
END
GO

-- 2B. dbo.InventoryTransactions
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.InventoryTransactions') AND name = N'IX_InventoryTransactions_Outbound_Pivot')
BEGIN
    CREATE NONCLUSTERED INDEX IX_InventoryTransactions_Outbound_Pivot
    ON dbo.InventoryTransactions (LotRecordId, TransactionDate ASC, TransactionID ASC)
    INCLUDE (Quantity, DRI_Name, DRI, EmployeeCode, ExportSeq)
    WHERE TransactionType = 'OUTBOUND' AND LotRecordId IS NOT NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.InventoryTransactions') AND name = N'IX_InventoryTransactions_Project_Date')
BEGIN
    CREATE NONCLUSTERED INDEX IX_InventoryTransactions_Project_Date
    ON dbo.InventoryTransactions (ProjectId, TransactionDate DESC)
    INCLUDE (LotRecordId, MaterialID, BuildID, TransactionType, Quantity, DRI_Name, EmployeeCode);
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.InventoryTransactions') AND name = N'IX_InventoryTransactions_ETL_Seq')
BEGIN
    CREATE NONCLUSTERED INDEX IX_InventoryTransactions_ETL_Seq
    ON dbo.InventoryTransactions (LotRecordId, ExportSeq)
    INCLUDE (TransactionType, TransactionDate, Quantity)
    WHERE ExportSeq IS NOT NULL;
END
GO

-- 2C. dbo.InventoryLots
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.InventoryLots') AND name = N'IX_InventoryLots_Web_Category_Project')
BEGIN
    CREATE NONCLUSTERED INDEX IX_InventoryLots_Web_Category_Project
    ON dbo.InventoryLots (ItemCategory, ProjectId, BuildId, MaterialID)
    INCLUDE (
        Lot_ID, VendorId, Config, ReceivedDate, ChangeDate, ShipmentQty, StockQty,
        IQAScrapQty, BillNo, InvoiceNo, Location, NoID, IQA_Result, PackNo, PackQty,
        PackCount, PartNo, FabricationName, UOM, PONo, DRI, Receiver, EmployeeCode,
        SpecialNote, SourceKey, SourceTable, SourceStagingID, CreatedAt, UpdatedAt
    );
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.InventoryLots') AND name = N'IX_InventoryLots_BillPartition')
BEGIN
    CREATE NONCLUSTERED INDEX IX_InventoryLots_BillPartition
    ON dbo.InventoryLots (ProjectId, MaterialID, BillNo)
    INCLUDE (LotRecordId, ShipmentQty, StockQty, IQAScrapQty);
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.InventoryLots') AND name = N'IX_InventoryLots_LotID')
BEGIN
    CREATE NONCLUSTERED INDEX IX_InventoryLots_LotID
    ON dbo.InventoryLots (Lot_ID)
    INCLUDE (LotRecordId, ProjectId, MaterialID, BuildId, StockQty);
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.InventoryLots') AND name = N'IX_InventoryLots_ETL_Source')
BEGIN
    CREATE NONCLUSTERED INDEX IX_InventoryLots_ETL_Source
    ON dbo.InventoryLots (SourceTable, SourceStagingID)
    INCLUDE (LotRecordId, SourceKey, ItemCategory);
END
GO

-- ============================================================================
-- 3. HAM LAM SACH DU LIEU EXCEL (IDEMPOTENT)
-- ============================================================================
CREATE OR ALTER FUNCTION dbo.fn_ParseExcelDate (@RawVal NVARCHAR(100))
RETURNS DATE
AS
BEGIN
    DECLARE @Clean NVARCHAR(100) = LTRIM(RTRIM(@RawVal));
    IF @Clean IS NULL OR @Clean = '' OR @Clean IN ('-', 'N/A', 'NULL', 'TBD')
        RETURN NULL;

    IF CHARINDEX('T', @Clean) > 0
        SET @Clean = LEFT(@Clean, CHARINDEX('T', @Clean) - 1);

    IF TRY_CAST(@Clean AS FLOAT) IS NOT NULL AND CHARINDEX('-', @Clean) = 0 AND CHARINDEX('/', @Clean) = 0
    BEGIN
        DECLARE @Serial FLOAT = TRY_CAST(@Clean AS FLOAT);
        IF @Serial BETWEEN 20000 AND 80000
            RETURN DATEADD(DAY, CAST(@Serial AS INT) - 2, '1900-01-01');
    END

    RETURN COALESCE(
        TRY_CONVERT(DATE, @Clean, 23),
        TRY_CONVERT(DATE, @Clean, 103),
        TRY_CONVERT(DATE, @Clean, 101),
        TRY_CAST(@Clean AS DATE)
    );
END;
GO

CREATE OR ALTER FUNCTION dbo.fn_ParseDecimal (@RawVal NVARCHAR(100))
RETURNS DECIMAL(18, 2)
AS
BEGIN
    DECLARE @Clean NVARCHAR(100) = REPLACE(REPLACE(LTRIM(RTRIM(@RawVal)), ',', ''), ' ', '');
    IF @Clean IS NULL OR @Clean = '' OR @Clean IN ('-', 'N/A', 'NULL')
        RETURN NULL;

    RETURN TRY_CAST(@Clean AS DECIMAL(18, 2));
END;
GO

-- ============================================================================
-- 4. 4 CORE VIEWS CHUAN CHO WEB UI & BACKEND API
-- ============================================================================

-- 4A. dbo.vw_Web_Issues_Unified (Lab FA & LeftOver)
CREATE OR ALTER VIEW dbo.vw_Web_Issues_Unified
AS
SELECT
    i.issue_id                                                     AS IssueId,
    CASE
        WHEN LOWER(ISNULL(i.SourceKey, N'')) LIKE N'leftover%'
          OR UPPER(ISNULL(i.Process_Stage, N'')) = N'LEFTOVER'
          OR UPPER(ISNULL(ic.category_name, N'')) = N'LEFTOVER'
        THEN N'LEFTOVER'
        ELSE N'LAB'
    END                                                            AS DataGroup,
    i.category_id                                                  AS CategoryId,
    i.SourceKey,
    i.ProjectId,
    p.ProjectCode,
    p.ProjectName,
    COALESCE(i.Model, p.ProjectCode)                               AS Model,
    i.BuildId,
    COALESCE(b.BuildCode, i.BuildCode)                             AS BuildCode,
    i.STT,
    i.Sample_Type                                                  AS SampleType,
    i.Barcode,
    i.VCM_ID                                                       AS VcmId,
    i.Config,
    i.Process_Stage                                                AS ProcessStage,
    COALESCE(i.Failure_Type, ic.category_name)                     AS FailureType,
    i.Error_No                                                     AS ErrorNo,
    i.Received_Date                                                AS ReceivedDate,
    i.Receiver,
    i.Analysis_Status                                              AS AnalysisStatus,
    COALESCE(i.Failure_Status, i.status)                           AS FailureStatus,
    i.status                                                       AS Status,
    i.DRI_FA                                                       AS DriFa,
    i.Delivery_Date                                                AS DeliveryDate,
    i.Time_Hour                                                    AS TimeHour,
    COALESCE(i.Current_Symptom, i.symptom)                         AS CurrentSymptom,
    COALESCE(i.Barcode, i.VCM_ID, i.Model)                         AS Title,
    i.root_cause                                                   AS RootCause,
    i.solution                                                     AS Solution,
    i.Return_Date                                                  AS ReturnDate,
    i.note                                                         AS Note,
    CAST(NULL AS NVARCHAR(150))                                    AS CreatedByName,
    CAST(NULL AS NVARCHAR(100))                                    AS Department,
    i.SourceTable,
    i.SourceStagingID,
    i.ImportBatchId,
    i.CreatedAt,
    i.updated_at                                                   AS UpdatedAt
FROM dbo.issues i
LEFT JOIN dbo.Projects         p  ON i.ProjectId   = p.ProjectId
LEFT JOIN dbo.Builds           b  ON i.BuildId     = b.BuildId
LEFT JOIN dbo.issue_categories ic ON i.category_id = ic.category_id;
GO

-- 4B. dbo.vw_Web_Inventory_Master (Kho tong hop & ton kho dong)
CREATE OR ALTER VIEW dbo.vw_Web_Inventory_Master
AS
WITH OutboundSummary AS (
    SELECT
        t.LotRecordId,
        SUM(ABS(CAST(ISNULL(t.Quantity, 0) AS DECIMAL(18, 4)))) AS TotalIssuedQty,
        MAX(t.TransactionDate)                                  AS LastOutputDate
    FROM dbo.InventoryTransactions t
    WHERE t.TransactionType = 'OUTBOUND'
      AND t.LotRecordId IS NOT NULL
    GROUP BY t.LotRecordId
)
SELECT
    lot.LotRecordId,
    COALESCE(lot.ItemCategory, 'NVL')                                  AS ItemCategory,
    lot.SourceKey,
    lot.ProjectId,
    p.ProjectCode                                                      AS Model,
    p.ProjectCode,
    p.ProjectName,
    lot.BuildId,
    b.BuildCode                                                        AS Build,
    b.BuildCode,
    lot.ChangeDate,
    lot.ReceivedDate,
    lot.MaterialID,
    COALESCE(m.MaterialName, lot.PartNo)                               AS Material,
    m.MaterialName,
    lot.PartNo,
    lot.FabricationName,
    COALESCE(lot.VendorId, m.VendorId)                                 AS VendorId,
    v.VendorName                                                       AS Vendor,
    v.VendorName,
    m.Description,
    COALESCE(lot.Config, m.Config)                                     AS Config,
    lot.UOM,
    lot.Lot_ID                                                         AS LotId,
    lot.NoID,
    lot.PONo,
    lot.BillNo                                                         AS Bill,
    lot.InvoiceNo                                                      AS IV,
    lot.Location,
    lot.IQA_Result                                                     AS IQAResult,
    lot.PackNo                                                         AS STTPack,
    lot.PackQty,
    lot.PackCount                                                      AS DemSoLuongPack,
    ISNULL(lot.ShipmentQty, 0)                                         AS ShipmentQty,
    ISNULL(obs.TotalIssuedQty, 0)                                      AS QtyXuatHang,
    ISNULL(lot.IQAScrapQty, 0)                                         AS IQAScrap,
    CASE
        WHEN obs.TotalIssuedQty IS NOT NULL
        THEN (ISNULL(lot.ShipmentQty, 0) - ISNULL(obs.TotalIssuedQty, 0) - ISNULL(lot.IQAScrapQty, 0))
        ELSE COALESCE(lot.StockQty, ISNULL(lot.ShipmentQty, 0) - ISNULL(lot.IQAScrapQty, 0))
    END                                                                AS QtyTonKho,
    ISNULL(lot.StockQty, 0)                                            AS StockQty,
    SUM(
        CASE
            WHEN obs.TotalIssuedQty IS NOT NULL
            THEN (ISNULL(lot.ShipmentQty, 0) - ISNULL(obs.TotalIssuedQty, 0) - ISNULL(lot.IQAScrapQty, 0))
            ELSE COALESCE(lot.StockQty, ISNULL(lot.ShipmentQty, 0) - ISNULL(lot.IQAScrapQty, 0))
        END
    ) OVER (PARTITION BY lot.ProjectId, lot.MaterialID, lot.BillNo)    AS TongQtyTonCaDon,
    obs.LastOutputDate                                                 AS OutputDate,
    lot.DRI,
    lot.Receiver,
    lot.EmployeeCode                                                   AS MaNhanVien,
    lot.SpecialNote,
    lot.Note                                                           AS GhiChu,
    lot.SourceTable,
    lot.SourceStagingID,
    lot.ImportBatchId,
    lot.CreatedAt,
    lot.UpdatedAt
FROM dbo.InventoryLots lot
LEFT JOIN dbo.Projects        p   ON lot.ProjectId = p.ProjectId
LEFT JOIN dbo.Builds          b   ON lot.BuildId   = b.BuildId
LEFT JOIN dbo.Materials       m   ON lot.MaterialID = m.MaterialID
LEFT JOIN dbo.Vendors         v   ON COALESCE(lot.VendorId, m.VendorId) = v.VendorId
LEFT JOIN OutboundSummary     obs ON lot.LotRecordId = obs.LotRecordId;
GO

-- 4C. dbo.vw_Web_Inventory_WithOutbounds (Xoay ngang 8 dot xuat Xuat_1 -> Xuat_8)
CREATE OR ALTER VIEW dbo.vw_Web_Inventory_WithOutbounds
AS
WITH RankedOutbounds AS (
    SELECT
        t.LotRecordId,
        CAST(t.TransactionDate AS DATE)                                 AS OutDate,
        COALESCE(t.DRI_Name, CAST(t.DRI AS NVARCHAR(100)), t.EmployeeCode) AS OutDRI,
        ABS(CAST(ISNULL(t.Quantity, 0) AS DECIMAL(18, 4)))              AS OutQty,
        t.Note                                                          AS OutNote,
        ROW_NUMBER() OVER (
            PARTITION BY t.LotRecordId
            ORDER BY ISNULL(t.ExportSeq, 99) ASC, t.TransactionDate ASC, t.TransactionID ASC
        )                                                               AS ExportRank
    FROM dbo.InventoryTransactions t
    WHERE t.TransactionType = 'OUTBOUND'
      AND t.LotRecordId IS NOT NULL
),
PivotedOutbounds AS (
    SELECT
        LotRecordId,
        MAX(CASE WHEN ExportRank = 1 THEN OutDate END) AS Xuat_1_Date,
        MAX(CASE WHEN ExportRank = 1 THEN OutDRI  END) AS Xuat_1_DRI,
        MAX(CASE WHEN ExportRank = 1 THEN OutQty  END) AS Xuat_1_Qty,
        MAX(CASE WHEN ExportRank = 1 THEN OutNote END) AS Xuat_1_Note,

        MAX(CASE WHEN ExportRank = 2 THEN OutDate END) AS Xuat_2_Date,
        MAX(CASE WHEN ExportRank = 2 THEN OutDRI  END) AS Xuat_2_DRI,
        MAX(CASE WHEN ExportRank = 2 THEN OutQty  END) AS Xuat_2_Qty,

        MAX(CASE WHEN ExportRank = 3 THEN OutDate END) AS Xuat_3_Date,
        MAX(CASE WHEN ExportRank = 3 THEN OutDRI  END) AS Xuat_3_DRI,
        MAX(CASE WHEN ExportRank = 3 THEN OutQty  END) AS Xuat_3_Qty,

        MAX(CASE WHEN ExportRank = 4 THEN OutDate END) AS Xuat_4_Date,
        MAX(CASE WHEN ExportRank = 4 THEN OutDRI  END) AS Xuat_4_DRI,
        MAX(CASE WHEN ExportRank = 4 THEN OutQty  END) AS Xuat_4_Qty,

        MAX(CASE WHEN ExportRank = 5 THEN OutDate END) AS Xuat_5_Date,
        MAX(CASE WHEN ExportRank = 5 THEN OutDRI  END) AS Xuat_5_DRI,
        MAX(CASE WHEN ExportRank = 5 THEN OutQty  END) AS Xuat_5_Qty,

        MAX(CASE WHEN ExportRank = 6 THEN OutDate END) AS Xuat_6_Date,
        MAX(CASE WHEN ExportRank = 6 THEN OutDRI  END) AS Xuat_6_DRI,
        MAX(CASE WHEN ExportRank = 6 THEN OutQty  END) AS Xuat_6_Qty,

        MAX(CASE WHEN ExportRank = 7 THEN OutDate END) AS Xuat_7_Date,
        MAX(CASE WHEN ExportRank = 7 THEN OutDRI  END) AS Xuat_7_DRI,
        MAX(CASE WHEN ExportRank = 7 THEN OutQty  END) AS Xuat_7_Qty,

        MAX(CASE WHEN ExportRank = 8 THEN OutDate END) AS Xuat_8_Date,
        MAX(CASE WHEN ExportRank = 8 THEN OutDRI  END) AS Xuat_8_DRI,
        MAX(CASE WHEN ExportRank = 8 THEN OutQty  END) AS Xuat_8_Qty
    FROM RankedOutbounds
    WHERE ExportRank <= 8
    GROUP BY LotRecordId
)
SELECT
    m.*,
    p.Xuat_1_Date, p.Xuat_1_DRI, p.Xuat_1_Qty, p.Xuat_1_Note,
    p.Xuat_2_Date, p.Xuat_2_DRI, p.Xuat_2_Qty,
    p.Xuat_3_Date, p.Xuat_3_DRI, p.Xuat_3_Qty,
    p.Xuat_4_Date, p.Xuat_4_DRI, p.Xuat_4_Qty,
    p.Xuat_5_Date, p.Xuat_5_DRI, p.Xuat_5_Qty,
    p.Xuat_6_Date, p.Xuat_6_DRI, p.Xuat_6_Qty,
    p.Xuat_7_Date, p.Xuat_7_DRI, p.Xuat_7_Qty,
    p.Xuat_8_Date, p.Xuat_8_DRI, p.Xuat_8_Qty
FROM dbo.vw_Web_Inventory_Master m
LEFT JOIN PivotedOutbounds p ON m.LotRecordId = p.LotRecordId;
GO

-- 4D. dbo.vw_Web_TransactionHistory (Lich su giao dich chi tiet)
CREATE OR ALTER VIEW dbo.vw_Web_TransactionHistory
AS
SELECT
    t.TransactionID,
    t.LotRecordId,
    t.TransactionType,
    t.ReferenceNo,
    t.ExportSeq,
    COALESCE(t.ProjectId, lot.ProjectId)                           AS ProjectId,
    COALESCE(p.ProjectCode, t.ModelName)                           AS Model,
    p.ProjectCode,
    p.ProjectName,
    COALESCE(t.BuildID, lot.BuildId)                               AS BuildID,
    b.BuildCode                                                    AS Build,
    b.BuildCode,
    COALESCE(t.MaterialID, lot.MaterialID)                         AS MaterialID,
    m.MaterialName                                                 AS Material,
    m.MaterialName,
    lot.Lot_ID                                                     AS LotId,
    lot.Lot_ID                                                     AS LotCode,
    t.SampleType,
    t.Barcode,
    t.VCM_ID                                                       AS VcmId,
    t.VCM_ID,
    COALESCE(t.Config, lot.Config)                                 AS Config,
    t.Quantity,
    t.ConfirmedQty,
    t.AnalysisStatus,
    COALESCE(t.DRI_Name, CAST(t.DRI AS NVARCHAR(100)), t.RequesterName) AS DRI,
    COALESCE(t.DRI_Name, CAST(t.DRI AS NVARCHAR(100)), t.RequesterName, t.ReceiverName) AS DRI_Name,
    t.RequesterName,
    t.ReceiverName,
    COALESCE(t.EmployeeCode, CAST(t.EmployeeID AS NVARCHAR(50)))   AS EmployeeCode,
    t.TransactionDate,
    t.Note,
    u.full_name                                                    AS CreatedByName,
    t.SourceTable,
    t.SourceStagingID,
    t.ImportBatchId,
    t.CreatedAt
FROM dbo.InventoryTransactions t
LEFT JOIN dbo.InventoryLots lot ON t.LotRecordId                        = lot.LotRecordId
LEFT JOIN dbo.Projects      p   ON COALESCE(t.ProjectId, lot.ProjectId) = p.ProjectId
LEFT JOIN dbo.Builds        b   ON COALESCE(t.BuildID, lot.BuildId)     = b.BuildId
LEFT JOIN dbo.Materials     m   ON COALESCE(t.MaterialID, lot.MaterialID) = m.MaterialID
LEFT JOIN dbo.users         u   ON t.CreatedBy                          = u.user_id;
GO

-- ============================================================================
-- 5. CAP NHAT dbo.sp_ETL_RunAll KEM UPDATE STATISTICS ... WITH FULLSCAN
-- ============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_ETL_RunAll
AS
BEGIN
    SET NOCOUNT ON;
    BEGIN TRY
        EXEC dbo.sp_ETL_SyncMasterData;
        EXEC dbo.sp_ETL_SyncIssues;
        EXEC dbo.sp_ETL_SyncInventory;

        -- Tu dong lam sach chuoi bi dinh dau ',' / '"' hoac ngay lech cot CSV sau khi dong bo
        IF OBJECT_ID(N'dbo.fn_CleanImportText', N'FN') IS NOT NULL
        BEGIN
            UPDATE dbo.issues
            SET
                Return_Date = COALESCE(Return_Date, TRY_CONVERT(DATE, LEFT(LTRIM(note), 10), 23)),
                note        = dbo.fn_CleanImportText(SUBSTRING(LTRIM(note), 12, LEN(note)))
            WHERE LTRIM(ISNULL(note, N'')) LIKE N'[12][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9],%';

            UPDATE dbo.issues
            SET
                note            = dbo.fn_CleanImportText(note),
                Current_Symptom = dbo.fn_CleanImportText(Current_Symptom),
                symptom         = dbo.fn_CleanImportText(symptom)
            WHERE note LIKE N',%' OR note LIKE N'%,' OR note LIKE N'%"%'
               OR Current_Symptom LIKE N',%' OR Current_Symptom LIKE N'%,' OR Current_Symptom LIKE N'%"%'
               OR symptom LIKE N',%' OR symptom LIKE N'%,' OR symptom LIKE N'%"%';

            UPDATE dbo.InventoryLots
            SET
                Note        = dbo.fn_CleanImportText(Note),
                SpecialNote = dbo.fn_CleanImportText(SpecialNote)
            WHERE Note LIKE N',%' OR Note LIKE N'%,' OR Note LIKE N'%"%'
               OR SpecialNote LIKE N',%' OR SpecialNote LIKE N'%,' OR SpecialNote LIKE N'%"%';
        END

        -- Cap nhat thong ke truy van sau khi dong bo du lieu quy mo 10.000+ dong
        UPDATE STATISTICS dbo.issues WITH FULLSCAN;
        UPDATE STATISTICS dbo.InventoryLots WITH FULLSCAN;
        UPDATE STATISTICS dbo.InventoryTransactions WITH FULLSCAN;

        SELECT 'Projects'              AS TableName, COUNT(*) AS TotalRows FROM dbo.Projects
        UNION ALL
        SELECT 'Builds',                             COUNT(*) FROM dbo.Builds
        UNION ALL
        SELECT 'Vendors',                            COUNT(*) FROM dbo.Vendors
        UNION ALL
        SELECT 'Materials',                          COUNT(*) FROM dbo.Materials
        UNION ALL
        SELECT 'Issues (Lab+LeftOver)',              COUNT(*) FROM dbo.issues
        UNION ALL
        SELECT 'InventoryLots',                      COUNT(*) FROM dbo.InventoryLots
        UNION ALL
        SELECT 'InventoryTransactions',              COUNT(*) FROM dbo.InventoryTransactions;
    END TRY
    BEGIN CATCH
        DECLARE @ErrMsg NVARCHAR(4000) = ERROR_MESSAGE();
        RAISERROR(N'Lỗi trong quá trình chạy ETL: %s', 16, 1, @ErrMsg);
    END CATCH
END;
GO

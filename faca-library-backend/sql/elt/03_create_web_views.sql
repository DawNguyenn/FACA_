-- ============================================================================
-- PHASE 3: 03_create_web_views.sql
-- Muc tieu: Tao he thong SQL Views cho tang Web UI & Backend API, dung 100%
--           tren cac bang Core (tuyet doi KHONG truy van bat ky bang Staging_*,
--           Lab_*, LeftOver_* nao).
-- Da dong bo 100% theo ten cot thuc te cua FACA_DB (LotRecordId, Lot_ID, ...).
-- Danh sach Views:
--   1. dbo.vw_Web_LabAndLeftOver        : Man hinh Lab/FA & LeftOver
--   2. dbo.vw_Web_InventorySummary      : Man hinh Kho tong hop & ton kho dong
--   3. dbo.vw_Web_InventoryOutboundPivot: Man hinh Kho xuat nhieu dot (Xuat_1..8)
--   4. dbo.vw_Web_TransactionHistory    : Popup/Drawer lich su giao dich chi tiet
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ============================================================================
-- VIEW 1: dbo.vw_Web_LabAndLeftOver
-- Thay the hoan toan 26 bang Lab_* va LeftOver_*
-- ============================================================================
CREATE OR ALTER VIEW dbo.vw_Web_LabAndLeftOver
AS
SELECT
    i.issue_id                                                     AS IssueId,
    CASE
        WHEN LOWER(ISNULL(i.SourceKey, N'')) LIKE N'leftover%'
          OR UPPER(ISNULL(i.Process_Stage, N'')) = N'LEFTOVER'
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

-- ============================================================================
-- VIEW 2: dbo.vw_Web_InventorySummary
-- Thay the toan bo cac sheet kho (NPI 8 du an, HTCC_SMT, SparePart, TongTon)
-- Tinh ton kho dong tu dbo.InventoryTransactions theo LotRecordId
-- ============================================================================
CREATE OR ALTER VIEW dbo.vw_Web_InventorySummary
AS
WITH OutboundSummary AS (
    SELECT
        t.LotRecordId,
        SUM(ABS(CAST(ISNULL(t.Quantity, 0) AS DECIMAL(18, 4)))) AS TotalIssuedQty,
        MAX(t.TransactionDate)                                  AS LastOutputDate
    FROM dbo.InventoryTransactions t
    WHERE t.TransactionType IN ('OUTBOUND', 'OUT')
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
    -- So lieu dinh luong (Tinh dong theo thoi gian thuc)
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

-- ============================================================================
-- VIEW 3: dbo.vw_Web_InventoryOutboundPivot
-- Phuc vu giao dien Cap, Tray, SMT27 (xoay ngang 8 cum cot Xuat_1..Xuat_8)
-- ============================================================================
CREATE OR ALTER VIEW dbo.vw_Web_InventoryOutboundPivot
AS
WITH RankedOutbounds AS (
    SELECT
        t.LotRecordId,
        CAST(t.TransactionDate AS DATE)                                 AS OutDate,
        COALESCE(t.DRI_Name, t.RequesterName, t.ReceiverName)           AS OutDRI,
        ABS(CAST(ISNULL(t.Quantity, 0) AS DECIMAL(18, 4)))              AS OutQty,
        t.Note                                                          AS OutNote,
        ROW_NUMBER() OVER (
            PARTITION BY t.LotRecordId
            ORDER BY ISNULL(t.ExportSeq, 99) ASC, t.TransactionDate ASC, t.TransactionID ASC
        )                                                               AS ExportRank
    FROM dbo.InventoryTransactions t
    WHERE t.TransactionType IN ('OUTBOUND', 'OUT')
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
FROM dbo.vw_Web_InventorySummary m
LEFT JOIN PivotedOutbounds p ON m.LotRecordId = p.LotRecordId;
GO

-- ============================================================================
-- VIEW 4: dbo.vw_Web_TransactionHistory
-- Lich su giao dich chi tiet khong gioi han so lan xuat (popup/drawer Web)
-- JOIN qua InventoryLots (LotRecordId -> Lot_ID), Builds (BuildCode), Materials (MaterialName)
-- ============================================================================
CREATE OR ALTER VIEW dbo.vw_Web_TransactionHistory
AS
SELECT
    t.TransactionID,
    t.LotRecordId,
    t.TransactionType,
    t.ReferenceNo,
    t.ExportSeq,
    COALESCE(p.ProjectCode, t.ModelName)                          AS Model,
    b.BuildCode                                                   AS Build,
    m.MaterialName                                                AS Material,
    lot.Lot_ID                                                    AS LotId,
    t.SampleType,
    t.Barcode,
    t.VCM_ID                                                      AS VcmId,
    COALESCE(t.Config, lot.Config)                                AS Config,
    t.Quantity,
    t.ConfirmedQty,
    t.AnalysisStatus,
    COALESCE(t.DRI_Name, CAST(t.DRI AS NVARCHAR(100)), t.RequesterName) AS DRI,
    t.RequesterName,
    t.ReceiverName,
    COALESCE(t.EmployeeCode, CAST(t.EmployeeID AS NVARCHAR(50)))  AS EmployeeCode,
    t.TransactionDate,
    t.Note,
    u.full_name                                                   AS CreatedByName,
    t.SourceTable,
    t.SourceStagingID,
    t.ImportBatchId,
    t.CreatedAt
FROM dbo.InventoryTransactions t
LEFT JOIN dbo.InventoryLots lot ON t.LotRecordId                       = lot.LotRecordId
LEFT JOIN dbo.Projects      p   ON COALESCE(t.ProjectId, lot.ProjectId) = p.ProjectId
LEFT JOIN dbo.Builds        b   ON COALESCE(t.BuildID, lot.BuildId)     = b.BuildId
LEFT JOIN dbo.Materials     m   ON COALESCE(t.MaterialID, lot.MaterialID) = m.MaterialID
LEFT JOIN dbo.users         u   ON t.CreatedBy                         = u.user_id;
GO

PRINT N'=== [Phase 3] Da tao thanh cong 4 Web SQL Views ===';
GO

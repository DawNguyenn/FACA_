-- ============================================================================
-- PHASE 1: 01_alter_core_schema.sql
-- Muc tieu: Bo sung cac cot con thieu cho tang Core (InventoryLots,
--           InventoryTransactions, issues, StocktakeLines), seed danh muc
--           issue_categories ('LAB', 'LEFTOVER'), va danh Index toi uu cho
--           he thong ELT & Web Views.
-- Quy tac:
--   1. 100% Idempotent (chay lai nhieu lan khong bao loi).
--   2. TUYET DOI KHONG tao Foreign Key tu Core tro nguoc ve bang Staging;
--      chi giu vet qua SourceTable, SourceStagingID, SourceKey, ImportBatchId.
--   3. Bao toan du lieu & khoa ngoai hien co (khong DROP bang/cot).
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

PRINT N'=== [Phase 1] Bat dau cap nhat schema tang Core ===';
GO

-- ============================================================================
-- 1. BO SUNG COT CHO dbo.InventoryLots
-- ============================================================================
IF OBJECT_ID(N'dbo.InventoryLots', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.InventoryLots', 'Location') IS NULL
        ALTER TABLE dbo.InventoryLots ADD Location NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'IQA_Result') IS NULL
        ALTER TABLE dbo.InventoryLots ADD IQA_Result NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'PackNo') IS NULL
        ALTER TABLE dbo.InventoryLots ADD PackNo NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'PackQty') IS NULL
        ALTER TABLE dbo.InventoryLots ADD PackQty DECIMAL(18, 2) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'PackCount') IS NULL
        ALTER TABLE dbo.InventoryLots ADD PackCount INT NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'NoID') IS NULL
        ALTER TABLE dbo.InventoryLots ADD NoID NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'PartNo') IS NULL
        ALTER TABLE dbo.InventoryLots ADD PartNo NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'FabricationName') IS NULL
        ALTER TABLE dbo.InventoryLots ADD FabricationName NVARCHAR(255) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'UOM') IS NULL
        ALTER TABLE dbo.InventoryLots ADD UOM NVARCHAR(30) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'PONo') IS NULL
        ALTER TABLE dbo.InventoryLots ADD PONo NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'DRI') IS NULL
        ALTER TABLE dbo.InventoryLots ADD DRI NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'Receiver') IS NULL
        ALTER TABLE dbo.InventoryLots ADD Receiver NVARCHAR(150) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'EmployeeCode') IS NULL
        ALTER TABLE dbo.InventoryLots ADD EmployeeCode NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'SpecialNote') IS NULL
        ALTER TABLE dbo.InventoryLots ADD SpecialNote NVARCHAR(500) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'Note') IS NULL
        ALTER TABLE dbo.InventoryLots ADD Note NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'ChangeDate') IS NULL
        ALTER TABLE dbo.InventoryLots ADD ChangeDate DATE NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'ItemCategory') IS NULL
        ALTER TABLE dbo.InventoryLots ADD ItemCategory VARCHAR(30) NULL; -- 'NVL','HTCC','CAP','TRAY','SMT','SPARE_PART','TONG_TON'

    -- Cot truy vet nguon Staging (KHONG tao FK tro ve Staging)
    IF COL_LENGTH('dbo.InventoryLots', 'SourceTable') IS NULL
        ALTER TABLE dbo.InventoryLots ADD SourceTable NVARCHAR(128) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'SourceStagingID') IS NULL
        ALTER TABLE dbo.InventoryLots ADD SourceStagingID BIGINT NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'SourceKey') IS NULL
        ALTER TABLE dbo.InventoryLots ADD SourceKey NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'ImportBatchId') IS NULL
        ALTER TABLE dbo.InventoryLots ADD ImportBatchId NVARCHAR(64) NULL;

    IF COL_LENGTH('dbo.InventoryLots', 'UpdatedAt') IS NULL
        ALTER TABLE dbo.InventoryLots ADD UpdatedAt DATETIME2(3) NULL;

    -- Go bo rang buoc UNIQUE cu tren (SourceTable, SourceStagingID) de tranh loi
    -- duplicate key khi Staging bi TRUNCATE (reset StagingID ve 1) o cac lan upload moi.
    IF EXISTS (
        SELECT 1 FROM sys.key_constraints
        WHERE name = N'UQ_InvLots_Source'
          AND parent_object_id = OBJECT_ID(N'dbo.InventoryLots')
    )
        ALTER TABLE dbo.InventoryLots DROP CONSTRAINT UQ_InvLots_Source;

    -- Chuan hoa SourceTable (bo tien to 'dbo.' neu co) va backfill ItemCategory con NULL
    UPDATE dbo.InventoryLots
    SET SourceTable = SUBSTRING(SourceTable, 5, 128)
    WHERE LOWER(LEFT(ISNULL(SourceTable, N''), 4)) = N'dbo.';

    UPDATE dbo.InventoryLots
    SET ItemCategory = CASE
        WHEN LOWER(ISNULL(SourceKey, N'')) = N'cap'       THEN 'CAP'
        WHEN LOWER(ISNULL(SourceKey, N'')) = N'tray'      THEN 'TRAY'
        WHEN LOWER(ISNULL(SourceKey, N'')) = N'smt'       THEN 'SMT'
        WHEN LOWER(ISNULL(SourceKey, N'')) = N'htcc'      THEN 'HTCC'
        WHEN LOWER(ISNULL(SourceKey, N'')) = N'sparepart' THEN 'SPARE_PART'
        WHEN LOWER(ISNULL(SourceKey, N'')) = N'tongton'   THEN 'TONG_TON'
        ELSE 'NVL'
    END
    WHERE ItemCategory IS NULL;

    PRINT N'[OK] Da kiem tra/bo sung cot cho dbo.InventoryLots.';
END
ELSE
BEGIN
    RAISERROR(N'Khong tim thay bang dbo.InventoryLots trong database hien tai.', 16, 1);
END
GO

-- ============================================================================
-- 2. BO SUNG COT & FK CHO dbo.InventoryTransactions
--    Tu dong do kieu du lieu (INT / BIGINT) cua dbo.InventoryLots.LotRecordId
--    de dam bao FK_InventoryTransactions_Lots luon khop 100% kieu du lieu.
-- ============================================================================
IF OBJECT_ID(N'dbo.InventoryTransactions', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.InventoryTransactions', 'LotRecordId') IS NULL
    BEGIN
        DECLARE @lotPkType SYSNAME;
        SELECT @lotPkType = t.name
        FROM sys.columns c
        JOIN sys.types t ON c.user_type_id = t.user_type_id
        WHERE c.object_id = OBJECT_ID(N'dbo.InventoryLots')
          AND c.name = N'LotRecordId';

        IF @lotPkType IS NULL SET @lotPkType = N'INT';

        DECLARE @addLotColSql NVARCHAR(MAX) =
            N'ALTER TABLE dbo.InventoryTransactions ADD LotRecordId ' + UPPER(@lotPkType) + N' NULL;';
        EXEC sp_executesql @addLotColSql;
    END

    IF COL_LENGTH('dbo.InventoryTransactions', 'ProjectId') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD ProjectId INT NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'BuildID') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD BuildID INT NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'MaterialID') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD MaterialID INT NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'DRI_Name') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD DRI_Name NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'EmployeeCode') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD EmployeeCode NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'ExportSeq') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD ExportSeq TINYINT NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'VCM_ID') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD VCM_ID NVARCHAR(100) NULL;

    -- Cot truy vet nguon Staging (KHONG tao FK tro ve Staging)
    IF COL_LENGTH('dbo.InventoryTransactions', 'SourceTable') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD SourceTable NVARCHAR(128) NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'SourceStagingID') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD SourceStagingID BIGINT NULL;

    IF COL_LENGTH('dbo.InventoryTransactions', 'ImportBatchId') IS NULL
        ALTER TABLE dbo.InventoryTransactions ADD ImportBatchId NVARCHAR(64) NULL;

    PRINT N'[OK] Da kiem tra/bo sung cot cho dbo.InventoryTransactions.';
END
GO

-- Backfill LotRecordId tu InventoryLotID (chi chay neu DB cu co cot InventoryLotID)
IF OBJECT_ID(N'dbo.InventoryTransactions', N'U') IS NOT NULL
   AND COL_LENGTH('dbo.InventoryTransactions', 'LotRecordId') IS NOT NULL
   AND COL_LENGTH('dbo.InventoryTransactions', 'InventoryLotID') IS NOT NULL
BEGIN
    EXEC sp_executesql N'
        UPDATE t
        SET t.LotRecordId = t.InventoryLotID
        FROM dbo.InventoryTransactions t
        INNER JOIN dbo.InventoryLots l ON l.LotRecordId = t.InventoryLotID
        WHERE t.LotRecordId IS NULL
          AND t.InventoryLotID IS NOT NULL;
    ';
END
GO

-- Tao FK tu InventoryTransactions.LotRecordId -> InventoryLots.LotRecordId (Core -> Core)
IF OBJECT_ID(N'dbo.InventoryTransactions', N'U') IS NOT NULL
   AND OBJECT_ID(N'dbo.InventoryLots', N'U') IS NOT NULL
   AND COL_LENGTH('dbo.InventoryTransactions', 'LotRecordId') IS NOT NULL
   AND NOT EXISTS (
       SELECT 1
       FROM sys.foreign_keys
       WHERE name = N'FK_InventoryTransactions_Lots'
         AND parent_object_id = OBJECT_ID(N'dbo.InventoryTransactions')
   )
BEGIN
    ALTER TABLE dbo.InventoryTransactions WITH CHECK
        ADD CONSTRAINT FK_InventoryTransactions_Lots
        FOREIGN KEY (LotRecordId) REFERENCES dbo.InventoryLots(LotRecordId);

    PRINT N'[OK] Da tao FK_InventoryTransactions_Lots.';
END
GO

-- ============================================================================
-- 3. BO SUNG COT CHO dbo.issues & SEED dbo.issue_categories
-- ============================================================================
IF OBJECT_ID(N'dbo.issues', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.issues', 'ProjectId') IS NULL
        ALTER TABLE dbo.issues ADD ProjectId INT NULL;

    IF COL_LENGTH('dbo.issues', 'BuildId') IS NULL
        ALTER TABLE dbo.issues ADD BuildId INT NULL;

    IF COL_LENGTH('dbo.issues', 'BuildCode') IS NULL
        ALTER TABLE dbo.issues ADD BuildCode NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.issues', 'STT') IS NULL
        ALTER TABLE dbo.issues ADD STT NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.issues', 'Sample_Type') IS NULL
        ALTER TABLE dbo.issues ADD Sample_Type NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.issues', 'Model') IS NULL
        ALTER TABLE dbo.issues ADD Model NVARCHAR(150) NULL;

    IF COL_LENGTH('dbo.issues', 'Barcode') IS NULL
        ALTER TABLE dbo.issues ADD Barcode NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.issues', 'VCM_ID') IS NULL
        ALTER TABLE dbo.issues ADD VCM_ID NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.issues', 'Config') IS NULL
        ALTER TABLE dbo.issues ADD Config NVARCHAR(200) NULL;

    IF COL_LENGTH('dbo.issues', 'Process_Stage') IS NULL
        ALTER TABLE dbo.issues ADD Process_Stage NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.issues', 'Failure_Type') IS NULL
        ALTER TABLE dbo.issues ADD Failure_Type NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.issues', 'Error_No') IS NULL
        ALTER TABLE dbo.issues ADD Error_No NVARCHAR(100) NULL;

    IF COL_LENGTH('dbo.issues', 'Received_Date') IS NULL
        ALTER TABLE dbo.issues ADD Received_Date DATE NULL;

    IF COL_LENGTH('dbo.issues', 'Receiver') IS NULL
        ALTER TABLE dbo.issues ADD Receiver NVARCHAR(150) NULL;

    IF COL_LENGTH('dbo.issues', 'Analysis_Status') IS NULL
        ALTER TABLE dbo.issues ADD Analysis_Status NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.issues', 'Failure_Status') IS NULL
        ALTER TABLE dbo.issues ADD Failure_Status NVARCHAR(150) NULL;

    IF COL_LENGTH('dbo.issues', 'DRI_FA') IS NULL
        ALTER TABLE dbo.issues ADD DRI_FA NVARCHAR(150) NULL;

    IF COL_LENGTH('dbo.issues', 'Delivery_Date') IS NULL
        ALTER TABLE dbo.issues ADD Delivery_Date DATE NULL;

    IF COL_LENGTH('dbo.issues', 'Time_Hour') IS NULL
        ALTER TABLE dbo.issues ADD Time_Hour NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.issues', 'Current_Symptom') IS NULL
        ALTER TABLE dbo.issues ADD Current_Symptom NVARCHAR(MAX) NULL;

    IF COL_LENGTH('dbo.issues', 'Return_Date') IS NULL
        ALTER TABLE dbo.issues ADD Return_Date DATE NULL;

    IF COL_LENGTH('dbo.issues', 'note') IS NULL
        ALTER TABLE dbo.issues ADD note NVARCHAR(MAX) NULL;

    -- Cot truy vet nguon Staging (KHONG tao FK tro ve Staging)
    IF COL_LENGTH('dbo.issues', 'SourceTable') IS NULL
        ALTER TABLE dbo.issues ADD SourceTable NVARCHAR(128) NULL;

    IF COL_LENGTH('dbo.issues', 'SourceStagingID') IS NULL
        ALTER TABLE dbo.issues ADD SourceStagingID BIGINT NULL;

    IF COL_LENGTH('dbo.issues', 'SourceKey') IS NULL
        ALTER TABLE dbo.issues ADD SourceKey NVARCHAR(50) NULL;

    IF COL_LENGTH('dbo.issues', 'ImportBatchId') IS NULL
        ALTER TABLE dbo.issues ADD ImportBatchId NVARCHAR(64) NULL;

    IF COL_LENGTH('dbo.issues', 'CreatedAt') IS NULL
        ALTER TABLE dbo.issues ADD CreatedAt DATETIME2(3) NULL CONSTRAINT DF_issues_CreatedAt DEFAULT (SYSUTCDATETIME());

    IF COL_LENGTH('dbo.issues', 'updated_at') IS NULL
        ALTER TABLE dbo.issues ADD updated_at DATETIME2(3) NULL CONSTRAINT DF_issues_updated_at DEFAULT (SYSUTCDATETIME());

    -- Go bo rang buoc UNIQUE cu tren (SourceTable, SourceStagingID) de tranh loi
    -- duplicate key khi bang Staging Lab/LeftOver bi TRUNCATE (reset StagingID ve 1).
    IF EXISTS (
        SELECT 1 FROM sys.key_constraints
        WHERE name = N'UQ_Issues_Source'
          AND parent_object_id = OBJECT_ID(N'dbo.issues')
    )
        ALTER TABLE dbo.issues DROP CONSTRAINT UQ_Issues_Source;

    UPDATE dbo.issues
    SET SourceTable = SUBSTRING(SourceTable, 5, 128)
    WHERE LOWER(LEFT(ISNULL(SourceTable, N''), 4)) = N'dbo.';

    PRINT N'[OK] Da kiem tra/bo sung cot cho dbo.issues.';
END
GO

-- Dam bao 2 danh muc 'LAB' va 'LEFTOVER' ton tai trong dbo.issue_categories
IF OBJECT_ID(N'dbo.issue_categories', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.issue_categories WHERE UPPER(category_name) = N'LAB')
    BEGIN
        IF COL_LENGTH('dbo.issue_categories', 'description') IS NOT NULL
            EXEC sp_executesql N'INSERT INTO dbo.issue_categories (category_name, description) VALUES (N''LAB'', N''Du lieu phan tich loi Lab/FA'');';
        ELSE
            EXEC sp_executesql N'INSERT INTO dbo.issue_categories (category_name) VALUES (N''LAB'');';
    END

    IF NOT EXISTS (SELECT 1 FROM dbo.issue_categories WHERE UPPER(category_name) = N'LEFTOVER')
    BEGIN
        IF COL_LENGTH('dbo.issue_categories', 'description') IS NOT NULL
            EXEC sp_executesql N'INSERT INTO dbo.issue_categories (category_name, description) VALUES (N''LEFTOVER'', N''Du lieu hang du / mau ton LeftOver'');';
        ELSE
            EXEC sp_executesql N'INSERT INTO dbo.issue_categories (category_name) VALUES (N''LEFTOVER'');';
    END

    PRINT N'[OK] Da dam bao danh muc LAB va LEFTOVER trong dbo.issue_categories.';
END
GO

-- ============================================================================
-- 4. KIEM TRA COMPUTED COLUMN VarianceQty TREN dbo.StocktakeLines
-- ============================================================================
IF OBJECT_ID(N'dbo.StocktakeLines', N'U') IS NOT NULL
   AND COL_LENGTH('dbo.StocktakeLines', 'VarianceQty') IS NULL
BEGIN
    ALTER TABLE dbo.StocktakeLines
        ADD VarianceQty AS (ActualQty - ExpectedQty) PERSISTED;

    PRINT N'[OK] Da bo sung computed column VarianceQty cho dbo.StocktakeLines.';
END
GO

-- ============================================================================
-- 4b. BO SUNG TRANG THAI 'REJECTED' CHO CHECK CONSTRAINT dbo.PickingRequests
-- ============================================================================
IF OBJECT_ID(N'dbo.PickingRequests', N'U') IS NOT NULL
   AND EXISTS (
       SELECT 1 FROM sys.check_constraints
       WHERE name = N'CK_PickingRequests_Status_Lab'
         AND parent_object_id = OBJECT_ID(N'dbo.PickingRequests')
         AND definition NOT LIKE N'%REJECTED%'
   )
BEGIN
    ALTER TABLE dbo.PickingRequests DROP CONSTRAINT CK_PickingRequests_Status_Lab;
    ALTER TABLE dbo.PickingRequests WITH CHECK
        ADD CONSTRAINT CK_PickingRequests_Status_Lab
        CHECK (Status IN ('PENDING', 'IN_PROGRESS', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED'));
    PRINT N'[OK] Da bo sung trang thai REJECTED vao CK_PickingRequests_Status_Lab.';
END
GO

-- ============================================================================
-- 5. TAO NON-CLUSTERED INDEXES TOI UU CHO ELT & WEB VIEWS (Idempotent)
-- ============================================================================
IF OBJECT_ID(N'dbo.issues', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Issues_Category_Project' AND object_id = OBJECT_ID(N'dbo.issues'))
        CREATE NONCLUSTERED INDEX IX_Issues_Category_Project
            ON dbo.issues (category_id, ProjectId)
            INCLUDE (Barcode, Analysis_Status, Received_Date, SourceKey);

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Issues_Source_Staging' AND object_id = OBJECT_ID(N'dbo.issues'))
        CREATE NONCLUSTERED INDEX IX_Issues_Source_Staging
            ON dbo.issues (SourceTable, SourceStagingID)
            INCLUDE (SourceKey, ImportBatchId);

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Issues_Barcode' AND object_id = OBJECT_ID(N'dbo.issues'))
        CREATE NONCLUSTERED INDEX IX_Issues_Barcode
            ON dbo.issues (Barcode)
            WHERE Barcode IS NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Issues_SourceKey' AND object_id = OBJECT_ID(N'dbo.issues'))
        CREATE NONCLUSTERED INDEX IX_Issues_SourceKey
            ON dbo.issues (SourceKey)
            WHERE SourceKey IS NOT NULL;
END
GO

IF OBJECT_ID(N'dbo.InventoryLots', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_InventoryLots_Project_Material' AND object_id = OBJECT_ID(N'dbo.InventoryLots'))
        CREATE NONCLUSTERED INDEX IX_InventoryLots_Project_Material
            ON dbo.InventoryLots (ProjectId, MaterialID, ItemCategory)
            INCLUDE (BuildId, VendorId, Lot_ID, BillNo, ShipmentQty, IQAScrapQty, StockQty);

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_InventoryLots_NaturalKey' AND object_id = OBJECT_ID(N'dbo.InventoryLots'))
        CREATE NONCLUSTERED INDEX IX_InventoryLots_NaturalKey
            ON dbo.InventoryLots (Lot_ID, MaterialID, ItemCategory)
            INCLUDE (ProjectId, BillNo, PackNo);

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_InventoryLots_SourceKey' AND object_id = OBJECT_ID(N'dbo.InventoryLots'))
        CREATE NONCLUSTERED INDEX IX_InventoryLots_SourceKey
            ON dbo.InventoryLots (SourceKey, SourceTable, SourceStagingID);
END
GO

IF OBJECT_ID(N'dbo.InventoryTransactions', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_InventoryTransactions_LotRecordId' AND object_id = OBJECT_ID(N'dbo.InventoryTransactions'))
        CREATE NONCLUSTERED INDEX IX_InventoryTransactions_LotRecordId
            ON dbo.InventoryTransactions (LotRecordId, TransactionType)
            INCLUDE (Quantity, TransactionDate, ExportSeq, DRI_Name);

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_InventoryTransactions_Lot_Ref' AND object_id = OBJECT_ID(N'dbo.InventoryTransactions'))
        CREATE NONCLUSTERED INDEX IX_InventoryTransactions_Lot_Ref
            ON dbo.InventoryTransactions (LotRecordId, ReferenceNo)
            WHERE LotRecordId IS NOT NULL;
END
GO

PRINT N'=== [Phase 1] Hoan tat cap nhat schema tang Core ===';
GO

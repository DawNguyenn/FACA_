-- ==============================================================
-- FACA_WMS_Schema.sql (Phien ban nghiep vu Lab & Ky su)
-- -----------------------------------------------------------
-- PHAN 1: CO SO DU LIEU (SQL SERVER)
-- Khong bat buoc PO_No, SupplierName, SO_No, CustomerName.
-- Bo sung thong tin ky su & mau Lab:
--   RequesterName, ReceiverName, SampleType, ModelName,
--   Barcode, VcmID, Config, AnalysisStatus, ReturnCondition
-- -----------------------------------------------------------
-- Quy tac: KHONG DUOC DROP bang cu; chi CREATE/ALTER khi chua co.
-- Chay tren database FACA_DB.
-- ==============================================================

USE FACA_DB;
GO

----------------------------------------------------------
-- 1. PHIEU NHAP KHO / HOAN TRA MAU VE KHO (InboundOrders)
----------------------------------------------------------
IF OBJECT_ID('dbo.InboundOrders', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.InboundOrders (
        InboundID         INT IDENTITY(1,1) PRIMARY KEY,
        OrderCode         NVARCHAR(60)  NULL,
        OrderKind         VARCHAR(30)   NOT NULL DEFAULT ('RETURN_FROM_LAB'), -- RETURN_FROM_LAB | NEW_INBOUND
        RequesterName     NVARCHAR(150) NULL, -- Ten ky su yeu cau / ban giao (DRI_FA)
        ReceiverName      NVARCHAR(150) NULL, -- Nguoi nhan kho
        PO_No             NVARCHAR(60)  NULL, -- Khong bat buoc
        SupplierName      NVARCHAR(200) NULL, -- Khong bat buoc
        ExpectedDate      DATE          NOT NULL DEFAULT (CAST(SYSUTCDATETIME() AS DATE)),
        ReturnDate        DATE          NULL,
        TotalQty          DECIMAL(18,4) NOT NULL DEFAULT (0),
        Status            VARCHAR(20)   NOT NULL DEFAULT ('PENDING'),
        ApprovedBy        INT NULL REFERENCES dbo.users(user_id),
        ReceivedBy        INT NULL REFERENCES dbo.users(user_id),
        ReceiptDate       DATETIME2(3) NULL,
        Remark            NVARCHAR(500) NULL,
        CreatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME()),
        UpdatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME())
    );
END
GO

-- Neu bang InboundOrders da ton tai tu truoc: cho phep PO_No, SupplierName NULL & bo sung cot Lab
IF COL_LENGTH('dbo.InboundOrders', 'PO_No') IS NOT NULL
    ALTER TABLE dbo.InboundOrders ALTER COLUMN PO_No NVARCHAR(60) NULL;
GO

IF COL_LENGTH('dbo.InboundOrders', 'SupplierName') IS NOT NULL
    ALTER TABLE dbo.InboundOrders ALTER COLUMN SupplierName NVARCHAR(200) NULL;
GO

IF COL_LENGTH('dbo.InboundOrders', 'OrderCode') IS NULL
    ALTER TABLE dbo.InboundOrders ADD OrderCode NVARCHAR(60) NULL;
GO

IF COL_LENGTH('dbo.InboundOrders', 'OrderKind') IS NULL
    ALTER TABLE dbo.InboundOrders ADD OrderKind VARCHAR(30) NOT NULL DEFAULT ('RETURN_FROM_LAB');
GO

IF COL_LENGTH('dbo.InboundOrders', 'RequesterName') IS NULL
    ALTER TABLE dbo.InboundOrders ADD RequesterName NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InboundOrders', 'ReceiverName') IS NULL
    ALTER TABLE dbo.InboundOrders ADD ReceiverName NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InboundOrders', 'ReturnDate') IS NULL
    ALTER TABLE dbo.InboundOrders ADD ReturnDate DATE NULL;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = 'CK_InboundStatus' AND parent_object_id = OBJECT_ID('dbo.InboundOrders')
)
BEGIN
    ALTER TABLE dbo.InboundOrders
        ADD CONSTRAINT CK_InboundStatus
        CHECK (Status IN ('PENDING','APPROVED','RECEIVED','PARTIAL','CANCELLED'));
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InboundOrders_Requester' AND object_id = OBJECT_ID('dbo.InboundOrders'))
    CREATE INDEX IX_InboundOrders_Requester ON dbo.InboundOrders(RequesterName);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InboundOrders_Status' AND object_id = OBJECT_ID('dbo.InboundOrders'))
    CREATE INDEX IX_InboundOrders_Status ON dbo.InboundOrders(Status);
GO

----------------------------------------------------------
-- 2. PHIEU CAP / XUAT MAU RA LAB (OutboundOrders)
----------------------------------------------------------
IF OBJECT_ID('dbo.OutboundOrders', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.OutboundOrders (
        OutboundID        INT IDENTITY(1,1) PRIMARY KEY,
        OrderCode         NVARCHAR(60)  NULL,
        RequesterName     NVARCHAR(150) NULL, -- Ten ky su yeu cau lay mau ra Lab
        SO_No             NVARCHAR(60)  NULL, -- Khong bat buoc
        CustomerName      NVARCHAR(200) NULL, -- Khong bat buoc
        RequestDate       DATETIME2(3)  NOT NULL DEFAULT (SYSUTCDATETIME()),
        RequiredDate      DATE          NULL,
        TotalQty          DECIMAL(18,4) NOT NULL DEFAULT (0),
        Status            VARCHAR(20)   NOT NULL DEFAULT ('PENDING'),
        ApprovedBy        INT NULL REFERENCES dbo.users(user_id),
        CompletedBy       INT NULL REFERENCES dbo.users(user_id),
        CompletedAt       DATETIME2(3) NULL,
        Remark            NVARCHAR(500) NULL,
        CreatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME()),
        UpdatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME())
    );
END
GO

IF COL_LENGTH('dbo.OutboundOrders', 'SO_No') IS NOT NULL
    ALTER TABLE dbo.OutboundOrders ALTER COLUMN SO_No NVARCHAR(60) NULL;
GO

IF COL_LENGTH('dbo.OutboundOrders', 'CustomerName') IS NOT NULL
    ALTER TABLE dbo.OutboundOrders ALTER COLUMN CustomerName NVARCHAR(200) NULL;
GO

IF COL_LENGTH('dbo.OutboundOrders', 'OrderCode') IS NULL
    ALTER TABLE dbo.OutboundOrders ADD OrderCode NVARCHAR(60) NULL;
GO

IF COL_LENGTH('dbo.OutboundOrders', 'RequesterName') IS NULL
    ALTER TABLE dbo.OutboundOrders ADD RequesterName NVARCHAR(150) NULL;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = 'CK_OutboundStatus' AND parent_object_id = OBJECT_ID('dbo.OutboundOrders')
)
BEGIN
    ALTER TABLE dbo.OutboundOrders
        ADD CONSTRAINT CK_OutboundStatus
        CHECK (Status IN ('PENDING','APPROVED','COMPLETED','CANCELLED'));
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OutboundOrders_Requester' AND object_id = OBJECT_ID('dbo.OutboundOrders'))
    CREATE INDEX IX_OutboundOrders_Requester ON dbo.OutboundOrders(RequesterName);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OutboundOrders_Status' AND object_id = OBJECT_ID('dbo.OutboundOrders'))
    CREATE INDEX IX_OutboundOrders_Status ON dbo.OutboundOrders(Status);
GO

----------------------------------------------------------
-- 3. CHI TIET PHIEU NHAP / HOAN TRA (InboundOrderLines)
----------------------------------------------------------
IF OBJECT_ID('dbo.InboundOrderLines', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.InboundOrderLines (
        LineID            INT IDENTITY(1,1) PRIMARY KEY,
        InboundID         INT NOT NULL REFERENCES dbo.InboundOrders(InboundID),
        LotCode           NVARCHAR(50)  NOT NULL,
        LotKey            NVARCHAR(100) NOT NULL,
        MaterialID        INT NOT NULL REFERENCES dbo.Materials(MaterialID),
        MaterialName      NVARCHAR(200) NOT NULL,
        BuildID           INT NULL REFERENCES dbo.Builds(BuildID),
        BuildCode         NVARCHAR(50)  NULL,
        SampleType        NVARCHAR(100) NULL, -- Loai mau (Pilot, Engineering Sample...)
        ModelName         NVARCHAR(150) NULL, -- Model
        Barcode           NVARCHAR(100) NULL, -- Barcode mau
        VcmID             NVARCHAR(100) NULL, -- VCM ID
        Config            NVARCHAR(150) NULL, -- Cau hinh (16GB/1TB, Rev.A...)
        AnalysisStatus    NVARCHAR(50)  NULL, -- Tinh trang phan tich (Closed, In Progress...)
        ReturnCondition   VARCHAR(30)   NULL, -- RETURN_OK | SCRAPPED | NEW_STOCK
        Quantity          DECIMAL(18,4) NOT NULL,
        UOM               NVARCHAR(20)  NOT NULL DEFAULT ('PCS'),
        LotQtyReceived    DECIMAL(18,4) NOT NULL DEFAULT (0),
        CreatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT UQ_InboundOrderLine UNIQUE (InboundID, LotCode)
    );
END
GO

IF COL_LENGTH('dbo.InboundOrderLines', 'SampleType') IS NULL
    ALTER TABLE dbo.InboundOrderLines ADD SampleType NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InboundOrderLines', 'ModelName') IS NULL
    ALTER TABLE dbo.InboundOrderLines ADD ModelName NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InboundOrderLines', 'Barcode') IS NULL
    ALTER TABLE dbo.InboundOrderLines ADD Barcode NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InboundOrderLines', 'VcmID') IS NULL
    ALTER TABLE dbo.InboundOrderLines ADD VcmID NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InboundOrderLines', 'Config') IS NULL
    ALTER TABLE dbo.InboundOrderLines ADD Config NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InboundOrderLines', 'AnalysisStatus') IS NULL
    ALTER TABLE dbo.InboundOrderLines ADD AnalysisStatus NVARCHAR(50) NULL;
GO

IF COL_LENGTH('dbo.InboundOrderLines', 'ReturnCondition') IS NULL
    ALTER TABLE dbo.InboundOrderLines ADD ReturnCondition VARCHAR(30) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InboundOrderLines_Inbound' AND object_id = OBJECT_ID('dbo.InboundOrderLines'))
    CREATE INDEX IX_InboundOrderLines_Inbound ON dbo.InboundOrderLines(InboundID);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InboundOrderLines_Barcode' AND object_id = OBJECT_ID('dbo.InboundOrderLines'))
    CREATE INDEX IX_InboundOrderLines_Barcode ON dbo.InboundOrderLines(Barcode);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InboundOrderLines_LotKey' AND object_id = OBJECT_ID('dbo.InboundOrderLines'))
    CREATE INDEX IX_InboundOrderLines_LotKey ON dbo.InboundOrderLines(LotCode);
GO

----------------------------------------------------------
-- 4. CHI TIET PHIEU CAP / XUAT RA LAB (OutboundOrderLines)
----------------------------------------------------------
IF OBJECT_ID('dbo.OutboundOrderLines', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.OutboundOrderLines (
        LineID            INT IDENTITY(1,1) PRIMARY KEY,
        OutboundID        INT NOT NULL REFERENCES dbo.OutboundOrders(OutboundID),
        LotKey            NVARCHAR(100) NOT NULL,
        LotCode           NVARCHAR(50)  NOT NULL,
        MaterialID        INT NOT NULL REFERENCES dbo.Materials(MaterialID),
        MaterialName      NVARCHAR(200) NOT NULL,
        BuildID           INT NULL REFERENCES dbo.Builds(BuildID),
        BuildCode         NVARCHAR(50)  NULL,
        SampleType        NVARCHAR(100) NULL, -- Loai mau
        ModelName         NVARCHAR(150) NULL, -- Model
        Barcode           NVARCHAR(100) NULL, -- Barcode mau
        VcmID             NVARCHAR(100) NULL, -- VCM ID
        Config            NVARCHAR(150) NULL, -- Config
        Quantity          DECIMAL(18,4) NOT NULL,
        UOM               NVARCHAR(20)  NOT NULL DEFAULT ('PCS'),
        RemainingQty      DECIMAL(18,4) NOT NULL DEFAULT (0),
        CreatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT UQ_OutboundOrderLine UNIQUE (OutboundID, LotKey)
    );
END
GO

IF COL_LENGTH('dbo.OutboundOrderLines', 'SampleType') IS NULL
    ALTER TABLE dbo.OutboundOrderLines ADD SampleType NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.OutboundOrderLines', 'ModelName') IS NULL
    ALTER TABLE dbo.OutboundOrderLines ADD ModelName NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.OutboundOrderLines', 'Barcode') IS NULL
    ALTER TABLE dbo.OutboundOrderLines ADD Barcode NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.OutboundOrderLines', 'VcmID') IS NULL
    ALTER TABLE dbo.OutboundOrderLines ADD VcmID NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.OutboundOrderLines', 'Config') IS NULL
    ALTER TABLE dbo.OutboundOrderLines ADD Config NVARCHAR(150) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OutboundOrderLines_Outbound' AND object_id = OBJECT_ID('dbo.OutboundOrderLines'))
    CREATE INDEX IX_OutboundOrderLines_Outbound ON dbo.OutboundOrderLines(OutboundID);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OutboundOrderLines_Barcode' AND object_id = OBJECT_ID('dbo.OutboundOrderLines'))
    CREATE INDEX IX_OutboundOrderLines_Barcode ON dbo.OutboundOrderLines(Barcode);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OutboundOrderLines_LotKey' AND object_id = OBJECT_ID('dbo.OutboundOrderLines'))
    CREATE INDEX IX_OutboundOrderLines_LotKey ON dbo.OutboundOrderLines(LotCode);
GO

----------------------------------------------------------
-- 5. NHAT KY HOAT DONG KHO (InventoryTransactions)
----------------------------------------------------------
IF OBJECT_ID('dbo.InventoryTransactions', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.InventoryTransactions (
        TransactionID     BIGINT IDENTITY(1,1) PRIMARY KEY,
        InventoryLotID    INT NULL,
        TransactionType   VARCHAR(20) NOT NULL,
        TransactionDate   DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME()),
        ReferenceNo       NVARCHAR(60) NULL,
        RequesterName     NVARCHAR(150) NULL,
        ReceiverName      NVARCHAR(150) NULL,
        SampleType        NVARCHAR(100) NULL,
        ModelName         NVARCHAR(150) NULL,
        Barcode           NVARCHAR(100) NULL,
        VcmID             NVARCHAR(100) NULL,
        Config            NVARCHAR(150) NULL,
        AnalysisStatus    NVARCHAR(50) NULL,
        ReturnCondition   VARCHAR(30) NULL,
        LotKey            NVARCHAR(100) NULL,
        LotCode           NVARCHAR(50)  NULL,
        MaterialID        INT NULL REFERENCES dbo.Materials(MaterialID),
        MaterialName      NVARCHAR(200) NULL,
        BuildID           INT NULL REFERENCES dbo.Builds(BuildID),
        BuildCode         NVARCHAR(50)  NULL,
        Quantity          DECIMAL(18,4) NOT NULL,
        PreviousQty       DECIMAL(18,4) NULL,
        NewQty            DECIMAL(18,4) NULL,
        ReferenceLotKey   NVARCHAR(100) NULL,
        ReferenceLotCode  NVARCHAR(50)  NULL,
        EmployeeID        INT NULL REFERENCES dbo.users(user_id),
        CreatedBy         INT NULL REFERENCES dbo.users(user_id),
        Note              NVARCHAR(500) NULL,
        CreatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME())
    );
END
GO

-- Bo sung cac cot neu bang InventoryTransactions da ton tai tu truoc
IF COL_LENGTH('dbo.InventoryTransactions', 'InventoryLotID') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD InventoryLotID INT NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'TransactionDate') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD TransactionDate DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME());
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'ReferenceNo') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD ReferenceNo NVARCHAR(60) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'RequesterName') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD RequesterName NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'ReceiverName') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD ReceiverName NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'SampleType') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD SampleType NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'ModelName') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD ModelName NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'Barcode') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD Barcode NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'VcmID') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD VcmID NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'Config') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD Config NVARCHAR(150) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'AnalysisStatus') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD AnalysisStatus NVARCHAR(50) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'ReturnCondition') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD ReturnCondition VARCHAR(30) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'LotKey') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD LotKey NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'LotCode') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD LotCode NVARCHAR(50) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'MaterialID') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD MaterialID INT NULL REFERENCES dbo.Materials(MaterialID);
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'MaterialName') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD MaterialName NVARCHAR(200) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'BuildID') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD BuildID INT NULL REFERENCES dbo.Builds(BuildID);
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'BuildCode') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD BuildCode NVARCHAR(50) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'PreviousQty') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD PreviousQty DECIMAL(18,4) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'NewQty') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD NewQty DECIMAL(18,4) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'ReferenceLotKey') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD ReferenceLotKey NVARCHAR(100) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'ReferenceLotCode') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD ReferenceLotCode NVARCHAR(50) NULL;
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'EmployeeID') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD EmployeeID INT NULL REFERENCES dbo.users(user_id);
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'CreatedBy') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD CreatedBy INT NULL REFERENCES dbo.users(user_id);
GO

IF COL_LENGTH('dbo.InventoryTransactions', 'CreatedAt') IS NULL
    ALTER TABLE dbo.InventoryTransactions ADD CreatedAt DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME());
GO

-- Tao index sau khi cac cot da chac chan ton tai
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InventoryTransactions_LotID' AND object_id = OBJECT_ID('dbo.InventoryTransactions'))
    CREATE INDEX IX_InventoryTransactions_LotID ON dbo.InventoryTransactions(InventoryLotID);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InventoryTransactions_Barcode' AND object_id = OBJECT_ID('dbo.InventoryTransactions'))
    CREATE INDEX IX_InventoryTransactions_Barcode ON dbo.InventoryTransactions(Barcode);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InventoryTransactions_Requester' AND object_id = OBJECT_ID('dbo.InventoryTransactions'))
    CREATE INDEX IX_InventoryTransactions_Requester ON dbo.InventoryTransactions(RequesterName);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InventoryTransactions_Date' AND object_id = OBJECT_ID('dbo.InventoryTransactions'))
    CREATE INDEX IX_InventoryTransactions_Date ON dbo.InventoryTransactions(TransactionDate DESC);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InventoryTransactions_LotKey' AND object_id = OBJECT_ID('dbo.InventoryTransactions'))
    CREATE INDEX IX_InventoryTransactions_LotKey ON dbo.InventoryTransactions(LotKey);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InventoryTransactions_Type_Ref' AND object_id = OBJECT_ID('dbo.InventoryTransactions'))
    CREATE INDEX IX_InventoryTransactions_Type_Ref ON dbo.InventoryTransactions(TransactionType, ReferenceNo);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InventoryTransactions_CreatedAt' AND object_id = OBJECT_ID('dbo.InventoryTransactions'))
    CREATE INDEX IX_InventoryTransactions_CreatedAt ON dbo.InventoryTransactions(CreatedAt DESC);
GO

----------------------------------------------------------
-- 6. PHIEU KIEM KE (Stocktakes)
----------------------------------------------------------
IF OBJECT_ID('dbo.Stocktakes', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Stocktakes (
        StocktakeID       INT IDENTITY(1,1) PRIMARY KEY,
        PeriodName        NVARCHAR(100) NOT NULL,
        StocktakeDate     DATE          NOT NULL,
        PerformedBy       INT NOT NULL REFERENCES dbo.users(user_id),
        PerformedAt       DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME()),
        Status            VARCHAR(20) NOT NULL DEFAULT ('OPEN'),
        Remark            NVARCHAR(500) NULL,
        CONSTRAINT CK_StocktakeStatus
            CHECK (Status IN ('OPEN','COMPLETED','CANCELLED'))
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Stocktakes_Status' AND object_id = OBJECT_ID('dbo.Stocktakes'))
    CREATE INDEX IX_Stocktakes_Status ON dbo.Stocktakes(Status);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Stocktakes_PerformedBy' AND object_id = OBJECT_ID('dbo.Stocktakes'))
    CREATE INDEX IX_Stocktakes_PerformedBy ON dbo.Stocktakes(PerformedBy);
GO

----------------------------------------------------------
-- 7. BANG KIEM KE CHI TIET (Stocktake Lines)
----------------------------------------------------------
IF OBJECT_ID('dbo.StocktakeLines', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.StocktakeLines (
        LineID            INT IDENTITY(1,1) PRIMARY KEY,
        StocktakeID       INT NOT NULL REFERENCES dbo.Stocktakes(StocktakeID),
        LotKey            NVARCHAR(100) NOT NULL,
        LotCode           NVARCHAR(50)  NOT NULL,
        MaterialID        INT NOT NULL REFERENCES dbo.Materials(MaterialID),
        MaterialName      NVARCHAR(200) NOT NULL,
        BuildID           INT NULL REFERENCES dbo.Builds(BuildID),
        BuildCode         NVARCHAR(50)  NULL,
        ExpectedQty       DECIMAL(18,4) NOT NULL,
        ActualQty         DECIMAL(18,4) NOT NULL,
        VarianceQty       AS (ActualQty - ExpectedQty) PERSISTED,
        UnitCost          DECIMAL(18,4) NULL,
        Note              NVARCHAR(500) NULL,
        CreatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME())
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_StocktakeLines_Stocktake' AND object_id = OBJECT_ID('dbo.StocktakeLines'))
    CREATE INDEX IX_StocktakeLines_Stocktake ON dbo.StocktakeLines(StocktakeID);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_StocktakeLines_LotKey' AND object_id = OBJECT_ID('dbo.StocktakeLines'))
    CREATE INDEX IX_StocktakeLines_LotKey ON dbo.StocktakeLines(LotKey);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_StocktakeLines_Material' AND object_id = OBJECT_ID('dbo.StocktakeLines'))
    CREATE INDEX IX_StocktakeLines_Material ON dbo.StocktakeLines(MaterialID);
GO

----------------------------------------------------------
-- 8. TIEU CHI TON (Min/Max) - Canh bao ton kho
----------------------------------------------------------
IF OBJECT_ID('dbo.MaterialMinMax', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.MaterialMinMax (
        MaterialMinMaxID  INT IDENTITY(1,1) PRIMARY KEY,
        MaterialID        INT NOT NULL REFERENCES dbo.Materials(MaterialID),
        MinQty            DECIMAL(18,4) NOT NULL DEFAULT (0),
        MaxQty            DECIMAL(18,4) NOT NULL DEFAULT (0),
        AlertEnabled      BIT NOT NULL DEFAULT (1),
        CreatedAt         DATETIME2(3) NOT NULL DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT UQ_MaterialMinMax UNIQUE (MaterialID)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MaterialMinMax_MinQty' AND object_id = OBJECT_ID('dbo.MaterialMinMax'))
    CREATE INDEX IX_MaterialMinMax_MinQty ON dbo.MaterialMinMax(MinQty);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MaterialMinMax_MaxQty' AND object_id = OBJECT_ID('dbo.MaterialMinMax'))
    CREATE INDEX IX_MaterialMinMax_MaxQty ON dbo.MaterialMinMax(MaxQty);
GO

----------------------------------------------------------
-- 9. TRIGGER: LOG MOI THAY DOI CUA INVENTORYLOTS
----------------------------------------------------------
IF OBJECT_ID('dbo.trg_InventoryLots_Audit', 'TR') IS NOT NULL
    DROP TRIGGER dbo.trg_InventoryLots_Audit;
GO

CREATE TRIGGER dbo.trg_InventoryLots_Audit
    ON dbo.InventoryLots
    AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    -- --- UPDATE ---
    INSERT INTO dbo.data_audit_logs (
        table_name, record_id, action_type, changed_by, changed_by_name, changed_at, changes_json
    )
    SELECT
        'dbo.InventoryLots',
        CAST(i.InventoryLotID AS VARCHAR(100)),
        'UPDATE',
        NULL,
        SYSTEM_USER,
        GETDATE(),
        (
            SELECT
                (SELECT d.* FROM deleted d WHERE d.InventoryLotID = i.InventoryLotID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS [old],
                (SELECT ins.* FROM inserted ins WHERE ins.InventoryLotID = i.InventoryLotID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS [new]
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        )
    FROM inserted i
    INNER JOIN deleted d ON i.InventoryLotID = d.InventoryLotID;

    -- --- INSERT ---
    INSERT INTO dbo.data_audit_logs (
        table_name, record_id, action_type, changed_by, changed_by_name, changed_at, changes_json
    )
    SELECT
        'dbo.InventoryLots',
        CAST(i.InventoryLotID AS VARCHAR(100)),
        'INSERT',
        NULL,
        SYSTEM_USER,
        GETDATE(),
        (
            SELECT
                NULL AS [old],
                (SELECT ins.* FROM inserted ins WHERE ins.InventoryLotID = i.InventoryLotID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS [new]
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        )
    FROM inserted i
    WHERE NOT EXISTS (SELECT 1 FROM deleted d WHERE d.InventoryLotID = i.InventoryLotID);

    -- --- DELETE ---
    INSERT INTO dbo.data_audit_logs (
        table_name, record_id, action_type, changed_by, changed_by_name, changed_at, changes_json
    )
    SELECT
        'dbo.InventoryLots',
        CAST(d.InventoryLotID AS VARCHAR(100)),
        'DELETE',
        NULL,
        SYSTEM_USER,
        GETDATE(),
        (
            SELECT
                (SELECT del.* FROM deleted del WHERE del.InventoryLotID = d.InventoryLotID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS [old],
                NULL AS [new]
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        )
    FROM deleted d
    WHERE NOT EXISTS (SELECT 1 FROM inserted i WHERE i.InventoryLotID = d.InventoryLotID);
END;
GO
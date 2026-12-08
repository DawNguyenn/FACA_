-- ============================================================================
-- FACA_DB - MBOM (Module Bill Of Materials) schema
-- Idempotent: có thể chạy nhiều lần không ảnh hưởng dữ liệu hiện có.
-- Các bảng: MbomConfigs, MbomItems, MbomProcesses
-- Bổ sung cột MbomId vào dbo.NPI_MaterialRequestLines (chi tiết phiếu cấp phát vật tư).
-- ============================================================================
USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ----------------------------------------------------------------------------
-- 1. dbo.MbomConfigs - Thông tin cấu hình MBOM (dòng Excel, cột A..H)
-- ----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.MbomConfigs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.MbomConfigs (
        MbomId         INT IDENTITY(1,1) PRIMARY KEY,
        ConfigName     NVARCHAR(200) NOT NULL,   -- Col A: Config (vd: C2001B)
        Flow           NVARCHAR(150) NULL,       -- Col B: Flow (vd: SMT -> COB -> FOL -> EOL)
        BomRefCode     NVARCHAR(100) NULL,       -- Col C: ID (vd: MBOM-ATW-C2-001)
        ZeCode         NVARCHAR(100) NULL,       -- Col D: ZE Code
        Packaging      NVARCHAR(150) NULL,       -- Col E: Packking
        ConfigCode     NVARCHAR(150) NULL,       -- Col F: Config Code (vd: ATW_C2001B)
        Apn            NVARCHAR(100) NULL,       -- Col G: APN
        MainInputQty   DECIMAL(18,4) NULL,       -- Col H: Main Input Quantity
        ModelName      NVARCHAR(100) NULL,       -- Model (ATW, BOS, CHS, CLO, PDX, PSM, RENO, SBN, SC_A...)
        SourceFile     NVARCHAR(500) NULL,       -- Tên file nguồn import
        ImportedAt     DATETIME2 NOT NULL CONSTRAINT DF_MbomConfigs_ImportedAt DEFAULT (SYSDATETIME())
    );
END
GO

-- ----------------------------------------------------------------------------
-- 2. dbo.MbomItems - Vật tư thuộc cấu hình (cột I..Q: LG PartNo, V..AD: Mô tả)
-- ----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.MbomItems', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.MbomItems (
        MbomItemId          INT IDENTITY(1,1) PRIMARY KEY,
        MbomId              INT NOT NULL
            CONSTRAINT FK_MbomItems_MbomId FOREIGN KEY (MbomId) REFERENCES dbo.MbomConfigs(MbomId) ON DELETE CASCADE,
        MaterialType        NVARCHAR(50)  NULL,     -- HTCC, Sensor, IRCF, Actuator, Lens, Flex, Stiffener, Shipping tray, Module cap
        MaterialDescription NVARCHAR(255) NULL,     -- Tên NVL_Vendor_Config (khối V..AD)
        LgPartNo            NVARCHAR(120) NULL,     -- LGIT Part No (khối I..Q)
        ConfigName          NVARCHAR(200) NULL,     -- ConfigName từ cột A
        ConfigCode          NVARCHAR(150) NULL      -- ConfigCode từ cột F
    );
END
GO

-- ----------------------------------------------------------------------------
-- 3. dbo.MbomProcesses - Quy trình / Specification của cấu hình (cột AH..AN)
-- ----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.MbomProcesses', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.MbomProcesses (
        MbomProcessId INT IDENTITY(1,1) PRIMARY KEY,
        MbomId        INT NOT NULL
            CONSTRAINT FK_MbomProcesses_MbomId FOREIGN KEY (MbomId) REFERENCES dbo.MbomConfigs(MbomId) ON DELETE CASCADE,
        ProcessName   NVARCHAR(200) NULL,
        MaterialSpec  NVARCHAR(500) NULL
    );
END
GO

-- ----------------------------------------------------------------------------
-- 4. Ràng buộc & chỉ số
-- ----------------------------------------------------------------------------
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_MbomConfigs_ConfigCode' AND object_id = OBJECT_ID(N'dbo.MbomConfigs')
)
BEGIN
    CREATE INDEX IX_MbomConfigs_ConfigCode ON dbo.MbomConfigs(ConfigCode, ConfigName);
END
GO

-- Bổ sung cột ModelName cho bảng đã tồn tại (idempotent), kiểu NVARCHAR(100)
IF COL_LENGTH(N'dbo.MbomConfigs', N'ModelName') IS NULL
BEGIN
    ALTER TABLE dbo.MbomConfigs ADD ModelName NVARCHAR(100) NULL;
END
GO

-- Chuẩn hóa kiểu cột ModelName sang NVARCHAR(100) nếu bảng cũ đang dùng kiểu nhỏ hơn (max_length tính theo byte: 100 ký tự = 200 byte)
IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.MbomConfigs')
      AND name = N'ModelName'
      AND (system_type_id <> TYPE_ID(N'nvarchar') OR max_length < 200)
)
BEGIN
    ALTER TABLE dbo.MbomConfigs ALTER COLUMN ModelName NVARCHAR(100) NULL;
END
GO

-- Backfill ModelName cho các bản ghi đang NULL bằng cách suy ra từ ConfigCode / BomRefCode
UPDATE dbo.MbomConfigs
SET ModelName = CASE
    WHEN ConfigCode LIKE N'PSM_%' THEN N'PSM'
    WHEN ConfigCode LIKE N'PDX_%' THEN N'PDX'
    WHEN ConfigCode LIKE N'ATW_%' THEN N'ATW'
    WHEN ConfigCode LIKE N'BOS_%' THEN N'BOS'
    WHEN ConfigCode LIKE N'CHS_%' THEN N'CHS'
    WHEN ConfigCode LIKE N'CLO_%' THEN N'CLO'
    WHEN ConfigCode LIKE N'RENO_%' THEN N'RENO'
    WHEN ConfigCode LIKE N'SBN_%' THEN N'SBN'
    WHEN ConfigCode LIKE N'SC_A_%' THEN N'SC_A'
    WHEN BomRefCode LIKE N'%PSM%' THEN N'PSM'
    WHEN BomRefCode LIKE N'%PDX%' THEN N'PDX'
    WHEN BomRefCode LIKE N'%ATW%' THEN N'ATW'
    WHEN BomRefCode LIKE N'%BOS%' THEN N'BOS'
    WHEN BomRefCode LIKE N'%CHS%' THEN N'CHS'
    WHEN BomRefCode LIKE N'%CLO%' THEN N'CLO'
    WHEN BomRefCode LIKE N'%RENO%' THEN N'RENO'
    WHEN BomRefCode LIKE N'%SBN%' THEN N'SBN'
    WHEN BomRefCode LIKE N'%SC_A%' THEN N'SC_A'
    ELSE ModelName
END
WHERE ModelName IS NULL OR LTRIM(RTRIM(ModelName)) = N'';
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_MbomConfigs_ModelName' AND object_id = OBJECT_ID(N'dbo.MbomConfigs')
)
BEGIN
    CREATE INDEX IX_MbomConfigs_ModelName ON dbo.MbomConfigs(ModelName);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_MbomItems_MbomId' AND object_id = OBJECT_ID(N'dbo.MbomItems')
)
BEGIN
    CREATE INDEX IX_MbomItems_MbomId ON dbo.MbomItems(MbomId);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_MbomItems_LgPartNo' AND object_id = OBJECT_ID(N'dbo.MbomItems')
)
BEGIN
    CREATE INDEX IX_MbomItems_LgPartNo ON dbo.MbomItems(LgPartNo);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_MbomItems_MaterialDescription' AND object_id = OBJECT_ID(N'dbo.MbomItems')
)
BEGIN
    CREATE INDEX IX_MbomItems_MaterialDescription ON dbo.MbomItems(MaterialDescription);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_MbomProcesses_MbomId' AND object_id = OBJECT_ID(N'dbo.MbomProcesses')
)
BEGIN
    CREATE INDEX IX_MbomProcesses_MbomId ON dbo.MbomProcesses(MbomId);
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CHK_MbomItems_MaterialType' AND parent_object_id = OBJECT_ID(N'dbo.MbomItems')
)
BEGIN
    ALTER TABLE dbo.MbomItems
    ADD CONSTRAINT CHK_MbomItems_MaterialType
    CHECK (
        MaterialType IS NULL
        OR UPPER(LTRIM(RTRIM(MaterialType))) IN (
            N'HTCC', N'SENSOR', N'IRCF', N'ACTUATOR', N'LENS', N'FLEX',
            N'STIFFENER', N'SHIPPING TRAY', N'MODULE CAP'
        )
    );
END
GO

-- ----------------------------------------------------------------------------
-- 5. Bổ sung cột MbomId vào chi tiết phiếu cấp phát vật tư (nếu chưa có)
-- ----------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.NPI_MaterialRequestLines', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH(N'dbo.NPI_MaterialRequestLines', N'MbomId') IS NULL
    BEGIN
        ALTER TABLE dbo.NPI_MaterialRequestLines ADD MbomId INT NULL;
    END
END
GO
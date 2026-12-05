-- ================================================================
-- FACA_Warehouse_Setup.sql (Compact)
-- Phân hệ Kho (Warehouse): 14 bảng Staging_* trên FACA_DB (SQL Server)
-- ================================================================
USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

-- 1. Registry & Custom Columns metadata
IF OBJECT_ID(N'dbo.Staging_Sources', N'U') IS NULL
CREATE TABLE dbo.Staging_Sources (
    SourceKey  NVARCHAR(30)   NOT NULL PRIMARY KEY,
    Label      NVARCHAR(100)  NOT NULL,
    TableName  NVARCHAR(128)  NOT NULL UNIQUE,
    OrderBy    NVARCHAR(255)  NULL,
    IsBuiltIn  BIT            NOT NULL CONSTRAINT DF_StagingSources_IsBuiltIn DEFAULT (0),
    CreatedAt  DATETIME2      NOT NULL CONSTRAINT DF_StagingSources_CreatedAt DEFAULT (SYSDATETIME())
);
GO

IF OBJECT_ID(N'dbo.Staging_CustomColumns', N'U') IS NULL
CREATE TABLE dbo.Staging_CustomColumns (
    CustomColumnId INT IDENTITY(1,1) PRIMARY KEY,
    SourceKey      NVARCHAR(30)  NOT NULL,
    ColumnName     NVARCHAR(100) NOT NULL,
    Label          NVARCHAR(200) NULL,
    DataType       NVARCHAR(20)  NOT NULL CONSTRAINT DF_StagingCustomColumns_DataType DEFAULT (N'NVARCHAR(255)'),
    CreatedAt      DATETIME2     NOT NULL CONSTRAINT DF_StagingCustomColumns_CreatedAt DEFAULT (SYSDATETIME()),
    CONSTRAINT UQ_StagingCustomColumns_Source_Col UNIQUE (SourceKey, ColumnName)
);
GO

-- 2. Tạo 14 bảng Staging_* (Idempotent)
DECLARE @cols24 NVARCHAR(MAX) = N'
    Change_Date NVARCHAR(50) NULL, Model NVARCHAR(100) NULL, Build NVARCHAR(50) NULL,
    Received_Date NVARCHAR(50) NULL, Material NVARCHAR(100) NULL, Vendor NVARCHAR(100) NULL,
    Description NVARCHAR(255) NULL, Config NVARCHAR(100) NULL, Shipment_Qty NVARCHAR(50) NULL,
    STT_pack NVARCHAR(50) NULL, Lot_ID NVARCHAR(255) NULL, Pack_Qty NVARCHAR(50) NULL,
    IQA_Scrap NVARCHAR(50) NULL, DRI NVARCHAR(50) NULL, Qty_Ton_Kho NVARCHAR(50) NULL,
    Output_Date NVARCHAR(50) NULL, Receiver NVARCHAR(100) NULL, Ma_NV NVARCHAR(50) NULL,
    Ghi_Chu NVARCHAR(255) NULL, Tong_Qty_Ton NVARCHAR(50) NULL, Dem_SL NVARCHAR(50) NULL,
    Bill NVARCHAR(100) NULL, IV NVARCHAR(100) NULL, StagingID BIGINT IDENTITY(1,1) NOT NULL';

DECLARE @npi TABLE (Tbl SYSNAME);
INSERT INTO @npi VALUES
    (N'Staging_SBN27'), (N'Staging_CLO27'), (N'Staging_SC_A_27'), (N'Staging_PDX27'),
    (N'Staging_PSM27'), (N'Staging_ATW'),   (N'Staging_RENO27'),  (N'Staging_CHS');

DECLARE @tb SYSNAME, @sql NVARCHAR(MAX);
DECLARE curNpi CURSOR LOCAL FAST_FORWARD FOR SELECT Tbl FROM @npi;
OPEN curNpi;
FETCH NEXT FROM curNpi INTO @tb;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'IF OBJECT_ID(N''dbo.' + @tb + N''', N''U'') IS NULL CREATE TABLE dbo.' + @tb + N' (' + @cols24 + N');';
    EXEC sp_executesql @sql;
    FETCH NEXT FROM curNpi INTO @tb;
END;
CLOSE curNpi;
DEALLOCATE curNpi;

IF OBJECT_ID(N'dbo.Staging_NVL_Tray', N'U') IS NULL
CREATE TABLE dbo.Staging_NVL_Tray (
    Change_Date NVARCHAR(50) NULL, Model NVARCHAR(100) NULL, Build NVARCHAR(50) NULL,
    Received_Date NVARCHAR(50) NULL, Material NVARCHAR(100) NULL, Vendor NVARCHAR(100) NULL,
    Description NVARCHAR(255) NULL, Bill NVARCHAR(100) NULL, IV NVARCHAR(100) NULL,
    Shipment_Qty NVARCHAR(50) NULL, Qty_Xuat_Hang NVARCHAR(50) NULL, Ton_Kho NVARCHAR(50) NULL,
    IQA_Result NVARCHAR(50) NULL, Special_Note NVARCHAR(255) NULL, Ma_NV NVARCHAR(50) NULL,
    Ghi_Chu NVARCHAR(255) NULL, Tong_Qty_Ton NVARCHAR(50) NULL,
    Xuat_1_Date NVARCHAR(50) NULL, Xuat_1_DRI NVARCHAR(50) NULL, Xuat_1_Qty NVARCHAR(50) NULL,
    Xuat_2_Date NVARCHAR(50) NULL, Xuat_2_DRI NVARCHAR(50) NULL, Xuat_2_Qty NVARCHAR(50) NULL,
    Xuat_3_Date NVARCHAR(50) NULL, Xuat_3_DRI NVARCHAR(50) NULL, Xuat_3_Qty NVARCHAR(50) NULL,
    Xuat_4_Date NVARCHAR(50) NULL, Xuat_4_DRI NVARCHAR(50) NULL, Xuat_4_Qty NVARCHAR(50) NULL,
    Xuat_5_Date NVARCHAR(50) NULL, Xuat_5_DRI NVARCHAR(50) NULL, Xuat_5_Qty NVARCHAR(50) NULL,
    Xuat_6_Date NVARCHAR(50) NULL, Xuat_6_DRI NVARCHAR(50) NULL, Xuat_6_Qty NVARCHAR(50) NULL,
    Xuat_7_Date NVARCHAR(50) NULL, Xuat_7_DRI NVARCHAR(50) NULL, Xuat_7_Qty NVARCHAR(50) NULL,
    Xuat_8_Date NVARCHAR(50) NULL, Xuat_8_DRI NVARCHAR(50) NULL, Xuat_8_Qty NVARCHAR(50) NULL,
    StagingID BIGINT IDENTITY(1,1) NOT NULL
);

IF OBJECT_ID(N'dbo.Staging_NVL_Cap', N'U') IS NULL
CREATE TABLE dbo.Staging_NVL_Cap (
    Change_Date NVARCHAR(50) NULL, Model NVARCHAR(100) NULL, Build NVARCHAR(50) NULL,
    Received_Date NVARCHAR(50) NULL, Material NVARCHAR(100) NULL, Vendor NVARCHAR(100) NULL,
    Description NVARCHAR(255) NULL, Bill NVARCHAR(100) NULL, IV NVARCHAR(100) NULL,
    Shipment_Qty NVARCHAR(50) NULL, Qty_Xuat_Hang NVARCHAR(50) NULL, Ton_Kho NVARCHAR(50) NULL,
    IQA_Result NVARCHAR(50) NULL, Location NVARCHAR(100) NULL, Special_Note NVARCHAR(255) NULL,
    Ma_NV NVARCHAR(50) NULL, Ghi_Chu NVARCHAR(255) NULL, Tong_Qty_Ton NVARCHAR(50) NULL,
    Xuat_1_Date NVARCHAR(50) NULL, Xuat_1_DRI NVARCHAR(50) NULL, Xuat_1_Qty NVARCHAR(50) NULL,
    Xuat_2_Date NVARCHAR(50) NULL, Xuat_2_DRI NVARCHAR(50) NULL, Xuat_2_Qty NVARCHAR(50) NULL,
    Xuat_3_Date NVARCHAR(50) NULL, Xuat_3_DRI NVARCHAR(50) NULL, Xuat_3_Qty NVARCHAR(50) NULL,
    Xuat_4_Date NVARCHAR(50) NULL, Xuat_4_DRI NVARCHAR(50) NULL, Xuat_4_Qty NVARCHAR(50) NULL,
    Xuat_5_Date NVARCHAR(50) NULL, Xuat_5_DRI NVARCHAR(50) NULL, Xuat_5_Qty NVARCHAR(50) NULL,
    Xuat_6_Date NVARCHAR(50) NULL, Xuat_6_DRI NVARCHAR(50) NULL, Xuat_6_Qty NVARCHAR(50) NULL,
    Xuat_7_Date NVARCHAR(50) NULL, Xuat_7_DRI NVARCHAR(50) NULL, Xuat_7_Qty NVARCHAR(50) NULL,
    Xuat_8_Date NVARCHAR(50) NULL, Xuat_8_DRI NVARCHAR(50) NULL, Xuat_8_Qty NVARCHAR(50) NULL,
    StagingID BIGINT IDENTITY(1,1) NOT NULL
);

IF OBJECT_ID(N'dbo.Staging_NVL_SMT27', N'U') IS NULL
CREATE TABLE dbo.Staging_NVL_SMT27 (
    Change_Date NVARCHAR(50) NULL, Model NVARCHAR(100) NULL, Build NVARCHAR(50) NULL,
    Received_Date NVARCHAR(50) NULL, Material NVARCHAR(100) NULL, Vendor NVARCHAR(100) NULL,
    Description NVARCHAR(255) NULL, Bill NVARCHAR(100) NULL, IV NVARCHAR(100) NULL,
    NO_ID NVARCHAR(100) NULL, Shipment_Qty NVARCHAR(50) NULL, Qty_Xuat_Hang NVARCHAR(50) NULL,
    Ton_Kho NVARCHAR(50) NULL, IQA_Result NVARCHAR(50) NULL, Special_Note NVARCHAR(255) NULL,
    Ma_NV NVARCHAR(50) NULL, Ghi_Chu NVARCHAR(255) NULL, Tong_Qty_Ton NVARCHAR(50) NULL,
    Xuat_1_Date NVARCHAR(50) NULL, Xuat_1_DRI NVARCHAR(50) NULL, Xuat_1_Qty NVARCHAR(50) NULL,
    Xuat_2_Date NVARCHAR(50) NULL, Xuat_2_DRI NVARCHAR(50) NULL, Xuat_2_Qty NVARCHAR(50) NULL,
    Xuat_3_Date NVARCHAR(50) NULL, Xuat_3_DRI NVARCHAR(50) NULL, Xuat_3_Qty NVARCHAR(50) NULL,
    Xuat_4_Date NVARCHAR(50) NULL, Xuat_4_DRI NVARCHAR(50) NULL, Xuat_4_Qty NVARCHAR(50) NULL,
    Xuat_5_Date NVARCHAR(50) NULL, Xuat_5_DRI NVARCHAR(50) NULL, Xuat_5_Qty NVARCHAR(50) NULL,
    Xuat_6_Date NVARCHAR(50) NULL, Xuat_6_DRI NVARCHAR(50) NULL, Xuat_6_Qty NVARCHAR(50) NULL,
    Xuat_7_Date NVARCHAR(50) NULL, Xuat_7_DRI NVARCHAR(50) NULL, Xuat_7_Qty NVARCHAR(50) NULL,
    Xuat_8_Date NVARCHAR(50) NULL, Xuat_8_DRI NVARCHAR(50) NULL, Xuat_8_Qty NVARCHAR(50) NULL,
    StagingID BIGINT IDENTITY(1,1) NOT NULL
);

IF OBJECT_ID(N'dbo.Staging_NVL_HTCC_SMT', N'U') IS NULL
CREATE TABLE dbo.Staging_NVL_HTCC_SMT (
    Change_Date NVARCHAR(50) NULL, Model NVARCHAR(100) NULL, Build NVARCHAR(50) NULL,
    Received_Date NVARCHAR(50) NULL, Material NVARCHAR(100) NULL, Vendor NVARCHAR(100) NULL,
    Description NVARCHAR(255) NULL, Config NVARCHAR(100) NULL, Lot_ID NVARCHAR(255) NULL,
    Shipment_Qty NVARCHAR(50) NULL, RnD NVARCHAR(100) NULL, Qty_Ton_Kho NVARCHAR(50) NULL,
    Output_Date NVARCHAR(50) NULL, Receiver NVARCHAR(100) NULL, Ma_NV NVARCHAR(50) NULL,
    Ghi_Chu NVARCHAR(255) NULL, Tong_Qty_Ton NVARCHAR(50) NULL,
    StagingID BIGINT IDENTITY(1,1) NOT NULL
);

IF OBJECT_ID(N'dbo.Staging_SparePart', N'U') IS NULL
CREATE TABLE dbo.Staging_SparePart (
    Invoice NVARCHAR(50) NULL, BL NVARCHAR(50) NULL, Po_No NVARCHAR(50) NULL,
    Part_No NVARCHAR(50) NULL, Description NVARCHAR(100) NULL,
    Fabrication_Name NVARCHAR(255) NULL, UOM NVARCHAR(50) NULL, Qty NVARCHAR(50) NULL,
    Vendor NVARCHAR(50) NULL, DRI NVARCHAR(50) NULL, Receiving_Date NVARCHAR(50) NULL,
    Ton_Kho NVARCHAR(50) NULL, Output_date NVARCHAR(50) NULL, Xuat_1_Qty NVARCHAR(50) NULL,
    Xuat_1_DRI NVARCHAR(100) NULL, Xuat_1_Note NVARCHAR(50) NULL,
    StagingID BIGINT IDENTITY(1,1) NOT NULL
);

IF OBJECT_ID(N'dbo.Staging_TongTon', N'U') IS NULL
CREATE TABLE dbo.Staging_TongTon (
    Model NVARCHAR(100) NULL, Build NVARCHAR(50) NULL, Received_Date NVARCHAR(50) NULL,
    Material NVARCHAR(100) NULL, Vendor NVARCHAR(100) NULL, Description NVARCHAR(255) NULL,
    Config NVARCHAR(100) NULL, Shipment_Qty NVARCHAR(100) NULL, So_pack NVARCHAR(50) NULL,
    Tong_ton NVARCHAR(100) NULL, Bill NVARCHAR(100) NULL, IV NVARCHAR(100) NULL,
    StagingID BIGINT IDENTITY(1,1) NOT NULL
);
GO

-- 3. Đăng ký nguồn dữ liệu (MERGE)
MERGE INTO dbo.Staging_Sources AS T
USING (VALUES
    (N'sbn27',     N'SBN27',          N'dbo.Staging_SBN27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'clo27',     N'CLO27',          N'dbo.Staging_CLO27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'sca27',     N'SC-A 27',        N'dbo.Staging_SC_A_27',    N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'pdx27',     N'PDX27',          N'dbo.Staging_PDX27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'psm27',     N'PSM27',          N'dbo.Staging_PSM27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'atw',       N'ATW',            N'dbo.Staging_ATW',        N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'reno27',    N'RENO27',         N'dbo.Staging_RENO27',     N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'chs',       N'CHS',            N'dbo.Staging_CHS',        N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'tray',      N'NVL - TRAY',     N'dbo.Staging_NVL_Tray',   N'Change_Date DESC, Model, Material, Bill', 1),
    (N'cap',       N'NVL - CAP',      N'dbo.Staging_NVL_Cap',    N'Change_Date DESC, Model, Material, Bill', 1),
    (N'smt',       N'NVL - SMT',      N'dbo.Staging_NVL_SMT27',  N'Change_Date DESC, Model, Material, Bill', 1),
    (N'htcc',      N'NVL - HTCC-SMT', N'dbo.Staging_NVL_HTCC_SMT', N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'sparepart', N'SparePart',      N'dbo.Staging_SparePart',  N'Receiving_Date DESC, Part_No, Po_No', 1),
    (N'tongton',   N'Tổng tồn',       N'dbo.Staging_TongTon',    N'Model, Material, Bill', 1)
) AS S (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
ON T.SourceKey = S.SourceKey
WHEN MATCHED THEN
    UPDATE SET Label = S.Label, TableName = S.TableName, OrderBy = S.OrderBy, IsBuiltIn = S.IsBuiltIn
WHEN NOT MATCHED THEN
    INSERT (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
    VALUES (S.SourceKey, S.Label, S.TableName, S.OrderBy, S.IsBuiltIn);
GO

-- 4. TRUNCATE + BULK INSERT từ D:\exports\ qua bảng tạm #tmpbulk
DECLARE @jobs TABLE (Seq INT, Tbl SYSNAME, Csv NVARCHAR(100), FirstRow INT, CsvCols INT);
INSERT INTO @jobs VALUES
    (1,  N'Staging_SBN27',        N'SBN27.csv',      4, 23),
    (2,  N'Staging_CLO27',        N'CLO27.csv',      4, 23),
    (3,  N'Staging_SC_A_27',      N'SC_A_27.csv',    4, 23),
    (4,  N'Staging_PDX27',        N'PDX27.csv',      4, 23),
    (5,  N'Staging_PSM27',        N'PSM27.csv',      4, 23),
    (6,  N'Staging_ATW',          N'ATW.csv',        4, 23),
    (7,  N'Staging_RENO27',       N'RENO27.csv',     4, 23),
    (8,  N'Staging_CHS',          N'CHS.csv',        4, 23),
    (9,  N'Staging_NVL_Tray',     N'Tray.csv',       6, 41),
    (10, N'Staging_NVL_Cap',      N'Cap.csv',        5, 43),
    (11, N'Staging_NVL_SMT27',    N'SMT27.csv',      5, 43),
    (12, N'Staging_NVL_HTCC_SMT', N'HTCC_SMT.csv',   4, 17),
    (13, N'Staging_SparePart',    N'Spare_Part.csv', 4, 16),
    (14, N'Staging_TongTon',      N'TongTon.csv',    2, 12);

DECLARE @seq INT, @tbl SYSNAME, @csv NVARCHAR(100), @fr INT, @cc INT,
        @ins INT, @def NVARCHAR(MAX), @src NVARCHAR(MAX), @collist NVARCHAR(MAX), @sql NVARCHAR(MAX);

DECLARE curBulk CURSOR LOCAL FAST_FORWARD FOR
    SELECT Seq, Tbl, Csv, FirstRow, CsvCols FROM @jobs ORDER BY Seq;
OPEN curBulk;
FETCH NEXT FROM curBulk INTO @seq, @tbl, @csv, @fr, @cc;

WHILE @@FETCH_STATUS = 0
BEGIN
    SET @ins = (SELECT COUNT(*) FROM sys.columns
                WHERE object_id = OBJECT_ID(N'dbo.' + @tbl) AND is_identity = 0);
    IF @ins > @cc SET @ins = @cc;

    SELECT @def = STRING_AGG(N'c' + CAST(number AS NVARCHAR(10)) + N' NVARCHAR(MAX) NULL', N', ')
                  WITHIN GROUP (ORDER BY number)
    FROM master..spt_values WHERE type = 'p' AND number BETWEEN 1 AND @cc;

    SELECT @collist = STRING_AGG(QUOTENAME(name), N', ') WITHIN GROUP (ORDER BY column_id)
    FROM (
        SELECT TOP (@ins) name, column_id
        FROM sys.columns
        WHERE object_id = OBJECT_ID(N'dbo.' + @tbl) AND is_identity = 0
        ORDER BY column_id
    ) AS target_cols;

    SELECT @src = STRING_AGG(
        N'LEFT(c' + CAST(number AS NVARCHAR(10)) + N', ' +
        CASE WHEN max_length = -1 THEN N'2147483647'
             WHEN type_name = N'nvarchar' THEN CAST(max_length / 2 AS NVARCHAR(20))
             ELSE CAST(max_length AS NVARCHAR(20))
        END + N')',
        N', '
    )
    FROM (
        SELECT TOP (@ins)
            ROW_NUMBER() OVER (ORDER BY c.column_id) AS number,
            c.max_length,
            t.name AS type_name
        FROM sys.columns AS c
        JOIN sys.types AS t ON c.user_type_id = t.user_type_id
        WHERE c.object_id = OBJECT_ID(N'dbo.' + @tbl) AND c.is_identity = 0
        ORDER BY c.column_id
    ) AS cols;

    SET @sql = N'TRUNCATE TABLE dbo.' + @tbl + N';'
             + N' IF OBJECT_ID(''tempdb..#tmpbulk'') IS NOT NULL DROP TABLE #tmpbulk;'
             + N' CREATE TABLE #tmpbulk (' + @def + N');'
             + N' BULK INSERT #tmpbulk FROM ''D:\exports\' + @csv
             + N''' WITH (FIRSTROW = ' + CAST(@fr AS NVARCHAR(10))
             + N', FIELDTERMINATOR = '','', ROWTERMINATOR = ''0x0d0a'', CODEPAGE = ''65001'', MAXERRORS = 1000);'
             + N' INSERT INTO dbo.' + @tbl + N' (' + @collist + N') SELECT ' + @src + N' FROM #tmpbulk;'
             + N' DROP TABLE #tmpbulk;';
    EXEC sp_executesql @sql;

    FETCH NEXT FROM curBulk INTO @seq, @tbl, @csv, @fr, @cc;
END;
CLOSE curBulk;
DEALLOCATE curBulk;
GO

-- 5. Kiểm tra số dòng sau khi nạp
DECLARE @cntSql NVARCHAR(MAX) = N'';
SELECT @cntSql = STRING_AGG(
    N'SELECT N''' + Tbl + N''' AS Bang, COUNT(*) AS SoDong FROM dbo.' + Tbl,
    N' UNION ALL '
) WITHIN GROUP (ORDER BY Seq)
FROM (VALUES
    (1, N'Staging_SBN27'), (2, N'Staging_CLO27'), (3, N'Staging_SC_A_27'), (4, N'Staging_PDX27'),
    (5, N'Staging_PSM27'), (6, N'Staging_ATW'), (7, N'Staging_RENO27'), (8, N'Staging_CHS'),
    (9, N'Staging_NVL_Tray'), (10, N'Staging_NVL_Cap'), (11, N'Staging_NVL_SMT27'),
    (12, N'Staging_NVL_HTCC_SMT'), (13, N'Staging_SparePart'), (14, N'Staging_TongTon')
) AS x(Seq, Tbl);

EXEC sp_executesql @cntSql;
GO
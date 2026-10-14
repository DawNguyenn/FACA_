-- ================================================================
-- FACA_Warehouse_Setup.sql
-- ───────────────────────────────────────────────────────────────
-- PHÂN HỆ KHO (Warehouse) — 14 bảng Staging_* (NPI/NVL/SparePart/Tổng tồn).
-- File master thống nhất, thay cho: create_staging_split_tables.sql +
-- add_staging_sources_registry.sql + split_from_master_tables.sql.
--
-- QUY TẮC:
--  - Idempotent: chỉ CREATE khi chưa có (KHÔNG DROP → không mất dữ liệu cũ)
--  - Chuẩn bị sạch sẽ: chỉ chạy lần đầu; sau đó dùng migration riêng để nạp dữ liệu.
--  - Định dạng mã: CODEPAGE = '65001' (hỗ trợ tiếng Việt)
--
-- Thứ tự thực thi chuẩn (theo spec):
--  Bước 1: Đảm bảo bảng registry (Staging_Sources) tồn tại
--  Bước 2: Tạo cấu trúc 14 bảng Staging_* — CURSOR + Idempotent
--  Bước 3: Đăng ký nguồn dữ liệu vào Staging_Sources (MERGE)
--  Bước 4: TRUNCATE + BULK INSERT từ D:\exports\*.csv
--  Bước 5: SELECT COUNT(*) UNION ALL kiểm tra số dòng đã nạp
--
-- Chạy 1 lần trong SSMS trên database FACA_DB, user có quyền CREATE TABLE + ALTER.
-- ================================================================

USE FACA_DB;
GO

-----------------------------------------------------------------------
-- BƯỚC 1: Đảm bảo bảng registry (Staging_Sources) tồn tại
-- ───────────────────────────────────────────────────────────────
-- Chỉ tạo khi bảng chưa tồn tại — không xóa dữ liệu cũ.
-----------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Staging_Sources')
BEGIN
    CREATE TABLE dbo.Staging_Sources (
        SourceKey  NVARCHAR(30)   NOT NULL PRIMARY KEY,
        Label      NVARCHAR(100)  NOT NULL,
        TableName  NVARCHAR(128)  NOT NULL UNIQUE,
        OrderBy    NVARCHAR(255)  NULL,
        IsBuiltIn  BIT            NOT NULL CONSTRAINT DF_StagingSources_IsBuiltIn DEFAULT (0),
        CreatedAt  DATETIME2      NOT NULL CONSTRAINT DF_StagingSources_CreatedAt DEFAULT (SYSDATETIME())
    );
END
GO

-- 1b. Bảng metadata cột mở rộng (Staging_CustomColumns) — idempotent.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Staging_CustomColumns')
BEGIN
    CREATE TABLE dbo.Staging_CustomColumns (
        CustomColumnId INT IDENTITY(1,1) PRIMARY KEY,
        SourceKey      NVARCHAR(30)  NOT NULL,
        ColumnName     NVARCHAR(100) NOT NULL,
        Label          NVARCHAR(200) NULL,
        DataType       NVARCHAR(20)  NOT NULL CONSTRAINT DF_StagingCustomColumns_DataType DEFAULT (N'NVARCHAR(255)'),
        CreatedAt      DATETIME2     NOT NULL CONSTRAINT DF_StagingCustomColumns_CreatedAt DEFAULT (SYSDATETIME()),
        CONSTRAINT UQ_StagingCustomColumns_Source_Col UNIQUE (SourceKey, ColumnName)
    );
END
GO

-----------------------------------------------------------------------
-- BƯỚC 2: Tạo 14 bảng Staging_* — CURSOR + Idempotent (KHÔNG DROP)
-- ───────────────────────────────────────────────────────────────
-- 2a. 8 bảng NPI chuẩn (24 cột giống hệt nhau) → tạo bằng CURSOR.
-----------------------------------------------------------------------
DECLARE @cols24 NVARCHAR(MAX) = N'
    Change_Date     NVARCHAR(50)  NULL, Model          NVARCHAR(100) NULL,
    Build           NVARCHAR(50)  NULL, Received_Date  NVARCHAR(50)  NULL,
    Material        NVARCHAR(100) NULL, Vendor         NVARCHAR(100) NULL,
    Description     NVARCHAR(255) NULL, Config         NVARCHAR(100) NULL,
    Shipment_Qty    NVARCHAR(50)  NULL, STT_pack       NVARCHAR(50)  NULL,
    Lot_ID          NVARCHAR(255) NULL, Pack_Qty       NVARCHAR(50)  NULL,
    IQA_Scrap       NVARCHAR(50)  NULL, DRI            NVARCHAR(50)  NULL,
    Qty_Ton_Kho     NVARCHAR(50)  NULL, Output_Date    NVARCHAR(50)  NULL,
    Receiver        NVARCHAR(100) NULL, Ma_NV          NVARCHAR(50)  NULL,
    Ghi_Chu         NVARCHAR(255) NULL, Tong_Qty_Ton   NVARCHAR(50)  NULL,
    Dem_SL          NVARCHAR(50)  NULL, Bill           NVARCHAR(100) NULL,
    IV              NVARCHAR(100) NULL,
    StagingID       BIGINT        IDENTITY(1,1) NOT NULL';

DECLARE @t TABLE (TableName SYSNAME);
INSERT INTO @t (TableName) VALUES
    (N'Staging_SBN27'), (N'Staging_CLO27'), (N'Staging_SC_A_27'), (N'Staging_PDX27'),
    (N'Staging_PSM27'), (N'Staging_ATW'),   (N'Staging_RENO27'),  (N'Staging_CHS');

DECLARE @tb SYSNAME, @sql NVARCHAR(MAX);
DECLARE c24 CURSOR FOR SELECT TableName FROM @t;
OPEN c24;
FETCH NEXT FROM c24 INTO @tb;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'IF OBJECT_ID(N''[dbo].[' + @tb + N']'', N''U'') IS NULL '
             + N'CREATE TABLE [dbo].[' + @tb + N'] (' + @cols24 + N');';
    EXEC sp_executesql @sql;
    FETCH NEXT FROM c24 INTO @tb;
END
CLOSE c24;
DEALLOCATE c24;
GO

-- 2b. 3 bảng NVL chuyên biệt (43 cột, khác nhau chút) → CREATE riêng.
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
GO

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
GO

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
GO

-- 2c. 3 bảng còn lại (HTCC_SMT, SparePart, TongTon).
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
GO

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
GO

IF OBJECT_ID(N'dbo.Staging_TongTon', N'U') IS NULL
CREATE TABLE dbo.Staging_TongTon (
    Model NVARCHAR(100) NULL, Build NVARCHAR(50) NULL, Received_Date NVARCHAR(50) NULL,
    Material NVARCHAR(100) NULL, Vendor NVARCHAR(100) NULL, Description NVARCHAR(255) NULL,
    Config NVARCHAR(100) NULL, Shipment_Qty NVARCHAR(100) NULL, So_pack NVARCHAR(50) NULL,
    Tong_ton NVARCHAR(100) NULL, Bill NVARCHAR(100) NULL, IV NVARCHAR(100) NULL,
    StagingID BIGINT IDENTITY(1,1) NOT NULL
);
GO

-----------------------------------------------------------------------
-- BƯỚC 3: Đăng ký 14 nguồn dữ liệu vào Staging_Sources (MERGE)
-- ───────────────────────────────────────────────────────────────
-- MERGE = INSERT nếu chưa có, UPDATE nếu cấu hình thay đổi.
-- SourceKey không tiền tố "lab_" → frontend tách dropdown Kho khỏi Lab.
-----------------------------------------------------------------------
MERGE INTO dbo.Staging_Sources AS T
USING (VALUES
    (N'sbn27',     N'SBN27',         N'dbo.Staging_SBN27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'clo27',     N'CLO27',         N'dbo.Staging_CLO27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'sca27',     N'SC-A 27',       N'dbo.Staging_SC_A_27',    N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'pdx27',     N'PDX27',         N'dbo.Staging_PDX27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'psm27',     N'PSM27',         N'dbo.Staging_PSM27',      N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'atw',       N'ATW',           N'dbo.Staging_ATW',        N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'reno27',    N'RENO27',        N'dbo.Staging_RENO27',     N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'chs',       N'CHS',           N'dbo.Staging_CHS',        N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'tray',      N'NVL - TRAY',    N'dbo.Staging_NVL_Tray',   N'Change_Date DESC, Model, Material, Bill', 1),
    (N'cap',       N'NVL - CAP',     N'dbo.Staging_NVL_Cap',    N'Change_Date DESC, Model, Material, Bill', 1),
    (N'smt',       N'NVL - SMT',     N'dbo.Staging_NVL_SMT27',  N'Change_Date DESC, Model, Material, Bill', 1),
    (N'htcc',      N'NVL - HTCC-SMT',N'dbo.Staging_NVL_HTCC_SMT', N'Change_Date DESC, Lot_ID, Model, Material', 1),
    (N'sparepart', N'SparePart',     N'dbo.Staging_SparePart',  N'Receiving_Date DESC, Part_No, Po_No', 1),
    (N'tongton',   N'Tổng tồn',      N'dbo.Staging_TongTon',    N'Model, Material, Bill', 1)
) AS S (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
ON T.SourceKey = S.SourceKey
WHEN MATCHED THEN
    UPDATE SET Label = S.Label, TableName = S.TableName, OrderBy = S.OrderBy, IsBuiltIn = S.IsBuiltIn
WHEN NOT MATCHED THEN
    INSERT (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
    VALUES (S.SourceKey, S.Label, S.TableName, S.OrderBy, S.IsBuiltIn);
GO

-----------------------------------------------------------------------
-- BƯỚC 4: Làm sạch (TRUNCATE) + Nạp dữ liệu (BULK INSERT) từ D:\exports\
-- ───────────────────────────────────────────────────────────────
-- File CSV xuất từ Excel có cấu trúc nhiều dòng đầu: dòng tiêu đề +
-- dòng trống + (dòng gộp "Xuất hàng") + dòng header → FIRSTROW khác nhau
-- tùy file. Bảng đích có cột StagingID (IDENTITY) nên không nạp thẳng:
-- nạp vào bảng TEMP đúng số cột CSV rồi INSERT...SELECT với danh sách cột
-- tường minh (an toàn kể cả khi sau này bảng được thêm cột custom).
-- 4a. TRUNCATE 14 bảng trước khi nạp.
-----------------------------------------------------------------------
TRUNCATE TABLE dbo.Staging_SBN27;
TRUNCATE TABLE dbo.Staging_CLO27;
TRUNCATE TABLE dbo.Staging_SC_A_27;
TRUNCATE TABLE dbo.Staging_PDX27;
TRUNCATE TABLE dbo.Staging_PSM27;
TRUNCATE TABLE dbo.Staging_ATW;
TRUNCATE TABLE dbo.Staging_RENO27;
TRUNCATE TABLE dbo.Staging_CHS;
TRUNCATE TABLE dbo.Staging_NVL_Tray;
TRUNCATE TABLE dbo.Staging_NVL_Cap;
TRUNCATE TABLE dbo.Staging_NVL_SMT27;
TRUNCATE TABLE dbo.Staging_NVL_HTCC_SMT;
TRUNCATE TABLE dbo.Staging_SparePart;
TRUNCATE TABLE dbo.Staging_TongTon;
GO

-- 4b. BULK INSERT 14 bảng qua bảng tạm (ROWTERMINATOR 0x0d0a = CRLF).
-- CsvCols = số cột thực tế của file (Cap/SMT27 thừa cột rỗng cuối dòng).
SET QUOTED_IDENTIFIER ON;  -- bắt buộc cho FOR XML PATH / chuỗi động
DECLARE @jobs TABLE (Seq INT, Tbl SYSNAME, Csv NVARCHAR(100), FirstRow INT, CsvCols INT);
INSERT INTO @jobs (Seq, Tbl, Csv, FirstRow, CsvCols) VALUES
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
DECLARE curBulk CURSOR FOR SELECT Seq, Tbl, Csv, FirstRow, CsvCols FROM @jobs ORDER BY Seq;
OPEN curBulk;
FETCH NEXT FROM curBulk INTO @seq, @tbl, @csv, @fr, @cc;
WHILE @@FETCH_STATUS = 0
BEGIN
    -- Số cột chèn = số cột KHÔNG phải IDENTITY của bảng đích (capped theo CSV).
    SET @ins = (SELECT COUNT(*) FROM sys.columns
                WHERE object_id = OBJECT_ID(N'dbo.' + @tbl) AND is_identity = 0);
    IF @ins > @cc SET @ins = @cc;

    -- Cột tạm c1..cN khớp đúng số cột file CSV.
    SELECT @def = STRING_AGG(N'c' + CAST(number AS NVARCHAR(10)) + N' NVARCHAR(255) NULL', N', ')
                  WITHIN GROUP (ORDER BY number)
    FROM master..spt_values WHERE type = 'p' AND number BETWEEN 1 AND @cc;

    -- Danh sách cột đích = @ins cột không-IDENTITY đầu tiên theo column_id
    -- (an toàn với cột custom thêm sau này — chúng nằm sau cùng).
    SELECT @collist = STUFF((SELECT TOP (@ins) N', ' + QUOTENAME(name)
                             FROM sys.columns
                             WHERE object_id = OBJECT_ID(N'dbo.' + @tbl) AND is_identity = 0
                             ORDER BY column_id
                             FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, N'');
    SELECT @src = STRING_AGG(N'c' + CAST(number AS NVARCHAR(10)), N', ')
                  WITHIN GROUP (ORDER BY number)
    FROM master..spt_values WHERE type = 'p' AND number BETWEEN 1 AND @ins;

    -- Toàn bộ CREATE #tmp + BULK INSERT + INSERT...SELECT chạy trong CÙNG một
    -- batch động để bảng tạm (#tmp) có vòng đời đúng trong sp_executesql.
    SET @sql = N'IF OBJECT_ID(''tempdb..#tmpbulk'') IS NOT NULL DROP TABLE #tmpbulk;'
             + N' CREATE TABLE #tmpbulk (' + @def + N');'
             + N' BULK INSERT #tmpbulk FROM ''D:\exports\' + @csv
             + N''' WITH (FIRSTROW = ' + CAST(@fr AS NVARCHAR(10))
             + N', FIELDTERMINATOR = '','', ROWTERMINATOR = ''0x0d0a'', CODEPAGE = ''65001'');'
             + N' INSERT INTO [dbo].[' + @tbl + N'] (' + @collist + N') SELECT ' + @src + N' FROM #tmpbulk;'
             + N' DROP TABLE #tmpbulk;';
    EXEC sp_executesql @sql;

    FETCH NEXT FROM curBulk INTO @seq, @tbl, @csv, @fr, @cc;
END
CLOSE curBulk;
DEALLOCATE curBulk;
GO

-----------------------------------------------------------------------
-- BƯỚC 5: Kiểm tra số dòng dữ liệu sau khi nạp (COUNT UNION ALL)
-- ───────────────────────────────────────────────────────────────
-----------------------------------------------------------------------
SELECT 'Staging_SBN27' AS Bang, COUNT(*) AS SoDong FROM dbo.Staging_SBN27
UNION ALL SELECT 'Staging_CLO27',        COUNT(*) FROM dbo.Staging_CLO27
UNION ALL SELECT 'Staging_SC_A_27',      COUNT(*) FROM dbo.Staging_SC_A_27
UNION ALL SELECT 'Staging_PDX27',        COUNT(*) FROM dbo.Staging_PDX27
UNION ALL SELECT 'Staging_PSM27',        COUNT(*) FROM dbo.Staging_PSM27
UNION ALL SELECT 'Staging_ATW',          COUNT(*) FROM dbo.Staging_ATW
UNION ALL SELECT 'Staging_RENO27',       COUNT(*) FROM dbo.Staging_RENO27
UNION ALL SELECT 'Staging_CHS',          COUNT(*) FROM dbo.Staging_CHS
UNION ALL SELECT 'Staging_NVL_Tray',     COUNT(*) FROM dbo.Staging_NVL_Tray
UNION ALL SELECT 'Staging_NVL_Cap',      COUNT(*) FROM dbo.Staging_NVL_Cap
UNION ALL SELECT 'Staging_NVL_SMT27',    COUNT(*) FROM dbo.Staging_NVL_SMT27
UNION ALL SELECT 'Staging_NVL_HTCC_SMT', COUNT(*) FROM dbo.Staging_NVL_HTCC_SMT
UNION ALL SELECT 'Staging_SparePart',    COUNT(*) FROM dbo.Staging_SparePart
UNION ALL SELECT 'Staging_TongTon',      COUNT(*) FROM dbo.Staging_TongTon;
GO








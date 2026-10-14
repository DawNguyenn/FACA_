-- ================================================================
-- FACA_Lab_Master_Setup.sql
-- PHÂN HỆ LAB — 13 bảng Lab (18 cột chuẩn mỗi bảng) + đăng ký source lab_
-- File master thống nhất cho module Lab (chỉ 2 file Master Setup: Warehouse + Lab).
--
-- QUY TẮC:
--  - Idempotent: chỉ CREATE khi chưa có (KHÔNG DROP → không mất dữ liệu cũ)
--  - Định dạng mã: CODEPAGE = '65001' (hỗ trợ tiếng Việt)
--
-- Thứ tự thực thi chuẩn (theo spec, giống FACA_Warehouse_Setup.sql):
--  Bước 1: Đảm bảo bảng registry (Staging_Sources + Staging_CustomColumns) tồn tại
--  Bước 2: Tạo cấu trúc 13 bảng Lab_* — CURSOR + Idempotent (18 cột + StagingID)
--  Bước 3: Đăng ký nguồn dữ liệu lab_ vào Staging_Sources (MERGE)
--  Bước 4: TRUNCATE + BULK INSERT từ D:\lab\*.csv (cursor-driven temp-table)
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
-- BƯỚC 2: Tạo 13 bảng Lab (18 cột + StagingID) — CURSOR + Idempotent
-- ───────────────────────────────────────────────────────────────
-- Mỗi bảng: 18 cột dữ liệu chuẩn + StagingID BIGINT IDENTITY(1,1)
-- (khớp với header 18 cột của file .csv trong D:\lab và Lab_13_Sheets_Data.xlsx).
-- Chỉ tạo khi bảng chưa tồn tại (OBJECT_ID IS NULL).
-----------------------------------------------------------------------
DECLARE @cols NVARCHAR(MAX) = N'
    STT              NVARCHAR(50)   NULL,
    Sample_Type      NVARCHAR(100)  NULL,
    Model            NVARCHAR(100)  NULL,
    Barcode          NVARCHAR(100)  NULL,
    VCM_ID           NVARCHAR(100)  NULL,
    Config           NVARCHAR(100)  NULL,
    Process_Stage    NVARCHAR(100)  NULL,
    Failure_Type     NVARCHAR(100)  NULL,
    Error_No         NVARCHAR(100)  NULL,
    Received_Date    NVARCHAR(50)   NULL,
    Receiver         NVARCHAR(100)  NULL,
    Analysis_Status  NVARCHAR(100)  NULL,
    DRI_FA           NVARCHAR(100)  NULL,
    Delivery_Date    NVARCHAR(50)   NULL,
    Time_Hour        NVARCHAR(50)   NULL,
    Current_Symptom  NVARCHAR(255)  NULL,
    Return_Date      NVARCHAR(50)   NULL,
    Note             NVARCHAR(255)  NULL,
    StagingID        BIGINT         IDENTITY(1,1)';

DECLARE @tables TABLE (TableName SYSNAME);
INSERT INTO @tables (TableName) VALUES
    (N'Lab_ATW_Y26'),
    (N'Lab_BOS_Y26'),
    (N'Lab_CHS_Y_Y27'),
    (N'Lab_CHS_Y26'),
    (N'Lab_CLO_Y27'),
    (N'Lab_PDX_Extra'),
    (N'Lab_PDX_Y26'),
    (N'Lab_PDX_Y27'),
    (N'Lab_PSM_Y27'),
    (N'Lab_RENO_Y26'),
    (N'Lab_RENO_Y27'),
    (N'Lab_SBN_Y27'),
    (N'Lab_SC_A_Y27');

DECLARE @t SYSNAME, @sql NVARCHAR(MAX);
DECLARE cur CURSOR FOR SELECT TableName FROM @tables;
OPEN cur;
FETCH NEXT FROM cur INTO @t;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'IF OBJECT_ID(N''[dbo].[' + @t + N']'', N''U'') IS NULL '
             + N'CREATE TABLE [dbo].[' + @t + N'] (' + @cols + N');';
    EXEC sp_executesql @sql;
    FETCH NEXT FROM cur INTO @t;
END
CLOSE cur;
DEALLOCATE cur;
GO

-----------------------------------------------------------------------
-- BƯỚC 3: Đăng ký nguồn dữ liệu Lab vào Staging_Sources (MERGE)
-- ───────────────────────────────────────────────────────────────
-- SourceKey tiền tố "lab_" → frontend tách dropdown Lab khỏi dropdown Kho.
-- MERGE = INSERT nếu chưa có, UPDATE nếu cấu hình thay đổi.
-----------------------------------------------------------------------
MERGE INTO dbo.Staging_Sources AS T
USING (VALUES
    (N'lab_chs_y26',    N'CHS Y26',    N'dbo.Lab_CHS_Y26',    N'Received_Date DESC, STT', 1),
    (N'lab_reno_y26',   N'RENO Y26',   N'dbo.Lab_RENO_Y26',   N'Received_Date DESC, STT', 1),
    (N'lab_bos_y26',    N'BOS Y26',    N'dbo.Lab_BOS_Y26',    N'Received_Date DESC, STT', 1),
    (N'lab_atw_y26',    N'ATW Y26',    N'dbo.Lab_ATW_Y26',    N'Received_Date DESC, STT', 1),
    (N'lab_pdx_y26',    N'PDX Y26',    N'dbo.Lab_PDX_Y26',    N'Received_Date DESC, STT', 1),
    (N'lab_sbn_y27',    N'SBN Y27',    N'dbo.Lab_SBN_Y27',    N'Received_Date DESC, STT', 1),
    (N'lab_pdx_y27',    N'PDX Y27',    N'dbo.Lab_PDX_Y27',    N'Received_Date DESC, STT', 1),
    (N'lab_chs_y_y27',  N'CHS-Y Y27',  N'dbo.Lab_CHS_Y_Y27',  N'Received_Date DESC, STT', 1),
    (N'lab_sc_a_y27',   N'SC-A Y27',   N'dbo.Lab_SC_A_Y27',   N'Received_Date DESC, STT', 1),
    (N'lab_clo_y27',    N'CLO Y27',    N'dbo.Lab_CLO_Y27',    N'Received_Date DESC, STT', 1),
    (N'lab_psm_y27',    N'PSM Y27',    N'dbo.Lab_PSM_Y27',    N'Received_Date DESC, STT', 1),
    (N'lab_reno_y27',   N'RENO Y27',   N'dbo.Lab_RENO_Y27',   N'Received_Date DESC, STT', 1),
    (N'lab_pdx_extra',  N'PDX thừa',   N'dbo.Lab_PDX_Extra',  N'Received_Date DESC, STT', 1)
) AS S (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
ON T.SourceKey = S.SourceKey
WHEN MATCHED THEN
    UPDATE SET Label = S.Label, TableName = S.TableName, OrderBy = S.OrderBy, IsBuiltIn = S.IsBuiltIn
WHEN NOT MATCHED THEN
    INSERT (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
    VALUES (S.SourceKey, S.Label, S.TableName, S.OrderBy, S.IsBuiltIn);
GO

-----------------------------------------------------------------------
-- BƯỚC 4: Làm sạch (TRUNCATE) + Nạp dữ liệu (BULK INSERT) từ D:\lab\
-- ───────────────────────────────────────────────────────────────
-- Mỗi file CSV Lab có cấu trúc chuẩn: dòng 1 = header (18 cột), dòng 2+ = dữ
-- liệu, kết thúc dòng CRLF (0x0d0a), mã hóa UTF-8 BOM → FIRSTROW = 2 cho mọi
-- file. Bảng đích có cột StagingID (IDENTITY) nên không nạp thẳng: nạp vào bảng
-- TEMP đúng số cột CSV rồi INSERT...SELECT với danh sách cột tường minh (an toàn
-- kể cả khi sau này bảng được ALTER thêm cột custom).
-- 4a. TRUNCATE 13 bảng trước khi nạp.
-----------------------------------------------------------------------
TRUNCATE TABLE dbo.Lab_ATW_Y26;
TRUNCATE TABLE dbo.Lab_BOS_Y26;
TRUNCATE TABLE dbo.Lab_CHS_Y_Y27;
TRUNCATE TABLE dbo.Lab_CHS_Y26;
TRUNCATE TABLE dbo.Lab_CLO_Y27;
TRUNCATE TABLE dbo.Lab_PDX_Extra;
TRUNCATE TABLE dbo.Lab_PDX_Y26;
TRUNCATE TABLE dbo.Lab_PDX_Y27;
TRUNCATE TABLE dbo.Lab_PSM_Y27;
TRUNCATE TABLE dbo.Lab_RENO_Y26;
TRUNCATE TABLE dbo.Lab_RENO_Y27;
TRUNCATE TABLE dbo.Lab_SBN_Y27;
TRUNCATE TABLE dbo.Lab_SC_A_Y27;
GO

-- 4b. BULK INSERT 13 bảng qua bảng tạm #tmpbulk_lab.
SET QUOTED_IDENTIFIER ON;  -- bắt buộc cho FOR XML PATH / chuỗi động
DECLARE @jobs TABLE (Seq INT, Tbl SYSNAME, Csv NVARCHAR(100), FirstRow INT, CsvCols INT);
INSERT INTO @jobs (Seq, Tbl, Csv, FirstRow, CsvCols) VALUES
    (1,  N'Lab_ATW_Y26',    N'ATW_Y26.csv',    2, 18),
    (2,  N'Lab_BOS_Y26',    N'BOS_Y26.csv',    2, 18),
    (3,  N'Lab_CHS_Y_Y27',  N'CHS_Y_Y27.csv',  2, 18),
    (4,  N'Lab_CHS_Y26',    N'CHS_Y26.csv',    2, 18),
    (5,  N'Lab_CLO_Y27',    N'CLO_Y27.csv',    2, 18),
    (6,  N'Lab_PDX_Extra',  N'PDX_Extra.csv',  2, 18),
    (7,  N'Lab_PDX_Y26',    N'PDX_Y26.csv',    2, 18),
    (8,  N'Lab_PDX_Y27',    N'PDX_Y27.csv',    2, 18),
    (9,  N'Lab_PSM_Y27',    N'PSM_Y27.csv',    2, 18),
    (10, N'Lab_RENO_Y26',   N'RENO_Y26.csv',   2, 18),
    (11, N'Lab_RENO_Y27',   N'RENO_Y27.csv',   2, 18),
    (12, N'Lab_SBN_Y27',    N'SBN_Y27.csv',    2, 18),
    (13, N'Lab_SC_A_Y27',   N'SC_A_Y27.csv',   2, 18);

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
    SET @sql = N'IF OBJECT_ID(''tempdb..#tmpbulk_lab'') IS NOT NULL DROP TABLE #tmpbulk_lab;'
             + N' CREATE TABLE #tmpbulk_lab (' + @def + N');'
             + N' BULK INSERT #tmpbulk_lab FROM ''D:\lab\' + @csv
             + N''' WITH (FIRSTROW = ' + CAST(@fr AS NVARCHAR(10))
             + N', FIELDTERMINATOR = '','', ROWTERMINATOR = ''0x0d0a'', CODEPAGE = ''65001'');'
             + N' INSERT INTO [dbo].[' + @tbl + N'] (' + @collist + N') SELECT ' + @src + N' FROM #tmpbulk_lab;'
             + N' DROP TABLE #tmpbulk_lab;';
    EXEC sp_executesql @sql;

    FETCH NEXT FROM curBulk INTO @seq, @tbl, @csv, @fr, @cc;
END
CLOSE curBulk;
DEALLOCATE curBulk;
GO

-----------------------------------------------------------------------
-- BƯỚC 5: Kiểm tra số dòng dữ liệu sau khi nạp (COUNT UNION ALL)
-----------------------------------------------------------------------
SELECT 'Lab_ATW_Y26'    AS Bang, COUNT(*) AS SoDong FROM dbo.Lab_ATW_Y26
UNION ALL SELECT 'Lab_BOS_Y26',    COUNT(*) FROM dbo.Lab_BOS_Y26
UNION ALL SELECT 'Lab_CHS_Y_Y27',  COUNT(*) FROM dbo.Lab_CHS_Y_Y27
UNION ALL SELECT 'Lab_CHS_Y26',    COUNT(*) FROM dbo.Lab_CHS_Y26
UNION ALL SELECT 'Lab_CLO_Y27',    COUNT(*) FROM dbo.Lab_CLO_Y27
UNION ALL SELECT 'Lab_PDX_Extra',  COUNT(*) FROM dbo.Lab_PDX_Extra
UNION ALL SELECT 'Lab_PDX_Y26',    COUNT(*) FROM dbo.Lab_PDX_Y26
UNION ALL SELECT 'Lab_PDX_Y27',    COUNT(*) FROM dbo.Lab_PDX_Y27
UNION ALL SELECT 'Lab_PSM_Y27',    COUNT(*) FROM dbo.Lab_PSM_Y27
UNION ALL SELECT 'Lab_RENO_Y26',   COUNT(*) FROM dbo.Lab_RENO_Y26
UNION ALL SELECT 'Lab_RENO_Y27',   COUNT(*) FROM dbo.Lab_RENO_Y27
UNION ALL SELECT 'Lab_SBN_Y27',    COUNT(*) FROM dbo.Lab_SBN_Y27
UNION ALL SELECT 'Lab_SC_A_Y27',   COUNT(*) FROM dbo.Lab_SC_A_Y27;
GO


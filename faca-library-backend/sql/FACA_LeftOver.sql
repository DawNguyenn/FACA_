-- ================================================================
-- FACA_LeftOver.sql (Compact)
-- Phân hệ LeftOver: 13 bảng LeftOver_* + đăng ký leftover_ trên FACA_DB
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

-- 2. Tạo 13 bảng LeftOver_* (13 cột + StagingID, Idempotent)
DECLARE @cols NVARCHAR(MAX) = N'
    STT NVARCHAR(50) NULL, Sample_Type NVARCHAR(100) NULL, Model NVARCHAR(100) NULL,
    Barcode NVARCHAR(100) NULL, Config NVARCHAR(100) NULL, Failure_Type NVARCHAR(100) NULL,
    Received_Date NVARCHAR(50) NULL, DRI_FA NVARCHAR(100) NULL, Delivery_Date NVARCHAR(50) NULL,
    Time_Hour NVARCHAR(50) NULL, Failure_Status NVARCHAR(150) NULL, Return_Date NVARCHAR(50) NULL,
    Note NVARCHAR(255) NULL, StagingID BIGINT IDENTITY(1,1)';

DECLARE @tables TABLE (TableName SYSNAME);
INSERT INTO @tables VALUES
    (N'LeftOver_CHS_Y26'), (N'LeftOver_CHS_Y27'), (N'LeftOver_RENO_Y26'), (N'LeftOver_RENO_Y27'),
    (N'LeftOver_BOS_Y26'), (N'LeftOver_PDX_Y26'), (N'LeftOver_PDX_Y27'), (N'LeftOver_PSM_Y27'),
    (N'LeftOver_ATW_Y26'), (N'LeftOver_ATW_Y27'), (N'LeftOver_CLO_Y27'), (N'LeftOver_SC_A_Y27'),
    (N'LeftOver_SBN_Y27');

DECLARE @t SYSNAME, @sql NVARCHAR(MAX);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT TableName FROM @tables;
OPEN cur;
FETCH NEXT FROM cur INTO @t;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'IF OBJECT_ID(N''dbo.' + @t + N''', N''U'') IS NULL CREATE TABLE dbo.' + @t + N' (' + @cols + N');';
    EXEC sp_executesql @sql;
    FETCH NEXT FROM cur INTO @t;
END;
CLOSE cur;
DEALLOCATE cur;
GO

-- 3. Đăng ký nguồn dữ liệu leftover_* (MERGE)
MERGE INTO dbo.Staging_Sources AS T
USING (VALUES
    (N'leftover_chs_y26',  N'CHS Y26',  N'dbo.LeftOver_CHS_Y26',  N'Received_Date DESC, STT', 1),
    (N'leftover_chs_y27',  N'CHSY27',   N'dbo.LeftOver_CHS_Y27',  N'Received_Date DESC, STT', 1),
    (N'leftover_reno_y26', N'RENO Y26', N'dbo.LeftOver_RENO_Y26', N'Received_Date DESC, STT', 1),
    (N'leftover_reno_y27', N'RENO Y27', N'dbo.LeftOver_RENO_Y27', N'Received_Date DESC, STT', 1),
    (N'leftover_bos_y26',  N'BOS Y26',  N'dbo.LeftOver_BOS_Y26',  N'Received_Date DESC, STT', 1),
    (N'leftover_pdx_y26',  N'PDX Y26',  N'dbo.LeftOver_PDX_Y26',  N'Received_Date DESC, STT', 1),
    (N'leftover_pdx_y27',  N'PDX Y27',  N'dbo.LeftOver_PDX_Y27',  N'Received_Date DESC, STT', 1),
    (N'leftover_psm_y27',  N'PSM Y27',  N'dbo.LeftOver_PSM_Y27',  N'Received_Date DESC, STT', 1),
    (N'leftover_atw_y26',  N'ATW Y26',  N'dbo.LeftOver_ATW_Y26',  N'Received_Date DESC, STT', 1),
    (N'leftover_atw_y27',  N'ATW Y27',  N'dbo.LeftOver_ATW_Y27',  N'Received_Date DESC, STT', 1),
    (N'leftover_clo_y27',  N'CLO Y27',  N'dbo.LeftOver_CLO_Y27',  N'Received_Date DESC, STT', 1),
    (N'leftover_sc_a_y27', N'SC-A Y27', N'dbo.LeftOver_SC_A_Y27', N'Received_Date DESC, STT', 1),
    (N'leftover_sbn_y27',  N'SBN Y27',  N'dbo.LeftOver_SBN_Y27',  N'Received_Date DESC, STT', 1)
) AS S (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
ON T.SourceKey = S.SourceKey
WHEN MATCHED THEN
    UPDATE SET Label = S.Label, TableName = S.TableName, OrderBy = S.OrderBy, IsBuiltIn = S.IsBuiltIn
WHEN NOT MATCHED THEN
    INSERT (SourceKey, Label, TableName, OrderBy, IsBuiltIn)
    VALUES (S.SourceKey, S.Label, S.TableName, S.OrderBy, S.IsBuiltIn);
GO

-- 4. TRUNCATE + BULK INSERT từ D:\leftover\ qua bảng tạm #tmpbulk_leftover
DECLARE @jobs TABLE (Seq INT, Tbl SYSNAME, Csv NVARCHAR(100), FirstRow INT, CsvCols INT);
INSERT INTO @jobs VALUES
    (1,  N'LeftOver_CHS_Y26',  N'CHS_Y26.csv',  2, 13),
    (2,  N'LeftOver_CHS_Y27',  N'CHSY27.csv',   2, 13),
    (3,  N'LeftOver_RENO_Y26', N'RENO_Y26.csv', 2, 13),
    (4,  N'LeftOver_RENO_Y27', N'RENO_Y27.csv', 2, 13),
    (5,  N'LeftOver_BOS_Y26',  N'BOS_Y26.csv',  2, 13),
    (6,  N'LeftOver_PDX_Y26',  N'PDX_Y26.csv',  2, 13),
    (7,  N'LeftOver_PDX_Y27',  N'PDX_Y27.csv',  2, 13),
    (8,  N'LeftOver_PSM_Y27',  N'PSM_Y27.csv',  2, 13),
    (9,  N'LeftOver_ATW_Y26',  N'ATW_Y26.csv',  2, 13),
    (10, N'LeftOver_ATW_Y27',  N'ATW_Y27.csv',  2, 13),
    (11, N'LeftOver_CLO_Y27',  N'CLO_Y27.csv',  2, 13),
    (12, N'LeftOver_SC_A_Y27', N'SC_A_Y27.csv', 2, 13),
    (13, N'LeftOver_SBN_Y27',  N'SBN_Y27.csv',  2, 13);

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
             + N' IF OBJECT_ID(''tempdb..#tmpbulk_leftover'') IS NOT NULL DROP TABLE #tmpbulk_leftover;'
             + N' CREATE TABLE #tmpbulk_leftover (' + @def + N');'
             + N' BULK INSERT #tmpbulk_leftover FROM ''D:\leftover\' + @csv
             + N''' WITH (FIRSTROW = ' + CAST(@fr AS NVARCHAR(10))
             + N', FIELDTERMINATOR = '','', ROWTERMINATOR = ''0x0d0a'', CODEPAGE = ''65001'', MAXERRORS = 1000);'
             + N' INSERT INTO dbo.' + @tbl + N' (' + @collist + N') SELECT ' + @src + N' FROM #tmpbulk_leftover;'
             + N' DROP TABLE #tmpbulk_leftover;';
    EXEC sp_executesql @sql;

    FETCH NEXT FROM curBulk INTO @seq, @tbl, @csv, @fr, @cc;
END;
CLOSE curBulk;
DEALLOCATE curBulk;
GO

-- 5. Kiểm tra số dòng sau khi nạp
DECLARE @cntSql NVARCHAR(MAX) = N'';
SELECT @cntSql = STRING_AGG(
    N'SELECT N''' + TableName + N''' AS Bang, COUNT(*) AS SoDong FROM ' + TableName,
    N' UNION ALL '
) WITHIN GROUP (ORDER BY TableName)
FROM dbo.Staging_Sources
WHERE SourceKey LIKE N'leftover\_%' ESCAPE N'\';

EXEC sp_executesql @cntSql;
GO
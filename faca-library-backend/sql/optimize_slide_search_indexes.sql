-- ============================================================================
-- optimize_slide_search_indexes.sql
-- Muc tieu:
--   1. Bo sung Nonclustered Indexes cho dbo.SlideIndexes & dbo.PresentationReports
--      phuc vu tim kiem nhanh, loc category_code, phan trang OFFSET/FETCH va
--      Incremental Sync (so khop last_modified + file_size_mb).
--   2. Tu dong tao FULLTEXT CATALOG & FULLTEXT INDEX tren dbo.SlideIndexes(SlideText)
--      neu SQL Server instance da cai dat Full-Text Search.
-- Quy tac: 100% Idempotent, khong lam mat du lieu index cu, giu nguyen
--          dbo.SyncFolders & dbo.SyncFolderMappings.
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

-- 1. Index cho dbo.SlideIndexes: tra cuu nhanh theo (FileId, SlideIndex) va (FileName, SlideIndex)
IF OBJECT_ID(N'dbo.SlideIndexes', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.SlideIndexes')
          AND name = N'IX_SlideIndexes_FileId_SlideIndex'
    )
    BEGIN
        CREATE NONCLUSTERED INDEX IX_SlideIndexes_FileId_SlideIndex
        ON dbo.SlideIndexes (FileId, SlideIndex)
        INCLUDE (FileName, LastScannedAt);
    END

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.SlideIndexes')
          AND name = N'IX_SlideIndexes_FileName_SlideIndex'
    )
    BEGIN
        CREATE NONCLUSTERED INDEX IX_SlideIndexes_FileName_SlideIndex
        ON dbo.SlideIndexes (FileName, SlideIndex)
        INCLUDE (FileId, LastScannedAt);
    END
END
GO

-- 2. Index cho dbo.PresentationReports: ho tro loc category_code + file_name + Incremental Sync
IF OBJECT_ID(N'dbo.PresentationReports', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.PresentationReports')
          AND name = N'IX_PresentationReports_FileName_Category'
    )
    BEGIN
        CREATE NONCLUSTERED INDEX IX_PresentationReports_FileName_Category
        ON dbo.PresentationReports (category_code, file_name)
        INCLUDE (report_id, full_local_path, relative_path, file_size_mb, last_modified, sharepoint_web_url, powerpoint_app_url);
    END
END
GO

-- 3. Full-Text Search (tu dong kich hoat neu instance SQL Server co cai FTS)
IF FULLTEXTSERVICEPROPERTY('IsFullTextInstalled') = 1
   AND OBJECT_ID(N'dbo.SlideIndexes', N'U') IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.fulltext_catalogs WHERE name = N'FT_FacaSlides')
    BEGIN
        CREATE FULLTEXT CATALOG FT_FacaSlides AS DEFAULT;
    END

    IF NOT EXISTS (
        SELECT 1 FROM sys.fulltext_indexes
        WHERE object_id = OBJECT_ID(N'dbo.SlideIndexes')
    )
    BEGIN
        DECLARE @pkName SYSNAME;
        SELECT TOP 1 @pkName = name
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.SlideIndexes')
          AND is_primary_key = 1;

        IF @pkName IS NOT NULL
        BEGIN
            DECLARE @ftSql NVARCHAR(MAX) =
                N'CREATE FULLTEXT INDEX ON dbo.SlideIndexes (SlideText LANGUAGE 1033, FileName LANGUAGE 1033) ' +
                N'KEY INDEX ' + QUOTENAME(@pkName) + N' ON FT_FacaSlides WITH CHANGE_TRACKING AUTO;';
            EXEC sp_executesql @ftSql;
        END
    END
END
ELSE
BEGIN
    PRINT N'[INFO] SQL Server Full-Text Search chua duoc cai dat (IsFullTextInstalled = 0). He thong se dung Nonclustered Indexes + OFFSET/FETCH.';
END
GO

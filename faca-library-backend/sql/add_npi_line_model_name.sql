-- ============================================================================
-- add_npi_line_model_name.sql
-- Muc tieu: Bo sung cot ModelName NVARCHAR(100) NULL vao dbo.NPI_MaterialRequestLines
--           va backfill du lieu tu dbo.MbomConfigs (theo MbomId) cho cac phieu cu.
-- 100% Idempotent (chay lai nhieu lan khong loi).
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
GO

IF OBJECT_ID(N'dbo.NPI_MaterialRequestLines', N'U') IS NOT NULL
BEGIN
    IF COL_LENGTH('dbo.NPI_MaterialRequestLines', 'ModelName') IS NULL
    BEGIN
        ALTER TABLE dbo.NPI_MaterialRequestLines
        ADD ModelName NVARCHAR(100) NULL;
    END
END
GO

-- Backfill ModelName tu dbo.MbomConfigs cho cac dong da co MbomId
IF OBJECT_ID(N'dbo.NPI_MaterialRequestLines', N'U') IS NOT NULL
   AND OBJECT_ID(N'dbo.MbomConfigs', N'U') IS NOT NULL
   AND COL_LENGTH('dbo.NPI_MaterialRequestLines', 'ModelName') IS NOT NULL
BEGIN
    UPDATE l
    SET l.ModelName = mc.ModelName
    FROM dbo.NPI_MaterialRequestLines l
    INNER JOIN dbo.MbomConfigs mc ON l.MbomId = mc.MbomId
    WHERE (l.ModelName IS NULL OR LTRIM(RTRIM(l.ModelName)) = N'')
      AND mc.ModelName IS NOT NULL
      AND LTRIM(RTRIM(mc.ModelName)) <> N'';
END
GO

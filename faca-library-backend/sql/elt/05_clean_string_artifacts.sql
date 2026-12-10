-- ============================================================================
-- 05_clean_string_artifacts.sql
-- Muc tieu:
--   1. Tao ham chuan hoa chuoi dbo.fn_CleanImportText (bo dau " thua, dau ,
--      dau/cuoi, gom dau , , lien tiep, tra NULL neu rong).
--   2. Don sach an toan du lieu cu bi lech cot CSV trong dbo.issues (Kho/Lab/LeftOver),
--      dbo.InventoryLots va dbo.InventoryTransactions:
--        - Khoi phuc ngay YYYY-MM-DD bi dinh vao dau cot note ('2026-08-22,Dong bo...')
--          ve lai cot Return_Date (neu Return_Date dang NULL) va cat bo tien to ngay + dau phay.
--        - Loai bo dau ',' dau/cuoi va dau '"' thua tren note, Current_Symptom, symptom...
-- Quy tac: 100% Idempotent (chay lai nhieu lan khong loi, khong mat du lieu).
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

CREATE OR ALTER FUNCTION dbo.fn_CleanImportText (@RawVal NVARCHAR(MAX))
RETURNS NVARCHAR(MAX)
AS
BEGIN
    IF @RawVal IS NULL RETURN NULL;

    DECLARE @s NVARCHAR(MAX) = LTRIM(RTRIM(REPLACE(REPLACE(@RawVal, CHAR(13), N''), CHAR(10), N' ')));
    IF @s = N'' RETURN NULL;

    -- Chuan hoa dau nhay kep bi nhan doi "" -> "
    WHILE CHARINDEX(N'""', @s) > 0
        SET @s = REPLACE(@s, N'""', N'"');

    -- Loai bo dau ngoac kep " va dau phay , du thua o dau chuoi
    WHILE LEN(@s) > 0 AND LEFT(@s, 1) IN (N'"', N',', N' ', NCHAR(9))
        SET @s = LTRIM(SUBSTRING(@s, 2, LEN(@s)));

    -- Loai bo dau ngoac kep " va dau phay , du thua o cuoi chuoi
    WHILE LEN(@s) > 0 AND RIGHT(@s, 1) IN (N'"', N',', N' ', NCHAR(9))
        SET @s = RTRIM(LEFT(@s, LEN(@s) - 1));

    -- Gom nhieu dau phay rong lien tiep (vd ", , " hoac ",,")
    WHILE CHARINDEX(N',,', @s) > 0
        SET @s = REPLACE(@s, N',,', N',');
    WHILE CHARINDEX(N', ,', @s) > 0
        SET @s = REPLACE(@s, N', ,', N',');

    SET @s = LTRIM(RTRIM(@s));
    IF @s = N'' RETURN NULL;
    RETURN @s;
END;
GO

-- ============================================================================
-- 2. DON SACH DU LIEU HIEN CO TRONG dbo.issues (Lab & LeftOver)
-- ============================================================================
IF OBJECT_ID(N'dbo.issues', N'U') IS NOT NULL
BEGIN
    -- 2a. Khoi phuc ngay bi lech cot CSV dinh o dau cot note ('YYYY-MM-DD,...') ve Return_Date
    UPDATE dbo.issues
    SET
        Return_Date = COALESCE(Return_Date, TRY_CONVERT(DATE, LEFT(LTRIM(note), 10), 23)),
        note        = dbo.fn_CleanImportText(SUBSTRING(LTRIM(note), 12, LEN(note)))
    WHERE LTRIM(ISNULL(note, N'')) LIKE N'[12][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9],%';

    -- 2b. Lam sach dau ',' dau/cuoi va dau '"' thua tren note, Current_Symptom, symptom
    UPDATE dbo.issues
    SET
        note            = dbo.fn_CleanImportText(note),
        Current_Symptom = dbo.fn_CleanImportText(Current_Symptom),
        symptom         = dbo.fn_CleanImportText(symptom)
    WHERE note LIKE N',%' OR note LIKE N'%,' OR note LIKE N'%"%'
       OR Current_Symptom LIKE N',%' OR Current_Symptom LIKE N'%,' OR Current_Symptom LIKE N'%"%'
       OR symptom LIKE N',%' OR symptom LIKE N'%,' OR symptom LIKE N'%"%';
END
GO

-- ============================================================================
-- 3. DON SACH DU LIEU HIEN CO TRONG dbo.InventoryLots & dbo.InventoryTransactions (Kho)
-- ============================================================================
IF OBJECT_ID(N'dbo.InventoryLots', N'U') IS NOT NULL
BEGIN
    UPDATE dbo.InventoryLots
    SET
        Note        = dbo.fn_CleanImportText(Note),
        SpecialNote = dbo.fn_CleanImportText(SpecialNote),
        Lot_ID      = dbo.fn_CleanImportText(Lot_ID),
        BillNo      = dbo.fn_CleanImportText(BillNo),
        InvoiceNo   = dbo.fn_CleanImportText(InvoiceNo)
    WHERE Note LIKE N',%' OR Note LIKE N'%,' OR Note LIKE N'%"%'
       OR SpecialNote LIKE N',%' OR SpecialNote LIKE N'%,' OR SpecialNote LIKE N'%"%'
       OR Lot_ID LIKE N',%' OR Lot_ID LIKE N'%"%'
       OR BillNo LIKE N'%"%' OR InvoiceNo LIKE N'%"%';
END
GO

IF OBJECT_ID(N'dbo.InventoryTransactions', N'U') IS NOT NULL
BEGIN
    UPDATE dbo.InventoryTransactions
    SET Note = dbo.fn_CleanImportText(Note)
    WHERE Note LIKE N',%' OR Note LIKE N'%,' OR Note LIKE N'%"%';
END
GO

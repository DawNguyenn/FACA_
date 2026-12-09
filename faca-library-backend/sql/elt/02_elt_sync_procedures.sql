-- ============================================================================
-- PHASE 2: 02_elt_sync_procedures.sql
-- Muc tieu: Bo Stored Procedures dong bo ELT (Staging -> Core) set-based:
--   1. dbo.sp_ELT_SyncLabAndLeftOver : Validate, tu dong them Master Data
--      (Projects, issue_categories), MERGE chong trung theo Natural Key vao
--      dbo.issues cho 26+ bang Lab_* va LeftOver_*.
--   2. dbo.sp_ELT_SyncWarehouse      : Validate, tu dong them Master Data
--      (Projects, Builds, Materials, Vendors), MERGE vao dbo.InventoryLots,
--      UNPIVOT 7-8 cum cot Xuat_1..Xuat_8 (CROSS APPLY VALUES) va MERGE chong
--      trung vao dbo.InventoryTransactions.
--   3. dbo.sp_ELT_SyncSource         : Entry-point thong nhat cho Backend goi
--      ngay sau BULK INSERT theo @SourceKey & @ImportBatchId.
--   4. dbo.sp_ELT_SyncAll            : Dong bo toan bo cac nguon trong
--      dbo.Staging_Sources (dung cho lan cutover dau tien hoac dong bo dinh ky).
-- Quy tac:
--   - KHONG tao FK tu Core ve Staging; chi luu vet qua SourceTable,
--     SourceStagingID, SourceKey, ImportBatchId.
--   - 100% Idempotent (chay lai nhieu lan khong trung lap du lieu).
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ============================================================================
-- 1. SP DONG BO LAB & LEFTOVER -> dbo.issues
-- ============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_ELT_SyncLabAndLeftOver
    @SourceTable   NVARCHAR(128),
    @SourceKey     NVARCHAR(50),
    @DataGroup     VARCHAR(20)   = 'LAB',      -- 'LAB' | 'LEFTOVER'
    @ImportBatchId NVARCHAR(64)  = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @cleanTable NVARCHAR(128) = REPLACE(REPLACE(@SourceTable, N'[', N''), N']', N'');
    IF LEFT(@cleanTable, 4) <> N'dbo.' SET @cleanTable = N'dbo.' + @cleanTable;
    DECLARE @bareTable NVARCHAR(128) = SUBSTRING(@cleanTable, 5, 128);

    IF OBJECT_ID(@cleanTable, N'U') IS NULL
    BEGIN
        RAISERROR(N'Bang staging khong ton tai: %s', 16, 1, @cleanTable);
        RETURN;
    END

    IF @ImportBatchId IS NULL OR LTRIM(RTRIM(@ImportBatchId)) = N''
        SET @ImportBatchId = N'ELT-' + CONVERT(NVARCHAR(36), NEWID());

    -- Dam bao SourceKey KHONG BAO GIO NULL (tu dong tra cuu dbo.Staging_Sources neu bi bo trong)
    SET @SourceKey = NULLIF(LOWER(LTRIM(RTRIM(@SourceKey))), N'');
    IF @SourceKey IS NULL AND OBJECT_ID(N'dbo.Staging_Sources', N'U') IS NOT NULL
    BEGIN
        SELECT TOP 1 @SourceKey = LOWER(SourceKey)
        FROM dbo.Staging_Sources
        WHERE LOWER(REPLACE(TableName, N'dbo.', N'')) = LOWER(@bareTable);
    END
    IF @SourceKey IS NULL
        SET @SourceKey = LOWER(@bareTable);

    SET @DataGroup = UPPER(LTRIM(RTRIM(ISNULL(@DataGroup,
        CASE WHEN @SourceKey LIKE N'leftover%' THEN 'LEFTOVER' ELSE 'LAB' END
    ))));
    IF @DataGroup NOT IN ('LAB', 'LEFTOVER') SET @DataGroup = 'LAB';

    -- Lay / tao category_id tuong ung ('LAB' / 'LEFTOVER')
    DECLARE @categoryId INT;
    SELECT TOP 1 @categoryId = category_id
    FROM dbo.issue_categories
    WHERE UPPER(category_name) = @DataGroup;

    IF @categoryId IS NULL
    BEGIN
        INSERT INTO dbo.issue_categories (category_name) VALUES (@DataGroup);
        SET @categoryId = SCOPE_IDENTITY();
    END

    -- Suy ra ten Model mac dinh tu SourceKey (vd: 'lab_chs_y26' -> 'CHS_Y26')
    DECLARE @defaultModel NVARCHAR(100) = UPPER(@SourceKey);
    IF LEFT(@defaultModel, 4) = N'LAB_' SET @defaultModel = SUBSTRING(@defaultModel, 5, 100);
    ELSE IF LEFT(@defaultModel, 9) = N'LEFTOVER_' SET @defaultModel = SUBSTRING(@defaultModel, 10, 100);

    -- Bang tam chuan hoa du lieu tu Staging (chong loi thieu cot giua Lab 18 cot vs LeftOver 13 cot)
    IF OBJECT_ID(N'tempdb..#StageLab') IS NOT NULL DROP TABLE #StageLab;
    CREATE TABLE #StageLab (
        StagingID       BIGINT        NOT NULL,
        STT             NVARCHAR(50)  NULL,
        Sample_Type     NVARCHAR(100) NULL,
        Model           NVARCHAR(150) NULL,
        Barcode         NVARCHAR(100) NULL,
        VCM_ID          NVARCHAR(100) NULL,
        Config          NVARCHAR(200) NULL,
        Process_Stage   NVARCHAR(100) NULL,
        Failure_Type    NVARCHAR(100) NULL,
        Error_No        NVARCHAR(100) NULL,
        Received_Date   DATE          NULL,
        Receiver        NVARCHAR(150) NULL,
        Analysis_Status NVARCHAR(50)  NULL,
        Failure_Status  NVARCHAR(150) NULL,
        DRI_FA          NVARCHAR(150) NULL,
        Delivery_Date   DATE          NULL,
        Time_Hour       NVARCHAR(50)  NULL,
        Current_Symptom NVARCHAR(MAX) NULL,
        Return_Date     DATE          NULL,
        Note            NVARCHAR(MAX) NULL
    );

    -- Build expression dong theo cot co san trong bang staging
    DECLARE @cSTT       NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'STT') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([STT] AS NVARCHAR(50)))), N'''')' ELSE N'NULL' END;
    DECLARE @cSample    NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Sample_Type') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Sample_Type] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;
    DECLARE @cModel     NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Model') IS NOT NULL THEN N'COALESCE(NULLIF(LTRIM(RTRIM(CAST([Model] AS NVARCHAR(150)))), N''''), @DefaultModel)' ELSE N'@DefaultModel' END;
    DECLARE @cBarcode   NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Barcode') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Barcode] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;
    DECLARE @cVcm       NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'VCM_ID') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([VCM_ID] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;
    DECLARE @cConfig    NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Config') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Config] AS NVARCHAR(200)))), N'''')' ELSE N'NULL' END;
    DECLARE @cStage     NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Process_Stage') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Process_Stage] AS NVARCHAR(100)))), N'''')' ELSE N'CASE WHEN @DataGroup = ''LEFTOVER'' THEN N''LEFTOVER'' ELSE NULL END' END;
    DECLARE @cFailType  NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Failure_Type') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Failure_Type] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;
    DECLARE @cErrNo     NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Error_No') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Error_No] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;
    DECLARE @cRecDate   NVARCHAR(400) = CASE WHEN COL_LENGTH(@cleanTable, 'Received_Date') IS NOT NULL THEN N'COALESCE(TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N''''), 23), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N''''), 101), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N''''), 103), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N'''')))' ELSE N'NULL' END;
    DECLARE @cReceiver  NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Receiver') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Receiver] AS NVARCHAR(150)))), N'''')' ELSE N'NULL' END;
    DECLARE @cAnaStatus NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Analysis_Status') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Analysis_Status] AS NVARCHAR(50)))), N'''')' ELSE N'NULL' END;
    DECLARE @cFailStat  NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Failure_Status') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Failure_Status] AS NVARCHAR(150)))), N'''')' ELSE N'NULL' END;
    DECLARE @cDri       NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'DRI_FA') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([DRI_FA] AS NVARCHAR(150)))), N'''')' ELSE N'NULL' END;
    DECLARE @cDelDate   NVARCHAR(400) = CASE WHEN COL_LENGTH(@cleanTable, 'Delivery_Date') IS NOT NULL THEN N'COALESCE(TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Delivery_Date] AS NVARCHAR(50)))), N''''), 23), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Delivery_Date] AS NVARCHAR(50)))), N''''), 101), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Delivery_Date] AS NVARCHAR(50)))), N''''), 103), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Delivery_Date] AS NVARCHAR(50)))), N'''')))' ELSE N'NULL' END;
    DECLARE @cTimeHr    NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Time_Hour') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Time_Hour] AS NVARCHAR(50)))), N'''')' ELSE N'NULL' END;
    DECLARE @cSymptom   NVARCHAR(300) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Current_Symptom') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Current_Symptom] AS NVARCHAR(MAX)))), N'''')'
        WHEN COL_LENGTH(@cleanTable, 'Failure_Status')  IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Failure_Status] AS NVARCHAR(MAX)))), N'''')'
        ELSE N'NULL' END;
    DECLARE @cRetDate   NVARCHAR(400) = CASE WHEN COL_LENGTH(@cleanTable, 'Return_Date') IS NOT NULL THEN N'COALESCE(TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Return_Date] AS NVARCHAR(50)))), N''''), 23), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Return_Date] AS NVARCHAR(50)))), N''''), 101), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Return_Date] AS NVARCHAR(50)))), N''''), 103), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Return_Date] AS NVARCHAR(50)))), N'''')))' ELSE N'NULL' END;
    DECLARE @cNote      NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Note') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Note] AS NVARCHAR(MAX)))), N'''')' ELSE N'NULL' END;

    DECLARE @loadSql NVARCHAR(MAX) = N'
        INSERT INTO #StageLab (
            StagingID, STT, Sample_Type, Model, Barcode, VCM_ID, Config,
            Process_Stage, Failure_Type, Error_No, Received_Date, Receiver,
            Analysis_Status, Failure_Status, DRI_FA, Delivery_Date, Time_Hour,
            Current_Symptom, Return_Date, Note
        )
        SELECT
            CAST([StagingID] AS BIGINT),
            ' + @cSTT + N',
            ' + @cSample + N',
            ' + @cModel + N',
            ' + @cBarcode + N',
            ' + @cVcm + N',
            ' + @cConfig + N',
            ' + @cStage + N',
            ' + @cFailType + N',
            ' + @cErrNo + N',
            ' + @cRecDate + N',
            ' + @cReceiver + N',
            ' + @cAnaStatus + N',
            ' + @cFailStat + N',
            ' + @cDri + N',
            ' + @cDelDate + N',
            ' + @cTimeHr + N',
            ' + @cSymptom + N',
            ' + @cRetDate + N',
            ' + @cNote + N'
        FROM dbo.' + QUOTENAME(@bareTable) + N';';

    EXEC sp_executesql
        @loadSql,
        N'@DefaultModel NVARCHAR(100), @DataGroup VARCHAR(20)',
        @DefaultModel = @defaultModel,
        @DataGroup    = @DataGroup;

    -- Validate: Loai bo dong rac / dong lap header Excel / dong rong hoan toan
    DELETE FROM #StageLab
    WHERE (UPPER(ISNULL(STT, N'')) IN (N'STT', N'NO', N'NO.') AND UPPER(ISNULL(Barcode, N'')) IN (N'BARCODE', N'BAR CODE', N''))
       OR (
            Barcode IS NULL AND VCM_ID IS NULL AND Sample_Type IS NULL
            AND Failure_Type IS NULL AND Current_Symptom IS NULL
            AND Failure_Status IS NULL AND Note IS NULL
          );

    BEGIN TRANSACTION;
    BEGIN TRY
        -- 1. Tu dong bo sung Master Data: dbo.Projects tu Model
        INSERT INTO dbo.Projects (ProjectCode, ProjectName)
        SELECT DISTINCT LEFT(s.Model, 100), s.Model
        FROM #StageLab s
        WHERE s.Model IS NOT NULL
          AND LTRIM(RTRIM(s.Model)) <> N''
          AND NOT EXISTS (
              SELECT 1 FROM dbo.Projects p
              WHERE p.ProjectCode = LEFT(s.Model, 100) OR p.ProjectName = s.Model
          );

        -- 2. Loai trung trong chinh batch Staging theo Natural Key truoc khi MERGE
        ;WITH Ranked AS (
            SELECT
                s.*,
                p.ProjectId,
                CASE
                    WHEN s.Barcode IS NOT NULL THEN N'BC:' + s.Barcode
                    WHEN s.VCM_ID  IS NOT NULL THEN N'VCM:' + s.VCM_ID
                    ELSE N'STG:' + @bareTable + N':' + CAST(s.StagingID AS NVARCHAR(30))
                END AS NaturalKey,
                ROW_NUMBER() OVER (
                    PARTITION BY
                        CASE
                            WHEN s.Barcode IS NOT NULL THEN N'BC:' + s.Barcode
                            WHEN s.VCM_ID  IS NOT NULL THEN N'VCM:' + s.VCM_ID
                            ELSE N'STG:' + @bareTable + N':' + CAST(s.StagingID AS NVARCHAR(30))
                        END
                    ORDER BY s.StagingID DESC
                ) AS rn
            FROM #StageLab s
            OUTER APPLY (
                SELECT TOP 1 ProjectId
                FROM dbo.Projects p0
                WHERE p0.ProjectCode = LEFT(s.Model, 100) OR p0.ProjectName = s.Model
                ORDER BY p0.ProjectId ASC
            ) p
        ),
        DedupSource AS (
            SELECT * FROM Ranked WHERE rn = 1
        )
        MERGE dbo.issues AS T
        USING DedupSource AS S
        ON  (
               CASE
                   WHEN LOWER(ISNULL(T.SourceKey, N'')) LIKE N'leftover%'
                     OR UPPER(ISNULL(T.Process_Stage, N'')) = N'LEFTOVER'
                   THEN 'LEFTOVER'
                   ELSE 'LAB'
               END = @DataGroup
            )
        AND (
               (S.Barcode IS NOT NULL AND T.Barcode = S.Barcode)
            OR (S.Barcode IS NULL AND S.VCM_ID IS NOT NULL AND T.VCM_ID = S.VCM_ID)
            OR (S.Barcode IS NULL AND S.VCM_ID IS NULL AND T.SourceTable = @bareTable AND T.SourceStagingID = S.StagingID)
        )
        WHEN MATCHED THEN
            UPDATE SET
                T.ProjectId       = COALESCE(S.ProjectId, T.ProjectId),
                T.STT             = COALESCE(S.STT, T.STT),
                T.Sample_Type     = COALESCE(S.Sample_Type, T.Sample_Type),
                T.Model           = COALESCE(S.Model, T.Model),
                T.Barcode         = COALESCE(S.Barcode, T.Barcode),
                T.VCM_ID          = COALESCE(S.VCM_ID, T.VCM_ID),
                T.Config          = COALESCE(S.Config, T.Config),
                T.Process_Stage   = COALESCE(S.Process_Stage, T.Process_Stage),
                T.Failure_Type    = COALESCE(S.Failure_Type, T.Failure_Type),
                T.Error_No        = COALESCE(S.Error_No, T.Error_No),
                T.Received_Date   = COALESCE(S.Received_Date, T.Received_Date),
                T.Receiver        = COALESCE(S.Receiver, T.Receiver),
                T.Analysis_Status = COALESCE(S.Analysis_Status, T.Analysis_Status),
                T.Failure_Status  = COALESCE(S.Failure_Status, T.Failure_Status),
                T.DRI_FA          = COALESCE(S.DRI_FA, T.DRI_FA),
                T.Delivery_Date   = COALESCE(S.Delivery_Date, T.Delivery_Date),
                T.Time_Hour       = COALESCE(S.Time_Hour, T.Time_Hour),
                T.Current_Symptom = COALESCE(S.Current_Symptom, T.Current_Symptom),
                T.symptom         = COALESCE(S.Current_Symptom, T.symptom),
                T.Return_Date     = COALESCE(S.Return_Date, T.Return_Date),
                T.note            = COALESCE(S.Note, T.note),
                T.SourceTable     = @bareTable,
                T.SourceStagingID = S.StagingID,
                T.SourceKey       = @SourceKey,
                T.ImportBatchId   = @ImportBatchId,
                T.updated_at      = SYSUTCDATETIME()
        WHEN NOT MATCHED BY TARGET THEN
            INSERT (
                category_id, ProjectId, STT, Sample_Type, Model, Barcode, VCM_ID,
                Config, Process_Stage, Failure_Type, Error_No, Received_Date,
                Receiver, Analysis_Status, Failure_Status, DRI_FA, Delivery_Date,
                Time_Hour, Current_Symptom, symptom, status, Return_Date, note,
                SourceTable, SourceStagingID, SourceKey, ImportBatchId,
                CreatedAt, updated_at
            )
            VALUES (
                @categoryId, S.ProjectId, S.STT, S.Sample_Type, S.Model, S.Barcode, S.VCM_ID,
                S.Config, S.Process_Stage, S.Failure_Type, S.Error_No, S.Received_Date,
                S.Receiver, COALESCE(S.Analysis_Status, N'PENDING'), S.Failure_Status, S.DRI_FA, S.Delivery_Date,
                S.Time_Hour, S.Current_Symptom, COALESCE(S.Current_Symptom, S.Note, N'Imported from ' + @bareTable),
                COALESCE(S.Failure_Status, N'OPEN'), S.Return_Date, S.Note,
                @bareTable, S.StagingID, @SourceKey, @ImportBatchId,
                SYSUTCDATETIME(), SYSUTCDATETIME()
            );

        DECLARE @mergedRows INT = @@ROWCOUNT;

        COMMIT TRANSACTION;

        SELECT
            @SourceKey     AS SourceKey,
            @bareTable     AS SourceTable,
            @DataGroup     AS TargetGroup,
            @ImportBatchId AS ImportBatchId,
            @mergedRows    AS RowsMerged,
            0              AS TransactionsMerged;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- ============================================================================
-- 2. SP DONG BO WAREHOUSE (NPI / HTCC / CAP / TRAY / SMT / SPARE_PART / TONG_TON)
--    -> dbo.InventoryLots + UNPIVOT Xuat_1..Xuat_8 -> dbo.InventoryTransactions
-- ============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_ELT_SyncWarehouse
    @SourceTable   NVARCHAR(128),
    @SourceKey     NVARCHAR(50),
    @ItemCategory  VARCHAR(30)   = 'NVL', -- 'NVL'|'HTCC'|'CAP'|'TRAY'|'SMT'|'SPARE_PART'|'TONG_TON'
    @ImportBatchId NVARCHAR(64)  = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @cleanTable NVARCHAR(128) = REPLACE(REPLACE(@SourceTable, N'[', N''), N']', N'');
    IF LEFT(@cleanTable, 4) <> N'dbo.' SET @cleanTable = N'dbo.' + @cleanTable;
    DECLARE @bareTable NVARCHAR(128) = SUBSTRING(@cleanTable, 5, 128);

    IF OBJECT_ID(@cleanTable, N'U') IS NULL
    BEGIN
        RAISERROR(N'Bang staging khong ton tai: %s', 16, 1, @cleanTable);
        RETURN;
    END

    IF @ImportBatchId IS NULL OR LTRIM(RTRIM(@ImportBatchId)) = N''
        SET @ImportBatchId = N'ELT-' + CONVERT(NVARCHAR(36), NEWID());

    -- Dam bao SourceKey KHONG BAO GIO NULL (tu dong tra cuu dbo.Staging_Sources neu bi bo trong)
    SET @SourceKey = NULLIF(LOWER(LTRIM(RTRIM(@SourceKey))), N'');
    IF @SourceKey IS NULL AND OBJECT_ID(N'dbo.Staging_Sources', N'U') IS NOT NULL
    BEGIN
        SELECT TOP 1 @SourceKey = LOWER(SourceKey)
        FROM dbo.Staging_Sources
        WHERE LOWER(REPLACE(TableName, N'dbo.', N'')) = LOWER(@bareTable);
    END
    IF @SourceKey IS NULL
        SET @SourceKey = LOWER(REPLACE(@bareTable, N'Staging_', N''));

    SET @ItemCategory = UPPER(LTRIM(RTRIM(ISNULL(@ItemCategory, 'NVL'))));

    DECLARE @defaultModel NVARCHAR(100) = CASE
        WHEN @ItemCategory = 'SPARE_PART' THEN N'SPARE_PART'
        ELSE UPPER(@SourceKey)
    END;

    -- Bang tam chua du lieu lo hang da chuan hoa
    IF OBJECT_ID(N'tempdb..#StageWH') IS NOT NULL DROP TABLE #StageWH;
    CREATE TABLE #StageWH (
        StagingID       BIGINT         NOT NULL,
        ChangeDate      DATE           NULL,
        Model           NVARCHAR(150)  NULL,
        BuildCode       NVARCHAR(100)  NULL,
        ReceivedDate    DATE           NULL,
        MaterialName    NVARCHAR(255)  NULL,
        PartNo          NVARCHAR(100)  NULL,
        FabricationName NVARCHAR(255)  NULL,
        VendorName      NVARCHAR(255)  NULL,
        Description     NVARCHAR(500)  NULL,
        Config          NVARCHAR(255)  NULL,
        UOM             NVARCHAR(30)   NULL,
        Lot_ID          NVARCHAR(150)  NULL,
        NoID            NVARCHAR(100)  NULL,
        PONo            NVARCHAR(100)  NULL,
        BillNo          NVARCHAR(100)  NULL,
        InvoiceNo       NVARCHAR(100)  NULL,
        Location        NVARCHAR(100)  NULL,
        IQA_Result      NVARCHAR(50)   NULL,
        PackNo          NVARCHAR(50)   NULL,
        PackQty         DECIMAL(18, 2) NULL,
        PackCount       INT            NULL,
        ShipmentQty     DECIMAL(18, 4) NULL,
        IQAScrapQty     DECIMAL(18, 4) NULL,
        StockQty        DECIMAL(18, 4) NULL,
        DRI             NVARCHAR(100)  NULL,
        Receiver        NVARCHAR(150)  NULL,
        EmployeeCode    NVARCHAR(50)   NULL,
        SpecialNote     NVARCHAR(500)  NULL,
        Note            NVARCHAR(MAX)  NULL
    );

    -- Bang tam chua du lieu giao dich xuat da UNPIVOT (Xuat_1..Xuat_8)
    IF OBJECT_ID(N'tempdb..#StageWHOut') IS NOT NULL DROP TABLE #StageWHOut;
    CREATE TABLE #StageWHOut (
        StagingID       BIGINT         NOT NULL,
        ExportSeq       TINYINT        NOT NULL,
        OutDate         DATE           NULL,
        OutDRI          NVARCHAR(100)  NULL,
        OutQty          DECIMAL(18, 4) NOT NULL,
        OutNote         NVARCHAR(500)  NULL
    );

    -- Helper tao bieu thuc parse DATE / DECIMAL an toan theo tung cot co san
    DECLARE @eChangeDate NVARCHAR(400) = CASE WHEN COL_LENGTH(@cleanTable, 'Change_Date') IS NOT NULL
        THEN N'COALESCE(TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Change_Date] AS NVARCHAR(50)))), N''''), 23), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Change_Date] AS NVARCHAR(50)))), N''''), 101), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Change_Date] AS NVARCHAR(50)))), N''''), 103), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Change_Date] AS NVARCHAR(50)))), N'''')))'
        ELSE N'NULL' END;

    DECLARE @eModel NVARCHAR(250) = CASE WHEN COL_LENGTH(@cleanTable, 'Model') IS NOT NULL
        THEN N'COALESCE(NULLIF(LTRIM(RTRIM(CAST([Model] AS NVARCHAR(150)))), N''''), @DefaultModel)'
        ELSE N'@DefaultModel' END;

    DECLARE @eBuild NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Build') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Build] AS NVARCHAR(100)))), N'''')'
        ELSE N'NULL' END;

    DECLARE @eRecDate NVARCHAR(500) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Received_Date') IS NOT NULL
            THEN N'COALESCE(TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N''''), 23), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N''''), 101), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N''''), 103), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Received_Date] AS NVARCHAR(50)))), N'''')))'
        WHEN COL_LENGTH(@cleanTable, 'Receiving_Date') IS NOT NULL
            THEN N'COALESCE(TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Receiving_Date] AS NVARCHAR(50)))), N''''), 23), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Receiving_Date] AS NVARCHAR(50)))), N''''), 101), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Receiving_Date] AS NVARCHAR(50)))), N''''), 103), TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(CAST([Receiving_Date] AS NVARCHAR(50)))), N'''')))'
        ELSE N'NULL' END;

    DECLARE @eMaterial NVARCHAR(300) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Material') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Material] AS NVARCHAR(255)))), N'''')'
        WHEN COL_LENGTH(@cleanTable, 'Part_No')  IS NOT NULL THEN N'COALESCE(NULLIF(LTRIM(RTRIM(CAST([Part_No] AS NVARCHAR(255)))), N''''), NULLIF(LTRIM(RTRIM(CAST([Description] AS NVARCHAR(255)))), N''''))'
        ELSE N'NULL' END;

    DECLARE @ePartNo NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Part_No') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Part_No] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;

    DECLARE @eFabName NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Fabrication_Name') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Fabrication_Name] AS NVARCHAR(255)))), N'''')' ELSE N'NULL' END;

    DECLARE @eVendor NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Vendor') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Vendor] AS NVARCHAR(255)))), N'''')' ELSE N'NULL' END;

    DECLARE @eDesc NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Description') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Description] AS NVARCHAR(500)))), N'''')' ELSE N'NULL' END;

    DECLARE @eConfig NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Config') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Config] AS NVARCHAR(255)))), N'''')' ELSE N'NULL' END;

    DECLARE @eUOM NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'UOM') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([UOM] AS NVARCHAR(30)))), N'''')' ELSE N'NULL' END;

    DECLARE @eLotId NVARCHAR(300) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Lot_ID') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Lot_ID] AS NVARCHAR(150)))), N'''')'
        WHEN COL_LENGTH(@cleanTable, 'NO_ID')  IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([NO_ID] AS NVARCHAR(150)))), N'''')'
        WHEN COL_LENGTH(@cleanTable, 'Part_No') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Part_No] AS NVARCHAR(150)))), N'''')'
        ELSE N'NULL' END;

    DECLARE @eNoId NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'NO_ID') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([NO_ID] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;

    DECLARE @ePONo NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Po_No') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Po_No] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;

    DECLARE @eBill NVARCHAR(200) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Bill') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Bill] AS NVARCHAR(100)))), N'''')'
        WHEN COL_LENGTH(@cleanTable, 'BL')   IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([BL] AS NVARCHAR(100)))), N'''')'
        ELSE N'NULL' END;

    DECLARE @eIV NVARCHAR(200) = CASE
        WHEN COL_LENGTH(@cleanTable, 'IV')      IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([IV] AS NVARCHAR(100)))), N'''')'
        WHEN COL_LENGTH(@cleanTable, 'Invoice') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([Invoice] AS NVARCHAR(100)))), N'''')'
        ELSE N'NULL' END;

    DECLARE @eLocation NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Location') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Location] AS NVARCHAR(100)))), N'''')' ELSE N'NULL' END;

    DECLARE @eIqaRes NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'IQA_Result') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([IQA_Result] AS NVARCHAR(50)))), N'''')' ELSE N'NULL' END;

    DECLARE @ePackNo NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'STT_pack') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([STT_pack] AS NVARCHAR(50)))), N'''')' ELSE N'NULL' END;

    DECLARE @ePackQty NVARCHAR(250) = CASE WHEN COL_LENGTH(@cleanTable, 'Pack_Qty') IS NOT NULL
        THEN N'TRY_CONVERT(DECIMAL(18,2), REPLACE(LTRIM(RTRIM(CAST([Pack_Qty] AS NVARCHAR(50)))), N'','', N''''))' ELSE N'NULL' END;

    DECLARE @ePackCnt NVARCHAR(250) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Dem_SL')  IS NOT NULL THEN N'TRY_CONVERT(INT, TRY_CONVERT(DECIMAL(18,2), REPLACE(LTRIM(RTRIM(CAST([Dem_SL] AS NVARCHAR(50)))), N'','', N'''')))'
        WHEN COL_LENGTH(@cleanTable, 'So_pack') IS NOT NULL THEN N'TRY_CONVERT(INT, TRY_CONVERT(DECIMAL(18,2), REPLACE(LTRIM(RTRIM(CAST([So_pack] AS NVARCHAR(50)))), N'','', N'''')))'
        ELSE N'NULL' END;

    DECLARE @eShipQty NVARCHAR(250) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Shipment_Qty') IS NOT NULL THEN N'ISNULL(TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST([Shipment_Qty] AS NVARCHAR(50)))), N'','', N'''')), 0)'
        WHEN COL_LENGTH(@cleanTable, 'Qty')          IS NOT NULL THEN N'ISNULL(TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST([Qty] AS NVARCHAR(50)))), N'','', N'''')), 0)'
        ELSE N'0' END;

    DECLARE @eIqaScrap NVARCHAR(250) = CASE WHEN COL_LENGTH(@cleanTable, 'IQA_Scrap') IS NOT NULL
        THEN N'ISNULL(TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST([IQA_Scrap] AS NVARCHAR(50)))), N'','', N'''')), 0)' ELSE N'0' END;

    DECLARE @eStockQty NVARCHAR(300) = CASE
        WHEN COL_LENGTH(@cleanTable, 'Qty_Ton_Kho') IS NOT NULL THEN N'TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST([Qty_Ton_Kho] AS NVARCHAR(50)))), N'','', N''''))'
        WHEN COL_LENGTH(@cleanTable, 'Ton_Kho')     IS NOT NULL THEN N'TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST([Ton_Kho] AS NVARCHAR(50)))), N'','', N''''))'
        WHEN COL_LENGTH(@cleanTable, 'Tong_ton')    IS NOT NULL THEN N'TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST([Tong_ton] AS NVARCHAR(50)))), N'','', N''''))'
        ELSE N'NULL' END;

    -- Luu y: o sheet HTCC_SMT, cot RnD tuong duong DRI
    DECLARE @eDRI NVARCHAR(250) = CASE
        WHEN COL_LENGTH(@cleanTable, 'DRI') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([DRI] AS NVARCHAR(100)))), N'''')'
        WHEN COL_LENGTH(@cleanTable, 'RnD') IS NOT NULL THEN N'NULLIF(LTRIM(RTRIM(CAST([RnD] AS NVARCHAR(100)))), N'''')'
        ELSE N'NULL' END;

    DECLARE @eReceiver NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Receiver') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Receiver] AS NVARCHAR(150)))), N'''')' ELSE N'NULL' END;

    DECLARE @eEmpCode NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Ma_NV') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Ma_NV] AS NVARCHAR(50)))), N'''')' ELSE N'NULL' END;

    DECLARE @eSpecNote NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Special_Note') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Special_Note] AS NVARCHAR(500)))), N'''')' ELSE N'NULL' END;

    DECLARE @eNote NVARCHAR(200) = CASE WHEN COL_LENGTH(@cleanTable, 'Ghi_Chu') IS NOT NULL
        THEN N'NULLIF(LTRIM(RTRIM(CAST([Ghi_Chu] AS NVARCHAR(MAX)))), N'''')' ELSE N'NULL' END;

    -- 1. Nap du lieu lo hang vao #StageWH
    DECLARE @loadWhSql NVARCHAR(MAX) = N'
        INSERT INTO #StageWH (
            StagingID, ChangeDate, Model, BuildCode, ReceivedDate,
            MaterialName, PartNo, FabricationName, VendorName, Description,
            Config, UOM, Lot_ID, NoID, PONo, BillNo, InvoiceNo,
            Location, IQA_Result, PackNo, PackQty, PackCount,
            ShipmentQty, IQAScrapQty, StockQty, DRI, Receiver,
            EmployeeCode, SpecialNote, Note
        )
        SELECT
            CAST([StagingID] AS BIGINT),
            ' + @eChangeDate + N',
            ' + @eModel + N',
            ' + @eBuild + N',
            ' + @eRecDate + N',
            ' + @eMaterial + N',
            ' + @ePartNo + N',
            ' + @eFabName + N',
            ' + @eVendor + N',
            ' + @eDesc + N',
            ' + @eConfig + N',
            ' + @eUOM + N',
            ' + @eLotId + N',
            ' + @eNoId + N',
            ' + @ePONo + N',
            ' + @eBill + N',
            ' + @eIV + N',
            ' + @eLocation + N',
            ' + @eIqaRes + N',
            ' + @ePackNo + N',
            ' + @ePackQty + N',
            ' + @ePackCnt + N',
            ' + @eShipQty + N',
            ' + @eIqaScrap + N',
            ' + @eStockQty + N',
            ' + @eDRI + N',
            ' + @eReceiver + N',
            ' + @eEmpCode + N',
            ' + @eSpecNote + N',
            ' + @eNote + N'
        FROM dbo.' + QUOTENAME(@bareTable) + N';';

    EXEC sp_executesql
        @loadWhSql,
        N'@DefaultModel NVARCHAR(100)',
        @DefaultModel = @defaultModel;

    -- Validate: Loai bo dong rong hoac dong lap header Excel
    DELETE FROM #StageWH
    WHERE MaterialName IS NULL
       OR UPPER(MaterialName) IN (N'MATERIAL', N'PART_NO', N'PART NO', N'TEN NVL', N'TÊN NVL')
       OR UPPER(ISNULL(Model, N'')) IN (N'MODEL', N'PROJECT');

    -- Sinh Lot_ID on dinh neu bang staging khong co cot Lot_ID (vd Tray, Cap, TongTon)
    UPDATE #StageWH
    SET Lot_ID = LEFT(
            COALESCE(
                Lot_ID,
                NoID,
                PartNo,
                UPPER(@SourceKey) + N'-' + LEFT(MaterialName, 40) + N'-' + COALESCE(BillNo, PONo, CAST(StagingID AS NVARCHAR(20)))
            ),
            100
        ),
        StockQty = COALESCE(StockQty, ShipmentQty, 0);

    -- 2. UNPIVOT 7-8 cum cot Xuat_1..Xuat_8 (hoac Xuat_1 cua SparePart) vao #StageWHOut
    IF COL_LENGTH(@cleanTable, 'Xuat_1_Qty') IS NOT NULL
    BEGIN
        DECLARE @hasXuat8 BIT = CASE WHEN COL_LENGTH(@cleanTable, 'Xuat_8_Qty') IS NOT NULL THEN 1 ELSE 0 END;
        DECLARE @hasXuat1Date BIT = CASE WHEN COL_LENGTH(@cleanTable, 'Xuat_1_Date') IS NOT NULL THEN 1 ELSE 0 END;
        DECLARE @hasXuat1Note BIT = CASE WHEN COL_LENGTH(@cleanTable, 'Xuat_1_Note') IS NOT NULL THEN 1 ELSE 0 END;
        DECLARE @fallbackOutDate NVARCHAR(300) = CASE
            WHEN COL_LENGTH(@cleanTable, 'Output_date') IS NOT NULL THEN N'CAST([Output_date] AS NVARCHAR(50))'
            WHEN COL_LENGTH(@cleanTable, 'Output_Date') IS NOT NULL THEN N'CAST([Output_Date] AS NVARCHAR(50))'
            ELSE N'NULL' END;

        DECLARE @unpivotSql NVARCHAR(MAX);

        IF @hasXuat8 = 1
        BEGIN
            SET @unpivotSql = N'
                INSERT INTO #StageWHOut (StagingID, ExportSeq, OutDate, OutDRI, OutQty, OutNote)
                SELECT
                    CAST(t.[StagingID] AS BIGINT),
                    v.Seq,
                    COALESCE(
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(v.RawDate)), N''''), 23),
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(v.RawDate)), N''''), 101),
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(v.RawDate)), N''''), 103),
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(v.RawDate)), N''''))
                    ),
                    NULLIF(LTRIM(RTRIM(v.RawDRI)), N''''),
                    TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(v.RawQty)), N'','', N'''')),
                    NULL
                FROM dbo.' + QUOTENAME(@bareTable) + N' t
                CROSS APPLY (VALUES
                    (CAST(1 AS TINYINT), CAST(t.[Xuat_1_Date] AS NVARCHAR(50)), CAST(t.[Xuat_1_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_1_Qty] AS NVARCHAR(50))),
                    (CAST(2 AS TINYINT), CAST(t.[Xuat_2_Date] AS NVARCHAR(50)), CAST(t.[Xuat_2_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_2_Qty] AS NVARCHAR(50))),
                    (CAST(3 AS TINYINT), CAST(t.[Xuat_3_Date] AS NVARCHAR(50)), CAST(t.[Xuat_3_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_3_Qty] AS NVARCHAR(50))),
                    (CAST(4 AS TINYINT), CAST(t.[Xuat_4_Date] AS NVARCHAR(50)), CAST(t.[Xuat_4_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_4_Qty] AS NVARCHAR(50))),
                    (CAST(5 AS TINYINT), CAST(t.[Xuat_5_Date] AS NVARCHAR(50)), CAST(t.[Xuat_5_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_5_Qty] AS NVARCHAR(50))),
                    (CAST(6 AS TINYINT), CAST(t.[Xuat_6_Date] AS NVARCHAR(50)), CAST(t.[Xuat_6_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_6_Qty] AS NVARCHAR(50))),
                    (CAST(7 AS TINYINT), CAST(t.[Xuat_7_Date] AS NVARCHAR(50)), CAST(t.[Xuat_7_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_7_Qty] AS NVARCHAR(50))),
                    (CAST(8 AS TINYINT), CAST(t.[Xuat_8_Date] AS NVARCHAR(50)), CAST(t.[Xuat_8_DRI] AS NVARCHAR(100)), CAST(t.[Xuat_8_Qty] AS NVARCHAR(50)))
                ) AS v(Seq, RawDate, RawDRI, RawQty)
                WHERE TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(v.RawQty)), N'','', N'''')) > 0;';
        END
        ELSE
        BEGIN
            -- Nhom SparePart chi co Xuat_1_Qty, Xuat_1_DRI, Xuat_1_Note, Output_date
            SET @unpivotSql = N'
                INSERT INTO #StageWHOut (StagingID, ExportSeq, OutDate, OutDRI, OutQty, OutNote)
                SELECT
                    CAST(t.[StagingID] AS BIGINT),
                    CAST(1 AS TINYINT),
                    COALESCE(
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(' + CASE WHEN @hasXuat1Date = 1 THEN N'CAST(t.[Xuat_1_Date] AS NVARCHAR(50))' ELSE @fallbackOutDate END + N')), N''''), 23),
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(' + CASE WHEN @hasXuat1Date = 1 THEN N'CAST(t.[Xuat_1_Date] AS NVARCHAR(50))' ELSE @fallbackOutDate END + N')), N''''), 101),
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(' + CASE WHEN @hasXuat1Date = 1 THEN N'CAST(t.[Xuat_1_Date] AS NVARCHAR(50))' ELSE @fallbackOutDate END + N')), N''''), 103),
                        TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(' + CASE WHEN @hasXuat1Date = 1 THEN N'CAST(t.[Xuat_1_Date] AS NVARCHAR(50))' ELSE @fallbackOutDate END + N')), N''''))
                    ),
                    NULLIF(LTRIM(RTRIM(CAST(t.[Xuat_1_DRI] AS NVARCHAR(100)))), N''''),
                    TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST(t.[Xuat_1_Qty] AS NVARCHAR(50)))), N'','', N'''')),
                    ' + CASE WHEN @hasXuat1Note = 1 THEN N'NULLIF(LTRIM(RTRIM(CAST(t.[Xuat_1_Note] AS NVARCHAR(500)))), N'''')' ELSE N'NULL' END + N'
                FROM dbo.' + QUOTENAME(@bareTable) + N' t
                WHERE TRY_CONVERT(DECIMAL(18,4), REPLACE(LTRIM(RTRIM(CAST(t.[Xuat_1_Qty] AS NVARCHAR(50)))), N'','', N'''')) > 0;';
        END

        EXEC sp_executesql @unpivotSql;
    END

    BEGIN TRANSACTION;
    BEGIN TRY
        -- 3. Tu dong bo sung Master Data: Projects, Builds, Vendors, Materials
        INSERT INTO dbo.Projects (ProjectCode, ProjectName)
        SELECT DISTINCT LEFT(s.Model, 100), s.Model
        FROM #StageWH s
        WHERE s.Model IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM dbo.Projects p
              WHERE p.ProjectCode = LEFT(s.Model, 100) OR p.ProjectName = s.Model
          );

        INSERT INTO dbo.Builds (BuildCode, ProjectId)
        SELECT DISTINCT LEFT(s.BuildCode, 100), p.ProjectId
        FROM #StageWH s
        CROSS APPLY (
            SELECT TOP 1 ProjectId FROM dbo.Projects p0
            WHERE p0.ProjectCode = LEFT(s.Model, 100) OR p0.ProjectName = s.Model
            ORDER BY p0.ProjectId ASC
        ) p
        WHERE s.BuildCode IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM dbo.Builds b
              WHERE b.BuildCode = LEFT(s.BuildCode, 100) AND b.ProjectId = p.ProjectId
          );

        INSERT INTO dbo.Vendors (VendorName)
        SELECT DISTINCT s.VendorName
        FROM #StageWH s
        WHERE s.VendorName IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM dbo.Vendors v WHERE v.VendorName = s.VendorName
          );

        INSERT INTO dbo.Materials (MaterialName, Description, Config, VendorID)
        SELECT
            m.MaterialName,
            MAX(m.Description),
            MAX(m.Config),
            MAX(v.VendorID)
        FROM #StageWH m
        LEFT JOIN dbo.Vendors v ON v.VendorName = m.VendorName
        WHERE m.MaterialName IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM dbo.Materials mat WHERE mat.MaterialName = m.MaterialName
          )
        GROUP BY m.MaterialName;

        -- 4. Map FK Master Data va loai trung theo Natural Key trong #StageWHResolved
        IF OBJECT_ID(N'tempdb..#StageWHResolved') IS NOT NULL DROP TABLE #StageWHResolved;
        SELECT
            s.*,
            p.ProjectId,
            b.BuildId,
            m.MaterialID,
            v.VendorId,
            ROW_NUMBER() OVER (
                PARTITION BY
                    p.ProjectId,
                    m.MaterialID,
                    s.Lot_ID,
                    ISNULL(s.BillNo, N''),
                    ISNULL(s.PackNo, N'')
                ORDER BY s.StagingID DESC
            ) AS rn
        INTO #StageWHResolved
        FROM #StageWH s
        CROSS APPLY (
            SELECT TOP 1 ProjectId FROM dbo.Projects p0
            WHERE p0.ProjectCode = LEFT(s.Model, 100) OR p0.ProjectName = s.Model
            ORDER BY p0.ProjectId ASC
        ) p
        OUTER APPLY (
            SELECT TOP 1 BuildId FROM dbo.Builds b0
            WHERE b0.ProjectId = p.ProjectId AND b0.BuildCode = LEFT(s.BuildCode, 100)
            ORDER BY b0.BuildId ASC
        ) b
        CROSS APPLY (
            SELECT TOP 1 MaterialID FROM dbo.Materials m0
            WHERE m0.MaterialName = s.MaterialName
            ORDER BY m0.MaterialID ASC
        ) m
        OUTER APPLY (
            SELECT TOP 1 VendorId FROM dbo.Vendors v0
            WHERE v0.VendorName = s.VendorName
            ORDER BY v0.VendorId ASC
        ) v;

        -- 5. MERGE chong trung vao dbo.InventoryLots theo Natural Key
        --    (ho tro cap nhat tai cho cac dong cu chua co PackNo thong qua SourceTable + SourceStagingID)
        MERGE dbo.InventoryLots AS T
        USING (SELECT * FROM #StageWHResolved WHERE rn = 1) AS S
        ON  T.ProjectId  = S.ProjectId
        AND T.MaterialID = S.MaterialID
        AND T.Lot_ID     = S.Lot_ID
        AND ISNULL(T.BillNo, N'') = ISNULL(S.BillNo, N'')
        AND (
               ISNULL(T.PackNo, N'') = ISNULL(S.PackNo, N'')
            OR (T.PackNo IS NULL AND T.SourceTable = @bareTable AND T.SourceStagingID = S.StagingID)
        )
        AND COALESCE(T.ItemCategory, @ItemCategory) = @ItemCategory
        WHEN MATCHED THEN
            UPDATE SET
                T.BuildId         = COALESCE(S.BuildId, T.BuildId),
                T.VendorId        = COALESCE(S.VendorId, T.VendorId),
                T.Config          = COALESCE(S.Config, T.Config),
                T.ReceivedDate    = COALESCE(S.ReceivedDate, T.ReceivedDate),
                T.ChangeDate      = COALESCE(S.ChangeDate, T.ChangeDate),
                T.ShipmentQty     = S.ShipmentQty,
                T.IQAScrapQty     = S.IQAScrapQty,
                T.StockQty        = S.StockQty,
                T.BillNo          = COALESCE(S.BillNo, T.BillNo),
                T.InvoiceNo       = COALESCE(S.InvoiceNo, T.InvoiceNo),
                T.Location        = COALESCE(S.Location, T.Location),
                T.IQA_Result      = COALESCE(S.IQA_Result, T.IQA_Result),
                T.PackNo          = COALESCE(S.PackNo, T.PackNo),
                T.PackQty         = COALESCE(S.PackQty, T.PackQty),
                T.PackCount       = COALESCE(S.PackCount, T.PackCount),
                T.NoID            = COALESCE(S.NoID, T.NoID),
                T.PartNo          = COALESCE(S.PartNo, T.PartNo),
                T.FabricationName = COALESCE(S.FabricationName, T.FabricationName),
                T.UOM             = COALESCE(S.UOM, T.UOM),
                T.PONo            = COALESCE(S.PONo, T.PONo),
                T.DRI             = COALESCE(S.DRI, T.DRI),
                T.Receiver        = COALESCE(S.Receiver, T.Receiver),
                T.EmployeeCode    = COALESCE(S.EmployeeCode, T.EmployeeCode),
                T.SpecialNote     = COALESCE(S.SpecialNote, T.SpecialNote),
                T.Note            = COALESCE(S.Note, T.Note),
                T.ItemCategory    = @ItemCategory,
                T.SourceTable     = @bareTable,
                T.SourceStagingID = S.StagingID,
                T.SourceKey       = @SourceKey,
                T.ImportBatchId   = @ImportBatchId,
                T.UpdatedAt       = SYSUTCDATETIME()
        WHEN NOT MATCHED BY TARGET THEN
            INSERT (
                Lot_ID, ProjectId, BuildId, MaterialID, VendorId, Config,
                ReceivedDate, ChangeDate, ShipmentQty, IQAScrapQty, StockQty,
                BillNo, InvoiceNo, Location, IQA_Result, PackNo, PackQty, PackCount,
                NoID, PartNo, FabricationName, UOM, PONo, DRI, Receiver,
                EmployeeCode, SpecialNote, Note, ItemCategory,
                SourceTable, SourceStagingID, SourceKey, ImportBatchId, UpdatedAt
            )
            VALUES (
                S.Lot_ID, S.ProjectId, S.BuildId, S.MaterialID, S.VendorId, S.Config,
                COALESCE(S.ReceivedDate, CAST(SYSUTCDATETIME() AS DATE)), S.ChangeDate,
                S.ShipmentQty, S.IQAScrapQty, S.StockQty,
                S.BillNo, S.InvoiceNo, S.Location, S.IQA_Result, S.PackNo, S.PackQty, S.PackCount,
                S.NoID, S.PartNo, S.FabricationName, S.UOM, S.PONo, S.DRI, S.Receiver,
                S.EmployeeCode, S.SpecialNote, S.Note, @ItemCategory,
                @bareTable, S.StagingID, @SourceKey, @ImportBatchId, SYSUTCDATETIME()
            );

        DECLARE @lotsMerged INT = @@ROWCOUNT;
        DECLARE @txMerged   INT = 0;

        -- 6. MERGE cac giao dich xuat da UNPIVOT (Xuat_1..Xuat_8) vao dbo.InventoryTransactions
        IF EXISTS (SELECT 1 FROM #StageWHOut)
        BEGIN
            ;WITH OutResolved AS (
                SELECT
                    lot.LotRecordId,
                    r.ProjectId,
                    r.BuildId,
                    r.MaterialID,
                    r.Lot_ID,
                    r.StagingID,
                    o.ExportSeq,
                    COALESCE(o.OutDate, r.ReceivedDate, CAST(SYSUTCDATETIME() AS DATE)) AS TxDate,
                    o.OutDRI,
                    o.OutQty,
                    LEFT(
                        @SourceKey + N'-' + CAST(lot.LotRecordId AS NVARCHAR(20)) + N'-OUT' + CAST(o.ExportSeq AS NVARCHAR(5)),
                        60
                    ) AS RefNo,
                    COALESCE(o.OutNote, N'ELT Unpivot Xuat_' + CAST(o.ExportSeq AS NVARCHAR(5)) + N' [' + @bareTable + N']') AS TxNote,
                    ROW_NUMBER() OVER (
                        PARTITION BY lot.LotRecordId, o.ExportSeq
                        ORDER BY r.StagingID DESC
                    ) AS rn
                FROM #StageWHOut o
                INNER JOIN #StageWHResolved r ON r.StagingID = o.StagingID AND r.rn = 1
                INNER JOIN dbo.InventoryLots lot
                    ON  lot.ProjectId  = r.ProjectId
                    AND lot.MaterialID = r.MaterialID
                    AND lot.Lot_ID     = r.Lot_ID
                    AND ISNULL(lot.BillNo, N'')      = ISNULL(r.BillNo, N'')
                    AND ISNULL(lot.PackNo, N'')      = ISNULL(r.PackNo, N'')
                    AND COALESCE(lot.ItemCategory, @ItemCategory) = @ItemCategory
            )
            MERGE dbo.InventoryTransactions AS T
            USING (SELECT * FROM OutResolved WHERE rn = 1) AS S
            ON  T.LotRecordId     = S.LotRecordId
            AND T.TransactionType = 'OUTBOUND'
            AND T.ReferenceNo     = S.RefNo
            WHEN MATCHED THEN
                UPDATE SET
                    T.Quantity        = S.OutQty,
                    T.TransactionDate = S.TxDate,
                    T.DRI_Name        = COALESCE(S.OutDRI, T.DRI_Name),
                    T.ExportSeq       = S.ExportSeq,
                    T.ProjectId       = COALESCE(S.ProjectId, T.ProjectId),
                    T.BuildID         = COALESCE(S.BuildId, T.BuildID),
                    T.MaterialID      = COALESCE(S.MaterialID, T.MaterialID),
                    T.Note            = COALESCE(S.TxNote, T.Note),
                    T.SourceTable     = @bareTable,
                    T.SourceStagingID = S.StagingID,
                    T.ImportBatchId   = @ImportBatchId
            WHEN NOT MATCHED BY TARGET THEN
                INSERT (
                    LotRecordId, TransactionType, TransactionDate,
                    ReferenceNo, Quantity, DRI_Name, ExportSeq,
                    ProjectId, BuildID, MaterialID, Note,
                    SourceTable, SourceStagingID, ImportBatchId, CreatedAt
                )
                VALUES (
                    S.LotRecordId, 'OUTBOUND', S.TxDate,
                    S.RefNo, CAST(ROUND(S.OutQty, 0) AS INT), S.OutDRI, S.ExportSeq,
                    S.ProjectId, S.BuildId, S.MaterialID, S.TxNote,
                    @bareTable, S.StagingID, @ImportBatchId, SYSUTCDATETIME()
                );

            SET @txMerged = @@ROWCOUNT;
        END

        COMMIT TRANSACTION;

        SELECT
            @SourceKey     AS SourceKey,
            @bareTable     AS SourceTable,
            @ItemCategory  AS TargetGroup,
            @ImportBatchId AS ImportBatchId,
            @lotsMerged    AS RowsMerged,
            @txMerged      AS TransactionsMerged;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

-- ============================================================================
-- 3. ENTRY-POINT THONG NHAT CHO BACKEND: dbo.sp_ELT_SyncSource
--    Tu dong tra cuu dbo.Staging_Sources va phan loai goi SP tuong ung.
-- ============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_ELT_SyncSource
    @SourceKey     NVARCHAR(50),
    @ImportBatchId NVARCHAR(64) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @keyLower   NVARCHAR(50)  = LOWER(LTRIM(RTRIM(@SourceKey)));
    DECLARE @tableName  NVARCHAR(128) = NULL;

    IF OBJECT_ID(N'dbo.Staging_Sources', N'U') IS NOT NULL
    BEGIN
        SELECT TOP 1 @tableName = TableName
        FROM dbo.Staging_Sources
        WHERE LOWER(SourceKey) = @keyLower;
    END

    -- Fallback mapping cho cac nguon built-in neu chua co trong Staging_Sources
    IF @tableName IS NULL
    BEGIN
        SET @tableName = CASE @keyLower
            WHEN N'sbn27'     THEN N'dbo.Staging_SBN27'
            WHEN N'clo27'     THEN N'dbo.Staging_CLO27'
            WHEN N'sca27'     THEN N'dbo.Staging_SC_A_27'
            WHEN N'pdx27'     THEN N'dbo.Staging_PDX27'
            WHEN N'psm27'     THEN N'dbo.Staging_PSM27'
            WHEN N'atw'       THEN N'dbo.Staging_ATW'
            WHEN N'reno27'    THEN N'dbo.Staging_RENO27'
            WHEN N'chs'       THEN N'dbo.Staging_CHS'
            WHEN N'tray'      THEN N'dbo.Staging_NVL_Tray'
            WHEN N'cap'       THEN N'dbo.Staging_NVL_Cap'
            WHEN N'smt'       THEN N'dbo.Staging_NVL_SMT27'
            WHEN N'htcc'      THEN N'dbo.Staging_NVL_HTCC_SMT'
            WHEN N'sparepart' THEN N'dbo.Staging_SparePart'
            WHEN N'tongton'   THEN N'dbo.Staging_TongTon'
            ELSE NULL
        END;
    END

    IF @tableName IS NULL
    BEGIN
        RAISERROR(N'Khong tim thay bang staging cho SourceKey: %s', 16, 1, @SourceKey);
        RETURN;
    END

    -- Phan loai nhom nghiep vu
    IF @keyLower LIKE N'lab[_]%'
    BEGIN
        EXEC dbo.sp_ELT_SyncLabAndLeftOver
            @SourceTable   = @tableName,
            @SourceKey     = @keyLower,
            @DataGroup     = 'LAB',
            @ImportBatchId = @ImportBatchId;
        RETURN;
    END

    IF @keyLower LIKE N'leftover[_]%'
    BEGIN
        EXEC dbo.sp_ELT_SyncLabAndLeftOver
            @SourceTable   = @tableName,
            @SourceKey     = @keyLower,
            @DataGroup     = 'LEFTOVER',
            @ImportBatchId = @ImportBatchId;
        RETURN;
    END

    DECLARE @itemCategory VARCHAR(30) = CASE
        WHEN @keyLower = N'cap'       OR LOWER(@tableName) LIKE N'%[_]cap%'       THEN 'CAP'
        WHEN @keyLower = N'tray'      OR LOWER(@tableName) LIKE N'%[_]tray%'      THEN 'TRAY'
        WHEN @keyLower = N'smt'       OR LOWER(@tableName) LIKE N'%[_]smt27%'     THEN 'SMT'
        WHEN @keyLower = N'htcc'      OR LOWER(@tableName) LIKE N'%htcc%'         THEN 'HTCC'
        WHEN @keyLower = N'sparepart' OR LOWER(@tableName) LIKE N'%sparepart%'    THEN 'SPARE_PART'
        WHEN @keyLower = N'tongton'   OR LOWER(@tableName) LIKE N'%tongton%'      THEN 'TONG_TON'
        ELSE 'NVL'
    END;

    EXEC dbo.sp_ELT_SyncWarehouse
        @SourceTable   = @tableName,
        @SourceKey     = @keyLower,
        @ItemCategory  = @itemCategory,
        @ImportBatchId = @ImportBatchId;
END
GO

-- ============================================================================
-- 4. SP DONG BO TOAN BO NGUON STAGING -> CORE: dbo.sp_ELT_SyncAll
-- ============================================================================
CREATE OR ALTER PROCEDURE dbo.sp_ELT_SyncAll
    @ImportBatchId NVARCHAR(64) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    IF @ImportBatchId IS NULL OR LTRIM(RTRIM(@ImportBatchId)) = N''
        SET @ImportBatchId = N'ELT-ALL-' + CONVERT(NVARCHAR(36), NEWID());

    DECLARE @results TABLE (
        SourceKey          NVARCHAR(50),
        SourceTable        NVARCHAR(128),
        TargetGroup        VARCHAR(30),
        ImportBatchId      NVARCHAR(64),
        RowsMerged         INT,
        TransactionsMerged INT,
        Status             NVARCHAR(20),
        ErrorMessage       NVARCHAR(1000)
    );

    DECLARE @srcKey NVARCHAR(50), @tbl NVARCHAR(128);
    DECLARE curSrc CURSOR LOCAL FAST_FORWARD FOR
        SELECT SourceKey, TableName
        FROM dbo.Staging_Sources
        WHERE LOWER(SourceKey) NOT LIKE N'mbom[_]%'
        ORDER BY SourceKey;

    OPEN curSrc;
    FETCH NEXT FROM curSrc INTO @srcKey, @tbl;

    WHILE @@FETCH_STATUS = 0
    BEGIN
        BEGIN TRY
            IF OBJECT_ID(@tbl, N'U') IS NOT NULL
            BEGIN
                DECLARE @tmp TABLE (
                    SourceKey          NVARCHAR(50),
                    SourceTable        NVARCHAR(128),
                    TargetGroup        VARCHAR(30),
                    ImportBatchId      NVARCHAR(64),
                    RowsMerged         INT,
                    TransactionsMerged INT
                );
                DELETE FROM @tmp;
                INSERT INTO @tmp
                EXEC dbo.sp_ELT_SyncSource
                    @SourceKey     = @srcKey,
                    @ImportBatchId = @ImportBatchId;

                INSERT INTO @results (SourceKey, SourceTable, TargetGroup, ImportBatchId, RowsMerged, TransactionsMerged, Status, ErrorMessage)
                SELECT SourceKey, SourceTable, TargetGroup, ImportBatchId, RowsMerged, TransactionsMerged, N'OK', NULL
                FROM @tmp;
            END
            ELSE
            BEGIN
                INSERT INTO @results VALUES (@srcKey, @tbl, 'SKIPPED', @ImportBatchId, 0, 0, N'SKIPPED', N'Bang staging chua ton tai');
            END
        END TRY
        BEGIN CATCH
            INSERT INTO @results VALUES (@srcKey, @tbl, 'ERROR', @ImportBatchId, 0, 0, N'ERROR', ERROR_MESSAGE());
        END CATCH

        FETCH NEXT FROM curSrc INTO @srcKey, @tbl;
    END

    CLOSE curSrc;
    DEALLOCATE curSrc;

    SELECT * FROM @results ORDER BY SourceKey;
END
GO

PRINT N'=== [Phase 2] Da tao thanh cong bo Stored Procedures ELT ===';
GO

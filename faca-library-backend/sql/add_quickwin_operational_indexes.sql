-- ============================================================================
-- Migration: Bổ sung 4 nhóm Non-Clustered Index cho các bảng nghiệp vụ nóng
-- Idempotent: Kiểm tra IF NOT EXISTS trong sys.indexes trước khi tạo.
-- ============================================================================

-- 1. dbo.NPI_MaterialRequestLines (RequestID, STT)
IF OBJECT_ID('dbo.NPI_MaterialRequestLines', 'U') IS NOT NULL
AND NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_NPI_MaterialRequestLines_RequestID_STT'
      AND object_id = OBJECT_ID('dbo.NPI_MaterialRequestLines')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_NPI_MaterialRequestLines_RequestID_STT
        ON dbo.NPI_MaterialRequestLines (RequestID ASC, STT ASC);
END;
GO

-- 2. dbo.NPI_MaterialRequestLogs (RequestID, CreatedAt)
IF OBJECT_ID('dbo.NPI_MaterialRequestLogs', 'U') IS NOT NULL
AND NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_NPI_MaterialRequestLogs_RequestID_CreatedAt'
      AND object_id = OBJECT_ID('dbo.NPI_MaterialRequestLogs')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_NPI_MaterialRequestLogs_RequestID_CreatedAt
        ON dbo.NPI_MaterialRequestLogs (RequestID ASC, CreatedAt ASC);
END;
GO

-- 3a. dbo.role_requests (status, created_at DESC)
IF OBJECT_ID('dbo.role_requests', 'U') IS NOT NULL
AND NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_RoleRequests_Status_CreatedAt'
      AND object_id = OBJECT_ID('dbo.role_requests')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_RoleRequests_Status_CreatedAt
        ON dbo.role_requests (status ASC, created_at DESC);
END;
GO

-- 3b. dbo.role_requests (user_id, status)
IF OBJECT_ID('dbo.role_requests', 'U') IS NOT NULL
AND NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_RoleRequests_UserId_Status'
      AND object_id = OBJECT_ID('dbo.role_requests')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_RoleRequests_UserId_Status
        ON dbo.role_requests (user_id ASC, status ASC);
END;
GO

-- 4. dbo.PickingRequests (CreatedBy, CreatedAt DESC)
IF OBJECT_ID('dbo.PickingRequests', 'U') IS NOT NULL
AND NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_PickingRequests_CreatedBy_CreatedAt'
      AND object_id = OBJECT_ID('dbo.PickingRequests')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_PickingRequests_CreatedBy_CreatedAt
        ON dbo.PickingRequests (CreatedBy ASC, CreatedAt DESC);
END;
GO

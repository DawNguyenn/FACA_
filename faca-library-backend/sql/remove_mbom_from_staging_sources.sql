-- ============================================================================
-- Xóa các bản ghi MBOM (không có cột StagingID) khỏi dbo.Staging_Sources
-- Để tránh lỗi "Invalid column name 'StagingID'" khi frontend gọi
-- GET /api/warehouse/mbom_configs, /api/warehouse/mbom_items, /api/warehouse/mbom_processes
-- ============================================================================
USE FACA_DB;
GO

-- Xem trước các bản ghi sẽ bị xóa (chạy trước khi DELETE để kiểm tra)
SELECT SourceKey, Label, TableName, OrderBy, IsBuiltIn
FROM dbo.Staging_Sources
WHERE SourceKey LIKE 'mbom_%' ESCAPE '\';
GO

-- Xóa các bản ghi MBOM khỏi registry staging (bảng MbomConfigs, MbomItems, MbomProcesses
-- không có cột StagingID và không được quản lý qua API staging)
DELETE FROM dbo.Staging_Sources
WHERE SourceKey LIKE 'mbom_%' ESCAPE '\';
GO

-- Kiểm tra lại sau khi xóa
SELECT SourceKey, Label, TableName
FROM dbo.Staging_Sources
WHERE SourceKey LIKE 'mbom_%' ESCAPE '\';
-- (Kết quả phải trả về 0 dòng)
GO

PRINT N'Đã xóa các bản ghi MBOM khỏi dbo.Staging_Sources.';
GO
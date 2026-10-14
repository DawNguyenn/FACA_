USE FACA_DB;
GO

-- 1. Thư mục dự án PSM27_Library (OneDrive - vnua.edu.vn)
IF NOT EXISTS (
    SELECT 1 FROM dbo.SyncFolders
    WHERE folder_path = N'C:\Users\laptop\OneDrive - vnua.edu.vn\PSM27_Library'
)
BEGIN
    INSERT INTO dbo.SyncFolders (project_name, folder_path, sharepoint_url_prefix, is_active)
    VALUES (
        N'PSM27_Library',
        N'C:\Users\laptop\OneDrive - vnua.edu.vn\PSM27_Library',
        N'https://vnuaeduvn-my.sharepoint.com/personal/671279_sv_vnua_edu_vn/Documents/PSM27_Library',
        1
    );
    PRINT N'➕ Đã thêm cấu hình SyncFolders cho PSM27_Library.';
END
ELSE
    PRINT N'ℹ️  Cấu hình SyncFolders cho PSM27_Library đã tồn tại, bỏ qua.';
GO

-- 2. Chỉ mục hỗ trợ UPSERT theo full_local_path + lọc nhanh theo danh mục lỗi
IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'UX_PresentationReports_full_local_path'
      AND object_id = OBJECT_ID('dbo.PresentationReports')
)
BEGIN
    CREATE UNIQUE INDEX UX_PresentationReports_full_local_path
        ON dbo.PresentationReports (full_local_path);
    PRINT N'➕ Đã tạo UNIQUE INDEX UX_PresentationReports_full_local_path.';
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_PresentationReports_category_code'
      AND object_id = OBJECT_ID('dbo.PresentationReports')
)
BEGIN
    CREATE INDEX IX_PresentationReports_category_code
        ON dbo.PresentationReports (category_code) INCLUDE (last_modified);
    PRINT N'➕ Đã tạo INDEX IX_PresentationReports_category_code.';
END
GO

SELECT folder_id, project_name, folder_path, sharepoint_url_prefix, is_active
FROM dbo.SyncFolders
ORDER BY folder_id;
GO

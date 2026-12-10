-- ============================================================================
-- Migration: Tạo bảng dbo.HomeBanners lưu cấu hình Hero Banner Trang chủ
-- Idempotent: Chạy lại nhiều lần không lỗi và không ghi đè dữ liệu hiện có.
-- ============================================================================

IF OBJECT_ID('dbo.HomeBanners', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.HomeBanners (
        BannerId         INT IDENTITY(1,1) PRIMARY KEY,
        SlideKey         NVARCHAR(100) NULL,
        ThemeKey         NVARCHAR(50)  NOT NULL CONSTRAINT DF_HomeBanners_ThemeKey DEFAULT (N'faca'),
        Tag              NVARCHAR(255) NOT NULL CONSTRAINT DF_HomeBanners_Tag DEFAULT (N''),
        Title            NVARCHAR(500) NOT NULL CONSTRAINT DF_HomeBanners_Title DEFAULT (N''),
        Description      NVARCHAR(MAX) NOT NULL CONSTRAINT DF_HomeBanners_Description DEFAULT (N''),
        ImageUrl         NVARCHAR(MAX) NOT NULL CONSTRAINT DF_HomeBanners_ImageUrl DEFAULT (N''),
        OverlayOpacity   INT           NOT NULL CONSTRAINT DF_HomeBanners_OverlayOpacity DEFAULT (65),
        SortOrder        INT           NOT NULL CONSTRAINT DF_HomeBanners_SortOrder DEFAULT (0),
        IsActive         BIT           NOT NULL CONSTRAINT DF_HomeBanners_IsActive DEFAULT (1),
        IconKey          NVARCHAR(50)  NOT NULL CONSTRAINT DF_HomeBanners_IconKey DEFAULT (N'book'),
        AccentColor      NVARCHAR(50)  NOT NULL CONSTRAINT DF_HomeBanners_AccentColor DEFAULT (N'#60a5fa'),
        GlowColor        NVARCHAR(80)  NOT NULL CONSTRAINT DF_HomeBanners_GlowColor DEFAULT (N'rgba(96,165,250,0.55)'),
        ArtKey           NVARCHAR(50)  NOT NULL CONSTRAINT DF_HomeBanners_ArtKey DEFAULT (N'lens'),
        BadgeKey         NVARCHAR(100) NULL,
        TitleKey         NVARCHAR(100) NULL,
        DescKey          NVARCHAR(100) NULL,
        IsCustomizedText BIT           NOT NULL CONSTRAINT DF_HomeBanners_IsCustomizedText DEFAULT (0),
        UpdatedAt        DATETIME2     NOT NULL CONSTRAINT DF_HomeBanners_UpdatedAt DEFAULT (GETDATE())
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'IX_HomeBanners_Active_Sort'
      AND object_id = OBJECT_ID('dbo.HomeBanners')
)
BEGIN
    CREATE INDEX IX_HomeBanners_Active_Sort
        ON dbo.HomeBanners (IsActive, SortOrder ASC, BannerId ASC);
END;
GO

-- Seed 4 slide mặc định nếu bảng chưa có dữ liệu
IF NOT EXISTS (SELECT 1 FROM dbo.HomeBanners)
BEGIN
    INSERT INTO dbo.HomeBanners (
        SlideKey, ThemeKey, Tag, Title, Description, ImageUrl,
        OverlayOpacity, SortOrder, IsActive,
        IconKey, AccentColor, GlowColor, ArtKey,
        BadgeKey, TitleKey, DescKey, IsCustomizedText, UpdatedAt
    )
    VALUES
    (
        N'slide-faca', N'faca',
        N'TRA CỨU TÀI LIỆU KỸ THUẬT',
        N'Tra cứu báo cáo FACA & Bài học kinh nghiệm',
        N'Hệ thống tập hợp các báo cáo phân tích lỗi (dạng PPT/tài liệu), giúp các kỹ sư tra cứu, tham khảo và tìm kiếm thông tin nhanh chóng, thuận tiện trong công việc hàng ngày.',
        N'', 65, 1, 1,
        N'book', N'#60a5fa', N'rgba(96,165,250,0.55)', N'lens',
        N'heroFacaBadge', N'heroFacaTitle', N'heroFacaDesc', 0, GETDATE()
    ),
    (
        N'slide-warehouse', N'warehouse',
        N'QUẢN LÝ DỮ LIỆU KHO',
        N'Số hóa và tập trung dữ liệu kho vật tư',
        N'Lưu trữ toàn bộ dữ liệu Excel của kho vào một hệ thống chung, hỗ trợ quản lý tập trung, theo dõi số lượng và cho phép chỉnh sửa dữ liệu trực tiếp khi cần thiết.',
        N'', 65, 2, 1,
        N'cpu', N'#34d399', N'rgba(52,211,153,0.55)', N'chip',
        N'heroWarehouseBadge', N'heroWarehouseTitle', N'heroWarehouseDesc', 0, GETDATE()
    ),
    (
        N'slide-lab', N'lab',
        N'QUẢN LÝ DỮ LIỆU LAB',
        N'Hệ thống lưu trữ và quản lý mẫu thử Lab',
        N'Tập trung hóa các bảng dữ liệu Lab từ nhiều nguồn Excel vào chung một hệ thống, giúp dễ dàng theo dõi, tra cứu thông tin mẫu và cập nhật dữ liệu một cách hiệu quả.',
        N'', 65, 3, 1,
        N'flask', N'#fb7185', N'rgba(251,113,133,0.55)', N'flask',
        N'heroLabBadge', N'heroLabTitle', N'heroLabDesc', 0, GETDATE()
    ),
    (
        N'slide-leftover', N'leftover',
        N'QUẢN LÝ DỮ LIỆU LEFTOVER',
        N'Hệ thống quản lý và theo dõi dữ liệu Leftover',
        N'Tập trung hóa các bảng dữ liệu Leftover Y26-Y27 vào chung một hệ thống, giúp dễ dàng theo dõi, tra cứu thông tin mẫu và cập nhật dữ liệu một cách hiệu quả.',
        N'', 65, 4, 1,
        N'package', N'#10b981', N'rgba(16,185,129,0.55)', N'leftover',
        N'heroLeftoverBadge', N'heroLeftoverTitle', N'heroLeftoverDesc', 0, GETDATE()
    );
END;
GO

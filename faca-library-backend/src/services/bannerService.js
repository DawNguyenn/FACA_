const { sql, poolPromise } = require('../config/db');

const DEFAULT_OVERLAY_OPACITY = 65;
const MIN_OVERLAY_OPACITY = 40;
const MAX_OVERLAY_OPACITY = 85;

const DEFAULT_BANNERS = [
  {
    slideKey: 'slide-faca',
    themeKey: 'faca',
    tag: 'TRA CỨU TÀI LIỆU KỸ THUẬT',
    title: 'Tra cứu báo cáo FACA & Bài học kinh nghiệm',
    description:
      'Hệ thống tập hợp các báo cáo phân tích lỗi (dạng PPT/tài liệu), giúp các kỹ sư tra cứu, tham khảo và tìm kiếm thông tin nhanh chóng, thuận tiện trong công việc hàng ngày.',
    imageUrl: '',
    overlayOpacity: DEFAULT_OVERLAY_OPACITY,
    sortOrder: 1,
    isActive: true,
    iconKey: 'book',
    accentColor: '#60a5fa',
    glowColor: 'rgba(96,165,250,0.55)',
    artKey: 'lens',
    badgeKey: 'heroFacaBadge',
    titleKey: 'heroFacaTitle',
    descKey: 'heroFacaDesc',
    isCustomizedText: false,
  },
  {
    slideKey: 'slide-warehouse',
    themeKey: 'warehouse',
    tag: 'QUẢN LÝ DỮ LIỆU KHO',
    title: 'Số hóa và tập trung dữ liệu kho vật tư',
    description:
      'Lưu trữ toàn bộ dữ liệu Excel của kho vào một hệ thống chung, hỗ trợ quản lý tập trung, theo dõi số lượng và cho phép chỉnh sửa dữ liệu trực tiếp khi cần thiết.',
    imageUrl: '',
    overlayOpacity: DEFAULT_OVERLAY_OPACITY,
    sortOrder: 2,
    isActive: true,
    iconKey: 'cpu',
    accentColor: '#34d399',
    glowColor: 'rgba(52,211,153,0.55)',
    artKey: 'chip',
    badgeKey: 'heroWarehouseBadge',
    titleKey: 'heroWarehouseTitle',
    descKey: 'heroWarehouseDesc',
    isCustomizedText: false,
  },
  {
    slideKey: 'slide-lab',
    themeKey: 'lab',
    tag: 'QUẢN LÝ DỮ LIỆU LAB',
    title: 'Hệ thống lưu trữ và quản lý mẫu thử Lab',
    description:
      'Tập trung hóa các bảng dữ liệu Lab từ nhiều nguồn Excel vào chung một hệ thống, giúp dễ dàng theo dõi, tra cứu thông tin mẫu và cập nhật dữ liệu một cách hiệu quả.',
    imageUrl: '',
    overlayOpacity: DEFAULT_OVERLAY_OPACITY,
    sortOrder: 3,
    isActive: true,
    iconKey: 'flask',
    accentColor: '#fb7185',
    glowColor: 'rgba(251,113,133,0.55)',
    artKey: 'flask',
    badgeKey: 'heroLabBadge',
    titleKey: 'heroLabTitle',
    descKey: 'heroLabDesc',
    isCustomizedText: false,
  },
  {
    slideKey: 'slide-leftover',
    themeKey: 'leftover',
    tag: 'QUẢN LÝ DỮ LIỆU LEFTOVER',
    title: 'Hệ thống quản lý và theo dõi dữ liệu Leftover',
    description:
      'Tập trung hóa các bảng dữ liệu Leftover Y26-Y27 vào chung một hệ thống, giúp dễ dàng theo dõi, tra cứu thông tin mẫu và cập nhật dữ liệu một cách hiệu quả.',
    imageUrl: '',
    overlayOpacity: DEFAULT_OVERLAY_OPACITY,
    sortOrder: 4,
    isActive: true,
    iconKey: 'package',
    accentColor: '#10b981',
    glowColor: 'rgba(16,185,129,0.55)',
    artKey: 'leftover',
    badgeKey: 'heroLeftoverBadge',
    titleKey: 'heroLeftoverTitle',
    descKey: 'heroLeftoverDesc',
    isCustomizedText: false,
  },
];

let schemaReady = false;

function clampOpacity(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return DEFAULT_OVERLAY_OPACITY;
  return Math.min(MAX_OVERLAY_OPACITY, Math.max(MIN_OVERLAY_OPACITY, Math.round(n)));
}

function validateImageUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return '';
  if (/^blob:/i.test(trimmed)) {
    const err = new Error(
      'Không được phép lưu đường dẫn ảnh dạng blob:. Vui lòng tải ảnh lên máy chủ qua nút Upload ảnh.'
    );
    err.statusCode = 400;
    throw err;
  }
  return trimmed;
}

function normalizeIncomingSlide(slide, index) {
  const imageUrl = validateImageUrl(slide?.bgImage ?? slide?.imageUrl ?? slide?.ImageUrl ?? '');
  return {
    slideKey: String(slide?.id ?? slide?.slideKey ?? slide?.SlideKey ?? `slide-${Date.now()}-${index}`).slice(0, 100),
    themeKey: String(slide?.key ?? slide?.themeKey ?? slide?.ThemeKey ?? 'faca').slice(0, 50),
    tag: String(slide?.badge ?? slide?.tag ?? slide?.Tag ?? '').slice(0, 255),
    title: String(slide?.title ?? slide?.Title ?? '').slice(0, 500),
    description: String(slide?.desc ?? slide?.description ?? slide?.Description ?? ''),
    imageUrl,
    overlayOpacity: clampOpacity(slide?.overlayOpacity ?? slide?.OverlayOpacity),
    sortOrder: Number.isFinite(Number(slide?.sortOrder ?? slide?.SortOrder))
      ? Number(slide?.sortOrder ?? slide?.SortOrder)
      : index + 1,
    isActive: (slide?.enabled ?? slide?.isActive ?? slide?.IsActive) !== false,
    iconKey: String(slide?.iconKey ?? slide?.IconKey ?? 'book').slice(0, 50),
    accentColor: String(slide?.accent ?? slide?.accentColor ?? slide?.AccentColor ?? '#60a5fa').slice(0, 50),
    glowColor: String(slide?.glow ?? slide?.glowColor ?? slide?.GlowColor ?? 'rgba(96,165,250,0.55)').slice(0, 80),
    artKey: String(slide?.art ?? slide?.artKey ?? slide?.ArtKey ?? 'lens').slice(0, 50),
    badgeKey: slide?.badgeKey ?? slide?.BadgeKey ? String(slide.badgeKey ?? slide.BadgeKey).slice(0, 100) : null,
    titleKey: slide?.titleKey ?? slide?.TitleKey ? String(slide.titleKey ?? slide.TitleKey).slice(0, 100) : null,
    descKey: slide?.descKey ?? slide?.DescKey ? String(slide.descKey ?? slide.DescKey).slice(0, 100) : null,
    isCustomizedText: Boolean(slide?.isCustomizedText ?? slide?.IsCustomizedText),
  };
}

function mapBannerRow(row) {
  const updatedAtIso = row.UpdatedAt ? new Date(row.UpdatedAt).toISOString() : null;
  return {
    // Standard DB fields
    BannerId: row.BannerId,
    Tag: row.Tag || '',
    Title: row.Title || '',
    Description: row.Description || '',
    ImageUrl: row.ImageUrl || '',
    OverlayOpacity: clampOpacity(row.OverlayOpacity),
    SortOrder: row.SortOrder ?? 0,
    IsActive: Boolean(row.IsActive),
    UpdatedAt: updatedAtIso,

    // Frontend HeroSlider / AdminBannerManagement compatible fields
    id: row.SlideKey || `banner-${row.BannerId}`,
    bannerId: row.BannerId,
    key: row.ThemeKey || 'faca',
    badge: row.Tag || '',
    title: row.Title || '',
    desc: row.Description || '',
    bgImage: row.ImageUrl || '',
    overlayOpacity: clampOpacity(row.OverlayOpacity),
    sortOrder: row.SortOrder ?? 0,
    enabled: Boolean(row.IsActive),
    iconKey: row.IconKey || 'book',
    accent: row.AccentColor || '#60a5fa',
    glow: row.GlowColor || 'rgba(96,165,250,0.55)',
    art: row.ArtKey || 'lens',
    badgeKey: row.BadgeKey || '',
    titleKey: row.TitleKey || '',
    descKey: row.DescKey || '',
    isCustomizedText: Boolean(row.IsCustomizedText),
    updatedAt: updatedAtIso,
  };
}

async function insertBannerRows(transactionOrPool, slides) {
  for (let i = 0; i < slides.length; i += 1) {
    const s = slides[i];
    const req = new sql.Request(transactionOrPool);
    req.input('SlideKey', sql.NVarChar(100), s.slideKey);
    req.input('ThemeKey', sql.NVarChar(50), s.themeKey);
    req.input('Tag', sql.NVarChar(255), s.tag);
    req.input('Title', sql.NVarChar(500), s.title);
    req.input('Description', sql.NVarChar(sql.MAX), s.description);
    req.input('ImageUrl', sql.NVarChar(sql.MAX), s.imageUrl);
    req.input('OverlayOpacity', sql.Int, s.overlayOpacity);
    req.input('SortOrder', sql.Int, i + 1);
    req.input('IsActive', sql.Bit, s.isActive ? 1 : 0);
    req.input('IconKey', sql.NVarChar(50), s.iconKey);
    req.input('AccentColor', sql.NVarChar(50), s.accentColor);
    req.input('GlowColor', sql.NVarChar(80), s.glowColor);
    req.input('ArtKey', sql.NVarChar(50), s.artKey);
    req.input('BadgeKey', sql.NVarChar(100), s.badgeKey);
    req.input('TitleKey', sql.NVarChar(100), s.titleKey);
    req.input('DescKey', sql.NVarChar(100), s.descKey);
    req.input('IsCustomizedText', sql.Bit, s.isCustomizedText ? 1 : 0);

    await req.query(`
      INSERT INTO dbo.HomeBanners (
        SlideKey, ThemeKey, Tag, Title, Description, ImageUrl,
        OverlayOpacity, SortOrder, IsActive,
        IconKey, AccentColor, GlowColor, ArtKey,
        BadgeKey, TitleKey, DescKey, IsCustomizedText, UpdatedAt
      )
      VALUES (
        @SlideKey, @ThemeKey, @Tag, @Title, @Description, @ImageUrl,
        @OverlayOpacity, @SortOrder, @IsActive,
        @IconKey, @AccentColor, @GlowColor, @ArtKey,
        @BadgeKey, @TitleKey, @DescKey, @IsCustomizedText, GETDATE()
      )
    `);
  }
}

async function ensureHomeBannersSchema(existingPool) {
  if (schemaReady) return;
  const pool = existingPool || (await poolPromise);

  await pool.request().query(`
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

    IF NOT EXISTS (
      SELECT 1 FROM sys.indexes
      WHERE name = 'IX_HomeBanners_Active_Sort'
        AND object_id = OBJECT_ID('dbo.HomeBanners')
    )
    BEGIN
      CREATE INDEX IX_HomeBanners_Active_Sort
        ON dbo.HomeBanners (IsActive, SortOrder ASC, BannerId ASC);
    END;
  `);

  const countResult = await pool.request().query('SELECT COUNT(1) AS cnt FROM dbo.HomeBanners');
  if ((countResult.recordset[0]?.cnt || 0) === 0) {
    await insertBannerRows(pool, DEFAULT_BANNERS);
  }

  schemaReady = true;
}

async function getBanners({ includeInactive = false } = {}) {
  const pool = await poolPromise;
  await ensureHomeBannersSchema(pool);

  const query = includeInactive
    ? `
      SELECT *
      FROM dbo.HomeBanners
      ORDER BY SortOrder ASC, BannerId ASC
    `
    : `
      SELECT *
      FROM dbo.HomeBanners
      WHERE IsActive = 1
      ORDER BY SortOrder ASC, BannerId ASC
    `;

  const result = await pool.request().query(query);
  const banners = result.recordset.map(mapBannerRow);
  const latestUpdatedAt = banners.reduce((acc, item) => {
    if (!item.UpdatedAt) return acc;
    return !acc || item.UpdatedAt > acc ? item.UpdatedAt : acc;
  }, null);

  return { banners, updatedAt: latestUpdatedAt };
}

async function saveAllBanners(rawSlides) {
  if (!Array.isArray(rawSlides) || rawSlides.length === 0) {
    const err = new Error('Danh sách Hero Banner phải có ít nhất 1 slide.');
    err.statusCode = 400;
    throw err;
  }

  const normalized = rawSlides.map((s, idx) => normalizeIncomingSlide(s, idx));
  if (!normalized.some((s) => s.isActive)) {
    const err = new Error('Cần bật hiển thị ít nhất 1 slide cho Hero Banner.');
    err.statusCode = 400;
    throw err;
  }

  const pool = await poolPromise;
  await ensureHomeBannersSchema(pool);

  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    await new sql.Request(transaction).query('DELETE FROM dbo.HomeBanners');
    await insertBannerRows(transaction, normalized);
    await transaction.commit();
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (_) {
      // ignore rollback error
    }
    throw err;
  }

  return getBanners({ includeInactive: true });
}

async function resetDefaultBanners() {
  return saveAllBanners(DEFAULT_BANNERS);
}

module.exports = {
  DEFAULT_BANNERS,
  ensureHomeBannersSchema,
  getBanners,
  saveAllBanners,
  resetDefaultBanners,
};

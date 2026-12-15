const { sql, poolPromise } = require('../config/db');

const VALID_PRIORITIES = new Set(['NORMAL', 'HIGH', 'URGENT']);

function setNoCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

function normalizePriority(val) {
  const upper = String(val || 'NORMAL').trim().toUpperCase();
  return VALID_PRIORITIES.has(upper) ? upper : 'NORMAL';
}

function parseNullableDate(val) {
  if (val === undefined || val === null) return null;
  const raw = String(val).trim();
  if (!raw) return null;

  // Chuỗi datetime-local không có múi giờ (VD: "2026-12-14T18:30" hoặc "2026-12-14 18:30:00")
  // DB dùng SYSDATETIME() (giờ máy chủ VN UTC+7) và mssql mặc định useUTC: true,
  // nên tạo Date.UTC theo đúng wall-clock để lưu chính xác giờ VN vào DATETIME2.
  const localMatch = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (localMatch) {
    const [, y, m, d, hh, mm, ss = '0'] = localMatch;
    return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)));
  }

  // Chuỗi ISO có múi giờ (Z hoặc +07:00) -> quy đổi sang wall-clock UTC+7 khớp SYSDATETIME()
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    const err = new Error('Thời gian hết hạn (ExpiresAt) không hợp lệ.');
    err.statusCode = 400;
    throw err;
  }
  return new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
}

function parsePositiveId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error('ID thông báo không hợp lệ.');
    err.statusCode = 400;
    throw err;
  }
  return id;
}

async function resolveAuthorName(pool, reqUser) {
  const directName =
    reqUser?.full_name ||
    reqUser?.fullName ||
    reqUser?.FullName ||
    '';
  if (directName && String(directName).trim() && !String(directName).includes('@')) {
    return String(directName).trim().slice(0, 120);
  }

  const uid = Number(reqUser?.user_id ?? reqUser?.userId ?? reqUser?.UserId ?? reqUser?.id);
  const email = String(reqUser?.email || reqUser?.Email || '').trim();
  try {
    if (Number.isInteger(uid) && uid > 0) {
      const uRes = await pool
        .request()
        .input('UserId', sql.Int, uid)
        .query('SELECT TOP 1 full_name, email FROM dbo.users WHERE user_id = @UserId');
      const row = uRes.recordset[0];
      if (row?.full_name && String(row.full_name).trim()) {
        return String(row.full_name).trim().slice(0, 120);
      }
    }
    if (email) {
      const uRes = await pool
        .request()
        .input('Email', sql.NVarChar(150), email)
        .query('SELECT TOP 1 full_name FROM dbo.users WHERE LOWER(email) = LOWER(@Email)');
      const row = uRes.recordset[0];
      if (row?.full_name && String(row.full_name).trim()) {
        return String(row.full_name).trim().slice(0, 120);
      }
    }
  } catch {
    // fallback an toàn nếu bảng users không truy vấn được
  }

  const fallback = reqUser?.username || reqUser?.Username || email || 'Admin';
  return String(fallback).trim().slice(0, 120);
}

// GET /api/announcements?page=1&limit=4&category=...
async function listPublicAnnouncements(req, res) {
  try {
    setNoCacheHeaders(res);
    const pool = await poolPromise;

    const rawPage = Number(req.query.page);
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 4;
    const offset = (page - 1) * limit;

    const rawCategory = String(req.query.category || '').trim();
    const filterCategory =
      rawCategory && rawCategory.toUpperCase() !== 'ALL' && rawCategory !== 'Tất cả'
        ? rawCategory
        : null;

    const countReq = pool.request();
    const dataReq = pool
      .request()
      .input('Offset', sql.Int, offset)
      .input('Limit', sql.Int, limit);

    let categoryClause = '';
    if (filterCategory) {
      countReq.input('Category', sql.NVarChar(100), filterCategory);
      dataReq.input('Category', sql.NVarChar(100), filterCategory);
      categoryClause = 'AND a.Category = @Category';
    }

    const [countRes, dataRes] = await Promise.all([
      countReq.query(`
        SELECT COUNT(1) AS TotalCount
        FROM dbo.HomeAnnouncements a
        WHERE a.IsPublished = 1
          AND (a.ExpiresAt IS NULL OR a.ExpiresAt > SYSDATETIME())
          ${categoryClause}
      `),
      dataReq.query(`
        SELECT
          a.Id,
          a.Title,
          a.Summary,
          a.Content,
          a.Category,
          a.Priority,
          a.IsPinned,
          a.IsPublished,
          a.PublishedAt,
          a.ExpiresAt,
          COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), a.CreatedBy) AS CreatedBy,
          a.CreatedAt,
          a.UpdatedAt
        FROM dbo.HomeAnnouncements a
        LEFT JOIN dbo.users u
          ON LOWER(LTRIM(RTRIM(u.email))) = LOWER(LTRIM(RTRIM(a.CreatedBy)))
        WHERE a.IsPublished = 1
          AND (a.ExpiresAt IS NULL OR a.ExpiresAt > SYSDATETIME())
          ${categoryClause}
        ORDER BY a.IsPinned DESC, a.PublishedAt DESC, a.Id DESC
        OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY
      `),
    ]);

    const total = Number(countRes.recordset?.[0]?.TotalCount || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const items = dataRes.recordset || [];

    return res.json({
      success: true,
      data: items,
      items,
      total,
      page,
      limit,
      totalPages,
    });
  } catch (error) {
    console.error('[Announcements] Lỗi lấy danh sách thông báo trang chủ:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể tải danh sách thông báo.',
    });
  }
}

// GET /api/announcements/admin (Admin only — gồm cả bản nháp, đã ẩn, hết hạn)
async function listAdminAnnouncements(_req, res) {
  try {
    setNoCacheHeaders(res);
    const pool = await poolPromise;

    const result = await pool.request().query(`
      SELECT
        a.Id,
        a.Title,
        a.Summary,
        a.Content,
        a.Category,
        a.Priority,
        a.IsPinned,
        a.IsPublished,
        a.PublishedAt,
        a.ExpiresAt,
        COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), a.CreatedBy) AS CreatedBy,
        a.CreatedAt,
        a.UpdatedAt
      FROM dbo.HomeAnnouncements a
      LEFT JOIN dbo.users u
        ON LOWER(LTRIM(RTRIM(u.email))) = LOWER(LTRIM(RTRIM(a.CreatedBy)))
      ORDER BY a.IsPinned DESC, a.PublishedAt DESC, a.Id DESC
    `);

    return res.json({
      success: true,
      data: result.recordset || [],
    });
  } catch (error) {
    console.error('[Announcements] Lỗi lấy danh sách quản trị thông báo:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể tải danh sách quản trị thông báo.',
    });
  }
}

// GET /api/announcements/:id
async function getAnnouncementById(req, res) {
  try {
    setNoCacheHeaders(res);
    const id = parsePositiveId(req.params.id);
    const pool = await poolPromise;

    const isAdminUser = Number(req.user?.roleId ?? req.user?.role_id) === 1;
    const visibilityClause = isAdminUser
      ? ''
      : 'AND a.IsPublished = 1 AND (a.ExpiresAt IS NULL OR a.ExpiresAt > SYSDATETIME())';

    const result = await pool
      .request()
      .input('Id', sql.Int, id)
      .query(`
        SELECT TOP 1
          a.Id,
          a.Title,
          a.Summary,
          a.Content,
          a.Category,
          a.Priority,
          a.IsPinned,
          a.IsPublished,
          a.PublishedAt,
          a.ExpiresAt,
          COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), a.CreatedBy) AS CreatedBy,
          a.CreatedAt,
          a.UpdatedAt
        FROM dbo.HomeAnnouncements a
        LEFT JOIN dbo.users u
          ON LOWER(LTRIM(RTRIM(u.email))) = LOWER(LTRIM(RTRIM(a.CreatedBy)))
        WHERE a.Id = @Id ${visibilityClause}
      `);

    const item = result.recordset[0];
    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thông báo.',
      });
    }

    return res.json({
      success: true,
      data: item,
    });
  } catch (error) {
    console.error('[Announcements] Lỗi lấy chi tiết thông báo:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể tải chi tiết thông báo.',
    });
  }
}

// POST /api/announcements (Admin only)
async function createAnnouncement(req, res) {
  try {
    setNoCacheHeaders(res);
    const body = req.body || {};
    const title = String(body.Title ?? body.title ?? '').trim();
    const content = String(body.Content ?? body.content ?? '').trim();
    const summaryRaw = String(body.Summary ?? body.summary ?? '').trim();
    const summary = summaryRaw || content.replace(/\s+/g, ' ').slice(0, 220);
    const category = String(body.Category ?? body.category ?? 'Chung').trim() || 'Chung';
    const priority = normalizePriority(body.Priority ?? body.priority);
    const isPinned = Boolean(body.IsPinned ?? body.isPinned ?? false);
    const isPublished = body.IsPublished !== undefined
      ? Boolean(body.IsPublished)
      : body.isPublished !== undefined
        ? Boolean(body.isPublished)
        : true;
    const expiresAt = parseNullableDate(body.ExpiresAt ?? body.expiresAt);

    if (!title) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tiêu đề thông báo.' });
    }
    if (!content) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập nội dung thông báo.' });
    }

    const pool = await poolPromise;
    const createdBy = await resolveAuthorName(pool, req.user);

    const result = await pool
      .request()
      .input('Title', sql.NVarChar(300), title)
      .input('Summary', sql.NVarChar(500), summary)
      .input('Content', sql.NVarChar(sql.MAX), content)
      .input('Category', sql.NVarChar(100), category)
      .input('Priority', sql.NVarChar(20), priority)
      .input('IsPinned', sql.Bit, isPinned ? 1 : 0)
      .input('IsPublished', sql.Bit, isPublished ? 1 : 0)
      .input('ExpiresAt', sql.DateTime2, expiresAt)
      .input('CreatedBy', sql.NVarChar(150), createdBy)
      .query(`
        INSERT INTO dbo.HomeAnnouncements (
          Title,
          Summary,
          Content,
          Category,
          Priority,
          IsPinned,
          IsPublished,
          PublishedAt,
          ExpiresAt,
          CreatedBy,
          CreatedAt,
          UpdatedAt
        )
        OUTPUT INSERTED.*
        VALUES (
          @Title,
          @Summary,
          @Content,
          @Category,
          @Priority,
          @IsPinned,
          @IsPublished,
          SYSDATETIME(),
          @ExpiresAt,
          @CreatedBy,
          SYSDATETIME(),
          SYSDATETIME()
        )
      `);

    return res.status(201).json({
      success: true,
      message: 'Đã đăng thông báo mới thành công.',
      data: result.recordset[0],
    });
  } catch (error) {
    console.error('[Announcements] Lỗi tạo thông báo:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể tạo thông báo.',
    });
  }
}

// PUT /api/announcements/:id (Admin only)
async function updateAnnouncement(req, res) {
  try {
    setNoCacheHeaders(res);
    const id = parsePositiveId(req.params.id);
    const body = req.body || {};
    const title = String(body.Title ?? body.title ?? '').trim();
    const content = String(body.Content ?? body.content ?? '').trim();
    const summaryRaw = String(body.Summary ?? body.summary ?? '').trim();
    const summary = summaryRaw || content.replace(/\s+/g, ' ').slice(0, 220);
    const category = String(body.Category ?? body.category ?? 'Chung').trim() || 'Chung';
    const priority = normalizePriority(body.Priority ?? body.priority);
    const isPinned = Boolean(body.IsPinned ?? body.isPinned ?? false);
    const isPublished = body.IsPublished !== undefined
      ? Boolean(body.IsPublished)
      : body.isPublished !== undefined
        ? Boolean(body.isPublished)
        : true;
    const expiresAt = parseNullableDate(body.ExpiresAt ?? body.expiresAt);

    if (!title) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tiêu đề thông báo.' });
    }
    if (!content) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập nội dung thông báo.' });
    }

    const pool = await poolPromise;
    const result = await pool
      .request()
      .input('Id', sql.Int, id)
      .input('Title', sql.NVarChar(300), title)
      .input('Summary', sql.NVarChar(500), summary)
      .input('Content', sql.NVarChar(sql.MAX), content)
      .input('Category', sql.NVarChar(100), category)
      .input('Priority', sql.NVarChar(20), priority)
      .input('IsPinned', sql.Bit, isPinned ? 1 : 0)
      .input('IsPublished', sql.Bit, isPublished ? 1 : 0)
      .input('ExpiresAt', sql.DateTime2, expiresAt)
      .query(`
        UPDATE dbo.HomeAnnouncements
        SET
          Title = @Title,
          Summary = @Summary,
          Content = @Content,
          Category = @Category,
          Priority = @Priority,
          IsPinned = @IsPinned,
          IsPublished = @IsPublished,
          ExpiresAt = @ExpiresAt,
          UpdatedAt = SYSDATETIME()
        OUTPUT INSERTED.*
        WHERE Id = @Id
      `);

    const updated = result.recordset[0];
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thông báo để cập nhật.',
      });
    }

    return res.json({
      success: true,
      message: 'Đã cập nhật thông báo thành công.',
      data: updated,
    });
  } catch (error) {
    console.error('[Announcements] Lỗi cập nhật thông báo:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể cập nhật thông báo.',
    });
  }
}

// PATCH /api/announcements/:id/pin (Admin only)
async function togglePinAnnouncement(req, res) {
  try {
    setNoCacheHeaders(res);
    const id = parsePositiveId(req.params.id);
    const pool = await poolPromise;
    const hasExplicit = req.body && (req.body.IsPinned !== undefined || req.body.isPinned !== undefined);

    let result;
    if (hasExplicit) {
      const nextPin = Boolean(req.body.IsPinned ?? req.body.isPinned);
      result = await pool
        .request()
        .input('Id', sql.Int, id)
        .input('IsPinned', sql.Bit, nextPin ? 1 : 0)
        .query(`
          UPDATE dbo.HomeAnnouncements
          SET IsPinned = @IsPinned, UpdatedAt = SYSDATETIME()
          OUTPUT INSERTED.*
          WHERE Id = @Id
        `);
    } else {
      result = await pool
        .request()
        .input('Id', sql.Int, id)
        .query(`
          UPDATE dbo.HomeAnnouncements
          SET IsPinned = CASE WHEN IsPinned = 1 THEN 0 ELSE 1 END, UpdatedAt = SYSDATETIME()
          OUTPUT INSERTED.*
          WHERE Id = @Id
        `);
    }

    const updated = result.recordset[0];
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thông báo.',
      });
    }

    return res.json({
      success: true,
      message: updated.IsPinned ? 'Đã ghim thông báo lên đầu.' : 'Đã bỏ ghim thông báo.',
      data: updated,
    });
  } catch (error) {
    console.error('[Announcements] Lỗi bật/tắt ghim thông báo:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể thay đổi trạng thái ghim.',
    });
  }
}

// DELETE /api/announcements/:id (Admin only)
async function deleteAnnouncement(req, res) {
  try {
    setNoCacheHeaders(res);
    const id = parsePositiveId(req.params.id);
    const pool = await poolPromise;

    const result = await pool
      .request()
      .input('Id', sql.Int, id)
      .query(`
        DELETE FROM dbo.HomeAnnouncements
        OUTPUT DELETED.Id
        WHERE Id = @Id
      `);

    if (!result.recordset[0]) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy thông báo để xóa.',
      });
    }

    return res.json({
      success: true,
      message: 'Đã xóa thông báo.',
      id,
    });
  } catch (error) {
    console.error('[Announcements] Lỗi xóa thông báo:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể xóa thông báo.',
    });
  }
}

module.exports = {
  listPublicAnnouncements,
  listAdminAnnouncements,
  getAnnouncementById,
  createAnnouncement,
  updateAnnouncement,
  togglePinAnnouncement,
  deleteAnnouncement,
};

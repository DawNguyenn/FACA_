const {
  getBanners,
  saveAllBanners,
  resetDefaultBanners,
} = require('../services/bannerService');

function setNoCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

// GET /api/banners?all=1
async function listBanners(req, res) {
  try {
    setNoCacheHeaders(res);
    const includeInactive = req.query.all === '1' || req.query.all === 'true' || req.query.includeInactive === '1';
    const { banners, updatedAt } = await getBanners({ includeInactive });

    return res.json({
      success: true,
      data: banners,
      updatedAt,
    });
  } catch (error) {
    console.error('[Banners] Lỗi lấy danh sách banner:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể tải danh sách Hero Banner.',
    });
  }
}

// PUT /api/banners & POST /api/banners (Admin only)
async function updateBanners(req, res) {
  try {
    setNoCacheHeaders(res);
    const payload = Array.isArray(req.body)
      ? req.body
      : req.body?.banners || req.body?.slides;

    const { banners, updatedAt } = await saveAllBanners(payload);

    return res.json({
      success: true,
      message: 'Đã lưu cấu hình Hero Banner lên hệ thống.',
      data: banners,
      updatedAt,
    });
  } catch (error) {
    console.error('[Banners] Lỗi lưu cấu hình banner:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể lưu cấu hình Hero Banner.',
    });
  }
}

// POST /api/banners/reset (Admin only)
async function resetBanners(req, res) {
  try {
    setNoCacheHeaders(res);
    const { banners, updatedAt } = await resetDefaultBanners();

    return res.json({
      success: true,
      message: 'Đã khôi phục toàn bộ slide mặc định của hệ thống.',
      data: banners,
      updatedAt,
    });
  } catch (error) {
    console.error('[Banners] Lỗi khôi phục banner mặc định:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể khôi phục Hero Banner mặc định.',
    });
  }
}

// POST /api/banners/upload (Admin only — multer)
async function uploadBannerImage(req, res) {
  try {
    setNoCacheHeaders(res);
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng chọn file ảnh để tải lên.',
      });
    }

    const version = Date.now();
    const imageUrl = `/uploads/banners/${req.file.filename}?v=${version}`;

    return res.json({
      success: true,
      message: 'Tải ảnh banner thành công.',
      imageUrl,
      filename: req.file.filename,
      version,
    });
  } catch (error) {
    console.error('[Banners] Lỗi upload ảnh banner:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể tải ảnh banner lên máy chủ.',
    });
  }
}

module.exports = {
  listBanners,
  updateBanners,
  resetBanners,
  uploadBannerImage,
};

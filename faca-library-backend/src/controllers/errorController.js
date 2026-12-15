const { parsePagination, buildPaginatedResponse } = require('../utils/pagination');
/**
 * errorController.js — API thư viện báo cáo lỗi PowerPoint (Electrical / Optical / Mechanical / Other).
 * Dữ liệu đọc từ cache dbo.PresentationReports (được đồng bộ bởi services/scannerService).
 *
 *  - GET  /api/reports       → danh sách báo cáo (?category=All|Electrical|Optical|Mechanical&search=...)
 *  - POST /api/reports/sync  → quét lại các thư mục OneDrive local và cập nhật cache
 *
 * Mỗi báo cáo trả về 2 link mở TRỰC TIẾP file .pptx (click là mở đúng file, không ra trang danh sách):
 *   - sharepoint_web_url : PowerPoint Online trong trình duyệt (...?web=1)
 *   - powerpoint_app_url : ứng dụng PowerPoint Desktop qua protocol handler (ms-powerpoint:ofe|u|...)
 */
const { poolPromise, sql } = require('../config/db');
const { scanPresentations, matchesCategory } = require('../services/scannerService');

// Danh mục lọc được trên URL (?category=...). 'All' = không lọc (hiển thị mọi báo cáo,
// gồm cả nhóm Other / không khớp từ khóa nào của 3 nhóm chính).
// 'Other' không có tab trên UI nhưng API vẫn cho phép lọc trực tiếp (vd ?category=Other).
const FILTER_CATEGORIES = ['All', 'Electrical', 'Optical', 'Mechanical', 'Other'];

// Mã danh mục cũ (LOI_DIEN/LOI_QUANG/LOI_CO/KHAC) được ánh xạ sang tên tiếng Anh mới
// để các link/bookmark cũ vẫn hoạt động.
const LEGACY_CATEGORY_ALIASES = {
    ALL: 'All',
    LOI_DIEN: 'Electrical',
    LOI_QUANG: 'Optical',
    LOI_CO: 'Mechanical',
    KHAC: 'Other',
};

// Ánh xạ query param category về danh mục chuẩn (đã viết hoa chữ đầu); null nếu không hợp lệ.
const resolveCategory = (rawCategory) => {
    if (!rawCategory) return 'All';
    const value = String(rawCategory).trim();
    if (!value) return 'All';

    // 'all' (viết thường) → 'All'
    const legacy = LEGACY_CATEGORY_ALIASES[value.toUpperCase()];
    if (legacy) return legacy;

    const matched = FILTER_CATEGORIES.find((code) => code.toLowerCase() === value.toLowerCase());
    return matched || null;
};

// 1. LẤY DANH SÁCH BÁO CÁO POWERPOINT (lọc theo danh mục lỗi + từ khóa tìm kiếm)
const getReports = async (req, res) => {
    try {
        const { category, search } = req.query;
        const pool = await poolPromise;

        let query = `
            SELECT
                r.report_id,
                r.file_name,
                r.relative_path,
                r.folder_id,
                f.project_name,
                r.category_code,
                r.sharepoint_web_url,
                r.powerpoint_app_url,
                r.file_size_mb,
                r.last_modified
            FROM dbo.PresentationReports r
            LEFT JOIN dbo.SyncFolders f ON f.folder_id = r.folder_id
            WHERE 1 = 1
        `;

        const request = pool.request();

        // Lọc theo danh mục (Electrical / Optical / Mechanical): một báo cáo được chọn khi
        // tiêu đề (file_name) hoặc đường dẫn (relative_path) chứa ít nhất một từ khóa của
        // nhóm đó — không phân biệt hoa/thường (so khớp thực hiện trong JS bằng matchesCategory
        // để chuẩn hoá cả "_" / "-" / "(" thành khoảng trắng, đồng bộ với scannerService).
        // 'All' (hoặc bỏ trống) = lấy tất cả, gồm nhóm Other và báo cáo không khớp từ khóa nào.
        const categoryFilter = resolveCategory(category);
        if (categoryFilter === null) {
            return res.status(400).json({
                success: false,
                message: `Danh mục không hợp lệ. Chỉ chấp nhận: ${FILTER_CATEGORIES.join(', ')}`,
            });
        }

        // Tìm kiếm theo tên file / đường dẫn tương đối / tên dự án
        if (search && String(search).trim()) {
            query += ` AND (r.file_name LIKE @search OR r.relative_path LIKE @search OR f.project_name LIKE @search)`;
            request.input('search', sql.NVarChar(500), `%${String(search).trim()}%`);
        }

        query += ` ORDER BY r.last_modified DESC, r.report_id DESC`;

        // Home requests an unfiltered page. Category matching still runs on the full list.
        const paged = categoryFilter === 'All' && !search && req.query.page != null;
        const paging = parsePagination({ page: req.query.page, pageSize: req.query.pageSize });
        if (paged) {
            request.input('Offset', sql.Int, paging.offset);
            request.input('PageSize', sql.Int, paging.pageSize);
            query += ` OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;
                SELECT COUNT(*) AS totalItems,
                    COUNT(CASE WHEN last_modified >= DATEADD(day,-7,GETDATE()) THEN 1 END) AS recent
                FROM dbo.PresentationReports;`;
        }
        const result = await request.query(query);

        // Bổ sung link mở bằng app PowerPoint cho các dòng cache cũ (chưa có cột powerpoint_app_url)
        let data = result.recordset.map((row) => ({
            ...row,
            powerpoint_app_url:
                row.powerpoint_app_url ||
                (row.sharepoint_web_url
                    // Link protocol handler của app Desktop không cần cờ ?web=1 (cờ này chỉ dành cho trình duyệt)
                    ? `ms-powerpoint:ofe|u|${String(row.sharepoint_web_url).replace('?web=1', '')}`
                    : null),
        }));

        // Lọc theo từ khóa danh mục (Electrical / Optical / Mechanical / Other).
        // Với 3 nhóm chính: một báo cáo được chọn nếu khớp từ khóa nhóm đó VÀ KHÔNG khớp
        // từ khóa nhóm Other — báo cáo khớp từ khóa Other (hoặc không khớp từ khóa nào của
        // 3 nhóm chính) chỉ xuất hiện ở tab "Tất cả".
        // Với 'Other': chỉ lấy báo cáo khớp từ khóa nhóm Other.
        // 'All' giữ nguyên toàn bộ danh sách.
        if (categoryFilter !== 'All') {
            data = data.filter((row) => {
                // So khớp trên tên file + đường dẫn + tên dự án (đã chuẩn hoá, không phân biệt hoa/thường)
                const haystack = [row.file_name, row.relative_path, row.project_name]
                    .filter(Boolean)
                    .join(' ');
                const inOther = matchesCategory(haystack, 'Other');
                if (categoryFilter === 'Other') return inOther;
                if (inOther) return false;
                return matchesCategory(haystack, categoryFilter);
            });
        }

        if (paged) {
            const { totalItems, recent } = result.recordsets[1][0];
            return res.json(buildPaginatedResponse(data, { ...paging, totalItems }, { recent }));
        }
        res.status(200).json({
            success: true,
            count: data.length,
            data,
        });
    } catch (error) {
        console.error('Lỗi khi lấy danh sách báo cáo PowerPoint:', error);
        res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi tải danh sách báo cáo.',
            error: error.message,
        });
    }
};

// 2. QUÉT LẠI THƯ MỤC ONEDRIVE LOCAL (trigger thủ công từ giao diện Quản lý Lỗi)
const syncReports = async (req, res) => {
    try {
        const rawFolderId = req.body?.folder_id;
        const parsedFolderId = Number.parseInt(rawFolderId, 10);
        const folderId = Number.isInteger(parsedFolderId) ? parsedFolderId : null;

        const summary = await scanPresentations({ folderId });

        res.status(200).json({
            success: true,
            message: `Đã quét ${summary.totalFiles} báo cáo PowerPoint trong ${summary.scannedFolders} thư mục.`,
            data: summary,
        });
    } catch (error) {
        console.error('Lỗi khi quét thư mục PowerPoint:', error);
        res.status(500).json({
            success: false,
            message: 'Lỗi hệ thống khi quét thư mục báo cáo.',
            error: error.message,
        });
    }
};

module.exports = {
    getReports,
    syncReports,
};

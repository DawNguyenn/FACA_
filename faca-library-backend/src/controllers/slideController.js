/**
 * slideController.js - API tim kiem slide theo tu khoa.
 * GET /api/slides/search?keyword=...
 *
 * Tim 2 tang de luon co ket qua huu ich:
 *  1) Tang SLIDE : khop noi dung tung slide trong dbo.SlideIndexes (chi index duoc file
 *                  da tai ve may - OneDrive cloud-only khong doc duoc noi dung).
 *  2) Tang FILE  : khop TEN FILE / duong dan trong dbo.PresentationReports (moi file .pptx
 *                  deu co, ke ca file chua tai ve may) -> van mo duoc tren PowerPoint Online.
 *
 * Cung 1 file co the nam o NHIEU goc SyncFolders (OneDrive goc con cloud-only + ban sao tai
 * ve thu muc local "mirror") nen ket qua duoc khu trung theo TEN FILE, uu tien ban co noi dung slide.
 */
const { poolPromise, sql } = require('../config/db');
const { parsePagination, buildPaginatedResponse } = require('../utils/pagination');
const { ensureSlideIndexesTable } = require('../services/slideIndexer');
const { renderSlideImage, getCachedSlideInfo } = require('../services/slideRenderer');
const fs = require('fs');
const path = require('path');
const { convertPptxToPdf } = require('../services/pdfConverter');

// Cache trang thai Full-Text Index tren dbo.SlideIndexes (kiem tra 1 lan / tien trinh)
let cachedFtsAvailable = null;

const hasFullTextIndexOnSlides = async (pool) => {
    if (cachedFtsAvailable !== null) return cachedFtsAvailable;
    try {
        const rs = await pool.request().query(`
            SELECT
                FULLTEXTSERVICEPROPERTY('IsFullTextInstalled') AS installed,
                CASE WHEN EXISTS (
                    SELECT 1 FROM sys.fulltext_indexes
                    WHERE object_id = OBJECT_ID(N'dbo.SlideIndexes') AND is_enabled = 1
                ) THEN 1 ELSE 0 END AS indexed
        `);
        const row = rs.recordset && rs.recordset[0];
        cachedFtsAvailable = Boolean(row && Number(row.installed) === 1 && Number(row.indexed) === 1);
    } catch {
        cachedFtsAvailable = false;
    }
    return cachedFtsAvailable;
};

/** Tao chuoi truy van CONTAINS an toan cho SQL Server Full-Text Search. */
const buildFtsContainsExpr = (keyword) => {
    const clean = String(keyword || '').replace(/["'*]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return null;
    const tokens = clean.split(' ').filter(Boolean).map((t) => `"${t}*"`);
    return tokens.join(' AND ');
};

/**
 * Giai ma fileId tu query (dung chung cho /file va /pdf):
 * Express da decode 1 lan nhung dau `+` van la space — chuan hoa + decode lap.
 */
const decodeFileId = (rawId) => {
    let fileId = String(rawId || '').replace(/\+/g, ' ');
    try { fileId = decodeURIComponent(fileId); } catch { /* giu nguyen */ }
    try { fileId = decodeURIComponent(fileId); } catch { /* toi da 2 lan */ }
    return fileId.replace(/\+/g, ' ').trim();
};

/**
 * Kiem tra fileId co that trong dbo.PresentationReports khong.
 * Tra ve { fileName, fullPath } hoac null.
 */
const findLibraryFile = async (fileId) => {
    const pool = await poolPromise;
    const check = await pool.request()
        .input('fileId', sql.NVarChar(1000), String(fileId || '').slice(0, 1000))
        .query('SELECT TOP 1 file_name, full_local_path FROM dbo.PresentationReports WHERE full_local_path = @fileId');
    const row = check.recordset && check.recordset[0];
    if (!row) return null;
    return { fileName: row.file_name, fullPath: String(row.full_local_path || '') };
};

/** Escape ky tu dai dien cua LIKE de chong SQL injection (dung cho ca 2 tang). */
const escapeLike = (keyword) => String(keyword || '').replace(/([[%_\\])/g, '\\$1');

/** Ghe them wdSlideIndex=N de iframe nhay dung slide (danh tu 1). */
const appendSlideIndex = (baseUrl, slideIndex) => {
    const base = String(baseUrl || '');
    if (!base) return '';
    const noDup = base.replace(/([?&])wdSlideIndex=\d+/gi, '$1').replace(/[?&]$/, '');
    const sep = noDup.includes('?') ? '&' : '?';
    return `${noDup}${sep}wdSlideIndex=${Number(slideIndex) || 1}`;
};

/**
 * Doi link SharePoint "?web=1" / "action=embedview" sang dung dinh dang EMBED VIEWER.
 * Day la ham CHONG "Save As": chi duy nhat action=embedview + wdSlideIndex moi
 * mo trinh xem online tren trinh duyet thay vi tai file ve may.
 *   https://<tenant>.sharepoint.com/.../Doc.aspx?sourcedoc={GUID}&action=embedview&wdSlideIndex=N
 * - bo moi tham so ? / & cuoi cung de khong sinh "?&"
 * - giu nguyen GUID/neu path, chi chuan hoa action + wdSlideIndex
 */
const toEmbedUrl = (webUrl, slideIndex) => {
    const raw = String(webUrl || '').trim();
    if (!raw) return '';
    // 1) Cat phan query -> chi lay duong dan goc den file .pptx
    const base = raw.split('?')[0].split('#')[0];
    if (!base) return '';
    // 2) Chuan hoa action ve dang embedview (bo moi action/action=... cu)
    const embed = `${base}?action=embedview`;
    // 3) Luon kem wdSlideIndex (1-based) -> trinh duyet nhay dung slide
    return appendSlideIndex(embed, slideIndex);
};

/**
 * URL xem online qua dich vu cong cong cua Microsoft (Office Online Viewer).
 * Chi hoat dong voi file PUBLIC tren Internet (http/https) - dung khi tao
 * file o che do "Anyone with the link" tren SharePoint/OneDrive.
 *   https://view.officeapps.live.com/op/embed.aspx?src={ENCODED_URL}
 * Tra ve chuoi rong khi khong co URL http(s) hop le.
 *
 * FIX man hinh den: ban cu tinh `sep` tu chuoi `src` DA encode (khong bao gio
 * chua '?') nen luon tra ve '?wdSlideIndex=' -> URL cuoi thanh
 * `...embed.aspx?src=...?wdSlideIndex=` (2 dau '?') -> Office tra man den.
 * Ban moi luon dung '&' vi embed.aspx da co san '?src='.
 */
const toOfficeViewerUrl = (webUrl, slideIndex) => {
    const base = String(webUrl || '').split('?')[0].split('#')[0];
    if (!/^https?:\/\//i.test(base)) return '';
    const src = encodeURIComponent(base);
    return `https://view.officeapps.live.com/op/embed.aspx?src=${src}`;
};

/** Cat doan snippet ngan (~150 ky tu) quanh tu khoa tim thay — KHONG tra ve nguyen SlideText. */
const buildSnippet = (text, keyword, maxLen = 150) => {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    if (!keyword) return t.slice(0, maxLen) + (t.length > maxLen ? '...' : '');
    const idx = t.toLowerCase().indexOf(String(keyword).toLowerCase());
    if (idx < 0) return t.slice(0, maxLen) + (t.length > maxLen ? '...' : '');
    const half = Math.floor((maxLen - keyword.length) / 2);
    const start = Math.max(0, idx - Math.max(30, half));
    const cut = t.slice(start, start + maxLen);
    return (start > 0 ? '...' : '') + cut + (start + maxLen < t.length ? '...' : '');
};

/** Tang 1: tim theo NOI DUNG slide (dbo.SlideIndexes) — tu dong dung FTS CONTAINS neu co, fallback LIKE + OFFSET/FETCH. */
const searchSlideRows = async (pool, keyword, { offset, pageSize, categoryCode }) => {
    const useFts = await hasFullTextIndexOnSlides(pool);
    const ftsExpr = useFts ? buildFtsContainsExpr(keyword) : null;

    const countReq = pool.request();
    const dataReq = pool.request()
        .input('Offset', sql.Int, offset)
        .input('PageSize', sql.Int, pageSize);

    let matchCond;
    if (ftsExpr) {
        countReq.input('FtsQuery', sql.NVarChar(400), ftsExpr);
        dataReq.input('FtsQuery', sql.NVarChar(400), ftsExpr);
        matchCond = 'CONTAINS(si.SlideText, @FtsQuery)';
    } else {
        const likeVal = `%${escapeLike(keyword)}%`;
        countReq.input('Keyword', sql.NVarChar(250), likeVal);
        dataReq.input('Keyword', sql.NVarChar(250), likeVal);
        matchCond = "si.SlideText COLLATE Latin1_General_CI_AI LIKE @Keyword ESCAPE '\\'";
    }

    let catCond = '';
    if (categoryCode && categoryCode.toLowerCase() !== 'all') {
        countReq.input('CategoryCode', sql.NVarChar(50), categoryCode);
        dataReq.input('CategoryCode', sql.NVarChar(50), categoryCode);
        catCond = ' AND pr.category_code = @CategoryCode';
    }

    const [countRes, dataRes] = await Promise.all([
        countReq.query(`
            SELECT COUNT(1) AS TotalCount
            FROM dbo.SlideIndexes si
            LEFT JOIN dbo.PresentationReports pr ON pr.full_local_path = si.FileId
            WHERE si.SlideIndex > 0
              AND ${matchCond}${catCond}
            OPTION (RECOMPILE);
        `),
        dataReq.query(`
            SELECT
                si.IndexId, si.FileId, si.FileName, si.SharePointEmbedUrl, si.SlideIndex, si.SlideText,
                pr.report_id, pr.category_code, pr.sharepoint_web_url, pr.powerpoint_app_url,
                pr.file_size_mb, pr.last_modified, si.FileId AS file_path,
                (SELECT MAX(s2.SlideIndex) FROM dbo.SlideIndexes s2 WHERE s2.FileId = si.FileId) AS total_slides
            FROM dbo.SlideIndexes si
            LEFT JOIN dbo.PresentationReports pr ON pr.full_local_path = si.FileId
            WHERE si.SlideIndex > 0
              AND ${matchCond}${catCond}
            ORDER BY si.FileName, si.SlideIndex
            OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY
            OPTION (RECOMPILE);
        `),
    ]);

    const totalItems = (countRes.recordset[0] && countRes.recordset[0].TotalCount) || 0;
    const rows = (dataRes.recordset || []).map((r) => {
        const cached = getCachedSlideInfo(r.FileId, r.SlideIndex, r.report_id);
        return {
            type: 'slide',
            IndexId: r.IndexId,
            indexId: r.IndexId,
            reportId: r.report_id ?? null,
            fileId: r.FileId,
            fileName: r.FileName,
            slideIndex: r.SlideIndex,
            totalSlides: cached?.totalSlides ?? r.total_slides ?? null,
            snippet: buildSnippet(r.SlideText, keyword, 150),
            SharePointEmbedUrl: toEmbedUrl(r.SharePointEmbedUrl, r.SlideIndex),
            embedUrl: toEmbedUrl(r.SharePointEmbedUrl, r.SlideIndex),
            officeViewerUrl: toOfficeViewerUrl(r.sharepoint_web_url, r.SlideIndex),
            webUrl: r.sharepoint_web_url || null,
            sharepoint_web_url: r.sharepoint_web_url || null,
            appUrl: r.powerpoint_app_url || null,
            powerpoint_app_url: r.powerpoint_app_url || null,
            cachedImageUrl: cached ? cached.staticUrl : null,
            filePath: r.file_path || r.FileId || null,
            categoryCode: r.category_code || null,
            fileSizeMb: r.file_size_mb ?? null,
            lastModified: r.last_modified || null,
            contentIndexed: true,
        };
    });

    return { rows, totalItems, ftsUsed: Boolean(ftsExpr) };
};

/** Tang 2: tim theo TEN FILE / duong dan (gom ca file OneDrive chua tai ve may). */
const searchFileRows = async (pool, keyword, top, categoryCode = '') => {
    const reqDb = pool.request()
        .input('Keyword', sql.NVarChar(250), `%${escapeLike(keyword)}%`)
        .input('Top', sql.Int, top);
    let catCond = '';
    if (categoryCode && categoryCode.toLowerCase() !== 'all') {
        reqDb.input('CategoryCode', sql.NVarChar(50), categoryCode);
        catCond = ' AND pr.category_code = @CategoryCode';
    }
    const result = await reqDb.query(`
        SELECT TOP (@Top)
            pr.report_id, pr.file_name, pr.full_local_path, pr.relative_path,
            pr.full_local_path AS file_path,
            pr.sharepoint_web_url, pr.powerpoint_app_url, pr.category_code,
            pr.file_size_mb, pr.last_modified,
            (SELECT MAX(si.SlideIndex) FROM dbo.SlideIndexes si WHERE si.FileId = pr.full_local_path AND si.SlideIndex > 0) AS total_slides
        FROM dbo.PresentationReports pr
        WHERE (
            pr.file_name COLLATE Latin1_General_CI_AI LIKE @Keyword ESCAPE '\\'
            OR pr.relative_path COLLATE Latin1_General_CI_AI LIKE @Keyword ESCAPE '\\'
            OR REPLACE(pr.file_name, '_', ' ') COLLATE Latin1_General_CI_AI LIKE @Keyword ESCAPE '\\'
            OR REPLACE(pr.relative_path, '_', ' ') COLLATE Latin1_General_CI_AI LIKE @Keyword ESCAPE '\\'
        )${catCond}
        ORDER BY pr.file_name
        OPTION (RECOMPILE);
    `);
    return (result.recordset || []).map((r) => {
        const cached = getCachedSlideInfo(r.full_local_path, 1, r.report_id);
        return {
            type: 'file',
            IndexId: null,
            reportId: r.report_id ?? null,
            fileId: r.full_local_path,
            fileName: r.file_name,
            relativePath: r.relative_path,
            slideIndex: null,
            totalSlides: cached?.totalSlides ?? r.total_slides ?? null,
            snippet: buildSnippet(r.relative_path || '', keyword, 150),
            SharePointEmbedUrl: toEmbedUrl(r.sharepoint_web_url, 1),
            embedUrl: toEmbedUrl(r.sharepoint_web_url, 1),
            officeViewerUrl: toOfficeViewerUrl(r.sharepoint_web_url, 1),
            webUrl: r.sharepoint_web_url || null,
            sharepoint_web_url: r.sharepoint_web_url || null,
            appUrl: r.powerpoint_app_url || null,
            powerpoint_app_url: r.powerpoint_app_url || null,
            cachedImageUrl: cached ? cached.staticUrl : null,
            filePath: r.file_path || r.full_local_path || null,
            categoryCode: r.category_code || null,
            fileSizeMb: r.file_size_mb ?? null,
            lastModified: r.last_modified || null,
            contentIndexed: Boolean(r.total_slides),
        };
    });
};

/** Thong ke do phu cua chi muc (hien banner canh bao tren UI). */
const loadIndexStats = async (pool) => {
    const r = await pool.request().query(`
        SELECT
            -- Dem theo TEN FILE (khong dem theo dong): cung 1 file co the duoc khai bao o
            -- nhieu goc SyncFolders (OneDrive goc + thu muc mirror) -> tranh dem trung.
            (SELECT COUNT(DISTINCT file_name) FROM dbo.PresentationReports) AS totalFiles,
            (SELECT COUNT(DISTINCT FileName) FROM dbo.SlideIndexes WHERE SlideIndex > 0) AS indexedFiles,
            (SELECT COUNT(*) FROM dbo.SlideIndexes WHERE SlideIndex > 0) AS indexedSlides,
            (SELECT MAX(LastScannedAt) FROM dbo.SlideIndexes) AS lastScan;
    `);
    const row = r.recordset[0] || {};
    const totalFiles = row.totalFiles || 0;
    const indexedFiles = row.indexedFiles || 0;
    return {
        totalFiles,
        indexedFiles,
        indexedSlides: row.indexedSlides || 0,
        pendingFiles: Math.max(0, totalFiles - indexedFiles),
        lastScan: row.lastScan || null,
    };
};

const searchSlides = async (req, res) => {
    try {
        const keyword = String(req.query.keyword || '').trim();
        if (!keyword) return res.status(400).json({ success: false, message: 'Thieu keyword.' });
        if (keyword.length > 200) return res.status(400).json({ success: false, message: 'Keyword qua dai.' });

        const pool = await poolPromise;
        await ensureSlideIndexesTable(pool);
        const { page, pageSize, offset } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });
        const categoryCode = String(req.query.categoryCode ?? req.query.category ?? '').trim();
        const includeFiles = String(req.query.includeFiles ?? '1') !== '0';

        const [slideRes, fileMatches, stats] = await Promise.all([
            searchSlideRows(pool, keyword, { offset, pageSize, categoryCode }),
            includeFiles && page === 1 ? searchFileRows(pool, keyword, pageSize, categoryCode) : Promise.resolve([]),
            loadIndexStats(pool),
        ]);

        const slides = slideRes.rows;
        let files = [];
        if (fileMatches.length > 0) {
            const normName = (v) => String(v || '').normalize('NFC').toLowerCase();
            const seenIds = new Set(slides.map((s) => String(s.fileId || '').toLowerCase()));
            const seenNames = new Set(slides.map((s) => normName(s.fileName)));
            files = fileMatches.filter((f) => {
                const id = String(f.fileId || '').toLowerCase();
                const name = normName(f.fileName);
                if (seenIds.has(id) || seenNames.has(name)) return false;
                seenIds.add(id);
                seenNames.add(name);
                return true;
            });
        }

        const combined = [...slides, ...files];
        const totalItems = slideRes.totalItems + files.length;

        return res.json(
            buildPaginatedResponse(
                combined,
                { page, pageSize, totalItems },
                {
                    keyword,
                    ftsUsed: slideRes.ftsUsed,
                    count: combined.length,
                    slideCount: slides.length,
                    fileCount: files.length,
                    stats,
                    note: stats.pendingFiles > 0
                        ? `Con ${stats.pendingFiles}/${stats.totalFiles} file chua tai ve may nen chi tim duoc theo TEN FILE (chua co noi dung slide).`
                        : null,
                },
            ),
        );
    } catch (error) {
        console.error('Loi search slide:', error);
        return res.status(500).json({ success: false, message: 'Loi he thong khi tim slide.', error: error.message });
    }
};

/**
 * GET /api/slides/image?fileId=<duong dan local>&slideIndex=N&reportId=...
 * Tra ve anh nen JPEG (80%, rong 1280px) tu cache/slides/{report_id}/slide-{N}.jpg.
 * Neu chua co cache: mo file 1 lan trong COM xuat tron cum [N-1, N, N+1, N+2].
 */
const getSlideImage = async (req, res) => {
    try {
        const rawFileId = String(req.query.fileId || '').trim();
        const reportIdParam = req.query.reportId ? parseInt(req.query.reportId, 10) : null;
        const slideIndex = Math.max(1, parseInt(req.query.slideIndex, 10) || 1);
        if (!rawFileId && !reportIdParam) {
            return res.status(400).json({ success: false, message: 'Thieu fileId hoac reportId.' });
        }

        const pool = await poolPromise;
        let row = null;
        if (reportIdParam && !Number.isNaN(reportIdParam)) {
            const check = await pool.request()
                .input('reportId', sql.Int, reportIdParam)
                .query('SELECT TOP 1 report_id, full_local_path FROM dbo.PresentationReports WHERE report_id = @reportId');
            row = check.recordset && check.recordset[0];
        }
        if (!row && rawFileId) {
            const fileId = decodeFileId(rawFileId);
            const check = await pool.request()
                .input('fileId', sql.NVarChar(1000), fileId.slice(0, 1000))
                .query('SELECT TOP 1 report_id, full_local_path FROM dbo.PresentationReports WHERE full_local_path = @fileId');
            row = check.recordset && check.recordset[0];
        }
        if (!row) {
            return res.status(404).json({ success: false, message: 'Khong tim thay file trong thu vien.' });
        }

        const out = await renderSlideImage(row.full_local_path, slideIndex, { reportId: row.report_id });
        res.setHeader('Content-Type', out.contentType || 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('X-Slide-Cached', out.cached ? '1' : '0');
        if (out.totalSlides != null) res.setHeader('X-Slide-Total', String(out.totalSlides));
        return res.sendFile(out.file, (err) => {
            if (err && !res.headersSent) console.error('Loi gui anh slide:', err.message);
        });
    } catch (error) {
        console.error('Loi render slide:', error);
        const raw = String(error && error.message ? error.message : '');
        let friendly = 'Khong render duoc anh slide.';
        if (/ngoai khoang 1\.\./i.test(raw)) {
            friendly = 'Slide nay khong ton tai trong file (chi so vuot qua so slide thuc te).';
        } else if (/khong ton tai tren may|OneDrive chua tai ve/i.test(raw)) {
            friendly = 'File .pptx chua duoc tai ve may (OneDrive cloud-only) - hay tai ve file roi quet lai chi muc.';
        } else if (/Chi ho tro file/i.test(raw)) {
            friendly = 'Chi ho tro file .pptx.';
        } else if (/PowerPoint khong xuat duoc|vuot qua thoi gian cho/i.test(raw)) {
            friendly = 'PowerPoint khong xuat duoc anh slide. Hay thu lai hoac mo file bang PowerPoint de kiem tra.';
        }
        return res.status(500).json({ success: false, message: friendly });
    }
};

/**
 * GET /api/slides/file?fileId=<duong dan local>&token=...
 * Stream file .pptx goc ve trinh duyet de xem INLINE (khong tai xuong).
 *
 * FIX loi "man hinh den + tu dong tai file":
 *  - Header bat buoc la `Content-Disposition: inline` (khong phai `attachment`)
 *    + `Content-Type: application/vnd.openxmlformats-officedocument.presentationml.presentation`
 *    thi trinh duyet / Office Online moi hien thi truc tiep thay vi download.
 *  - Chi stream file da co trong dbo.PresentationReports (chong doc file ngoai thu vien).
 *  - Ho tro Range request de Office Online Viewer co the doc tung phan file lon.
 * FIX ERR_INVALID_RESPONSE khi bam "Mo tab moi":
 *  - `req.query.fileId` chua duong dan tieng Viet co dau / khoang trang / dau `+`
 *    da duoc Express decode 1 lan; ham nay chuan hoa dau `+` thanh space va decode
 *    them truoc khi so sanh voi DB (tranh lech + decode URI failure).
 *  - Tra loi JSON co Content-Type ro rang cho moi nhanh loi (400/404/416/500)
 *    thay vi de Express dong ket noi dot ngot.
 *  - Gan `error` handler cho moi read stream (ca full + range) de khong bao gio
 *    nem Unhandled Exception lam sap response giua chung.
 */
const streamSlideFile = async (req, res) => {
    try {
        const rawId = String(req.query.fileId || '').trim();
        if (!rawId) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.status(400).json({ success: false, message: 'Thieu tham so fileId.' });
        }

        // Decode dung chuan (Express da decode 1 lan, dau `+` van la space).
        const fileId = decodeFileId(rawId);

        let found;
        try {
            found = await findLibraryFile(fileId);
        } catch (dbErr) {
            console.error('API /api/slides/file: loi ket noi DB:', dbErr && dbErr.message);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (!res.headersSent) return res.status(500).json({ success: false, message: 'Loi ket noi may chu du lieu.' });
            return undefined;
        }
        if (!found) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.status(404).json({ success: false, message: 'Khong tim thay tep tin yeu cau.' });
        }
        const row = { file_name: found.fileName, full_local_path: found.fullPath };

        const absPath = String(row.full_local_path || '');
        if (!/\.pptx$/i.test(absPath) || !fs.existsSync(absPath)) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.status(404).json({ success: false, message: 'File .pptx chua duoc tai ve may (OneDrive cloud-only).' });
        }

        let stat;
        try {
            stat = fs.statSync(absPath);
        } catch (statErr) {
            console.error('API /api/slides/file: khong doc duoc file:', statErr && statErr.message);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.status(500).json({ success: false, message: 'Loi trong qua trinh doc file.' });
        }
        const total = stat.size;
        // Lam sach ten file cho header: bo dau nhay + ky tu dieu khien (tranh vo header).
        const rawName = String(row.file_name || path.basename(absPath) || 'presentation.pptx').replace(/["\r\n]/g, '').trim() || 'presentation.pptx';
        const encodedName = encodeURIComponent(rawName);

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
        res.setHeader('Content-Disposition', `inline; filename="presentation.pptx"; filename*=UTF-8''${encodedName}`);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        // Cho phep Office Online (cross-origin iframe) doc duoc noi dung khi can.
        res.setHeader('Access-Control-Allow-Origin', '*');

        // Pipe an toan: stream loi giua chung thi ket thuc response sach se,
        // khong bao gio de socket treo gay ERR_INVALID_RESPONSE.
        const pipeSafe = (stream) => {
            stream.on('error', (streamErr) => {
                console.error('API /api/slides/file Stream Error:', streamErr && streamErr.message);
                try {
                    if (!res.headersSent) {
                        res.setHeader('Content-Type', 'application/json; charset=utf-8');
                        res.status(500).json({ success: false, message: 'Loi trong qua trinh doc file.' });
                    } else {
                        res.end();
                    }
                } catch { /* bo qua loi dong response */ }
            });
            return stream.pipe(res);
        };

        const range = String(req.headers.range || '');
        if (range) {
            const m = /bytes=(\d*)-(\d*)/.exec(range);
            let start = m && m[1] ? parseInt(m[1], 10) : 0;
            let end = m && m[2] ? parseInt(m[2], 10) : total - 1;
            if (Number.isNaN(start) || start < 0) start = 0;
            if (Number.isNaN(end) || end >= total) end = total - 1;
            if (start > end) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Content-Range', `bytes */${total}`);
                return res.status(416).json({ success: false, message: 'Yeu cau pham vi du lieu khong hop le.' });
            }
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
            res.setHeader('Content-Length', String(end - start + 1));
            return pipeSafe(fs.createReadStream(absPath, { start, end }));
        }

        res.setHeader('Content-Length', String(total));
        return pipeSafe(fs.createReadStream(absPath));
    } catch (error) {
        console.error('API /api/slides/file Error:', error && error.message);
        try {
            if (!res.headersSent) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                return res.status(500).json({ success: false, message: 'Loi may chu noi bo.' });
            }
            return res.end();
        } catch { return undefined; }
    }
};

/**
 * GET /api/slides/pdf?fileId=<duong dan local>&token=...
 * Convert .pptx -> .pdf (LibreOffice headless `soffice --headless --convert-to pdf`,
 * fallback PowerPoint COM tren Windows) roi serve PDF INLINE de frontend hien thi
 * + tim kiem text trong trinh duyet qua pdfjs-dist.
 *
 * Header: Content-Type: application/pdf + Content-Disposition: inline.
 * Co che bao mat + giai ma fileId + stream an toan giong /file.
 */
const streamSlidePdf = async (req, res) => {
    try {
        const rawId = String(req.query.fileId || '').trim();
        if (!rawId) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.status(400).json({ success: false, message: 'Thieu tham so fileId.' });
        }
        const fileId = decodeFileId(rawId);

        let found;
        try {
            found = await findLibraryFile(fileId);
        } catch (dbErr) {
            console.error('API /api/slides/pdf: loi ket noi DB:', dbErr && dbErr.message);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (!res.headersSent) return res.status(500).json({ success: false, message: 'Loi ket noi may chu du lieu.' });
            return undefined;
        }
        if (!found) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.status(404).json({ success: false, message: 'Khong tim thay tep tin yeu cau.' });
        }

        let pdf;
        try {
            pdf = await convertPptxToPdf(found.fullPath);
        } catch (convErr) {
            console.error('API /api/slides/pdf: loi convert:', convErr && convErr.message);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            const msg = String((convErr && convErr.message) || '');
            const status = /khong ton tai|OneDrive/i.test(msg) ? 404 : 500;
            return res.status(status).json({ success: false, message: msg || 'Khong convert duoc PDF.' });
        }

        const pdfPath = pdf.file;
        let stat;
        try {
            stat = fs.statSync(pdfPath);
        } catch (statErr) {
            console.error('API /api/slides/pdf: khong doc duoc PDF:', statErr && statErr.message);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            return res.status(500).json({ success: false, message: 'Loi trong qua trinh doc file PDF.' });
        }

        const baseName = String(found.fileName || 'presentation.pptx').replace(/\.pptx$/i, '').replace(/["\r\n]/g, '').trim() || 'presentation';
        const encodedName = encodeURIComponent(`${baseName}.pdf`);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="presentation.pdf"; filename*=UTF-8''${encodedName}`);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Pdf-Cached', pdf.cached ? '1' : '0');
        if (pdf.pages != null) res.setHeader('X-Pdf-Pages', String(pdf.pages));

        const stream = fs.createReadStream(pdfPath);
        stream.on('error', (streamErr) => {
            console.error('API /api/slides/pdf Stream Error:', streamErr && streamErr.message);
            try {
                if (!res.headersSent) {
                    res.setHeader('Content-Type', 'application/json; charset=utf-8');
                    res.status(500).json({ success: false, message: 'Loi trong qua trinh doc file PDF.' });
                } else {
                    res.end();
                }
            } catch { /* bo qua */ }
        });

        const range = String(req.headers.range || '');
        if (range) {
            const total = stat.size;
            const m = /bytes=(\d*)-(\d*)/.exec(range);
            let start = m && m[1] ? parseInt(m[1], 10) : 0;
            let end = m && m[2] ? parseInt(m[2], 10) : total - 1;
            if (Number.isNaN(start) || start < 0) start = 0;
            if (Number.isNaN(end) || end >= total) end = total - 1;
            if (start > end) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Content-Range', `bytes */${total}`);
                return res.status(416).json({ success: false, message: 'Yeu cau pham vi du lieu khong hop le.' });
            }
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
            res.setHeader('Content-Length', String(end - start + 1));
            return fs.createReadStream(pdfPath, { start, end }).pipe(res);
        }

        res.setHeader('Content-Length', String(stat.size));
        return stream.pipe(res);
    } catch (error) {
        console.error('API /api/slides/pdf Error:', error && error.message);
        try {
            if (!res.headersSent) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                return res.status(500).json({ success: false, message: 'Loi may chu noi bo.' });
            }
            return res.end();
        } catch { return undefined; }
    }
};

const CANONICAL_CATEGORY_MAP = {
    electrical: 'Electrical',
    loi_dien: 'Electrical',
    optical: 'Optical',
    loi_quang: 'Optical',
    mechanical: 'Mechanical',
    loi_co: 'Mechanical',
};

const normalizeCategoryCode = (code) => {
    const key = String(code || '').trim().toLowerCase();
    return CANONICAL_CATEGORY_MAP[key] || 'Other';
};

/**
 * Làm sạch & chuẩn hóa tên lỗi từ tên file báo cáo .pptx/.ppt trước khi gom nhóm:
 * 1. Bỏ phần mở rộng file (.pptx/.ppt/.pdf) và mọi hậu tố bản sao (Sao chép, Copy, v1/v2, (1)...).
 * 2. Thay _ và - bằng khoảng trắng.
 * 3. Bỏ tiền tố nhóm lỗi ở đầu (EE / OE / ME, Loi Dien / Loi Quang / Loi Co).
 * 4. Bỏ từ thừa ở cuối (Report, Analysis, Summary, FACA, Slide) lặp lại cho đến khi sạch.
 * 5. Chuẩn hóa khoảng trắng và trim.
 */
const normalizeDefectName = (fileName) => {
    let s = String(fileName || '').normalize('NFC').trim();
    if (!s) return '';

    // 1. Xóa từ phần mở rộng .pptx/.ppt/.pdf trở về sau (kể cả "Sao chép (2)" sau .pptx)
    s = s.replace(/\.(pptx?|pdf).*$/i, '');

    // Xóa các hậu tố bản sao tiếng Việt / tiếng Anh đứng trước phần mở rộng
    s = s.replace(/\s*[-–—]?\s*sao\s*ch[eéèẻẽẹêếềểễệ]p.*$/iu, '');
    s = s.replace(/\s*[-–—]?\s*copy\b.*$/i, '');
    s = s.replace(/\s*\(\d+\)\s*/g, ' ');
    s = s.replace(/[\s_-]+(?:v\d+|rev\d+|final|draft)\b.*$/i, '');

    // 2. Thay toàn bộ dấu _ và - bằng khoảng trắng
    s = s.replace(/[_–—-]+/g, ' ').replace(/\s+/g, ' ').trim();

    // Bỏ tiền tố ngoặc vuông dự án hoặc ngày đầu chuỗi nếu có (VD: [PSM27], 20251201)
    s = s.replace(/^\[[^\]]+\]\s*/g, '').replace(/^\d{6,8}\s+/g, '').trim();

    // 3. Xóa tiền tố nhóm lỗi ở đầu chuỗi (EE / OE / ME + Loi Dien / Loi Quang / Loi Co)
    s = s.replace(
        /^(?:EE|OE|ME)(?:\s+L[oôơốồổỗộớờởỡợ]i\s+(?:[DĐdđ]i[eêếềểễệ]n|Quang|C[oơớờởỡợ]))?\s+/iu,
        '',
    );
    s = s.replace(
        /^L[oôơốồổỗộớờởỡợ]i\s+(?:[DĐdđ]i[eêếềểễệ]n|Quang|C[oơớờởỡợ])\s+/iu,
        '',
    );

    // 4. Xóa các từ thừa ở cuối chuỗi (lặp lại cho đến khi sạch)
    let prev;
    do {
        prev = s;
        s = s
            .replace(/\s*(?:Report|Analysis|Summary|FACA|Slide|B[aá]o\s*c[aá]o)\s*$/iu, '')
            .replace(/\s*sao\s*ch[eéèẻẽẹêếềểễệ]p\s*$/iu, '')
            .replace(/\s*copy\s*$/i, '')
            .replace(/\s*(?:v\d+|rev\d+)\s*$/i, '')
            .replace(/\s*\(\d+\)\s*$/g, '')
            .trim();
    } while (s !== prev);

    // 5. Gom khoảng trắng thừa về 1 dấu cách và trim
    s = s.replace(/\s+/g, ' ').trim();
    return s;
};

/**
 * GET /api/slides/defect-summary
 * Truy vấn trực tiếp dbo.PresentationReports + dbo.SlideIndexes để tổng hợp:
 * - Thống kê tổng số file/slide đã lập chỉ mục (stats)
 * - Thống kê theo từng nhóm lỗi chính (Electrical, Optical, Mechanical)
 * - Bản rút gọn danh mục lỗi (defects) đã chuẩn hóa và gom nhóm theo (category, normalizedName)
 */
const getDefectSummary = async (req, res) => {
    try {
        const pool = await poolPromise;
        await ensureSlideIndexesTable(pool);

        const [stats, reportRows] = await Promise.all([
            loadIndexStats(pool),
            pool.request().query(`
                SELECT
                    pr.file_name,
                    MAX(pr.category_code) AS category_code,
                    MAX(pr.relative_path) AS relative_path,
                    COUNT(DISTINCT CASE WHEN si.SlideIndex > 0 THEN si.SlideIndex END) AS slide_count
                FROM dbo.PresentationReports pr
                LEFT JOIN dbo.SlideIndexes si
                    ON si.FileId = pr.full_local_path AND si.SlideIndex > 0
                GROUP BY pr.file_name
                ORDER BY pr.file_name
            `),
        ]);

        const categoryMap = {
            Electrical: { category: 'Electrical', reportCount: 0, slideCount: 0 },
            Optical: { category: 'Optical', reportCount: 0, slideCount: 0 },
            Mechanical: { category: 'Mechanical', reportCount: 0, slideCount: 0 },
        };

        const defectMap = new Map();

        for (const row of reportRows.recordset || []) {
            const category = normalizeCategoryCode(row.category_code);
            const slideCount = Number(row.slide_count || 0);

            if (categoryMap[category]) {
                categoryMap[category].reportCount += 1;
                categoryMap[category].slideCount += slideCount;
            }

            const normalizedName = normalizeDefectName(row.file_name);
            if (!normalizedName) continue;

            const groupKey = `${category}::${normalizedName.toLowerCase()}`;
            const existing = defectMap.get(groupKey);
            if (existing) {
                existing.reportCount += 1;
                existing.slideCount += slideCount;
            } else {
                defectMap.set(groupKey, {
                    defectName: normalizedName,
                    category,
                    keyword: normalizedName,
                    reportCount: 1,
                    slideCount,
                });
            }
        }

        const defects = Array.from(defectMap.values()).sort((a, b) => {
            if (b.slideCount !== a.slideCount) return b.slideCount - a.slideCount;
            if (b.reportCount !== a.reportCount) return b.reportCount - a.reportCount;
            return a.defectName.localeCompare(b.defectName);
        });

        return res.json({
            success: true,
            data: {
                stats,
                categories: [
                    categoryMap.Electrical,
                    categoryMap.Optical,
                    categoryMap.Mechanical,
                ],
                defects,
            },
        });
    } catch (error) {
        console.error('Loi lay ban rut gon danh muc loi slide:', error);
        return res.status(500).json({
            success: false,
            message: 'Loi he thong khi tai danh muc loi.',
            error: error.message,
        });
    }
};

module.exports = { searchSlides, getDefectSummary, getSlideImage, streamSlideFile, streamSlidePdf, appendSlideIndex, buildSnippet, toEmbedUrl, toOfficeViewerUrl, escapeLike };
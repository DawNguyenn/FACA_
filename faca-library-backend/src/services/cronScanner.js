/**
 * cronScanner.js — Cron quet tu dong chi muc slide .pptx (15 phut/lan).
 *
 * Rang buoc an toan cho file PowerPoint >= 2GB:
 *  1. KHONG copy file sang tmp/ va KHONG dung fs.readFileSync() nap ca file vao RAM.
 *  2. Mo stream truc tiep tu duong dan goc OneDrive bang yauzl (slideIndexer.js);
 *     bat loi EBUSY / EACCES / EPERM / UNKNOWN / EIO de bo qua an toan va thu lai o chu ky sau.
 *  3. Incremental Sync: doi chieu last_modified + file_size_mb voi dbo.PresentationReports
 *     va MAX(LastScannedAt) tren dbo.SlideIndexes de bo qua file khong thay doi.
 *  4. Sau khi index: chi kich hoat pre-render nen cho file NHO (< 200MB);
 *     file LON (>= 200MB) render theo cum [N-1..N+2] khi nguoi dung mo xem.
 */
const fs = require('fs');
const cron = require('node-cron');
const { poolPromise, sql } = require('../config/db');
const scanner = require('./scannerService');
const { processAndIndexPPTX, ensureSlideIndexesTable } = require('./slideIndexer');
const { scheduleBackgroundPreRender } = require('./slideRenderer');

const CRON_EXPR = process.env.SLIDE_CRON || '*/15 * * * *';
const HYDRATE_ENABLED = String(process.env.SLIDE_HYDRATE ?? 'true').toLowerCase() !== 'false';
const HYDRATE_WAIT_MS = Math.max(0, parseInt(process.env.SLIDE_HYDRATE_WAIT_MS, 10) || 8000);

let running = false;
let scheduledTask = null;

/** Loi do file dang bi OneDrive khoa dong bo hoac la cloud-only placeholder (chua tai ve). */
const isTransientLockOrCloudError = (err) => {
    const code = String((err && err.code) || '').toUpperCase();
    const msg = String((err && err.message) || '');
    return (
        code === 'EBUSY' ||
        code === 'EACCES' ||
        code === 'EPERM' ||
        code === 'UNKNOWN' ||
        code === 'EIO' ||
        /EBUSY|EACCES|EPERM|cloud|locked/i.test(msg)
    );
};

/**
 * Incremental Sync: chi index lai khi file MOI, chua co trong SlideIndexes,
 * hoac last_modified / file_size_mb thay doi so voi dbo.PresentationReports.
 */
const checkIncrementalStatus = async (pool, fullPath, mtime, fileSizeBytes) => {
    const fid = String(fullPath).slice(0, 255);
    const currentSizeMb = fileSizeBytes != null ? Math.round((fileSizeBytes / (1024 * 1024)) * 100) / 100 : null;

    const rs = await pool.request()
        .input('fid', sql.NVarChar(255), fid)
        .input('fullPath', sql.NVarChar(1000), String(fullPath).slice(0, 1000))
        .query(`
            SELECT
                (SELECT COUNT(1) FROM dbo.SlideIndexes WHERE FileId = @fid AND SlideIndex > 0) AS indexedSlides,
                (SELECT MAX(LastScannedAt) FROM dbo.SlideIndexes WHERE FileId = @fid) AS lastScannedAt,
                (SELECT TOP 1 report_id FROM dbo.PresentationReports WHERE full_local_path = @fullPath) AS reportId,
                (SELECT TOP 1 file_size_mb FROM dbo.PresentationReports WHERE full_local_path = @fullPath) AS dbSizeMb,
                (SELECT TOP 1 last_modified FROM dbo.PresentationReports WHERE full_local_path = @fullPath) AS dbLastModified
        `);

    const row = rs.recordset[0] || {};
    const reportId = row.reportId ?? null;

    if (!row.indexedSlides) {
        return { needsIndex: true, reportId };
    }

    const fileMtimeMs = mtime ? new Date(mtime).getTime() : 0;
    const scannedMs = row.lastScannedAt ? new Date(row.lastScannedAt).getTime() : 0;
    const dbMtimeMs = row.dbLastModified ? new Date(row.dbLastModified).getTime() : 0;

    // Kiem tra thay doi kich thuoc (> 0.01 MB) hoac thoi gian chinh sua (> 2s tolerance cho NTFS/SQL datetime)
    const sizeChanged =
        currentSizeMb !== null &&
        row.dbSizeMb !== null &&
        row.dbSizeMb !== undefined &&
        Math.abs(Number(row.dbSizeMb) - currentSizeMb) > 0.01;

    const mtimeChanged =
        (fileMtimeMs > 0 && scannedMs > 0 && fileMtimeMs > scannedMs + 2000) ||
        (fileMtimeMs > 0 && dbMtimeMs > 0 && Math.abs(fileMtimeMs - dbMtimeMs) > 2000);

    return {
        needsIndex: sizeChanged || mtimeChanged,
        reportId,
    };
};

/** Doc truc tiep file .pptx tu thu muc OneDrive bang yauzl stream (KHONG copy sang tmp/). */
const indexOneFileDirect = async (folder, file, prefix, mappings, reportId) => {
    try {
        const urls = scanner.buildDirectPowerPointUrls(file.fullPath, {
            folderPath: folder.folder_path,
            folderPrefix: prefix,
            mappings,
        });
        const base = String(urls.sharepointWebUrl || '').split('?')[0];
        const embedBase = base ? `${base}?action=embedview` : urls.sharepointWebUrl;

        const res = await processAndIndexPPTX(file.fullPath, {
            fileId: file.fullPath.slice(0, 255),
            fileName: file.fileName,
            sharePointEmbedUrl: embedBase,
        });

        // Pre-render nen CHI voi file < 200MB (file >= 200MB render theo cum [N-1..N+2] khi user mo xem)
        const fileSizeBytes = file.sizeBytes ?? (file.fileSizeMb != null ? Math.round(file.fileSizeMb * 1024 * 1024) : null);
        scheduleBackgroundPreRender(file.fullPath, { reportId, fileSizeBytes });

        return { ok: true, slides: res.slideCount };
    } catch (e) {
        if (isTransientLockOrCloudError(e)) {
            return {
                ok: false,
                skipped: true,
                offline: true,
                error: `File dang bi khoa dong bo hoac chua tai ve may (${e.code || 'LOCKED'}): ${e.message}`,
            };
        }
        return { ok: false, error: e.message };
    }
};

/** 1 luot quet: SyncFolders active -> Incremental Sync -> Stream index .pptx (khong copy tmp). */
const runSlideScanOnce = async () => {
    if (running) return { skipped: true };
    running = true;
    const summary = {
        total: 0,
        indexed: 0,
        skipped: 0,
        failed: 0,
        offline: 0,
        slides: 0,
        errors: [],
        files: [],
        offlineFiles: [],
        missingFolders: [],
    };
    try {
        const pool = await poolPromise;
        await ensureSlideIndexesTable(pool);
        await scanner.ensureSyncFoldersSeed(pool);

        const folders = (await pool.request().query(
            'SELECT folder_id, project_name, folder_path, sharepoint_url_prefix FROM dbo.SyncFolders WHERE is_active = 1 ORDER BY folder_id'
        )).recordset || [];
        const mappings = await scanner.loadPathMappings(pool);

        for (const folder of folders) {
            if (!folder.folder_path || !fs.existsSync(folder.folder_path)) {
                summary.missingFolders.push(folder.folder_path || folder.project_name);
                continue;
            }
            const prefix = scanner.resolveDirectPrefix(folder).prefix;
            const found = scanner.walkSlideFiles(folder.folder_path);
            const pptx = found.files.filter((f) => String(f.fileName).toLowerCase().endsWith('.pptx'));

            for (const file of pptx) {
                summary.total += 1;
                const entry = { file: file.fileName, status: 'pending' };
                summary.files.push(entry);
                try {
                    let statSize = null;
                    try {
                        statSize = fs.statSync(file.fullPath).size;
                    } catch { /* bo qua */ }

                    const inc = await checkIncrementalStatus(pool, file.fullPath, file.lastModified, statSize);
                    if (!inc.needsIndex) {
                        summary.skipped += 1;
                        entry.status = 'skipped';
                        continue;
                    }

                    const r = await indexOneFileDirect(
                        folder,
                        { ...file, sizeBytes: statSize },
                        prefix,
                        mappings,
                        inc.reportId,
                    );
                    if (r.ok) {
                        summary.indexed += 1;
                        summary.slides += (r.slides || 0);
                        entry.status = `indexed:${r.slides || 0}`;
                    } else if (r.skipped) {
                        summary.skipped += 1;
                        entry.status = r.offline ? 'offline' : 'skipped';
                        if (r.offline) {
                            summary.offline += 1;
                            summary.offlineFiles.push(file.fileName);
                        } else {
                            summary.errors.push(`${file.fileName}: ${r.error}`);
                        }
                    } else {
                        summary.failed += 1;
                        entry.status = 'failed';
                        summary.errors.push(`${file.fileName}: ${r.error}`);
                    }
                } catch (e) {
                    summary.failed += 1;
                    entry.status = 'failed';
                    summary.errors.push(`${file.fileName}: ${e.message}`);
                }
            }
        }

        if (summary.offlineFiles.length) {
            console.warn(`  ⚠️  ${summary.offlineFiles.length} file dang bi khoa dong bo hoac chua tai ve may — se thu lai o chu ky cron sau.`);
        }
        if (summary.missingFolders.length) {
            console.warn(`  ⚠️  ${summary.missingFolders.length} thu muc trong SyncFolders khong ton tai tren may.`);
        }
        return summary;
    } finally {
        running = false;
    }
};

/** Lap lich chay dinh ky. Tra ve task de test co the stop(). */
const startSlideCron = () => {
    if (scheduledTask) return scheduledTask;
    if (!cron.validate(CRON_EXPR)) {
        console.warn(`  SLIDE_CRON khong hop le: ${CRON_EXPR}`);
        return null;
    }
    scheduledTask = cron.schedule(CRON_EXPR, () => {
        runSlideScanOnce().catch((e) => console.error('Slide cron loi:', e.message));
    });
    return scheduledTask;
};

module.exports = {
    runSlideScanOnce,
    startSlideCron,
    checkIncrementalStatus,
    isCloudPlaceholderError: isTransientLockOrCloudError,
    CRON_EXPR,
    HYDRATE_ENABLED,
    HYDRATE_WAIT_MS,
};

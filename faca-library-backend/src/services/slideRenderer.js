/**
 * slideRenderer.js — Render slide .pptx -> anh nen JPEG (chat luong 80%, rong 1280px)
 * luu cache theo cau truc: cache/slides/{report_id}/slide-{index}.jpg
 *
 * Rang buoc an toan tai nguyen cho file PowerPoint >= 2GB:
 *  1. Single-Worker Mutex: tai moi thoi diem chi chay toi da 1 tien trinh PowerPoint COM.
 *  2. Timeout Cleanup: neu qua timeout -> kill cay tien trinh (taskkill /T /F) tranh treo RAM.
 *  3. File nho (< 200MB): cho phep pre-render nen toan bo slide sau khi index.
 *  4. File lon (>= 200MB): KHONG auto pre-render luc cron; khi user mo xem slide N,
 *     mo file 1 LAN DUY NHAT trong COM va xuat tron cum [N-1, N, N+1, N+2] vao cache
 *     roi dong file ngay.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const SLIDE_CACHE_DIR = path.join(__dirname, '..', '..', 'cache', 'slides');
const RENDER_WIDTH = 1280;
const RENDER_HEIGHT = 720;
const JPEG_QUALITY = 80;
const LARGE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024; // 200MB
const RENDER_TIMEOUT_MS = 120_000;
const FULL_PRERENDER_TIMEOUT_MS = 300_000;

// Single-Worker Mutex queue (uu tien request nguoi dung truoc background pre-render)
let activeWorker = false;
const highPriorityQueue = [];
const lowPriorityQueue = [];
const queuedPreRenderKeys = new Set();

const drainQueue = () => {
    if (activeWorker) return;
    const next = highPriorityQueue.shift() || lowPriorityQueue.shift();
    if (!next) return;

    activeWorker = true;
    Promise.resolve()
        .then(next.task)
        .then(next.resolve, next.reject)
        .finally(() => {
            activeWorker = false;
            drainQueue();
        });
};

const enqueue = (task, priority = 'high') =>
    new Promise((resolve, reject) => {
        if (priority === 'low') {
            lowPriorityQueue.push({ task, resolve, reject });
        } else {
            highPriorityQueue.push({ task, resolve, reject });
        }
        drainQueue();
    });

/** Kill cay tien trinh Windows neu PowerShell/COM bi treo qua timeout. */
const killProcessTree = (pid) => {
    if (!pid) return;
    try {
        if (process.platform === 'win32') {
            execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
        } else {
            process.kill(pid, 'SIGKILL');
        }
    } catch { /* bo qua */ }
};

/** Chay PowerShell voi timeout + don dep cay tien trinh neu treo. */
const runPowerShellScript = (scriptFile, timeoutMs) =>
    new Promise((resolve, reject) => {
        const child = spawn(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptFile],
            { windowsHide: true },
        );

        let stdout = '';
        let stderr = '';
        let finished = false;

        const timer = setTimeout(() => {
            if (finished) return;
            finished = true;
            killProcessTree(child.pid);
            reject(new Error(`PowerPoint COM vuot qua thoi gian cho (${Math.round(timeoutMs / 1000)}s).`));
        }, timeoutMs);

        child.stdout.on('data', (chunk) => {
            if (stdout.length < 1024 * 1024) stdout += chunk.toString();
        });
        child.stderr.on('data', (chunk) => {
            if (stderr.length < 1024 * 1024) stderr += chunk.toString();
        });
        child.on('error', (err) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            reject(err);
        });
        child.on('close', (code) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            if (code === 0) {
                resolve({ stdout, stderr });
            } else {
                reject(new Error(stderr.trim() || stdout.trim() || `PowerShell exited with code ${code}`));
            }
        });
    });

/** Tinh ten thu muc cache theo reportId (fallback sha1(filePath) neu chua co reportId). */
const getReportCacheKey = (filePath, reportId = null) => {
    if (reportId !== null && reportId !== undefined && String(reportId).trim() !== '') {
        return String(reportId).replace(/[^a-zA-Z0-9_-]/g, '');
    }
    return `f_${crypto.createHash('sha1').update(String(filePath || '')).digest('hex').slice(0, 16)}`;
};

const getReportCacheDir = (filePath, reportId = null) =>
    path.join(SLIDE_CACHE_DIR, getReportCacheKey(filePath, reportId));

const getSlideFilePath = (cacheDir, slideIndex) =>
    path.join(cacheDir, `slide-${slideIndex}.jpg`);

const getSlideStaticUrl = (filePath, slideIndex, reportId = null) =>
    `/cache/slides/${getReportCacheKey(filePath, reportId)}/slide-${slideIndex}.jpg`;

const readMeta = (cacheDir) => {
    const metaPath = path.join(cacheDir, 'meta.json');
    try {
        if (!fs.existsSync(metaPath)) return null;
        return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
        return null;
    }
};

const writeMeta = (cacheDir, meta) => {
    try {
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(path.join(cacheDir, 'meta.json'), JSON.stringify(meta), 'utf8');
    } catch { /* bo qua */ }
};

/** Xoa cache cu neu file goc da thay doi mtime hoac size. */
const ensureFreshCacheDir = (cacheDir, stat) => {
    fs.mkdirSync(cacheDir, { recursive: true });
    const meta = readMeta(cacheDir);
    if (meta && meta.mtimeMs === stat.mtimeMs && meta.size === stat.size) {
        return meta;
    }
    // File thay doi -> xoa cac anh slide cu trong thu muc report nay
    try {
        for (const f of fs.readdirSync(cacheDir)) {
            if (/^slide-\d+\.(jpg|jpeg|webp|png)$/i.test(f) || f === 'meta.json') {
                try { fs.unlinkSync(path.join(cacheDir, f)); } catch { /* bo qua */ }
            }
        }
    } catch { /* bo qua */ }
    const fresh = { mtimeMs: stat.mtimeMs, size: stat.size, totalSlides: null, format: 'jpg' };
    writeMeta(cacheDir, fresh);
    return fresh;
};

/** Kiem tra nhanh xem slide da co san trong cache hay chua (khong khoi dong COM). */
const getCachedSlideInfo = (filePath, slideIndex, reportId = null) => {
    try {
        const idx = Math.max(1, parseInt(slideIndex, 10) || 1);
        const cacheDir = getReportCacheDir(filePath, reportId);
        const imgPath = getSlideFilePath(cacheDir, idx);
        if (!fs.existsSync(imgPath) || fs.statSync(imgPath).size === 0) return null;
        const meta = readMeta(cacheDir);
        return {
            file: imgPath,
            staticUrl: getSlideStaticUrl(filePath, idx, reportId),
            totalSlides: meta?.totalSlides ?? null,
        };
    } catch {
        return null;
    }
};

/**
 * Script PowerPoint COM xuat 1 danh sach chi so slide (hoac toan bo) trong 1 LAN MO FILE duy nhat,
 * sau do nen JPEG chat luong 80% (chieu rong chuan 1280px) bang System.Drawing co san tren Windows.
 */
const buildBatchExportScript = (jobFile) => `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$job = Get-Content -LiteralPath '${jobFile}' -Raw -Encoding UTF8 | ConvertFrom-Json
$ppt = $null
$pres = $null
try {
    $jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
    $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]${JPEG_QUALITY})

    $ppt = New-Object -ComObject PowerPoint.Application
    $pres = $ppt.Presentations.Open($job.FilePath, $true, $false, $false)
    $total = [int]$pres.Slides.Count

    $indices = @()
    if ($job.ExportAll -eq $true) {
        for ($i = 1; $i -le $total; $i++) { $indices += $i }
    } else {
        foreach ($rawIdx in $job.Indices) {
            $n = [int]$rawIdx
            if ($n -ge 1 -and $n -le $total) { $indices += $n }
        }
    }

    $exported = 0
    foreach ($idx in $indices) {
        $finalOut = Join-Path $job.OutDir ("slide-" + $idx + ".jpg")
        if ((Test-Path -LiteralPath $finalOut) -and ((Get-Item -LiteralPath $finalOut).Length -gt 0)) {
            continue
        }
        $tmpRaw = Join-Path $job.OutDir ("slide-" + $idx + ".raw.jpg")
        $pres.Slides.Item($idx).Export($tmpRaw, 'JPG', ${RENDER_WIDTH}, ${RENDER_HEIGHT})
        if ($jpegCodec -ne $null -and (Test-Path -LiteralPath $tmpRaw)) {
            $img = $null
            try {
                $img = [System.Drawing.Image]::FromFile($tmpRaw)
                $img.Save($finalOut, $jpegCodec, $encParams)
            } finally {
                if ($img -ne $null) { $img.Dispose() }
                Remove-Item -LiteralPath $tmpRaw -Force -ErrorAction SilentlyContinue
            }
        } elseif (Test-Path -LiteralPath $tmpRaw) {
            Move-Item -LiteralPath $tmpRaw -Destination $finalOut -Force
        }
        $exported++
    }
    Write-Output "OK:$($total):$($exported)"
} finally {
    if ($pres -ne $null) { try { $pres.Close() } catch {} }
    if ($ppt -ne $null) { try { $ppt.Quit() } catch {} }
    if ($ppt -ne $null) { try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null } catch {} }
}
`;

/** Thuc thi 1 phien COM de xuat 1 nhom chi so slide (hoac toan bo) vao cacheDir. */
const executeComBatchExport = async ({ filePath, cacheDir, indices = [], exportAll = false, timeoutMs = RENDER_TIMEOUT_MS }) => {
    const key = crypto.randomBytes(8).toString('hex');
    const jobFile = path.join(os.tmpdir(), `slide-batch-${process.pid}-${key}.json`);
    const scriptFile = path.join(os.tmpdir(), `slide-batch-${process.pid}-${key}.ps1`);

    fs.writeFileSync(
        jobFile,
        JSON.stringify({ FilePath: filePath, OutDir: cacheDir, Indices: indices, ExportAll: exportAll }),
        'utf8',
    );
    fs.writeFileSync(scriptFile, buildBatchExportScript(jobFile), 'utf8');

    try {
        const { stdout } = await runPowerShellScript(scriptFile, timeoutMs);
        const match = /OK:(\d+):(\d+)/.exec(String(stdout || ''));
        return {
            totalSlides: match ? parseInt(match[1], 10) : null,
            exported: match ? parseInt(match[2], 10) : 0,
        };
    } finally {
        try { fs.unlinkSync(jobFile); } catch { /* bo qua */ }
        try { fs.unlinkSync(scriptFile); } catch { /* bo qua */ }
    }
};

/**
 * Render 1 slide (va tu dong xuat tron cum [N-1, N, N+1, N+2] trong 1 lan mo file COM duy nhat).
 * @param {string} filePath
 * @param {number} slideIndex
 * @param {{ reportId?: number|string }} [opts]
 */
const renderSlideImage = async (filePath, slideIndex, { reportId = null } = {}) => {
    if (!filePath || !fs.existsSync(filePath)) {
        throw new Error('File .pptx khong ton tai tren may (OneDrive chua tai ve) - khong render duoc.');
    }
    if (!/\.pptx$/i.test(filePath)) {
        throw new Error('Chi ho tro file .pptx.');
    }

    const idx = Math.max(1, parseInt(slideIndex, 10) || 1);
    let stat;
    try {
        stat = fs.statSync(filePath);
    } catch {
        throw new Error('Khong doc duoc thong tin file .pptx.');
    }

    const cacheDir = getReportCacheDir(filePath, reportId);
    const meta = ensureFreshCacheDir(cacheDir, stat);
    const targetFile = getSlideFilePath(cacheDir, idx);

    if (fs.existsSync(targetFile) && fs.statSync(targetFile).size > 0) {
        return {
            file: targetFile,
            cached: true,
            totalSlides: meta.totalSlides ?? null,
            contentType: 'image/jpeg',
            staticUrl: getSlideStaticUrl(filePath, idx, reportId),
        };
    }

    return enqueue(async () => {
        // Kiem tra lai trong mutex (request truoc co the da xuat trong cum [N-1..N+2])
        if (fs.existsSync(targetFile) && fs.statSync(targetFile).size > 0) {
            const latestMeta = readMeta(cacheDir);
            return {
                file: targetFile,
                cached: true,
                totalSlides: latestMeta?.totalSlides ?? null,
                contentType: 'image/jpeg',
                staticUrl: getSlideStaticUrl(filePath, idx, reportId),
            };
        }

        // Mo file 1 lan duy nhat trong COM -> xuat tron cum [N-1, N, N+1, N+2]
        const windowIndices = [...new Set([idx - 1, idx, idx + 1, idx + 2].filter((n) => n >= 1))];
        const res = await executeComBatchExport({
            filePath,
            cacheDir,
            indices: windowIndices,
            exportAll: false,
            timeoutMs: RENDER_TIMEOUT_MS,
        });

        if (res.totalSlides) {
            writeMeta(cacheDir, { ...meta, totalSlides: res.totalSlides });
        }

        if (!fs.existsSync(targetFile) || fs.statSync(targetFile).size === 0) {
            if (res.totalSlides && idx > res.totalSlides) {
                throw new Error(`Slide index ${idx} ngoai khoang 1..${res.totalSlides}`);
            }
            throw new Error('PowerPoint khong xuat duoc anh slide.');
        }

        return {
            file: targetFile,
            cached: false,
            totalSlides: res.totalSlides,
            contentType: 'image/jpeg',
            staticUrl: getSlideStaticUrl(filePath, idx, reportId),
        };
    }, 'high');
};

/**
 * Hang doi pre-render nen:
 *  - Chi chay voi file NHO (< 200MB) sau khi index.
 *  - File LON (>= 200MB): BO QUA auto pre-render de tranh nghen CPU/o dia;
 *    chi render theo cum [N-1..N+2] khi nguoi dung thuc su mo xem.
 */
const scheduleBackgroundPreRender = (filePath, { reportId = null, fileSizeBytes = null } = {}) => {
    if (!filePath || !/\.pptx$/i.test(filePath) || !fs.existsSync(filePath)) {
        return { queued: false, reason: 'missing_or_unsupported' };
    }
    let stat;
    try {
        stat = fs.statSync(filePath);
    } catch {
        return { queued: false, reason: 'stat_failed' };
    }
    const size = fileSizeBytes ?? stat.size;
    if (size >= LARGE_FILE_THRESHOLD_BYTES) {
        return { queued: false, reason: 'large_file_on_demand_window' };
    }

    const cacheKey = `${getReportCacheKey(filePath, reportId)}:${stat.mtimeMs}:${stat.size}`;
    if (queuedPreRenderKeys.has(cacheKey)) {
        return { queued: false, reason: 'already_queued' };
    }
    queuedPreRenderKeys.add(cacheKey);

    enqueue(async () => {
        try {
            const cacheDir = getReportCacheDir(filePath, reportId);
            const meta = ensureFreshCacheDir(cacheDir, stat);
            const res = await executeComBatchExport({
                filePath,
                cacheDir,
                exportAll: true,
                timeoutMs: FULL_PRERENDER_TIMEOUT_MS,
            });
            if (res.totalSlides) {
                writeMeta(cacheDir, { ...meta, totalSlides: res.totalSlides });
            }
        } catch (err) {
            console.warn(`[slideRenderer] Pre-render nen bo qua (${path.basename(filePath)}):`, err.message);
        } finally {
            queuedPreRenderKeys.delete(cacheKey);
        }
    }, 'low').catch(() => {});

    return { queued: true, reason: 'enqueued_low_priority' };
};

module.exports = {
    renderSlideImage,
    renderSlidePng: renderSlideImage, // Alias tuong thich nguoc
    scheduleBackgroundPreRender,
    getCachedSlideInfo,
    getSlideStaticUrl,
    SLIDE_CACHE_DIR,
    CACHE_DIR: SLIDE_CACHE_DIR,
    RENDER_WIDTH,
    RENDER_HEIGHT,
    JPEG_QUALITY,
    LARGE_FILE_THRESHOLD_BYTES,
};

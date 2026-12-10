// bulkSaveService.js — Lưu dữ liệu từ Data Grid (React) xuống bảng staging.
// Thay thế hoàn toàn flow bulk insert file Excel cũ.
// POST /:source/bulk-save nhận JSON:
//   { columns: [{ name, label?, dataType? }],
//     rows: [...],           // mode 'replace' (full table)
//     added: [...],          // mode 'sync'|'append' (new rows to INSERT)
//     updated: [...],        // mode 'sync' (existing rows to UPDATE, mỗi row có StagingID)
//     deleted: [id, ...],    // mode 'sync' (StagingID mảng xoá)
//     mode?: 'replace'|'append'|'sync' }
const { sql } = require('../config/db');
const { toSqlDateOrNull } = require('../utils/dataFormatters');
const { resolveCoreViewConfig, mapColumnToView } = require('./eltSyncService');

// ============================================================================
//  Nhật ký bulk chi tiết (row-level diff) — dùng cho audit log.
//  Snapshot được chụp TRƯỚC khi DELETE/UPDATE/TRUNCATE để giữ giá trị cũ.
//  Trần kích thước: tối đa 50 dòng/loại, 200 ký tự/giá trị,
//  tổng cộng không quá 100 change — số lượng CHÍNH XÁC luôn được giữ trong
//  summary (inserted_count / updated_count / deleted_count).
//  KHÔNG giới hạn số trường/cột trên mỗi dòng (từng là 12 + dòng tóm tắt
//  "… (+N trường khác)" khiến Record Detail Modal chỉ thấy 12-13 cột).
//  Snapshot phải giữ TRỌN VEN mọi cột (25+ cột) để modal chi tiết render
//  đầy đủ qua Object.entries(record) + vùng cuộn max-h-[70vh].
// ============================================================================
const AUDIT_MAX_ROWS_PER_TYPE = 50;
const AUDIT_MAX_FIELDS_PER_ROW = 200;
const AUDIT_MAX_VALUE_LEN = 200;
const AUDIT_MAX_CHANGES = 100;
// Số ID tối đa trong 1 mệnh đề DELETE ... IN (...) để tránh vượt giới hạn parameter SQL Server (~2100).
const DELETE_CHUNK_SIZE = 500;

/** Chia mảng thành các chunk nhỏ (dùng cho DELETE nhiều ID). */
const chunkArray = (arr, size) => {
    const chunks = [];
    for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
    return chunks;
};

// Tên cột không phải dữ liệu nghiệp vụ (bỏ khỏi diff để gọn log)
const AUDIT_SKIP_COLS = new Set(['stagingid']);

/** Cắt giá trị về chuỗi hiển thị an toàn cho log (giữ nguyên số lượng thật). */
function auditValue(value) {
    if (value === null || value === undefined) return '';
    let s;
    if (value instanceof Date) s = value.toISOString();
    else if (typeof value === 'object') {
        try { s = JSON.stringify(value); } catch { s = String(value); }
    } else s = String(value);
    return s.length > AUDIT_MAX_VALUE_LEN ? s.slice(0, AUDIT_MAX_VALUE_LEN) + '…' : s;
}

/** Gói gọn object dòng: bỏ null/rỗng, giữ TRỌN VEN mọi trường/cột (không slice, không tóm tắt "…"). */
function auditRowData(row) {
    const data = {};
    for (const [key, value] of Object.entries(row || {})) {
        if (AUDIT_SKIP_COLS.has(String(key).toLowerCase())) continue;
        const v = auditValue(value);
        if (v === '') continue;
        data[key] = v;
    }
    return data;
}

/** Định danh 1 dòng cho log: "Row #StagingID (MaterialID: xxx)" hoặc "Dòng mới #n". */
function auditRowLabel(row, fallbackIndex) {
    const id = row && row.StagingID != null ? `#${row.StagingID}` : `#${fallbackIndex}`;
    const keys = ['MaterialID', 'IssueID', 'ItemCode', 'MaVatTu', 'MaHang', 'Code'];
    for (const k of keys) {
        const hit = row && Object.keys(row).find((c) => String(c).toLowerCase() === k.toLowerCase());
        if (hit && row[hit] !== null && row[hit] !== undefined && String(row[hit]).trim() !== '') {
            return `Row ${id} (${k}: ${auditValue(row[hit])})`;
        }
    }
    return `Row ${id}`;
}

/**
 * So sánh 2 object dòng -> danh sách { field, old_value, new_value }.
 * Chỉ so sánh trên các cột đã validate (đúng cột nghiệp vụ của sheet).
 */
function diffAuditRow(oldRow, newRow, columnNames) {
    const fields = [];
    const cols = Array.isArray(columnNames) && columnNames.length > 0
        ? columnNames
        : [...new Set([...Object.keys(oldRow || {}), ...Object.keys(newRow || {})])];
    for (const col of cols) {
        if (AUDIT_SKIP_COLS.has(String(col).toLowerCase())) continue;
        const o = auditValue(oldRow ? oldRow[col] : undefined);
        const n = auditValue(newRow ? newRow[col] : undefined);
        if (o !== n) {
            fields.push({ field: col, old_value: o, new_value: n });
            if (fields.length >= AUDIT_MAX_FIELDS_PER_ROW) break;
        }
    }
    return fields;
}

/**
 * Dựng payload audit chi tiết cho 1 lần bulk save.
 * @param {object} p { mode, columnNames, insertedRows, deletedRows, updatedDiffs,
 *                     insertedCount?, updatedCount?, deletedCount? }
 * Số lượng CHÍNH XÁC ưu tiên lấy từ count tường minh (kết quả ghi DB thực tế):
 *  - sync: updatedCount đếm cả dòng gửi lên nhưng không đổi field nào;
 *  - replace: deletedCount = số dòng cũ bị TRUNCATE (phải truyền riêng, KHÔNG có
 *    trong deletedRows — snapshot cũ chỉ dùng dựng diff DELETE, không phải số đếm).
 * @returns {{ action_type, summary, changes, truncated }}
 */
function buildBulkAuditDetail({ mode, columnNames, insertedRows = [], deletedRows = [], updatedDiffs = [], insertedCount, updatedCount, deletedCount }) {
    const insertedTotal = Number.isInteger(insertedCount) ? insertedCount : insertedRows.length;
    const updatedTotal = Number.isInteger(updatedCount)
        ? updatedCount
        : (mode === 'replace' ? 0 : updatedDiffs.length);
    const deletedTotal = Number.isInteger(deletedCount) ? deletedCount : deletedRows.length;
    // updatedDiffs chứa TẤT CẢ dòng update (kể cả dòng không đổi field nào)
    const changedDiffs = updatedDiffs.filter((d) => d.fields && d.fields.length > 0);

    // Phân loại action: chỉ 1 loại -> INSERT/UPDATE/DELETE; hỗn hợp/replace -> BULK_SAVE
    const kinds = [
        insertedTotal > 0 ? 'I' : '',
        updatedTotal > 0 ? 'U' : '',
        deletedTotal > 0 ? 'D' : '',
    ].join('');
    const actionType = kinds === 'I' ? 'INSERT'
        : kinds === 'U' ? 'UPDATE'
        : kinds === 'D' ? 'DELETE'
        : 'BULK_SAVE';

    const changes = [];
    let truncated = false;
    const push = (change) => {
        if (changes.length >= AUDIT_MAX_CHANGES) { truncated = true; return; }
        changes.push(change);
    };

    insertedRows.slice(0, AUDIT_MAX_ROWS_PER_TYPE).forEach((row, i) => push({
        type: 'INSERT',
        row_identifier: mode === 'replace' ? `Dòng mới #${i + 1}` : auditRowLabel(row, `mới-${i + 1}`),
        data: auditRowData(row),
    }));
    if (insertedRows.length > AUDIT_MAX_ROWS_PER_TYPE) truncated = true;

    // UPDATE: chỉ ghi dòng có field đổi thật (dòng gửi lên nhưng không đổi -> bỏ qua chi tiết).
    // Giữ TRỌN VEN mọi field đổi (không slice) để modal chi tiết đủ 25+ cột.
    const shownUpdates = mode === 'replace' ? [] : changedDiffs.slice(0, AUDIT_MAX_ROWS_PER_TYPE);
    for (const d of shownUpdates) {
        push({
            type: 'UPDATE',
            row_identifier: d.row_identifier,
            fields: d.fields,
        });
    }
    if (changedDiffs.length > AUDIT_MAX_ROWS_PER_TYPE) truncated = true;

    deletedRows.slice(0, AUDIT_MAX_ROWS_PER_TYPE).forEach((row) => push({
        type: 'DELETE',
        row_identifier: auditRowLabel(row, '?'),
        data: auditRowData(row),
    }));
    if (deletedRows.length > AUDIT_MAX_ROWS_PER_TYPE) truncated = true;

    return {
        action_type: actionType,
        summary: {
            mode,
            inserted_count: insertedTotal,
            updated_count: updatedTotal,
            deleted_count: deletedTotal,
            // key cũ giữ lại để tương thích hàm thống kê + log đã ghi trước đây
            rowsInserted: insertedTotal,
            rowsUpdated: updatedTotal,
            rowsDeleted: deletedTotal,
        },
        changes,
        truncated,
    };
}


// Tên cột SQL Server reserved (dùng để cảnh báo, không block hoàn toàn vì có thể schema khác)
const RESERVED_SQL = new Set([
    'select','insert','update','delete','create','drop','alter','truncate',
    'table','column','index','view','procedure','function','trigger',
    'from','where','into','set','values','null','true','false','and','or',
    'not','in','like','between','exists','order','group','having','join',
    'inner','outer','left','right','full','on','cross','top','distinct',
    'count','sum','avg','min','max','as','asc','desc','cube','rollup',
    'primary','key','foreign','references','constraint','default','check',
    'identity','unique','clustered','nonclustered',
]);

function isValidColName(name) {
    const s = String(name == null ? '' : name).trim();
    if (!s) return { ok: false, reason: 'Tên cột không được để trống.' };
    if (s.length > 100) return { ok: false, reason: 'Tên cột tối đa 100 ký tự (có: ' + s.length + ').' };
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)) {
        return { ok: false, reason: 'Tên cột chỉ được dùng chữ cái, chữ số, gạch dưới, và phải bắt đầu bằng chữ cái hoặc gạch dưới. Cột: "' + s + '".' };
    }
    if (RESERVED_SQL.has(s.toLowerCase())) {
        return { ok: false, reason: 'Tên cột trùng từ khóa SQL Server: "' + s + '". Vui lòng đặt tên khác.' };
    }
    return { ok: true };
}

function normColName(name) {
    return String(name).trim();
}

async function ensureColumnExists(pool, tableName, columnName) {
    const check = await pool.request()
        .input('TableName', sql.NVarChar(128), tableName.replace(/^dbo\./i, ''))
        .input('ColumnName', sql.NVarChar(128), columnName)
        .query(`SELECT COUNT(*) AS Cnt FROM sys.columns WHERE object_id = OBJECT_ID(@TableName) AND name = @ColumnName;`);
    return check.recordset[0].Cnt > 0;
}

// Lỗi do dữ liệu client gửi lên -> controller trả 400 thay vì 500
function badRequest(message) {
    const err = new Error(message);
    err.status = 400;
    return err;
}

// Đọc metadata cột thật trong bảng SQL (tên + kiểu) để build bulk insert đúng kiểu.
async function getTableColumnMeta(pool, tableName) {
    const res = await pool.request()
        .input('TableName', sql.NVarChar(128), tableName.replace(/^dbo\./i, ''))
        .query(`
            SELECT c.name AS ColumnName, t.name AS TypeName, c.max_length AS MaxLength,
                   c.precision AS Precision, c.scale AS Scale, c.is_nullable AS IsNullable,
                   c.is_identity AS IsIdentity
            FROM sys.columns c
            JOIN sys.types t ON t.user_type_id = c.user_type_id
            WHERE c.object_id = OBJECT_ID(@TableName);
        `);
    const map = new Map();
    for (const r of res.recordset) {
        map.set(String(r.ColumnName).toLowerCase(), r);
    }
    return map;
}

// Số ký tự tối đa thực tế của cột (nvarchar -> max_length/2, varchar -> max_length; -1 = MAX)
function charLimit(meta) {
    if (!meta) return 500;
    const t = String(meta.TypeName).toLowerCase();
    if (!['nvarchar', 'nchar', 'varchar', 'char'].includes(t)) return 500;
    if (meta.MaxLength === -1) return 4000;
    return t.startsWith('n') ? Math.floor(meta.MaxLength / 2) : meta.MaxLength;
}

function isNumericType(typeName) {
    return ['int', 'bigint', 'smallint', 'tinyint', 'float', 'real', 'decimal', 'numeric', 'money', 'smallmoney'].includes(typeName);
}

function isDateType(typeName) {
    return ['date', 'datetime', 'datetime2', 'smalldatetime', 'datetimeoffset', 'time'].includes(typeName);
}

/**
 * Chuyển giá trị string từ grid sang đúng kiểu cột SQL.
 * Trả về null nếu giá trị rỗng/không parse được (để tránh bulk insert fail cả lô).
 */
function coerceValue(rawValue, meta) {
    if (rawValue === null || rawValue === undefined) return null;
    const s = String(rawValue).trim();
    if (s === '') return null;
    if (!meta) return s.slice(0, 500);

    const typeName = String(meta.TypeName).toLowerCase();
    if (isNumericType(typeName)) {
        // Giữ nguyên dạng string: driver mssql tự convert; chỉ chặn giá trị không phải số
        const cleaned = s.replace(/,/g, '');
        if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(cleaned)) return null;
        return cleaned;
    }
    if (isDateType(typeName)) {
        const ymd = toSqlDateOrNull(s);
        if (!ymd) return null;
        return new Date(`${ymd}T00:00:00.000Z`);
    }
    if (typeName === 'bit') {
        const low = s.toLowerCase();
        if (['1', 'true', 'yes', 'x', 'có', 'co'].includes(low)) return 1;
        if (['0', 'false', 'no', 'không', 'khong'].includes(low)) return 0;
        return null;
    }
    return s.slice(0, charLimit(meta));
}

/**
 * Kiểu tham số dùng khi bulk insert, khớp với kiểu cột thật trong bảng.
 * (Giá trị đã được coerceValue() chuẩn hoá trước đó.)
 */
function bulkColumnType(meta) {
    if (!meta) return sql.NVarChar(500);
    const typeName = String(meta.TypeName).toLowerCase();
    if (isDateType(typeName)) return sql.DateTime;
    if (typeName === 'bit') return sql.Bit;
    if (typeName === 'uniqueidentifier') return sql.UniqueIdentifier;
    const limit = meta.MaxLength === -1 ? sql.MAX : charLimit(meta);
    return sql.NVarChar(limit);
}

// Kiểu dữ liệu được phép cho cột mới do người dùng tự thêm (chống SQL injection qua DDL)
const ALLOWED_DATA_TYPES = /^(NVARCHAR\((MAX|[1-9]\d{0,3})\)|INT|BIGINT|SMALLINT|FLOAT|REAL|DECIMAL\(\d{1,2},\d{1,2}\)|NUMERIC\(\d{1,2},\d{1,2}\)|DATE|DATETIME|DATETIME2|BIT)$/i;

function normalizeDataType(dataType) {
    const raw = String(dataType == null ? '' : dataType).replace(/\s+/g, ' ').trim().toUpperCase();
    if (!raw) return 'NVARCHAR(255)';
    const compact = raw.replace(/\s*\(\s*/g, '(').replace(/\s*,\s*/g, ',').replace(/\s*\)/g, ')');
    if (!ALLOWED_DATA_TYPES.test(compact)) return 'NVARCHAR(255)';
    return compact;
}

async function addColumnIfMissing(pool, source, columnName, label, dataType, tableName) {
    const exists = await ensureColumnExists(pool, tableName, columnName);
    if (exists) return false;

    const sqlType = normalizeDataType(dataType);
    await pool.request().query(`ALTER TABLE ${tableName} ADD [${columnName}] ${sqlType} NULL;`);

    try {
        await pool.request()
            .input('SourceKey', sql.NVarChar(30), source.key)
            .input('ColumnName', sql.NVarChar(100), columnName)
            .input('Label', sql.NVarChar(200), label || columnName)
            .input('DataType', sql.NVarChar(100), sqlType)
            .query(`IF NOT EXISTS (SELECT 1 FROM dbo.Staging_CustomColumns WHERE SourceKey = @SourceKey AND ColumnName = @ColumnName)
                    INSERT INTO dbo.Staging_CustomColumns (SourceKey, ColumnName, Label, DataType) VALUES (@SourceKey, @ColumnName, @Label, @DataType);`);
    } catch (err) {
        console.warn('[bulkSaveService] Không ghi metadata cột mới (có thể bảng Staging_CustomColumns chưa tồn tại):', err.message);
    }
    return true;
}

async function bulkSaveData(pool, source, payload) {
    const { columns: payloadColumns, rows: payloadRows = [], added = [], updated = [], deleted = [], mode = 'replace' } = payload;

    if (!Array.isArray(payloadColumns) || payloadColumns.length === 0) {
        throw badRequest('Không có danh sách cột (columns) trong payload.');
    }

    // Chế độ lưu hợp lệ
    const VALID_MODES = ['replace', 'append', 'sync'];
    if (!VALID_MODES.includes(mode)) {
        throw badRequest(`Mode "${mode}" không hợp lệ. Chấp nhận: ${VALID_MODES.join(', ')}.`);
    }

    // Xac dinh mang rows de INSERT theo mode:
    //   sync:      dùng mảng `added` (các dòng mới)
    //   append:    dùng `added` nếu có, ngược lại fallback về `rows` (backward compat)
    //   replace:   dùng mảng `rows` (toàn bộ bảng, TRUNCATE)
    const rowsToInsert = mode === 'sync'
        ? (Array.isArray(added) ? added : [])
        : (mode === 'append'
            ? (Array.isArray(added) && added.length > 0 ? added : (Array.isArray(payloadRows) ? payloadRows : []))
            : (Array.isArray(payloadRows) ? payloadRows : []));

    // Xác định số dòng INSERT theo THỰC TẾ dùng để bulk (để audit đếm đúng,
    // tránh trường hợp mode=sync validate `added` rỗng nhưng rowsToInsert fallback khác).
    const auditInsertCount = rowsToInsert.length;

    // Validate `added` và `updated` là mảng (cho mode sync)
    if (mode === 'sync') {
        if (!Array.isArray(added)) throw badRequest('Dữ liệu added không phải là mảng.');
        if (!Array.isArray(updated)) throw badRequest('Dữ liệu updated không phải là mảng.');
        if (!Array.isArray(deleted)) throw badRequest('Dữ liệu deleted không phải là mảng.');
    }

    // Validate cấu trúc columns
    const validatedColumns = [];
    const errors = [];
    const seenNames = new Set();
    for (let i = 0; i < payloadColumns.length; i++) {
        const raw = payloadColumns[i];
        const name = normColName(raw && raw.name ? raw.name : (raw && raw.columnName ? raw.columnName : null));
        const label = raw && raw.label ? String(raw.label) : name;
        const dataType = raw && (raw.dataType || raw.type) ? String(raw.dataType || raw.type) : '';

        const valid = isValidColName(name);
        if (!valid.ok) {
            errors.push(`Cột #${i + 1}: ${valid.reason}`);
            continue;
        }
        if (seenNames.has(name.toUpperCase())) {
            errors.push(`Cột #${i + 1}: tên cột trùng lặp "${name}".`);
            continue;
        }
        seenNames.add(name.toUpperCase());
        validatedColumns.push({ name, label, dataType });
    }

    if (errors.length > 0) {
        throw badRequest('Lỗi validating cột: ' + errors.join('; '));
    }

    // Kiểm tra số dòng — khớp GRID_MAX_ROWS của Data Grid nhập liệu (20000 dòng)
    const MAX_ROWS = 20000;
    if (rowsToInsert.length > MAX_ROWS) {
        throw badRequest(`Quá nhiều dòng (>${MAX_ROWS} dòng). Vui lòng chia nhỏ hoặc xóa bớt dữ liệu trước khi lưu.`);
    }

    // Làm sạch mỗi dòng: chỉ chấp nhận object, giới hạn độ dài giá trị
    const rows = [];
    for (let i = 0; i < rowsToInsert.length; i++) {
        const r = rowsToInsert[i];
        if (!r || typeof r !== 'object' || Array.isArray(r)) {
            throw badRequest(`Dòng #${i + 1} không phải là object hợp lệ (bỏ qua hoặc sửa trước khi lưu).`);
        }
        const clean = {};
        for (const col of validatedColumns) {
            let v = r[col.name];
            if (v === null || v === undefined || v === '') {
                clean[col.name] = null;
            } else {
                // Giữ nguyên chuỗi thô, việc cắt theo độ dài cột thật do coerceValue() xử lý
                clean[col.name] = String(v);
            }
        }
        rows.push(clean);
    }

    // Đảm bảo cột tồn tại trong bảng SQL
    const tableName = source.table;
    const newColumnsAdded = [];
    for (const col of validatedColumns) {
        const colAdded = await addColumnIfMissing(pool, source, col.name, col.label, col.dataType, tableName);
        if (colAdded) newColumnsAdded.push(col.name);
    }

    // Lấy metadata cột thật (kiểu dữ liệu) để convert + bulk insert đúng kiểu
    const columnMeta = await getTableColumnMeta(pool, tableName);
    const bulkCols = validatedColumns.map((col) => {
        const meta = columnMeta.get(col.name.toLowerCase()) || null;
        return { name: col.name, meta, sqlType: bulkColumnType(meta) };
    });

    // dbTableName dùng cho cả DELETE, UPDATE và INSERT
    const dbTableName = tableName.replace(/^dbo\./i, '');
    const BATCH = 1000;
    let inserted = 0;
    let updatedCount = 0;
    let deletedCount = 0;

    // ===== Snapshot phục vụ audit log chi tiết (chụp TRƯỚC khi ghi đè DB) =====
    const auditColumnNames = validatedColumns.map((c) => c.name);
    let auditDeletedRows = [];   // nguyên trạng các dòng sắp bị xoá
    let auditUpdatedDiffs = [];  // [{ row_identifier, fields: [{field, old_value, new_value}] }]
    let auditReplacedRows = [];  // nguyên trạng toàn bộ bảng trước TRUNCATE (mode replace)

    // Mode replace: chụp toàn bộ bảng cũ TRƯỚC KHI TRUNCATE (giới hạn để gọn log)
    // + đếm tổng số dòng cũ (để summary.deleted_count chính xác dù snapshot bị cắt trần).
    // Dùng COUNT(*) OVER() để lấy tổng + snapshot trong 1 vòng quét (giảm 1 round-trip DB).
    let auditReplacedTotal = 0;
    if (mode === 'replace') {
        try {
            const colsSql = auditColumnNames.map((c) => `[${c}]`).join(', ');
            const oldAll = await pool.request().query(
                `SELECT TOP ${AUDIT_MAX_ROWS_PER_TYPE} StagingID${colsSql ? `, ${colsSql}` : ''}, COUNT(*) OVER() AS TotalCnt FROM ${tableName} ORDER BY StagingID;`
            );
            const rows = oldAll.recordset || [];
            auditReplacedRows = rows;
            if (rows.length > 0) auditReplacedTotal = Number(rows[0].TotalCnt || 0);
        } catch (snapErr) {
            console.warn('[bulkSaveService] Không snapshot được bảng cũ (mode replace):', snapErr.message);
        }
    }

    // Mode sync: DELETE -> UPDATE -> INSERT (theo thứ tự tránh conflict khóa)
    // Mode replace: TRUNCATE rồi INSERT lại toàn bộ
    if (mode === 'sync') {
        // 1. DELETE — xoá các dòng đã xóa trên grid (theo StagingID / Core ID)
        //    Snapshot nguyên trạng TRƯỚC KHI xoá (từ Staging, fallback Core View nếu Staging không có)
        //    để luôn có đầy đủ dữ liệu trong audit log cho chức năng Khôi phục.
        if (deleted.length > 0) {
            const safeIds = [...new Set(
                deleted
                    .map((id) => parseInt(id, 10))
                    .filter((id) => Number.isInteger(id) && id > 0)
            )];
            if (safeIds.length > 0) {
                const snapById = new Map();
                const colsSql = auditColumnNames.map((c) => `[${c}]`).join(', ');
                const idChunks = chunkArray(safeIds, DELETE_CHUNK_SIZE);

                // 1a. Chụp snapshot từ bảng Staging
                for (const chunk of idChunks) {
                    try {
                        const snapRes = await pool.request().query(
                            `SELECT StagingID${colsSql ? `, ${colsSql}` : ''} FROM ${tableName} WHERE StagingID IN (${chunk.join(',')});`
                        );
                        for (const r of snapRes.recordset || []) {
                            snapById.set(Number(r.StagingID), r);
                        }
                    } catch (snapErr) {
                        console.warn('[bulkSaveService] Không snapshot được từ Staging:', snapErr.message);
                    }
                }

                // 1b. Fallback chụp snapshot từ Core View cho các ID không tìm thấy trong Staging
                const missingIds = safeIds.filter((id) => !snapById.has(id));
                if (missingIds.length > 0 && source && source.key) {
                    try {
                        const viewCfg = resolveCoreViewConfig(source.key);
                        const selectCols = [
                            `COALESCE(SourceStagingID, CAST([${viewCfg.idCol}] AS BIGINT)) AS [StagingID]`,
                        ];
                        for (const dispCol of auditColumnNames) {
                            const vc = mapColumnToView(dispCol, viewCfg.colMap);
                            if (vc) {
                                selectCols.push(vc === dispCol ? `[${vc}]` : `[${vc}] AS [${dispCol}]`);
                            }
                        }
                        for (const chunk of chunkArray(missingIds, DELETE_CHUNK_SIZE)) {
                            const viewSnap = await pool.request()
                                .input('SourceKey', sql.NVarChar(50), viewCfg.sourceKeyParam)
                                .query(`
                                    SELECT ${selectCols.join(', ')}
                                    FROM ${viewCfg.viewName}
                                    WHERE ${viewCfg.baseWhere}
                                      AND COALESCE(SourceStagingID, CAST([${viewCfg.idCol}] AS BIGINT)) IN (${chunk.join(',')});
                                `);
                            for (const r of viewSnap.recordset || []) {
                                const sid = Number(r.StagingID);
                                if (!snapById.has(sid)) snapById.set(sid, r);
                            }
                        }
                    } catch (viewSnapErr) {
                        console.warn('[bulkSaveService] Không snapshot được từ Core View:', viewSnapErr.message);
                    }
                }

                auditDeletedRows = [...snapById.values()];

                // 1c. Xoá trên bảng Staging
                let stagingDeleted = 0;
                for (const chunk of idChunks) {
                    const delRes = await pool.request().query(`DELETE FROM ${tableName} WHERE StagingID IN (${chunk.join(',')});`);
                    stagingDeleted += Number(delRes.rowsAffected?.[0] || 0);
                }

                // 1d. Đồng bộ xoá trên bảng Core (dbo.issues / dbo.InventoryLots) để Web View cập nhật ngay
                let coreDeleted = 0;
                if (source && source.key) {
                    const keyLower = String(source.key).toLowerCase();
                    const isLabOrLeftover = keyLower.startsWith('lab_') || keyLower.startsWith('leftover_');
                    for (const chunk of idChunks) {
                        try {
                            if (isLabOrLeftover) {
                                const cDel = await pool.request()
                                    .input('SourceKey', sql.NVarChar(50), keyLower)
                                    .query(`
                                        DELETE FROM dbo.issues
                                        WHERE SourceKey = @SourceKey
                                          AND COALESCE(SourceStagingID, issue_id) IN (${chunk.join(',')});
                                    `);
                                coreDeleted += Number(cDel.rowsAffected?.[0] || 0);
                            } else {
                                // Xóa giao dịch con tham chiếu FK_InventoryTransactions_Lots trước (nếu có)
                                await pool.request()
                                    .input('SourceKey', sql.NVarChar(50), keyLower)
                                    .query(`
                                        DELETE t
                                        FROM dbo.InventoryTransactions t
                                        INNER JOIN dbo.InventoryLots l ON l.LotRecordId = t.LotRecordId
                                        WHERE l.SourceKey = @SourceKey
                                          AND COALESCE(l.SourceStagingID, l.LotRecordId) IN (${chunk.join(',')});
                                    `);
                                const cDel = await pool.request()
                                    .input('SourceKey', sql.NVarChar(50), keyLower)
                                    .query(`
                                        DELETE FROM dbo.InventoryLots
                                        WHERE SourceKey = @SourceKey
                                          AND COALESCE(SourceStagingID, LotRecordId) IN (${chunk.join(',')});
                                    `);
                                coreDeleted += Number(cDel.rowsAffected?.[0] || 0);
                            }
                        } catch (coreDelErr) {
                            console.warn('[bulkSaveService] Không xóa được dòng tương ứng trên Core:', coreDelErr.message);
                        }
                    }
                }

                deletedCount = Math.max(stagingDeleted, coreDeleted, auditDeletedRows.length);
            }
        }
        // 2. UPDATE — cập nhật các dòng đã thay đổi (theo StagingID)
        //    Lấy toàn bộ giá trị CŨ trong 1 query (dùng IN) để tránh N+1 query,
        //    sau đó tra cứu từ Map khi vòng lặp UPDATE từng dòng.
        if (updated.length > 0) {
            const validUpdated = updated.filter((r) => r && r.StagingID != null);
            if (validUpdated.length > 0) {
                const oldRowsMap = new Map();
                const updateIds = validUpdated.map((r) => parseInt(r.StagingID, 10)).filter(id => !isNaN(id));
                if (updateIds.length > 0) {
                    try {
                        const colsSql = auditColumnNames.map((c) => `[${c}]`).join(', ');
                        const idChunks = chunkArray(updateIds, 500);
                        for (const chunk of idChunks) {
                            const snapRes = await pool.request().query(
                                `SELECT StagingID${colsSql ? `, ${colsSql}` : ''} FROM ${tableName} WHERE StagingID IN (${chunk.join(',')});`
                            );
                            for (const r of snapRes.recordset || []) {
                                oldRowsMap.set(r.StagingID, r);
                            }
                        }
                    } catch (snapErr) {
                        console.warn('[bulkSaveService] Không snapshot được dòng cũ (mode sync UPDATE):', snapErr.message);
                    }
                }
                for (const row of validUpdated) {
                    const stagingId = row.StagingID;
                    const sid = parseInt(stagingId, 10);
                    const oldRow = oldRowsMap.get(sid) || null;
                    const req = pool.request()
                        .input('StagingID', sql.Int, sid);
                    const setClauses = [];
                    for (const col of bulkCols) {
                        const v = row[col.name];
                        const cleanVal = (v === null || v === undefined || v === '') ? null : String(v);
                        const coerced = coerceValue(cleanVal, col.meta);
                        setClauses.push(`[${col.name}] = @val_${col.name}`);
                        req.input(`val_${col.name}`, col.sqlType, coerced);
                    }
                    if (setClauses.length > 0) {
                        await req.query(`UPDATE ${tableName} SET ${setClauses.join(', ')} WHERE StagingID = @StagingID;`);
                        updatedCount++;
                        // Ghi diff chi tiết (so giá trị cũ trong DB với giá trị mới client gửi)
                        const newRow = { StagingID: sid };
                        for (const col of bulkCols) {
                            const v = row[col.name];
                            newRow[col.name] = (v === null || v === undefined || v === '') ? null : String(v);
                        }
                        const fields = diffAuditRow(oldRow || {}, newRow, auditColumnNames);
                        auditUpdatedDiffs.push({
                            row_identifier: auditRowLabel(oldRow || newRow, sid),
                            fields,
                        });
                    }
                }
            }
        }
    }
    if (mode === 'replace') {
        try {
            await pool.request().query(`TRUNCATE TABLE ${tableName};`);
        } catch (truncErr) {
            // TRUNCATE bị chặn (khóa ngoại / phân vùng) -> fallback DELETE
            await pool.request().query(`DELETE FROM ${tableName};`);
        }
    }
    for (let i = 0; i < rows.length; i += BATCH) {
        const slice = rows.slice(i, i + BATCH);
        const table = new sql.Table(dbTableName);
        table.create = false;
        for (const col of bulkCols) {
            table.columns.add(col.name, col.sqlType, { nullable: true });
        }
        for (const row of slice) {
            table.rows.add(...bulkCols.map((c) => coerceValue(row[c.name], c.meta)));
        }
        await pool.request().bulk(table);
        inserted += slice.length;
    }

    // ===== Dựng payload audit chi tiết (row-level diff) cho controller ghi log =====
    //  Dùng mảng `rows` ĐÃ CLEAN (đúng cột nghiệp vụ, đúng dữ liệu đã ghi vào DB).
    //  insertedRows: giữ nguyên thứ tự bulk — label "Dòng mới #n" hoặc
    //  "Row #StagingID (MaterialID: ...)" nếu client đã gửi kèm StagingID.
    //  Counts: lấy số ghi DB THỰC TẾ — riêng mode replace thì deleted = số dòng
    //  cũ bị TRUNCATE/DELETE ALL (snapshot auditReplacedRows chỉ là mẫu dựng diff,
    //  KHÔNG phải số đếm).
    const auditDetail = buildBulkAuditDetail({
        mode,
        columnNames: auditColumnNames,
        insertedRows: rows,
        insertedCount: inserted,
        deletedRows: auditDeletedRows,
        deletedCount: mode === 'replace' ? auditReplacedTotal : deletedCount,
        updatedDiffs: auditUpdatedDiffs,
        updatedCount: mode === 'sync' ? updatedCount : 0,
    });

    return {
        mode,
        totalRowsSubmitted: rowsToInsert.length,
        rowsInserted: inserted,
        rowsUpdated: updatedCount,
        rowsDeleted: deletedCount,
        columnsReceived: validatedColumns.length,
        newColumnsAdded,
        tableName,
        auditDetail,
    };
}

module.exports = { bulkSaveData, buildBulkAuditDetail, isValidColName, badRequest, normalizeDataType, coerceValue, getTableColumnMeta, bulkColumnType };

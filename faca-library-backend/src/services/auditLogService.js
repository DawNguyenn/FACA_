/**
 * auditLogService.js — Nhật ký thao tác dữ liệu (Audit Log).
 * Nguyên tắc: ghi log không làm hỏng thao tác nghiệp vụ (writeAuditLogSafe).
 */
const { sql } = require('../config/db');

const TABLE = 'dbo.data_audit_logs';
const VALID_ACTIONS = new Set([
    'INSERT',
    'UPDATE',
    'DELETE',
    'BULK_UPDATE',
    'BULK_SAVE',
    'RESTORE',
    'IMPORT',
    'CREATE',
]);

const MAX_JSON_LEN = 20000;
const MAX_BULK_JSON_LEN = 500000;

const toPosInt = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
};

function accumulateRowOps(counters, actionType, changesJson) {
    let data = changesJson;
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data);
        } catch {
            data = null;
        }
    }

    if (data && typeof data === 'object' && !Array.isArray(data)) {
        const s = data.summary && typeof data.summary === 'object' ? data.summary : data;
        const hasCounts = [
            'inserted_count',
            'updated_count',
            'deleted_count',
            'rowsInserted',
            'rowsUpdated',
            'rowsDeleted',
        ].some((k) => s[k] !== undefined && s[k] !== null);

        if (hasCounts) {
            counters.inserted += toPosInt(s.inserted_count ?? s.rowsInserted);
            counters.updated += toPosInt(s.updated_count ?? s.rowsUpdated);
            counters.deleted += toPosInt(s.deleted_count ?? s.rowsDeleted);
            return;
        }
    }

    const action = String(actionType || '').toUpperCase();
    if (action === 'INSERT') counters.inserted += 1;
    else if (action === 'UPDATE') counters.updated += 1;
    else if (action === 'DELETE') counters.deleted += 1;
}

async function ensureAuditLogsSchema(pool) {
    await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'data_audit_logs')
        BEGIN
            CREATE TABLE dbo.data_audit_logs (
                audit_id        BIGINT IDENTITY(1,1) PRIMARY KEY,
                table_name      VARCHAR(100)  NOT NULL,
                record_id       VARCHAR(100)  NOT NULL,
                action_type     VARCHAR(20)   NOT NULL,
                changed_by      INT           NULL,
                changed_by_name NVARCHAR(100) NULL,
                changed_at      DATETIME      NOT NULL CONSTRAINT DF_data_audit_logs_changed_at DEFAULT (GETDATE()),
                changes_json    NVARCHAR(MAX) NULL,
                ip_address      VARCHAR(45)   NULL,
                restored_at     DATETIME      NULL
            );
        END
        IF COL_LENGTH('dbo.data_audit_logs', 'restored_at') IS NULL
            ALTER TABLE dbo.data_audit_logs ADD restored_at DATETIME NULL;
        IF COL_LENGTH('dbo.data_audit_logs', 'restored_indexes') IS NULL
            ALTER TABLE dbo.data_audit_logs ADD restored_indexes NVARCHAR(4000) NULL;
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_audit_logs_table_record'
                       AND object_id = OBJECT_ID('dbo.data_audit_logs'))
            CREATE INDEX IX_audit_logs_table_record ON dbo.data_audit_logs(table_name, record_id);
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_audit_logs_changed_at'
                       AND object_id = OBJECT_ID('dbo.data_audit_logs'))
            CREATE INDEX IX_audit_logs_changed_at ON dbo.data_audit_logs(changed_at DESC);
    `);
}

function toJsonValue(value) {
    if (value === null || value === undefined) return null;
    let raw;
    if (typeof value === 'string') {
        raw = value;
    } else {
        try {
            raw = JSON.stringify(value);
        } catch {
            raw = String(value);
        }
    }
    const limit = raw.startsWith('{"summary"') || raw.startsWith('{"action_type"')
        ? MAX_BULK_JSON_LEN
        : MAX_JSON_LEN;
    return raw.length > limit ? raw.slice(0, limit) : raw;
}

function diffValues(oldObj = {}, newObj = {}) {
    const changes = [];
    const old = oldObj && typeof oldObj === 'object' ? oldObj : {};
    const next = newObj && typeof newObj === 'object' ? newObj : {};
    const fields = new Set([...Object.keys(old), ...Object.keys(next)]);
    for (const field of fields) {
        const o = old[field] === null || old[field] === undefined ? '' : String(old[field]);
        const n = next[field] === null || next[field] === undefined ? '' : String(next[field]);
        if (o !== n) changes.push({ field, old: o, new: n });
    }
    return changes;
}

function normalizeIp(rawIp) {
    if (!rawIp) return null;
    const clean = String(rawIp).trim().slice(0, 45);
    if (!clean) return null;
    if (clean === '::1' || clean === '::ffff:127.0.0.1') return '127.0.0.1';
    if (clean.startsWith('::ffff:')) return clean.slice(7);
    return clean;
}

async function writeAuditLogs(pool, entries) {
    const list = (Array.isArray(entries) ? entries : [entries]).filter(Boolean);
    if (!list.length) return 0;

    await ensureAuditLogsSchema(pool);

    let written = 0;
    for (let i = 0; i < list.length; i += 500) {
        const chunk = list.slice(i, i + 500);
        const rows = chunk.map((_, idx) => {
            const p = `a${i}_${idx}`;
            return `(@tn${p}, @ri${p}, @at${p}, @cb${p}, @cn${p}, @cj${p}, @ip${p})`;
        }).join(',');

        const req = pool.request();
        chunk.forEach((e, idx) => {
            const p = `a${i}_${idx}`;
            const action = VALID_ACTIONS.has(String(e.actionType).toUpperCase())
                ? String(e.actionType).toUpperCase()
                : 'UPDATE';
            const actorName = e.changedByName ?? e.actorName ?? e.fullName ?? null;
            req.input(`tn${p}`, sql.VarChar(100), String(e.tableName || '').slice(0, 100));
            req.input(`ri${p}`, sql.VarChar(100), String(e.recordId ?? '').slice(0, 100));
            req.input(`at${p}`, sql.VarChar(20), action.slice(0, 20));
            req.input(`cb${p}`, sql.Int, e.changedBy ? parseInt(e.changedBy, 10) : null);
            req.input(`cn${p}`, sql.NVarChar(100), actorName ? String(actorName).trim().slice(0, 100) : null);
            req.input(`cj${p}`, sql.NVarChar(sql.MAX), toJsonValue(e.changes));
            req.input(`ip${p}`, sql.VarChar(45), normalizeIp(e.ipAddress));
        });

        await req.query(`
            INSERT INTO ${TABLE}
                (table_name, record_id, action_type, changed_by, changed_by_name, changes_json, ip_address)
            VALUES ${rows};
        `);
        written += chunk.length;
    }
    return written;
}

async function writeAuditLogSafe(pool, entry) {
    try {
        await writeAuditLogs(pool, [entry]);
        return true;
    } catch (err) {
        console.warn('[auditLog] Ghi nhật ký thất bại:', err.message);
        return false;
    }
}

function getClientIp(req) {
    const xff = req?.headers?.['x-forwarded-for'];
    const raw = xff
        ? String(xff).split(',')[0].trim()
        : (req?.ip || req?.socket?.remoteAddress || null);
    return normalizeIp(raw);
}

function tableNameCandidates(tableName) {
    const raw = String(tableName || '').trim().replace(/^dbo\./i, '');
    if (!raw) return [];
    const bare = raw.toLowerCase().startsWith('staging_') ? raw.slice(8) : raw;
    return [...new Set([raw, bare, `Staging_${bare}`, 'Staging_InventoryImport'])].filter(Boolean);
}

function parseAuditBound(value, endOfDay) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
    if (m) {
        const y = Number(m[1]);
        const mo = Number(m[2]);
        const d = Number(m[3]);
        return endOfDay
            ? new Date(Date.UTC(y, mo - 1, d, 23, 59, 59, 999))
            : new Date(Date.UTC(y, mo - 1, d));
    }
    return new Date(value);
}

function applyFilters(req, q = {}) {
    const where = [];
    if (q.tableName) {
        const names = tableNameCandidates(q.tableName);
        req.input('HistTables', sql.NVarChar('max'), JSON.stringify(names.map((n) => n.toLowerCase())));
        where.push('LOWER(table_name) IN (SELECT LOWER(value) FROM OPENJSON(@HistTables))');
    }
    if (q.recordId) {
        where.push('LTRIM(RTRIM(CAST(record_id AS NVARCHAR(100)))) = @RecordId');
        req.input('RecordId', sql.VarChar(100), String(q.recordId).trim().slice(0, 100));
    }
    if (q.actionType) {
        where.push('action_type = @ActionType');
        req.input('ActionType', sql.VarChar(20), String(q.actionType).toUpperCase().slice(0, 20));
    }
    if (q.changedBy) {
        where.push('changed_by = @ChangedBy');
        req.input('ChangedBy', sql.Int, parseInt(q.changedBy, 10) || 0);
    }
    if (q.from) {
        const d = parseAuditBound(q.from, false);
        if (!Number.isNaN(d.getTime())) {
            where.push('changed_at >= @From');
            req.input('From', sql.DateTime, d);
        }
    }
    if (q.to) {
        const d = parseAuditBound(q.to, true);
        if (!Number.isNaN(d.getTime())) {
            where.push('changed_at <= @To');
            req.input('To', sql.DateTime, d);
        }
    }
    return where.length ? `WHERE ${where.join(' AND ')}` : '';
}

const AUDIT_SELECT_SQL = `
    SELECT audit_id, table_name, record_id, action_type, changed_by,
           changed_by_name,
           CONVERT(varchar(33), DATEADD(minute, -tz.utc_off, changed_at), 126) + 'Z' AS changed_at,
           changes_json, ip_address,
           CONVERT(varchar(33), DATEADD(minute, -tz.utc_off, restored_at), 126) + 'Z' AS restored_at,
           restored_indexes
    FROM ${TABLE}
    CROSS JOIN (SELECT DATEDIFF(minute, SYSUTCDATETIME(), GETDATE()) AS utc_off) tz
`;

async function listAuditLogs(pool, q = {}) {
    await ensureAuditLogsSchema(pool);
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 50));

    const countReq = pool.request();
    const whereSql = applyFilters(countReq, q);
    const countRes = await countReq.query(`SELECT COUNT(*) AS Total FROM ${TABLE} ${whereSql};`);
    const total = countRes.recordset[0]?.Total || 0;

    const dataReq = pool.request();
    applyFilters(dataReq, q);
    const offset = (page - 1) * limit;
    dataReq.input('Offset', sql.Int, offset).input('Limit', sql.Int, limit);

    const res = await dataReq.query(`
        ${AUDIT_SELECT_SQL}
        ${whereSql}
        ORDER BY changed_at DESC, audit_id DESC
        OFFSET @Offset ROWS FETCH NEXT @Limit ROWS ONLY;
    `);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
        logs: res.recordset,
        pagination: { page, limit, total, totalPages: total < offset ? 1 : totalPages },
    };
}

async function getRecordHistory(pool, tableName, recordId, limit = 50) {
    const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const base = await listAuditLogs(pool, { tableName, recordId, page: 1, limit: lim });
    const rid = String(recordId || '').trim();

    if (/^\d+$/.test(rid)) {
        try {
            const bulkReq = pool.request();
            const bulkWhere = applyFilters(bulkReq, { tableName });
            bulkReq.input('BulkLimit', sql.Int, 200);
            const bulkRes = await bulkReq.query(`
                ${AUDIT_SELECT_SQL}
                ${bulkWhere ? `${bulkWhere} AND` : 'WHERE'} record_id = '*'
                ORDER BY changed_at DESC, audit_id DESC
                OFFSET 0 ROWS FETCH NEXT @BulkLimit ROWS ONLY;
            `);
            const tag = `#${rid}`;
            const matched = (bulkRes.recordset || []).filter((log) => String(log.changes_json || '').includes(tag));
            if (matched.length) {
                const seen = new Set((base.logs || []).map((l) => l.audit_id));
                const extra = matched.filter((l) => !seen.has(l.audit_id));
                const merged = [...(base.logs || []), ...extra].sort(
                    (a, b) => String(b.changed_at || '').localeCompare(String(a.changed_at || '')) || (b.audit_id - a.audit_id),
                );
                return {
                    logs: merged.slice(0, lim),
                    pagination: { page: 1, limit: lim, total: merged.length, totalPages: 1 },
                };
            }
        } catch (scanErr) {
            console.warn('[auditLogService] Bỏ qua quét bulk lịch sử bản ghi:', scanErr.message);
        }
    }
    return base;
}

async function listAuditTables(pool) {
    await ensureAuditLogsSchema(pool);
    const res = await pool.request().query(`SELECT DISTINCT table_name FROM ${TABLE} ORDER BY table_name;`);
    return res.recordset.map((r) => r.table_name);
}

async function getAuditSummary(pool, q = {}) {
    await ensureAuditLogsSchema(pool);
    const req = pool.request();
    const whereSql = applyFilters(req, q);
    const res = await req.query(`
        SELECT action_type, COUNT(*) AS Cnt
        FROM ${TABLE} ${whereSql}
        GROUP BY action_type;
    `);
    const byAction = {};
    let total = 0;
    for (const r of res.recordset) {
        byAction[r.action_type] = r.Cnt;
        total += r.Cnt;
    }

    const rowOps = { inserted: 0, updated: 0, deleted: 0 };
    try {
        const bulkReq = pool.request();
        const bulkWhere = applyFilters(bulkReq, q);
        const bulkRes = await bulkReq.query(`
            SELECT action_type, changes_json
            FROM ${TABLE}
            ${bulkWhere ? `${bulkWhere} AND` : 'WHERE'} action_type IN ('INSERT', 'UPDATE', 'DELETE', 'BULK_UPDATE', 'BULK_SAVE');
        `);
        for (const r of bulkRes.recordset || []) {
            accumulateRowOps(rowOps, r.action_type, r.changes_json);
        }
    } catch (scanErr) {
        console.warn('[auditLogService] Bỏ qua đếm rowOps:', scanErr.message);
    }

    return { total, byAction, rowOps };
}

module.exports = {
    AUDIT_TABLE: TABLE,
    ensureAuditLogsSchema,
    toJsonValue,
    diffValues,
    writeAuditLogs,
    writeAuditLogSafe,
    listAuditLogs,
    getRecordHistory,
    listAuditTables,
    getAuditSummary,
    getClientIp,
};
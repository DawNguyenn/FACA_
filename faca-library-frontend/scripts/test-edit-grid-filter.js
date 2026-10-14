/**
 * Self-test logic LỌC + SẮP XẾP của bảng nhập liệu Edit Warehouse
 * (WarehouseDataGrid: visibleRows + loadDistinctValues).
 *
 * Mô phỏng đúng đoạn code trong component:
 *   1) lọc theo từ khóa tìm kiếm (OR trên mọi cột)
 *   2) lọc theo cột kiểu Excel (AND giữa các cột, OR trong 1 cột)
 *   3) sắp xếp: số so số, ô trống luôn chìm xuống đáy, ngày/chuỗi so localeCompare('vi')
 *   4) giá trị riêng biệt cho popover: bỏ qua lọc của CHÍNH cột đó, kèm số đếm
 *
 * Chạy: node scripts/test-edit-grid-filter.js
 */
'use strict';

const NUMERIC_COLS = new Set(['SoLuong']);
const isDateColumn = (c) => c === 'NgayNhap';

// --- Giữ nguyên logic trong component -------------------------------------------------
const visibleRows = (rows, columns, search, sort, filters) => {
    const q = search.trim().toLowerCase();
    let filtered = q
        ? rows.filter((row) => columns.some((c) => String(row[c.name] ?? '').toLowerCase().includes(q)))
        : rows;
    const active = Object.keys(filters).filter((col) => Array.isArray(filters[col]));
    if (active.length > 0) {
        filtered = filtered.filter((row) => active.every((col) => {
            const allowed = filters[col];
            if (!Array.isArray(allowed)) return true;
            return allowed.includes(String(row[col] ?? ''));
        }));
    }
    if (!sort.by) return filtered;
    const col = sort.by;
    const dirMul = sort.dir === 'desc' ? -1 : 1;
    const isNumeric = NUMERIC_COLS.has(col);
    return [...filtered].sort((a, b) => {
        if (isNumeric) {
            const an = Number(String(a[col] ?? '').replace(/,/g, ''));
            const bn = Number(String(b[col] ?? '').replace(/,/g, ''));
            const aEmpty = !Number.isFinite(an);
            const bEmpty = !Number.isFinite(bn);
            if (aEmpty && bEmpty) return 0;
            if (aEmpty) return 1;
            if (bEmpty) return -1;
            return (an - bn) * dirMul;
        }
        const as = String(a[col] ?? '').trim();
        const bs = String(b[col] ?? '').trim();
        return as.localeCompare(bs, 'vi', { numeric: true, sensitivity: 'base' }) * dirMul;
    });
};

const loadDistinctValues = (rows, filters, column, search) => {
    const q = String(search || '').trim().toLowerCase();
    const active = Object.keys(filters).filter((col) => Array.isArray(filters[col]));
    const base = rows.filter((row) => active.every((col) => {
        const allowed = filters[col];
        if (!Array.isArray(allowed)) return true;
        if (col === column) return true;
        return allowed.includes(String(row[col] ?? ''));
    }));
    const counts = new Map();
    base.forEach((row) => {
        const key = String(row[column] ?? '');
        if (q && !key.toLowerCase().includes(q)) return;
        counts.set(key, (counts.get(key) || 0) + 1);
    });
    return [...counts.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => (isDateColumn(column)
            ? String(b.value).localeCompare(String(a.value), 'vi')
            : String(a.value).localeCompare(String(b.value), 'vi', { numeric: true, sensitivity: 'base' })));
};
// --------------------------------------------------------------------------------------


const columns = [{ name: 'NgayNhap' }, { name: 'MaSP' }, { name: 'SoLuong' }, { name: 'GhiChu' }];
const rows = [
    { id: 1, NgayNhap: '2026-01-04', MaSP: 'A1', SoLuong: '10', GhiChu: 'OK' },
    { id: 2, NgayNhap: '2026-01-30', MaSP: 'A1', SoLuong: '2', GhiChu: '' },
    { id: 3, NgayNhap: '2026-01-30', MaSP: 'B2', SoLuong: '', GhiChu: 'Lỗi' },
    { id: 4, NgayNhap: '2026-02-18', MaSP: 'B2', SoLuong: '1.000', GhiChu: 'OK' },
    { id: 5, NgayNhap: '2026-02-18', MaSP: 'C3', SoLuong: 'abc', GhiChu: 'OK' },
];

let pass = 0;
let fail = 0;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    ok ? pass++ : fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) console.log(`   expected: ${JSON.stringify(expected)}\n   actual:   ${JSON.stringify(actual)}`);
};
const ids = (r) => r.map((x) => x.id);

// ===== Lọc theo cột =====
check('lọc 1 cột (MaSP=A1)', ids(visibleRows(rows, columns, '', { by: '', dir: 'asc' }, { MaSP: ['A1'] })), [1, 2]);
check('lọc nhiều giá trị trong 1 cột (MaSP=A1|B2)', ids(visibleRows(rows, columns, '', { by: '', dir: 'asc' }, { MaSP: ['A1', 'B2'] })), [1, 2, 3, 4]);
check('lọc AND 2 cột (MaSP=B2 & NgayNhap=2026-02-18)', ids(visibleRows(rows, columns, '', { by: '', dir: 'asc' }, { MaSP: ['B2'], NgayNhap: ['2026-02-18'] })), [4]);
check('lọc không khớp giá trị nào -> rỗng', visibleRows(rows, columns, '', { by: '', dir: 'asc' }, { MaSP: ['ZZZ'] }).length, 0);
check('lọc giá trị rỗng (GhiChu="")', ids(visibleRows(rows, columns, '', { by: '', dir: 'asc' }, { GhiChu: [''] })), [2]);

// ===== Lọc + tìm kiếm cộng dồn =====
check('từ khóa + lọc cột cộng dồn (q="OK" & MaSP=B2)', ids(visibleRows(rows, columns, 'OK', { by: '', dir: 'asc' }, { MaSP: ['B2'] })), [4]);

// ===== Lọc + Sắp xếp =====
check('lọc cột + sort ngày desc', ids(visibleRows(rows, columns, '', { by: 'NgayNhap', dir: 'desc' }, { MaSP: ['B2'] })), [4, 3]);
check('sort cột số: ô trống/không phải số chìm đáy (asc)', ids(visibleRows(rows, columns, '', { by: 'SoLuong', dir: 'asc' }, {})), [3, 4, 2, 1, 5]);
check('sort cột số: ô trống/không phải số chìm đáy (desc)', ids(visibleRows(rows, columns, '', { by: 'SoLuong', dir: 'desc' }, {})), [1, 2, 4, 3, 5]);
check('sort cột ngày desc (mặc định cột ngày)', ids(visibleRows(rows, columns, '', { by: 'NgayNhap', dir: 'desc' }, {})), [4, 5, 2, 3, 1]);

// ===== Giá trị riêng biệt cho popover =====
check('distinct MaSP (mặc định A->Z, kèm số đếm)', loadDistinctValues(rows, {}, 'MaSP', ''), [
    { value: 'A1', count: 2 }, { value: 'B2', count: 2 }, { value: 'C3', count: 1 },
]);
check('distinct NgayNhap (cột ngày: mới nhất lên đầu)', loadDistinctValues(rows, {}, 'NgayNhap', '').map((v) => v.value), [
    '2026-02-18', '2026-01-30', '2026-01-04',
]);
check('distinct MaSP có tôn trọng lọc cột KHÁC (NgayNhap=2026-01-30)', loadDistinctValues(rows, { NgayNhap: ['2026-01-30'] }, 'MaSP', ''), [
    { value: 'A1', count: 1 }, { value: 'B2', count: 1 },
]);
check('distinct MaSP BỎ QUA lọc của chính nó (thấy cả giá trị đang bị ẩn)', loadDistinctValues(rows, { MaSP: ['A1'] }, 'MaSP', ''), [
    { value: 'A1', count: 2 }, { value: 'B2', count: 2 }, { value: 'C3', count: 1 },
]);
check('distinct + từ khóa tìm trong popover', loadDistinctValues(rows, {}, 'MaSP', 'b'), [
    { value: 'B2', count: 2 },
]);
check('distinct cột rỗng vẫn đếm được', loadDistinctValues(rows, {}, 'GhiChu', ''), [
    { value: '', count: 1 }, { value: 'Lỗi', count: 1 }, { value: 'OK', count: 3 },
]);

console.log(`\n${fail === 0 ? 'ALL PASS' : 'HAS FAILURES'} — pass: ${pass}, fail: ${fail}`);
process.exit(fail === 0 ? 0 : 1);

'use strict';

/**
 * Test cho 2 lỗi đã sửa trên trang EditWarehouse:
 *  1) Popup lọc báo "Không tải được danh sách giá trị" — do ColumnFilterMenu
 *     đọc res.success/res.values trong khi loadValues trả về MẢNG [{value,count}].
 *  2) Click sắp xếp không đổi thứ tự — kiểm tra nextSortDir (toggle) + re-order.
 *
 * Chạy: node scripts/test-column-sort-filter-fix.js
 */

// ---- Hàm thuần mô phỏng ĐÚNG logic sửa trong ColumnFilterMenu.jsx -----------
// (chuẩn hoá 2 kiểu trả về: MẢNG từ loadValues | OBJECT {success,values} từ API)
const normalizeDistinct = (res) => {
    const list = Array.isArray(res)
        ? res
        : (res && res.success ? (res.values || []) : null);
    if (list) return { ok: true, values: list };
    return { ok: false, message: (res && res.message) || 'Không tải được danh sách giá trị.' };
};

// ---- nextSortDir: copy logic trong warehouseConfig.js ------------------------
const isDateColumn = (col) => /(?:^|[_ ])date$|Date$/.test(String(col));
const nextSortDir = (col, sortBy, sortDir) => {
    if (sortBy !== col) return isDateColumn(col) ? 'desc' : 'asc';
    return sortDir === 'desc' ? 'asc' : 'desc';
};

// ---- Re-order đúng logic sắp xếp của WarehouseDataGrid (cột ngày/chuỗi) ------
const reorder = (rows, col, dir) => {
    const dirMul = dir === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
        const as = String(a[col] ?? '').trim();
        const bs = String(b[col] ?? '').trim();
        return as.localeCompare(bs, 'vi', { numeric: true, sensitivity: 'base' }) * dirMul;
    });
};

let pass = 0, fail = 0;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    ok ? pass++ : fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) console.log(`   expected: ${JSON.stringify(expected)}\n   actual:   ${JSON.stringify(actual)}`);
};

// ============================================================================
// BUG 1: Popup lọc — loadValues trả MẢNG (Edit Warehouse)
// ============================================================================
const arr = [{ value: 'A1', count: 2 }, { value: 'B2', count: 1 }];
check('loadValues trả MẢNG -> ok (không còn lỗi)', normalizeDistinct(arr), { ok: true, values: arr });
check('API trả {success,values} -> ok', normalizeDistinct({ success: true, values: arr }), { ok: true, values: arr });
check('API trả {success:false,message} -> lỗi kèm message', normalizeDistinct({ success: false, message: 'Lỗi SQL' }), { ok: false, message: 'Lỗi SQL' });
check('MẢNG RỖNG vẫn ok (cột chưa có dữ liệu, không báo lỗi sai)', normalizeDistinct([]), { ok: true, values: [] });

// ============================================================================
// BUG 2: Sắp xếp — toggle cột ngày (mặc định desc = mới nhất lên đầu) rồi đảo
// ============================================================================
const rows = [
    { id: 1, Received_Date: '2026-01-04' },
    { id: 2, Received_Date: '2026-01-30' },
    { id: 3, Received_Date: '2026-02-18' },
];
const ids = (r) => r.map((x) => x.id);

// Click lần 1 vào cột ngày: mặc định desc (mới nhất lên đầu)
check('cột ngày click lần 1 -> desc', nextSortDir('Received_Date', '', 'asc'), 'desc');
check('re-order ngày desc (mới nhất trước)', ids(reorder(rows, 'Received_Date', 'desc')), [3, 2, 1]);
// Click lần 2: đảo sang asc (cũ nhất lên đầu)
check('cột ngày click lần 2 -> asc', nextSortDir('Received_Date', 'Received_Date', 'desc'), 'asc');
check('re-order ngày asc (cũ nhất trước)', ids(reorder(rows, 'Received_Date', 'asc')), [1, 2, 3]);
// Cột text: mặc định asc
check('cột text click lần 1 -> asc', nextSortDir('Model', '', 'asc'), 'asc');
// Đổi sang cột khác reset về mặc định
check('đổi sang cột ngày khác -> desc', nextSortDir('Output_Date', 'Received_Date', 'asc'), 'desc');

console.log(`\n${fail === 0 ? 'ALL PASS' : 'HAS FAILURES'} — pass: ${pass}, fail: ${fail}`);
process.exit(fail === 0 ? 0 : 1);

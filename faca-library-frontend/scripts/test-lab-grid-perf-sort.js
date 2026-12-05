'use strict';

/**
 * Test tối ưu hiệu năng & sort của bảng nhập liệu Lab/Warehouse (~10.000 dòng):
 *  1) Sort cột STT theo NUMBER ("1","2","10") thay vì chuỗi ("1","10","2") — client.
 *  2) Natural sort cho Barcode / VCM_ID ("BC999" < "BC1045") — client (Intl.Collator).
 *  3) parseSortableNumber: số thập phân "1.5" giữ nguyên, "1,234" (nghìn) -> 1234, rỗng -> null.
 *  4) isNumericLikeColumn phủ cả STT/Error_No/*_Qty của Lab lẫn NUMERIC_COLS của kho.
 *  5) Backend orderTermsFor: STT -> TRY_CONVERT(FLOAT), Barcode/_ID -> LEN natural order,
 *     cột ngày giữ nguyên, cột khác giữ [col] DIR.
 *  6) Hiệu năng: collator dùng chung sort 10.000 dòng dưới ngưỡng chấp nhận được.
 *
 * Chạy: node scripts/test-lab-grid-perf-sort.js
 */

// ==== Copy ĐÚNG logic trong src/components/warehouse/warehouseConfig.js ==========
const NUMERIC_COLS = new Set([
    'Shipment_Qty', 'Pack_Qty', 'Qty_Ton_Kho', 'Tong_Qty_Ton', 'Dem_SL', 'RnD',
    'Qty_Xuat_Hang', 'Ton_Kho', 'Qty',
    'Xuat_1_Qty', 'Xuat_2_Qty', 'Xuat_3_Qty', 'Xuat_4_Qty',
    'Xuat_5_Qty', 'Xuat_6_Qty', 'Xuat_7_Qty', 'Xuat_8_Qty',
    'So_pack', 'Tong_ton',
]);
const naturalCollator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
const NUMERIC_NAME_RE = /^(?:STT(?:_pack)?|Error_No|Dem_SL|So_pack|RnD|Tong_ton|Tong_Qty_Ton|Qty_Ton_Kho|Ton_Kho|Qty(?:_Xuat_Hang)?|Shipment_Qty|Pack_Qty|Xuat_\d+_Qty)$|_(?:Qty|SL|pack|Ton)$/;
const isNumericLikeColumn = (col) => NUMERIC_COLS.has(String(col)) || NUMERIC_NAME_RE.test(String(col));
const parseSortableNumber = (value) => {
    const s = String(value ?? '').trim();
    if (!s) return null;
    const direct = Number(s);
    if (Number.isFinite(direct)) return direct;
    const stripped = Number(s.replace(/[.,\s]/g, ''));
    return Number.isFinite(stripped) ? stripped : null;
};

// ==== Copy ĐÚNG logic sắp xếp client-side trong WarehouseDataGrid.jsx ===========
const sortRows = (rows, col, dir) => {
    const dirMul = dir === 'desc' ? -1 : 1;
    const numeric = isNumericLikeColumn(col);
    return [...rows].sort((a, b) => {
        const as = String(a[col] ?? '').trim();
        const bs = String(b[col] ?? '').trim();
        if (!as && !bs) return 0;
        if (!as) return 1;
        if (!bs) return -1;
        if (numeric) {
            const an = parseSortableNumber(as);
            const bn = parseSortableNumber(bs);
            if (an !== null && bn !== null) return (an - bn) * dirMul;
            if (an !== null) return -1;
            if (bn !== null) return 1;
        }
        return naturalCollator.compare(as, bs) * dirMul;
    });
};

// ==== Copy ĐÚNG logic trong backend stagingDataController.js ====================
const isDateCol = (col) => /(?:^|[_ ])date$|Date$/.test(String(col));
const NUMERIC_SORT_RE = /^(?:STT(?:_pack)?|Error_No|Dem_SL|So_pack|RnD|Tong_ton|Tong_Qty_Ton|Qty_Ton_Kho|Ton_Kho|Qty(?:_Xuat_Hang)?|Shipment_Qty|Pack_Qty|Xuat_\d+_Qty)$|_(?:Qty|SL|pack|Ton)$/i;
const isNumericSortCol = (col) => NUMERIC_SORT_RE.test(String(col));
const ID_SORT_RE = /^(?:Barcode|Lot_ID|LotNo|Bill)$|_ID$|^ID$/i;
const isIdSortCol = (col) => ID_SORT_RE.test(String(col));
const orderTermsFor = (col, dir) => {
    if (isDateCol(col)) {
        const dv = `DATE_EXPR([${col}])`;
        return `CASE WHEN ${dv} IS NULL THEN 1 ELSE 0 END, ${dv} ${dir}, [${col}] ${dir}`;
    }
    const trimmed = `NULLIF(LTRIM(RTRIM(CAST([${col}] AS NVARCHAR(255)))), '')`;
    if (isNumericSortCol(col)) {
        const num = `TRY_CONVERT(FLOAT, ${trimmed})`;
        return `CASE WHEN ${num} IS NULL THEN 1 ELSE 0 END, ${num} ${dir}, [${col}] ${dir}`;
    }
    if (isIdSortCol(col)) {
        return `CASE WHEN ${trimmed} IS NULL THEN 1 ELSE 0 END, LEN(${trimmed}) ${dir}, ${trimmed} ${dir}`;
    }
    return `[${col}] ${dir}`;
};

let pass = 0, fail = 0;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    ok ? pass++ : fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
    if (!ok) console.log(`   expected: ${JSON.stringify(expected)}\n   actual:   ${JSON.stringify(actual)}`);
};

// ============================================================================
// 1) STT sort theo NUMBER (bug "1, 10, 100, 2")
// ============================================================================
const sttRows = [{ id: 1, STT: '10' }, { id: 2, STT: '2' }, { id: 3, STT: '100' }, { id: 4, STT: '1' }];
check('STT asc theo số (1,2,10,100)',
    sortRows(sttRows, 'STT', 'asc').map((r) => r.STT), ['1', '2', '10', '100']);
check('STT desc theo số (100,10,2,1)',
    sortRows(sttRows, 'STT', 'desc').map((r) => r.STT), ['100', '10', '2', '1']);
check('isNumericLikeColumn(STT) = true', isNumericLikeColumn('STT'), true);
check('isNumericLikeColumn(Error_No) = true', isNumericLikeColumn('Error_No'), true);
check('isNumericLikeColumn(Shipment_Qty) = true (Set kho)', isNumericLikeColumn('Shipment_Qty'), true);
check('isNumericLikeColumn(VCM_ID) = false (cột mã)', isNumericLikeColumn('VCM_ID'), false);
check('isNumericLikeColumn(Model) = false', isNumericLikeColumn('Model'), false);

// Ô trống / rác luôn xuống cuối bất kể hướng
const sttDirty = [{ id: 1, STT: '3' }, { id: 2, STT: '' }, { id: 3, STT: 'abc' }, { id: 4, STT: '1' }];
check('STT: số xếp trước, rác/rỗng xuống cuối (asc)',
    sortRows(sttDirty, 'STT', 'asc').map((r) => r.id), [4, 1, 3, 2]);

// ============================================================================
// 2) Natural sort cho Barcode / VCM_ID
// ============================================================================
const bcRows = [{ id: 1, Barcode: 'BC1045' }, { id: 2, Barcode: 'BC999' }, { id: 3, Barcode: 'BC10000' }];
check('Barcode asc natural (BC999 < BC1045 < BC10000)',
    sortRows(bcRows, 'Barcode', 'asc').map((r) => r.Barcode), ['BC999', 'BC1045', 'BC10000']);
const vcmRows = [{ id: 1, VCM_ID: 'VCM-1045' }, { id: 2, VCM_ID: 'VCM-999' }, { id: 3, VCM_ID: 'VCM-2001' }];
check('VCM_ID asc natural (999 < 1045 < 2001)',
    sortRows(vcmRows, 'VCM_ID', 'asc').map((r) => r.VCM_ID), ['VCM-999', 'VCM-1045', 'VCM-2001']);

// ============================================================================
// 3) parseSortableNumber
// ============================================================================
check('parse("1234") = 1234', parseSortableNumber('1234'), 1234);
check('parse("1.5") = 1.5 (thập phân giữ nguyên)', parseSortableNumber('1.5'), 1.5);
check('parse("1,234") = 1234 (nghìn)', parseSortableNumber('1,234'), 1234);
check('parse("") = null', parseSortableNumber(''), null);
check('parse("abc") = null', parseSortableNumber('abc'), null);
check('parse(null) = null', parseSortableNumber(null), null);

// ============================================================================
// 5) Backend ORDER BY
// ============================================================================
check('backend STT -> TRY_CONVERT(FLOAT,',
    orderTermsFor('STT', 'ASC').includes('TRY_CONVERT(FLOAT,'), true);
check('backend STT rỗng xuống cuối (CASE NULL)',
    orderTermsFor('STT', 'DESC').startsWith('CASE WHEN TRY_CONVERT(FLOAT, NULLIF('), true);
const bcSql = 'CASE WHEN NULLIF(LTRIM(RTRIM(CAST([Barcode] AS NVARCHAR(255)))), \'\') IS NULL THEN 1 ELSE 0 END, LEN(NULLIF(LTRIM(RTRIM(CAST([Barcode] AS NVARCHAR(255)))), \'\')) ASC, NULLIF(LTRIM(RTRIM(CAST([Barcode] AS NVARCHAR(255)))), \'\') ASC';
check('backend Barcode -> LEN natural order', orderTermsFor('Barcode', 'ASC'), bcSql);
check('backend VCM_ID (_ID$) -> natural order',
    orderTermsFor('VCM_ID', 'DESC').includes('LEN('), true);
check('backend cột ngày giữ nguyên nhánh date',
    orderTermsFor('Received_Date', 'DESC').startsWith('CASE WHEN '), true);
check('backend cột text thường không đổi ([col] DIR)',
    orderTermsFor('Model', 'ASC'), '[Model] ASC');
check('backend Lot_ID -> natural order',
    orderTermsFor('Lot_ID', 'ASC').includes('LEN('), true);

// ============================================================================
// 6) Hiệu năng sort 10.000 dòng (collator dùng chung — không tạo per-comparison)
// ============================================================================
const big = Array.from({ length: 10000 }, (_, i) => ({
    STT: String((i * 7919) % 10000),
    Barcode: `BC${(i * 104729) % 1000000}`,
    Model: `MODEL-${i % 50}`,
}));
const t0 = Date.now();
const sortedBig = sortRows(big, 'Barcode', 'asc');
const tBarcode = Date.now() - t0;
const t1 = Date.now();
sortRows(big, 'STT', 'asc');
const tStt = Date.now() - t1;
const t2 = Date.now();
sortRows(big, 'Model', 'asc');
const tModel = Date.now() - t2;
console.log(`   perf 10k rows — STT: ${tStt}ms, Barcode: ${tBarcode}ms, Model: ${tModel}ms`);
check('sort STT 10k dòng < 500ms', tStt < 500, true);
check('sort Barcode 10k dòng < 500ms', tBarcode < 500, true);
check('sort Model 10k dòng < 500ms', tModel < 500, true);
check('kết quả sort Barcode giữ nguyên 10k dòng', sortedBig.length, 10000);

console.log(`\n${fail === 0 ? 'ALL PASS' : 'HAS FAILURES'} — pass: ${pass}, fail: ${fail}`);
process.exit(fail === 0 ? 0 : 1);

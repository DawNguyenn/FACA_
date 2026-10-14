// Test nhanh classifyCategory / matchesCategory (không cần DB — stub config/db trước khi require service)
const path = require('path');
const dbPath = path.resolve(__dirname, '../src/config/db.js');
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { poolPromise: Promise.resolve(null), sql: {} },
};

const { classifyCategory, matchesCategory, CATEGORY_KEYWORDS, CATEGORY_CODES } = require('../src/services/scannerService');

let pass = 0;
let fail = 0;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (ok) pass += 1; else fail += 1;
    console.log(`${ok ? '✅' : '❌'} ${name} → ${JSON.stringify(actual)}${ok ? '' : ` (expected ${JSON.stringify(expected)})`}`);
};

// --- classifyCategory ---
check('Electrical: Standby Current', classifyCategory('PSM27/Standby Current_Report.pptx'), 'Electrical');
check('Electrical: DSNU (hoa thường lẫn lộn)', classifyCategory('DSNU_measurement.PPTX'), 'Electrical');
check('Electrical: Sensor I2C underscore', classifyCategory('Module/Sensor_I2C_Debug.pptx'), 'Electrical');
check('Electrical: SHORT', classifyCategory('Bao cao SHORT chip.pdf'.replace('.pdf', '.pptx')), 'Electrical');
check('Mechanical: APS Trimming', classifyCategory('APS_Trimming_Result.pptx'), 'Mechanical');
check('Mechanical: APS_VCM_UMMA_MAX', classifyCategory('APS_VCM_UMMA_MAX_test.pptx'), 'Mechanical');
check('Mechanical: VCM', classifyCategory('VCM sweep.pptx'), 'Mechanical');
check('Optical: Black Dot', classifyCategory('Black Dot_Q3.pptx'), 'Optical');
check('Optical: DP BlackDot(D50)', classifyCategory('DP BlackDot(D50) so sanh.pptx'), 'Optical');
check('Optical: WhiteDot(Dark)', classifyCategory('WhiteDot(Dark)_kiep.doc.pptx'), 'Optical');
check('Optical: LCB', classifyCategory('OE/Report LCB module.pptx'), 'Optical');
check('Other: Check Laser Setting', classifyCategory('Check Laser Setting.pptx'), 'Other');
check('Other: Flare', classifyCategory('Flare_analysis.pptx'), 'Other');
check('Other: VCM Calibration (Other ưu tiên hơn Mechanical)', classifyCategory('VCM Calibration.pptx'), 'Other');
check('Other: SFR SuperMacro Up', classifyCategory('SFR SuperMacro Up.pptx'), 'Other');
check('No keyword → Other', classifyCategory('Bao cao tong hop ky 2024.pptx'), 'Other');
check('Empty → Other', classifyCategory(''), 'Other');

// --- matchesCategory ---
check('matchesCategory All luôn true', matchesCategory('bat ky gi', 'All'), true);
check('matchesCategory Electrical khớp Standby Current', matchesCategory('Standby Current fail', 'Electrical'), true);
check('matchesCategory Electrical không khớp Optical keyword', matchesCategory('Black Dot test', 'Electrical'), false);
check('matchesCategory Optical khớp WhiteDot(D50)', matchesCategory('whitedot(d50) test', 'Optical'), true);
check('matchesCategory Mechanical khớp APS', matchesCategory('APS result', 'Mechanical'), true);
check('matchesCategory Unknown category → false', matchesCategory('APS', 'Foo'), false);

// --- CATEGORY_CODES / CATEGORY_KEYWORDS ---
check('CATEGORY_CODES', CATEGORY_CODES, ['Electrical', 'Optical', 'Mechanical', 'Other']);
check('CATEGORY_KEYWORDS có đủ 4 nhóm', Object.keys(CATEGORY_KEYWORDS).sort(), ['Electrical', 'Mechanical', 'Optical', 'Other']);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
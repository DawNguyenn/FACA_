import apiClient from '../services/apiClient';

/**
 * exportToExcel — Utility dùng chung xuất bảng dữ liệu theo bộ lọc hiện tại ra file .xlsx
 * thông qua Backend ExcelJS (tiêu đề in đậm nền nhạt, auto-fit cột, freeze dòng đầu).
 */
export async function exportToExcel({
    filenamePrefix = 'Du_Lieu',
    sheetName = 'Data',
    columns = [],
    rows = [],
}) {
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error('Không có dữ liệu phù hợp bộ lọc hiện tại để xuất Excel.');
    }

    const res = await apiClient.post(
        '/export/excel',
        { filenamePrefix, sheetName, columns, rows },
        { responseType: 'blob' },
    );

    const today = new Date().toISOString().slice(0, 10);
    const headerName = res.headers?.['x-export-filename'];
    const fileName = headerName || `FACTS_${filenamePrefix}_${today}.xlsx`;

    const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);

    return { fileName, count: rows.length };
}

export default exportToExcel;

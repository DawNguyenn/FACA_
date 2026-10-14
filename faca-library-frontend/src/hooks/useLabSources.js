import { useCallback, useEffect, useState } from 'react';
import { fetchWarehouseSources } from '../services/warehouseService';
import { LAB_FALLBACK_SOURCES, isLabSource, sanitizeLabSources } from '../components/lab/labConfig';

/**
 * useLabSources — danh mục 13 sheet Lab cho trang Quản lý Lab.
 *
 * Lab dùng CHUNG backend Warehouse: GET /warehouse/sources trả về MỌI nguồn
 * (Warehouse + Lab). Ở đây lọc lại chỉ giữ các SourceKey tiền tố "lab_" để
 * dropdown Quản lý Lab chỉ hiển thị 13 sheet Lab, không lẫn với Warehouse.
 *
 * @returns {{ sources: Array, source: string, setSource: Function, reloadSources: Function,
 *   templates: Object }}
 */
export default function useLabSources() {
    const [sources, setSources] = useState(() => sanitizeLabSources(LAB_FALLBACK_SOURCES));
    // Templates clone cấu trúc bảng mới (backend SHEET_TEMPLATES: lab, blank...)
    const [templates, setTemplates] = useState({});
    const [source, setSource] = useState(LAB_FALLBACK_SOURCES[0]?.key || '');

    const reloadSources = useCallback(async (selectKey) => {
        try {
            const res = await fetchWarehouseSources();
            if (res && res.success && Array.isArray(res.sources)) {
                // Chỉ giữ nguồn Lab; nếu backend chưa đăng ký Lab -> dùng fallback 13 sheet.
                // sanitize: backend đang lưu mojibake "PDX thá»«a" -> hiển thị "PDX thừa".
                const labList = sanitizeLabSources(res.sources.filter((s) => isLabSource(s.key)));
                const list = labList.length ? labList : sanitizeLabSources(LAB_FALLBACK_SOURCES);
                setSources(list);
                setTemplates(res.templates || {});
                setSource((current) => {
                    if (selectKey && list.some((s) => s.key === selectKey)) return selectKey;
                    if (!list.some((s) => s.key === current)) return list[0].key;
                    return current;
                });
                return res;
            }
        } catch { /* giữ fallback */ }
        return null;
    }, []);

    useEffect(() => { reloadSources(); }, [reloadSources]);

    return { sources, templates, source, setSource, reloadSources };
}

import { useCallback, useEffect, useState } from 'react';
import { fetchWarehouseSources } from '../services/warehouseService';
import { isLabSource } from '../components/lab/labConfig';
import { isLeftoverSource } from '../components/leftover/leftoverConfig';

/**
 * useWarehouseSources — quản lý danh mục sheet động lấy từ backend
 * (GET /warehouse/sources) + danh sách template để clone khi tạo sheet mới.
 *
 * LƯU Ý: backend trả chung cả nguồn Lab (SourceKey tiền tố "lab_") và Leftover
 * (SourceKey tiền tố "leftover") cho trang Lab/Leftover riêng. Ở đây LỌC BỎ
 * "lab_" và "leftover" để dropdown Kho Dữ Liệu / Edit Warehouse chỉ hiển thị
 * sheet kho, không bị lẫn sheet Lab/Leftover.
 *
 * @param {{fallbackSources?: Array}} opts — danh mục mặc định khi backend chưa phản hồi
 * @returns {{
 *   sources: Array, templates: Object, source: string,
 *   setSource: Function, reloadSources: (selectKey?: string) => Promise<Object|null>
 * }}
 */
export default function useWarehouseSources({ fallbackSources = [] } = {}) {
    const [sources, setSources] = useState(fallbackSources);
    const [templates, setTemplates] = useState({});
    const [source, setSource] = useState(fallbackSources[0]?.key || '');

    /**
     * Nạp danh mục sheet động từ backend.
     * @param {string} [selectKey] — key sheet cần chọn sau khi nạp xong
     */
    const reloadSources = useCallback(async (selectKey) => {
        try {
            const res = await fetchWarehouseSources();
            if (res && res.success && Array.isArray(res.sources) && res.sources.length) {
                // Lọc bỏ nguồn Lab ("lab_") & Leftover ("leftover") — xem/sửa ở trang riêng
                const list = res.sources.filter((s) => !isLabSource(s.key) && !isLeftoverSource(s.key));
                if (!list.length) return null;
                setSources(list);
                setTemplates(res.templates || {});
                // Giữ sheet đang chọn nếu vẫn còn trong danh mục; ngược lại chọn sheet đầu tiên
                setSource((current) => {
                    if (selectKey && list.some((s) => s.key === selectKey)) return selectKey;
                    if (!list.some((s) => s.key === current)) return list[0].key;
                    return current;
                });
                return res;
            }
        } catch { /* giu fallback */ }
        return null;
    }, []);

    useEffect(() => { reloadSources(); }, [reloadSources]);

    return { sources, templates, source, setSource, reloadSources };
}

import { useCallback, useEffect, useState } from 'react';
import { fetchWarehouseSources } from '../services/warehouseService';
import { LEFTOVER_FALLBACK_SOURCES, isLeftoverSource } from '../components/leftover/leftoverConfig';

/**
 * useLeftoverSources — danh mục sheet Leftover Y26-Y27 cho 2 trang Leftover.
 *
 * Leftover dùng CHUNG backend Warehouse: GET /warehouse/sources trả về MỌI nguồn
 * (Warehouse + Lab + Leftover). Ở đây lọc lại chỉ giữ SourceKey tiền tố "leftover"
 * để dropdown Leftover chỉ hiển thị sheet Leftover, không lẫn Warehouse/Lab.
 *
 * @returns {{ sources: Array, source: string, setSource: Function, reloadSources: Function }}
 */
export default function useLeftoverSources() {
    const [sources, setSources] = useState(LEFTOVER_FALLBACK_SOURCES);
    const [source, setSource] = useState(LEFTOVER_FALLBACK_SOURCES[0]?.key || '');

    const reloadSources = useCallback(async (selectKey) => {
        try {
            const res = await fetchWarehouseSources();
            if (res && res.success && Array.isArray(res.sources)) {
                // Chỉ giữ nguồn Leftover; backend chưa đăng ký -> dùng fallback.
                const leftoverList = res.sources.filter((s) => isLeftoverSource(s.key));
                const list = leftoverList.length ? leftoverList : LEFTOVER_FALLBACK_SOURCES;
                setSources(list);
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

    return { sources, source, setSource, reloadSources };
}
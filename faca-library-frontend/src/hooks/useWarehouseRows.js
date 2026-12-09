import { useCallback, useEffect, useRef, useState } from 'react';
import { PAGE_LIMIT, fetchWarehouseRows } from '../services/warehouseService';
import { isDateColumn } from '../components/warehouse/warehouseConfig';

/**
 * useWarehouseRows — nạp dữ liệu 1 sheet kho theo trang từ SQL Server
 * (server-side pagination + tìm kiếm LIKE + sắp xếp theo cột + lọc đa cột kiểu Excel)
 * và quản lý các state liên quan: dữ liệu, danh sách cột, cột mở rộng, phân trang,
 * tìm kiếm, sắp xếp, bộ lọc.
 *
 * @param {{source: string, onLoaded?: (res: Object) => void}} opts
 *        onLoaded được gọi sau mỗi lần tải THÀNH CÔNG (để trang cha reset trạng thái đang sửa).
 * @returns {{
 *   tableData: Array, columns: Array, customColumns: Array,
 *   loading: boolean, error: string|null,
 *   page: number, setPage: Function, totalPages: number, totalRows: number,
 *   search: string, setSearch: Function, debouncedSearch: string,
 *   sort: {by: string, dir: 'asc'|'desc'}, handleSort: (col: string, dir?: 'asc'|'desc') => void,
 *   filters: Object, setColumnFilter: (col: string, values: string[]) => void,
 *   clearColumnFilter: (col?: string) => void, activeFilterCount: number,
 *   refresh: () => void
 * }}
 */
export default function useWarehouseRows({ source, onLoaded }) {
    const [tableData, setTableData] = useState([]);
    const [columns, setColumns] = useState([]);
    const [customColumns, setCustomColumns] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    // Phân trang + tìm kiếm (server-side: OFFSET/FETCH + WHERE LIKE)
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalRows, setTotalRows] = useState(0);
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    // Sắp xếp server-side: by = tên cột SQL, dir = 'asc' | 'desc'
    const [sort, setSort] = useState({ by: '', dir: 'asc' });
    // Bộ lọc đa cột kiểu Excel: { Vendor: ['Foxconn','LG Chem'], Build: ['MP'] }
    // (server-side: WHERE col IN (...) — đúng toàn bộ dataset, không chỉ trang hiện tại)
    const [filters, setFilters] = useState({});
    const activeFilterCount = Object.keys(filters).length;
    // Tăng số này để buộc bảng xem (phân trang) tải lại sau khi Data Grid lưu
    const [refreshTick, setRefreshTick] = useState(0);

    // Giữ callback mới nhất trong ref để effect tải dữ liệu không chạy lại mỗi lần render
    const onLoadedRef = useRef(onLoaded);
    useEffect(() => { onLoadedRef.current = onLoaded; });

    // Nhớ nguồn dữ liệu của lần tải trước: chỉ khi ĐỔI SHEET mới xoá bảng để hiện spinner.
    // Khi sort / phân trang / tìm kiếm thì giữ nguyên bảng cũ -> hết giật layout.
    const sourceRef = useRef(source);

    const refresh = useCallback(() => setRefreshTick((t) => t + 1), []);

    /**
     * Sort 1 cột. Hai kiểu gọi:
     *  - Click header cột: handleSort(col) -> đổi cột => mặc định; click lại cùng cột => đảo chiều.
     *  - Popover Filter & Sort: handleSort(col, 'asc'|'desc') -> set ĐÚNG hướng người dùng chọn
     *    (không toggle, vì "A->Z" phải luôn cho tăng dần kể cả khi cột đang sort sẵn).
     * Mặc định của CỘT NGÀY là GIẢM DẦN (ngày mới nhất lên đầu — đúng thói quen xem dữ liệu kho);
     * các cột khác mặc định TĂNG DẦN.
     * @param {string} col — tên cột SQL
     * @param {'asc'|'desc'} [dir] — hướng tường minh từ popover (bỏ trống = hành vi toggle)
     */
    const handleSort = useCallback((col, dir) => {
        // Đặt lại trang 1 NGAY trong cùng 1 batch với setSort:
        // React gộp 2 lần setState -> 1 lần render -> chỉ 1 request.
        // (Nếu reset page bằng useEffect riêng sẽ phát 2 request, bảng load 2 lần -> cảm giác giật.)
        setPage(1);
        setSort((prev) => {
            if (dir === 'asc' || dir === 'desc') return { by: col, dir };
            return prev.by === col
                ? { by: col, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
                : { by: col, dir: isDateColumn(col) ? 'desc' : 'asc' };
        });
    }, []);

    /**
     * Đặt bộ lọc 1 cột (từ popover Excel): values rỗng/null → xoá lọc cột đó.
     * Về trang 1 ngay trong cùng batch để chỉ phát 1 request.
     */
    const setColumnFilter = useCallback((col, values) => {
        setPage(1);
        setFilters((prev) => {
            const next = { ...prev };
            if (Array.isArray(values) && values.length) next[col] = values;
            else delete next[col];
            return next;
        });
    }, []);

    /** Xoá lọc 1 cột (truyền col) hoặc toàn bộ (không truyền). */
    const clearColumnFilter = useCallback((col) => {
        setPage(1);
        setFilters((prev) => {
            if (!col) return {};
            const next = { ...prev };
            delete next[col];
            return next;
        });
    }, []);

    // Debounce từ khóa tìm kiếm 400ms
    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(search.trim()), 400);
        return () => clearTimeout(timer);
    }, [search]);

    // Reset về trang 1 khi đổi nguồn dữ liệu hoặc từ khóa tìm kiếm.
    // (Khi sort/filter, việc reset trang đã được làm ngay trong handleSort/setColumnFilter để tránh phát 2 request.)
    useEffect(() => {
        // Reset về trang 1 là setState có chủ đích khi source/từ khóa đổi (đúng 1 lần, không cascade vô hạn).
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPage(1);
    }, [source, debouncedSearch]);

    // Đổi sheet → xoá cả sort + filter (ngữ cảnh cột khác nhau)
    useEffect(() => {
        // Đổi sheet → reset sort/filter là cố ý, chạy đúng 1 lần mỗi lần source đổi.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSort({ by: '', dir: 'asc' });
        setFilters({});
    }, [source]);

    // Load dữ liệu của trang hiện tại từ SQL Server
    useEffect(() => {
        // Huỷ request đang chờ khi tham số thay đổi (bấm sort / đổi trang / gõ tìm kiếm liên tục)
        // -> không nhận dữ liệu cũ về muộn làm bảng "nhảy" 2 lần.
        const controller = new AbortController();

        // Đổi sheet = đổi ngữ cảnh -> xoá dữ liệu cũ và hiện spinner.
        // Sort / phân trang / tìm kiếm -> GIỮ NGUYÊN bảng cũ (làm mờ) để layout không giật.
        const sourceChanged = sourceRef.current !== source;
        sourceRef.current = source;
        if (sourceChanged) {
            setTableData([]);
            setColumns([]);
            setCustomColumns([]);
        }

        // Bật loading + xoá lỗi cũ NGAY khi bắt đầu request — cần setState đồng bộ trong effect theo chủ đích.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLoading(true);
        setError(null);

        fetchWarehouseRows(source, {
            page,
            limit: PAGE_LIMIT,
            search: debouncedSearch,
            sortBy: sort.by,
            sortDir: sort.dir,
            filters,
            signal: controller.signal,
        })
            .then((res) => {
                if (controller.signal.aborted) return;
                if (res.success) {
                    setColumns(res.columns || []);
                    setCustomColumns(res.customColumns || []);
                    setTableData(res.data || []);
                    const pg = res.pagination || {};
                    setTotalPages(pg.totalPages || 1);
                    setTotalRows(pg.totalItems ?? pg.totalRows ?? pg.totalCount ?? 0);
                    setPage(pg.page || page);
                    if (onLoadedRef.current) onLoadedRef.current(res);
                } else {
                    // Giữ nguyên dữ liệu đang xem để bảng không biến mất (gây giật) khi lỗi tạm thời.
                    // Bảng sẽ tự hiện băng cảnh báo lỗi phía trên.
                    setError(res.message || 'Không tải được dữ liệu.');
                }
            })
            .catch((err) => {
                if (controller.signal.aborted) return;
                setError(err.response?.data?.message || err.message || 'Không thể kết nối tới backend.');
            })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });

        return () => controller.abort();
    }, [source, page, debouncedSearch, sort.by, sort.dir, filters, refreshTick]);

    return {
        tableData,
        columns,
        customColumns,
        loading,
        error,
        page,
        setPage,
        totalPages,
        totalRows,
        search,
        setSearch,
        debouncedSearch,
        sort,
        handleSort,
        filters,
        setColumnFilter,
        clearColumnFilter,
        activeFilterCount,
        refresh,
    };
}

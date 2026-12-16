import { useSearchParams } from 'react-router-dom';
import TraceDrawer from '../../components/warehouse/TraceDrawer';
import { getCurrentUser } from '../../services/authUtils';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, Table2, AlertTriangle, Search, RefreshCw, X } from 'lucide-react';
import { getPaginatedInventoryRnD } from '../../services/inventoryService';
import { getProjectsPaginated } from '../../services/warehouseService';
import { useToast } from '../../hooks/useToast';
import Skeleton from '../../components/common/Skeleton';
import WarehousePagination from '../../components/warehouse/WarehousePagination';
import RecordDetailDrawer from '../../components/warehouse/RecordDetailDrawer';
import ColumnSortHeader from '../../components/warehouse/ColumnSortHeader';
import {
  isDateColumn,
  isNumericLikeColumn,
  parseSortableNumber,
  naturalCollator,
} from '../../components/warehouse/warehouseConfig';
import '../../styles/InventoryTransactionsPage.css';

const LOW_STOCK_THRESHOLD = 10;

const LOT_COLUMNS = [
  { key: 'LotCode', label: 'Lot Code', align: 'left', widthClass: 'w-[180px]' },
  { key: 'ProjectName', label: 'Dự án / Build', align: 'left', widthClass: 'w-[130px]' },
  { key: 'MaterialDescription', label: 'Vật liệu (Mô tả)', align: 'left', widthClass: 'w-[240px]' },
  { key: 'ReceiveDate', label: 'Ngày nhận', align: 'left', widthClass: 'w-[120px]' },
  { key: 'QtyBefore', label: 'SL trước cấp', align: 'right', widthClass: 'w-[120px]' },
  { key: 'QtyAfter', label: 'SL sau cấp', align: 'right', widthClass: 'w-[120px]' },
  { key: 'StockQty', label: 'Tồn kho', align: 'right', widthClass: 'w-[110px]' },
  { key: 'DRI', label: 'DRI', align: 'center', widthClass: 'w-[150px]' },
];

const formatDate = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('vi-VN');
};

const formatInt = (value) => {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num.toLocaleString('vi-VN') : '0';
};

/** Chuẩn hóa giá trị hiển thị theo từng cột để lọc Excel nhất quán với nội dung trên bảng. */
const getLotFilterValue = (lot, colKey) => {
  switch (colKey) {
    case 'LotCode':
      return String(lot.LotId || lot.LotCode || '').trim();
    case 'ProjectName': {
      const proj = String(lot.ProjectName || lot.Model || '').trim();
      const build = String(lot.BuildCode || lot.Build || '').trim();
      return build ? `${proj} / ${build}` : proj;
    }
    case 'MaterialDescription':
      return String(lot.MaterialDescription || lot.MaterialName || lot.Material || '').trim();
    case 'ReceiveDate': {
      const raw = lot.ReceivedDate || lot.ReceiveDate;
      return raw ? formatDate(raw) : '';
    }
    case 'QtyBefore':
      return formatInt(lot.ShipmentQty ?? lot.QtyBefore ?? 0);
    case 'QtyAfter':
      return formatInt(lot.QtyTonKho ?? lot.QtyAfter ?? 0);
    case 'StockQty':
      return formatInt(lot.QtyTonKho ?? lot.StockQty ?? 0);
    case 'DRI':
      return String(lot.DRI || '').trim();
    default:
      return String(lot[colKey] ?? '').trim();
  }
};

const getLotSortValue = (lot, colKey) => {
  switch (colKey) {
    case 'LotCode':
      return lot.LotId || lot.LotCode || '';
    case 'ProjectName':
      return lot.ProjectName || lot.Model || '';
    case 'MaterialDescription':
      return lot.MaterialDescription || lot.MaterialName || lot.Material || '';
    case 'ReceiveDate':
      return lot.ReceivedDate || lot.ReceiveDate || '';
    case 'QtyBefore':
      return lot.ShipmentQty ?? lot.QtyBefore ?? 0;
    case 'QtyAfter':
      return lot.QtyTonKho ?? lot.QtyAfter ?? 0;
    case 'StockQty':
      return lot.QtyTonKho ?? lot.StockQty ?? 0;
    case 'DRI':
      return lot.DRI || '';
    case 'CreatedAt':
      return lot.CreatedAt || lot.UpdatedAt || lot.CreateDate || lot.LotRecordId || 0;
    default:
      return lot[colKey];
  }
};

const getStockBadgeClass = (qty) => {
  if (qty <= 0) return 'border-red-200 bg-red-50 text-red-700';
  if (qty <= LOW_STOCK_THRESHOLD) return 'border-amber-200 bg-amber-50 text-amber-700';
  return 'border-emerald-200 bg-emerald-50 text-emerald-700';
};

export default function InventoryLotsPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const lowStock = params.get('lowStock') === '1';
  const user = getCurrentUser();
  const filterKey = 'inventory.filters.' + (user?.user_id ?? user?.id ?? user?.userId ?? user?.username);
  const [saved] = useState(() => {
    if (lowStock) return {};
    try { return JSON.parse(sessionStorage.getItem(filterKey)) || {}; }
    catch { return {}; }
  });
  const [traceLot, setTraceLot] = useState(null);
  const [page, setPage] = useState(1);
  const [limit] = useState(50);
  const [searchInput, setSearchInput] = useState(saved.search || '');
  const [search, setSearch] = useState(saved.search || '');
  const [selectedProject, setSelectedProject] = useState(saved.project || 'All');
  const [selectedCategory, setSelectedCategory] = useState(saved.category || 'All');

  // Trạng thái lọc & sắp xếp kiểu Excel (điều khiển hoàn toàn qua phễu lọc cột)
  const [sortBy, setSortBy] = useState('CreatedAt');
  const [sortDir, setSortDir] = useState('desc');
  const [columnFilters, setColumnFilters] = useState({});
  const [menuCol, setMenuCol] = useState(null);
  const [detailLot, setDetailLot] = useState(null);

  useEffect(() => {
    try {
      if (!lowStock) sessionStorage.setItem(filterKey, JSON.stringify({ search, project: selectedProject, category: selectedCategory }));
    } catch { /* Storage may be disabled. */ }
  }, [filterKey, search, selectedProject, selectedCategory, lowStock]);

  // Debounce search 400ms
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Lấy danh sách dự án để render Tab/Sheet lựa chọn
  const { data: projectsData } = useQuery({
    queryKey: ['projectsList'],
    queryFn: async () => {
      const res = await getProjectsPaginated({ page: 1, limit: 100, search: '' });
      const rows = Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.data?.data)
          ? res.data.data
          : Array.isArray(res)
            ? res
            : [];

      return rows
        .map((p) => {
          const code = (p.ProjectCode || p.projectCode || '').trim();
          const name = (p.ProjectName || p.projectName || '').trim();
          const id = p.ProjectId ?? p.ProjectID ?? p.projectId ?? '';
          const label = code || name || (id ? `Dự án #${id}` : '');
          const value = code || name || String(id);
          return label ? { value, label } : null;
        })
        .filter(Boolean);
    },
    staleTime: 5 * 60 * 1000,
  });

  // Gọi API inventory-lots với filter + sort từ Backend
  const {
    data,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: [
      'inventoryLots',
      lowStock,
      page,
      limit,
      search,
      selectedProject,
      selectedCategory,
      sortBy,
      sortDir,
    ],
    queryFn: async () => {
      const res = await getPaginatedInventoryRnD({
        page,
        pageSize: limit,
        lowStock,
        keyword: search || undefined,
        project: selectedProject === 'All' ? undefined : selectedProject,
        itemCategory: selectedCategory === 'All' ? undefined : selectedCategory,
        sortBy,
        sortOrder: sortDir,
      });
      return res;
    },
    placeholderData: (previousData) => previousData,
    staleTime: 30_000,
  });

  const inventoryLots = useMemo(() => data?.data ?? [], [data?.data]);
  const pagination = data?.pagination ?? {};
  const totalPages = pagination.totalPages ?? 1;
  const totalRows =
    pagination.totalItems ?? pagination.totalCount ?? pagination.totalRows ?? inventoryLots.length;

  const projects = useMemo(() => {
    const map = new Map();
    map.set('All', { value: 'All', label: 'Tất cả' });

    (projectsData || []).forEach((item) => {
      if (item?.value && !map.has(item.value)) {
        map.set(item.value, item);
      }
    });

    inventoryLots.forEach((lot) => {
      const pVal = (lot.ProjectCode || lot.ProjectName || '').trim();
      if (pVal && !map.has(pVal)) {
        map.set(pVal, { value: pVal, label: pVal });
      }
    });

    return Array.from(map.values());
  }, [projectsData, inventoryLots]);

  useEffect(() => {
    if (!isLoading && !isError && data?.success === false) {
      toast.error(data.message || 'Không tải được dữ liệu kho.');
    }
  }, [isLoading, isError, data, toast]);

  // Sắp xếp từ menu phễu kiểu Excel (A→Z / Z→A, Nhỏ→Lớn / Lớn→Nhỏ)
  const handleExcelSort = useCallback((col, dir) => {
    setSortBy(col);
    setSortDir(dir || 'asc');
    setPage(1);
  }, []);

  const handleApplyColumnFilter = useCallback((col, values) => {
    setColumnFilters((prev) => {
      const next = { ...prev };
      if (values === null) delete next[col];
      else next[col] = values;
      return next;
    });
  }, []);

  const handleClearColumnFilter = useCallback((col) => {
    if (!col) {
      setColumnFilters({});
      return;
    }
    setColumnFilters((prev) => {
      const next = { ...prev };
      delete next[col];
      return next;
    });
  }, []);

  // Tính danh sách giá trị riêng biệt (client-side) cho popover lọc kiểu Excel
  const loadColumnValues = useCallback(
    (colKey, queryText = '') => {
      const q = String(queryText || '').trim().toLowerCase();
      const otherEntries = Object.entries(columnFilters).filter(([k]) => k !== colKey);

      const pool = otherEntries.length
        ? inventoryLots.filter((lot) =>
            otherEntries.every(([k, allowed]) => {
              const allowedSet = new Set((allowed || []).map(String));
              return allowedSet.has(getLotFilterValue(lot, k));
            }),
          )
        : inventoryLots;

      const countMap = new Map();
      pool.forEach((lot) => {
        const val = getLotFilterValue(lot, colKey);
        if (q && !val.toLowerCase().includes(q)) return;
        countMap.set(val, (countMap.get(val) || 0) + 1);
      });

      return Array.from(countMap.entries())
        .sort(([a], [b]) => naturalCollator.compare(a, b))
        .map(([value, count]) => ({ value, count }));
    },
    [inventoryLots, columnFilters],
  );

  // Áp dụng bộ lọc cột Excel + sắp xếp
  const displayedLots = useMemo(() => {
    const activeEntries = Object.entries(columnFilters);
    const filtered = activeEntries.length
      ? inventoryLots.filter((lot) =>
          activeEntries.every(([k, allowed]) => {
            const allowedSet = new Set((allowed || []).map(String));
            return allowedSet.has(getLotFilterValue(lot, k));
          }),
        )
      : inventoryLots;

    if (!filtered.length) return filtered;

    return [...filtered].sort((a, b) => {
      const av = getLotSortValue(a, sortBy);
      const bv = getLotSortValue(b, sortBy);
      if (isDateColumn(sortBy) || sortBy === 'CreatedAt') {
        const ad = new Date(av || 0).getTime();
        const bd = new Date(bv || 0).getTime();
        return sortDir === 'desc' ? bd - ad : ad - bd;
      }
      if (isNumericLikeColumn(sortBy)) {
        const an = parseSortableNumber(av);
        const bn = parseSortableNumber(bv);
        if (an !== null && bn !== null) {
          return sortDir === 'desc' ? bn - an : an - bn;
        }
        return 0;
      }
      return sortDir === 'desc'
        ? naturalCollator.compare(String(bv || ''), String(av || ''))
        : naturalCollator.compare(String(av || ''), String(bv || ''));
    });
  }, [inventoryLots, columnFilters, sortBy, sortDir]);

  const activeColumnFilterCount = Object.keys(columnFilters).length;
  const hasAnyFilter =
    lowStock || activeColumnFilterCount > 0 ||
    selectedProject !== 'All' ||
    selectedCategory !== 'All' ||
    Boolean(searchInput.trim());

  const handleResetAllFilters = () => {
    if (lowStock) setParams(previous => {
      previous.delete('lowStock');
      return previous;
    });
    setColumnFilters({});
    setSelectedProject('All');
    setSelectedCategory('All');
    setSearchInput('');
    setSearch('');
    setSortBy('CreatedAt');
    setSortDir('desc');
    setPage(1);
  };

  const handleRefresh = useCallback(() => {
    refetch();
    toast.success('Đã làm mới dữ liệu tồn kho.');
  }, [refetch, toast]);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6">
      {/* ====== Header Card (Clean Enterprise UI) ====== */}
      <div className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 border border-slate-200">
              <Table2 className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="m-0 text-xl font-bold text-slate-900">Inventory Lots{lowStock && ' · Tồn thấp (0–10)'}</h1>
                <span
                  className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {totalRows.toLocaleString('vi-VN')} lô
                </span>
              </div>
              <p className="mt-0.5 mb-0 text-sm text-slate-500">
                Quản lý và theo dõi chi tiết các lô linh kiện tồn kho
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setTraceLot({})} className="rounded-lg bg-sky-900 px-3 py-2 text-sm font-semibold text-white">Truy vết vật tư</button>
            {hasAnyFilter && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>
                  Xóa bộ lọc
                  {activeColumnFilterCount > 0 ? ` (${activeColumnFilterCount})` : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRefresh}
              disabled={isFetching}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Bộ lọc dự án (Pills) + Category + Search */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {projects.map((proj) => (
              <button
                key={proj.value}
                type="button"
                onClick={() => {
                  setSelectedProject(proj.value);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer border ${
                  selectedProject === proj.value
                    ? 'border-[#17375E] bg-[#17375E] text-white shadow-2xs'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100'
                }`}
              >
                {proj.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 [color-scheme:light] focus:border-[#C8102E] focus:outline-none focus:ring-1 focus:ring-[#C8102E]"
            >
              <option value="All">Tất cả nhóm (Category)</option>
              <option value="NVL">NVL</option>
              <option value="HTCC">HTCC</option>
              <option value="CAP">CAP</option>
              <option value="TRAY">TRAY</option>
              <option value="SMT">SMT</option>
              <option value="SPARE_PART">SPARE_PART</option>
              <option value="TONG_TON">TONG_TON</option>
            </select>

            <div className="relative flex-1 min-w-[240px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Tìm Lot, Project, Vật liệu..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-4 text-sm text-slate-800 focus:border-[#C8102E] focus:outline-none focus:ring-1 focus:ring-[#C8102E]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* ====== Bảng dữ liệu (Sticky Header + Excel Column Filter) ====== */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? (
          <div className="overflow-x-auto">
            <table className="table-fixed w-full min-w-[1250px] border-collapse text-left text-sm">
              <colgroup>
                {LOT_COLUMNS.map((col) => (
                  <col key={col.key} className={col.widthClass} />
                ))}
                <col className="w-[80px]" />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
                  {LOT_COLUMNS.map((col) => (
                    <th
                      key={col.key}
                      className={`px-3 py-3 font-semibold whitespace-nowrap ${col.widthClass} ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                  <th className="sticky right-0 z-10 w-[80px] bg-slate-50 px-2 py-3 text-center font-semibold whitespace-nowrap shadow-[-1px_0_0_0_#e2e8f0]">
                    Chi tiết
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <Skeleton variant="table-row" rows={6} cols={9} />
              </tbody>
            </table>
          </div>
        ) : isError ? (
          <div className="py-12 text-center text-sm text-red-600">
            <AlertTriangle className="mx-auto mb-2 h-6 w-6" />
            Không tải được dữ liệu kho từ server.
          </div>
        ) : displayedLots.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            <div>Không tìm thấy lô hàng nào phù hợp.</div>
            {activeColumnFilterCount > 0 && (
              <button
                type="button"
                onClick={() => handleClearColumnFilter()}
                className="mt-3 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Xóa bộ lọc cột
              </button>
            )}
          </div>
        ) : (
          <div className="max-h-[68vh] overflow-auto">
            <table className="table-fixed w-full min-w-[1250px] border-collapse text-left text-sm">
              <colgroup>
                {LOT_COLUMNS.map((col) => (
                  <col key={col.key} className={col.widthClass} />
                ))}
                <col className="w-[80px]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-slate-50 shadow-[inset_0_-1px_0_0_#e2e8f0]">
                <tr className="text-xs uppercase tracking-wide text-slate-600">
                  {LOT_COLUMNS.map((col) => (
                    <th
                      key={col.key}
                      className={`px-3 py-2.5 font-semibold whitespace-nowrap ${col.widthClass} ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      <ColumnSortHeader
                        column={col.key}
                        label={col.label}
                        sortBy={sortBy}
                        sortDir={sortDir}
                        onSort={handleExcelSort}
                        enableHeaderSort={false}
                        tone="light"
                        filters={columnFilters}
                        onApplyFilter={handleApplyColumnFilter}
                        onClearFilter={handleClearColumnFilter}
                        loadValues={loadColumnValues}
                        menuOpen={menuCol === col.key}
                        onMenuToggle={(next) => setMenuCol(next ? col.key : null)}
                      />
                    </th>
                  ))}
                  <th className="sticky right-0 z-20 w-[80px] bg-slate-50 px-2 py-2.5 text-center font-semibold whitespace-nowrap text-slate-600 shadow-[-1px_0_0_0_#e2e8f0]">
                    Chi tiết
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedLots.map((lot, idx) => {
                  const stockVal = Number(lot.QtyTonKho ?? lot.StockQty ?? 0);
                  const safeStock = Number.isFinite(stockVal) ? stockVal : 0;
                  const lotCodeText = lot.LotId || lot.LotCode || '—';
                  const projectText = lot.ProjectName || lot.Model || '—';
                  const buildText = lot.BuildCode || lot.Build || '';
                  const materialText =
                    lot.MaterialDescription || lot.MaterialName || lot.Material || '—';
                  const driText = lot.DRI || '—';

                  return (
                    <tr
                      key={lot.LotRecordId ?? `${lot.LotCode}-${idx}`}
                      className="group bg-white transition-colors duration-150 hover:bg-slate-50"
                    >
                      <td className="px-3 py-2.5 font-semibold text-slate-800">
                        <button type="button" className="block max-w-full truncate text-sky-800 underline" title={lotCodeText}
                          onClick={() => setTraceLot(lot)}>
                          {lotCodeText}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        <span
                          className="block truncate font-medium text-slate-800"
                          title={buildText ? `${projectText} / ${buildText}` : projectText}
                        >
                          {projectText}
                        </span>
                        {buildText && (
                          <span className="block truncate text-xs text-slate-400" title={buildText}>
                            {buildText}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        <span className="block truncate" title={materialText}>
                          {materialText}
                        </span>
                      </td>
                      <td
                        className="px-3 py-2.5 text-slate-600 whitespace-nowrap"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {formatDate(lot.ReceivedDate || lot.ReceiveDate)}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right text-slate-700 whitespace-nowrap"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {formatInt(lot.ShipmentQty ?? lot.QtyBefore ?? 0)}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right text-slate-700 whitespace-nowrap"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {formatInt(lot.QtyTonKho ?? lot.QtyAfter ?? 0)}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right whitespace-nowrap"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        <span
                          className={`inline-flex min-w-[44px] items-center justify-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getStockBadgeClass(safeStock)}`}
                        >
                          {formatInt(safeStock)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center text-slate-600">
                        <span className="block truncate" title={driText}>
                          {driText}
                        </span>
                      </td>
                      <td className="sticky right-0 z-10 w-[80px] bg-white px-2 py-2.5 text-center whitespace-nowrap shadow-[-1px_0_0_0_#e2e8f0] transition-colors duration-150 group-hover:bg-slate-50">
                        <button
                          type="button"
                          onClick={() => setDetailLot(lot)}
                          title={`Xem đầy đủ (${Object.keys(lot || {}).length} cột)`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 transition hover:border-[#C8102E] hover:bg-rose-50 hover:text-[#C8102E] cursor-pointer"
                        >
                          <Eye size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Thanh phân trang */}
      <WarehousePagination
        page={page}
        totalPages={totalPages}
        totalRows={totalRows}
        pageLimit={limit}
        loading={isFetching}
        onPageChange={setPage}
      />

      {/* Drawer xem chi tiết đầy đủ các trường của lô */}
      {traceLot && <TraceDrawer lot={traceLot} onClose={() => setTraceLot(null)} />}
      {detailLot && (
        <RecordDetailDrawer
          record={detailLot}
          columns={Object.keys(detailLot)}
          title={`Chi tiết lô ${detailLot.LotId || detailLot.LotCode || `#${detailLot.LotRecordId || ''}`}`}
          subtitle={[detailLot.ProjectName || detailLot.Model, detailLot.BuildCode || detailLot.Build]
            .filter(Boolean)
            .join(' · ')}
          onClose={() => setDetailLot(null)}
        />
      )}
    </div>
  );
}

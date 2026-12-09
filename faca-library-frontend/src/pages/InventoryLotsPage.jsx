import { useState, useEffect, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, Table2, AlertTriangle, Search, RefreshCw } from 'lucide-react';
import {
  getPaginatedInventoryRnD,
} from '../services/inventoryService';
import { getProjectsPaginated } from '../services/warehouseService';
import { useToast } from '../hooks/useToast';
import Skeleton from '../components/common/Skeleton';
import WarehousePagination from '../components/warehouse/WarehousePagination';
import RecordDetailModal from '../components/warehouse/RecordDetailModal';
import {
  nextSortDir,
  isDateColumn,
  isNumericLikeColumn,
  parseSortableNumber,
  naturalCollator,
} from '../components/warehouse/warehouseConfig';
import '../styles/InventoryTransactionsPage.css';

export default function InventoryLotsPage() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [limit] = useState(50);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedProject, setSelectedProject] = useState('All');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sortBy, setSortBy] = useState('CreatedAt');
  const [sortDir, setSortDir] = useState('desc');
  const [detailLot, setDetailLot] = useState(null);

  // Debounce search 400ms để tránh gọi API liên tục khi gõ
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
      // Hỗ trợ cả 2 kiểu response: { data: [...] } hoặc axios response { data: { data: [...] } }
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
    isError,
    refetch,
  } = useQuery({
    queryKey: [
      'inventoryLots',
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
  const totalRows = pagination.totalItems ?? pagination.totalCount ?? pagination.totalRows ?? inventoryLots.length;

  // Tổng hợp danh sách Tab/Sheet: gộp từ API Projects + các Project đang có trong dữ liệu lots (tránh bị thiếu tab)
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

  // Xử lý khi dữ liệu tải xong → thông báo toast
  useEffect(() => {
    if (!isLoading && !isError && data?.success === false) {
      toast.error(data.message || 'Không tải được dữ liệu kho.');
    }
  }, [isLoading, isError, data, toast]);

  const handleSort = useCallback((col) => {
    const nextDir = nextSortDir(col, sortBy, sortDir);
    setSortBy(col);
    setSortDir(nextDir);
    setPage(1);
  }, [sortBy, sortDir]);

  const handleRefresh = useCallback(() => {
    refetch();
    toast.success('Đã làm mới dữ liệu tồn kho.');
  }, [refetch, toast]);

  const formatDate = (value) => {
    if (!value) return '-';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('vi-VN');
  };

  // Sắp xếp client-side nếu backend chưa áp (fallback), ưu tiên bản ghi mới chỉnh sửa/tạo lên đầu
  const sortedLots = useMemo(() => {
    if (!inventoryLots.length) return inventoryLots;
    return [...inventoryLots].sort((a, b) => {
      const av = a[sortBy] ?? (sortBy === 'CreatedAt' ? a.UpdatedAt || a.CreateDate || a.LotRecordId : undefined);
      const bv = b[sortBy] ?? (sortBy === 'CreatedAt' ? b.UpdatedAt || b.CreateDate || b.LotRecordId : undefined);
      if (isDateColumn(sortBy)) {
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
  }, [inventoryLots, sortBy, sortDir]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      {/* Header + Search + Refresh */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
            <Table2 className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-xl font-bold text-slate-800">Inventory Lots</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Quản lý lô tồn kho chuẩn hóa từ dbo.InventoryLots
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 w-full">
          {/* Tab/Sheet chọn Dự án */}
          <div className="flex flex-wrap gap-1.5">
            {projects.map((proj) => (
              <button
                key={proj.value}
                type="button"
                onClick={() => {
                  setSelectedProject(proj.value);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                  selectedProject === proj.value
                    ? 'bg-[#17375E] text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {proj.label}
              </button>
            ))}
          </div>

          {/* Bộ lọc nhóm vật tư (ItemCategory từ Core View) */}
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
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

          {/* Thanh tìm kiếm */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm Lot, Project, Vật liệu..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-4 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          {/* Nút làm mới */}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </div>

      {/* Bảng dữ liệu */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {isLoading ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('LotCode')}
                  >
                    Lot Code{' '}
                    {sortBy === 'LotCode' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('ProjectName')}
                  >
                    Dự án / Build{' '}
                    {sortBy === 'ProjectName'
                      ? sortDir === 'asc'
                        ? '↑'
                        : '↓'
                      : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('MaterialDescription')}
                  >
                    Vật liệu (Mô tả){' '}
                    {sortBy === 'MaterialDescription'
                      ? sortDir === 'asc'
                        ? '↑'
                        : '↓'
                      : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('ReceiveDate')}
                  >
                    Ngày nhận{sortBy === 'ReceiveDate' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold text-right cursor-pointer select-none"
                    onClick={() => handleSort('QtyBefore')}
                  >
                    SL trước cấp{' '}
                    {sortBy === 'QtyBefore' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold text-right cursor-pointer select-none"
                    onClick={() => handleSort('QtyAfter')}
                  >
                    SL sau cấp{' '}
                    {sortBy === 'QtyAfter' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold text-right cursor-pointer select-none"
                    onClick={() => handleSort('StockQty')}
                  >
                    Tồn kho{' '}
                    {sortBy === 'StockQty' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th className="px-4 py-3 font-semibold text-center">DRI</th>
                  <th className="px-4 py-3 font-semibold text-center">Chi tiết</th>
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
        ) : sortedLots.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Không tìm thấy lô hàng nào.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('LotCode')}
                  >
                    Lot Code{' '}
                    {sortBy === 'LotCode' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('ProjectName')}
                  >
                    Dự án / Build{' '}
                    {sortBy === 'ProjectName'
                      ? sortDir === 'asc'
                        ? '↑'
                        : '↓'
                      : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('MaterialDescription')}
                  >
                    Vật liệu (Mô tả){' '}
                    {sortBy === 'MaterialDescription'
                      ? sortDir === 'asc'
                        ? '↑'
                        : '↓'
                      : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold cursor-pointer select-none"
                    onClick={() => handleSort('ReceiveDate')}
                  >
                    Ngày nhận{sortBy === 'ReceiveDate' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold text-right cursor-pointer select-none"
                    onClick={() => handleSort('QtyBefore')}
                  >
                    SL trước cấp{' '}
                    {sortBy === 'QtyBefore' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold text-right cursor-pointer select-none"
                    onClick={() => handleSort('QtyAfter')}
                  >
                    SL sau cấp{' '}
                    {sortBy === 'QtyAfter' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th
                    className="px-4 py-3 font-semibold text-right cursor-pointer select-none"
                    onClick={() => handleSort('StockQty')}
                  >
                    Tồn kho{' '}
                    {sortBy === 'StockQty' ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                  </th>
                  <th className="px-4 py-3 font-semibold text-center">DRI</th>
                  <th className="px-4 py-3 font-semibold text-center">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedLots.map((lot, idx) => (
                  <tr
                    key={lot.LotRecordId ?? `${lot.LotCode}-${idx}`}
                    className="transition hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {lot.LotId || lot.LotCode || '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div className="font-medium text-slate-700">
                        {lot.ProjectName || lot.Model}
                      </div>
                      <div className="text-xs text-slate-400">{lot.BuildCode || lot.Build}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {lot.MaterialDescription || lot.MaterialName || lot.Material || '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDate(lot.ReceivedDate || lot.ReceiveDate)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {(lot.ShipmentQty ?? lot.QtyBefore ?? 0).toLocaleString('vi-VN')}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {(lot.QtyTonKho ?? lot.QtyAfter ?? 0).toLocaleString('vi-VN')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          (lot.QtyTonKho ?? lot.StockQty ?? 0) > 0
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-red-100 text-red-600'
                        }`}
                      >
                        {lot.QtyTonKho ?? lot.StockQty ?? 0}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center text-slate-600">
                      {lot.DRI || '-'}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => setDetailLot(lot)}
                        title={`Xem đầy đủ (${Object.keys(lot || {}).length} cột)`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 text-slate-500 transition hover:border-emerald-500 hover:text-emerald-600"
                      >
                        <Eye size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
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
        loading={isLoading}
        onPageChange={setPage}
      />

      {/* Modal chi tiết bản ghi */}
      {detailLot && (
        <RecordDetailModal
          record={detailLot}
          columns={Object.keys(detailLot)}
          title={`Chi tiết lô ${detailLot.LotCode || `#${detailLot.LotRecordId || ''}`}`}
          subtitle={`InventoryLots · ${detailLot.ProjectName || ''} ${detailLot.BuildCode || ''}`.trim()}
          onClose={() => setDetailLot(null)}
        />
      )}
    </div>
  );
}
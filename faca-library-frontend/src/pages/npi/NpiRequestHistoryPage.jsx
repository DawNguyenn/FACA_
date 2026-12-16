import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Table,
  Button,
  Modal,
  Input,
  Select,
  DatePicker,
  Tag,
  Typography,
  Descriptions,
  Timeline,
} from 'antd';
import {
  EyeOutlined,
  SearchOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  ClockCircleFilled,
} from '@ant-design/icons';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  FileSpreadsheet,
  Filter,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { exportToExcel } from '../../utils/exportToExcel';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { canEditWarehouse, canApproveMaterialRequest } from '../../services/authUtils';
import {
  fetchNpiRequests,
  fetchNpiRequestDetail,
  fetchNpiRequestLogs,
} from '../../services/npiRequestService';
import '../../styles/WarehouseForms.css';
import '../../styles/InventoryTransactionsPage.css';
import { useToast } from '../../hooks/useToast';
import { formatVnDate, formatVnDateTime } from '../../utils/vnDateTime';
import { NPI_LINE_COLUMNS, resolveLineModel } from '../../components/npi/npiConfig';
import NpiQuantitySummaryBar from '../../components/npi/NpiQuantitySummaryBar';
import TableSkeleton from '../../components/common/TableSkeleton';

const { Text } = Typography;
const { Option } = Select;

const STATUS_META = {
  PENDING_PM: { label: 'Chờ PM duyệt', color: 'gold', icon: <ClockCircleFilled /> },
  PENDING_WAREHOUSE: {
    label: 'PM đã đồng ý · Chờ Kho xuất',
    color: 'processing',
    icon: <CheckCircleFilled />,
  },
  COMPLETED: {
    label: 'Đã xuất kho · Hoàn tất',
    color: 'success',
    icon: <CheckCircleFilled />,
  },
  REJECTED: { label: 'PM đã từ chối', color: 'error', icon: <CloseCircleFilled /> },
};

const flattenRequestRows = (requestsWithLines) =>
  requestsWithLines.flatMap((req) => {
    const lines = Array.isArray(req.lines) && req.lines.length > 0 ? req.lines : [{}];
    return lines.map((line, idx) => ({
      rowKey: `${req.RequestID}-${line.LineID ?? idx}`,
      requestId: req.RequestID,
      docNo: req.DocNo,
      status: req.Status,
      rejectReason: req.RejectReason || '',
      stt: line.STT ?? idx + 1,
      requestDate: req.RequestDate,
      modelName: resolveLineModel(line),
      modelConfigName: line.ModelConfigName || '-',
      materialDescription:
        line.MaterialDescription || (line.MaterialID ? `Material #${line.MaterialID}` : '-'),
      lgPartNo: line.LG_PartNo || '-',
      config: line.Config || '-',
      lotId: line.LotID || '-',
      quantity: line.Quantity ?? '-',
      unit: line.Unit || 'EA',
      requesterName: req.RequesterName || '-',
      pmStatus:
        req.PmStatus ||
        (req.Status === 'REJECTED'
          ? 'REJECTED'
          : req.Status === 'PENDING_PM'
            ? 'PENDING'
            : 'APPROVED'),
      pmApprovedBy: req.PmApprovedBy || req.PmConfirmedByName || '',
      pmApprovedAt: req.PmApprovedAt || req.PmConfirmedAt || null,
      pmConfirmDisplay:
        req.Status === 'REJECTED'
          ? `Từ chối (${req.PmConfirmedByName || 'PM'})`
          : req.PmConfirmedByName || (req.Status === 'PENDING_PM' ? 'Chờ duyệt' : '-'),
      warehouseStatus:
        req.WarehouseStatus ||
        (req.Status === 'COMPLETED'
          ? 'COMPLETED'
          : req.Status === 'PENDING_WAREHOUSE'
            ? 'PENDING'
            : req.Status === 'REJECTED'
              ? 'REJECTED'
              : 'WAITING_PM'),
      warehouseApprovedBy: req.WarehouseApprovedBy || req.WarehouseStaffName || '',
      warehouseApprovedAt: req.WarehouseApprovedAt || req.WarehouseConfirmedAt || null,
      warehouseStaffDisplay:
        req.WarehouseStaffName || (req.Status === 'PENDING_WAREHOUSE' ? 'Chờ xuất' : '-'),
      rdOpConfirm: req.RdOpConfirm || '-',
      npiLineConfirm: req.NpiLineConfirm || '-',
      remark: req.Remark || '-',
      iqcResult: line.IQC_Result || '-',
    }));
  });

const toDayStartMs = (val) => {
  if (!val) return null;
  const d = typeof val?.toDate === 'function' ? val.toDate() : new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const buildColumns = (onOpenDetail, onCopyText) => [
  {
    title: 'Mã phiếu / Trạng thái',
    key: 'docAndPmStatus',
    width: 235,
    fixed: 'left',
    render: (_, r) => {
      const meta = STATUS_META[r.status] || { label: r.status, color: 'default' };
      return (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {r.docNo ? (
              <button
                type="button"
                onClick={() => onCopyText(r.docNo, 'Mã phiếu')}
                title={`Bấm để sao chép: ${r.docNo}`}
                className="tx-barcode-pill"
              >
                <span className="tx-barcode-text">{r.docNo}</span>
                <Copy size={11} className="tx-barcode-copy-icon" />
              </button>
            ) : (
              <span className="text-slate-400">—</span>
            )}
            <span className="tx-num text-[11px] font-medium text-slate-400">#{r.stt}</span>
          </div>
          <div>
            <Tag color={meta.color} icon={meta.icon} style={{ marginInlineEnd: 0 }}>
              {meta.label}
            </Tag>
          </div>
        </div>
      );
    },
  },
  {
    title: 'Ngày YC',
    dataIndex: 'requestDate',
    key: 'requestDate',
    width: 105,
    render: (v) => <span className="tx-num whitespace-nowrap">{formatVnDate(v, '—')}</span>,
  },
  {
    title: 'Model',
    dataIndex: 'modelName',
    key: 'modelName',
    width: 100,
    render: (v) =>
      v && v !== '-' ? <Tag color="blue" style={{ marginInlineEnd: 0 }}>{v}</Tag> : '—',
  },
  {
    title: 'Model-Config',
    dataIndex: 'modelConfigName',
    key: 'modelConfigName',
    width: 160,
    render: (v) =>
      v && v !== '-' ? (
        <span className="tx-config-badge" title={v}>
          {v}
        </span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  },
  {
    title: 'Vật tư (Material Description)',
    dataIndex: 'materialDescription',
    key: 'materialDescription',
    width: 230,
    ellipsis: true,
  },
  {
    title: 'LG PartNo',
    dataIndex: 'lgPartNo',
    key: 'lgPartNo',
    width: 215,
    render: (v) =>
      v && v !== '-' ? (
        <button
          type="button"
          onClick={() => onCopyText(v, 'LG PartNo')}
          title={`Bấm để sao chép: ${v}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border border-transparent bg-transparent px-1 py-0.5 font-semibold text-slate-800 transition hover:border-slate-200 hover:bg-slate-100 hover:text-[#C8102E] cursor-pointer tx-num"
        >
          <span>{v}</span>
          <Copy size={11} className="opacity-45" />
        </button>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  },
  {
    title: 'Config',
    dataIndex: 'config',
    key: 'config',
    width: 135,
    render: (v) =>
      v && v !== '-' ? (
        <span className="tx-config-badge" title={v}>
          {v}
        </span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  },
  {
    title: 'Lot ID',
    dataIndex: 'lotId',
    key: 'lotId',
    width: 145,
    render: (v) =>
      v && v !== '-' ? (
        <span className="tx-num inline-flex items-center whitespace-nowrap rounded border border-slate-200/90 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
          {v}
        </span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  },
  {
    title: 'Số lượng',
    key: 'quantityWithUnit',
    width: 110,
    align: 'right',
    render: (_, r) => {
      const qtyNum = Number(r.quantity);
      const formatted = Number.isFinite(qtyNum) ? qtyNum.toLocaleString('vi-VN') : r.quantity ?? '—';
      return (
        <span className="tx-num whitespace-nowrap font-semibold text-slate-800">
          {formatted}{' '}
          <span className="text-xs font-normal text-slate-500">{r.unit || 'EA'}</span>
        </span>
      );
    },
  },
  {
    title: 'Người yêu cầu',
    dataIndex: 'requesterName',
    key: 'requesterName',
    width: 150,
    ellipsis: true,
  },
  {
    title: 'Phê duyệt R&D PM',
    key: 'pmApproval',
    width: 205,
    render: (_, r) => {
      if (r.pmStatus === 'REJECTED') {
        return (
          <div>
            <Tag color="error" icon={<CloseCircleFilled />}>PM từ chối</Tag>
            {r.pmApprovedBy && (
              <div className="mt-0.5 text-xs font-medium text-slate-700">{r.pmApprovedBy}</div>
            )}
            {r.rejectReason && (
              <div className="mt-0.5 text-[11px] text-red-600">Lý do: {r.rejectReason}</div>
            )}
            {r.pmApprovedAt && (
              <div className="tx-num text-[11px] text-slate-400">
                {formatVnDateTime(r.pmApprovedAt, '')}
              </div>
            )}
          </div>
        );
      }
      if (r.pmStatus === 'APPROVED') {
        return (
          <div>
            <Tag color="success" icon={<CheckCircleFilled />}>PM đã duyệt</Tag>
            {r.pmApprovedBy && (
              <div className="mt-0.5 text-xs font-medium text-slate-700">{r.pmApprovedBy}</div>
            )}
            {r.pmApprovedAt && (
              <div className="tx-num text-[11px] text-slate-400">
                {formatVnDateTime(r.pmApprovedAt, '')}
              </div>
            )}
          </div>
        );
      }
      return <Tag color="gold" icon={<ClockCircleFilled />}>Chờ PM duyệt</Tag>;
    },
  },
  {
    title: 'Xác nhận Kho (Warehouse)',
    key: 'warehouseApproval',
    width: 195,
    render: (_, r) => {
      if (r.warehouseStatus === 'COMPLETED') {
        return (
          <div>
            <Tag color="success" icon={<CheckCircleFilled />}>Kho đã xuất</Tag>
            {r.warehouseApprovedBy && (
              <div className="mt-0.5 text-xs font-medium text-slate-700">
                {r.warehouseApprovedBy}
              </div>
            )}
            {r.warehouseApprovedAt && (
              <div className="tx-num text-[11px] text-slate-400">
                {formatVnDateTime(r.warehouseApprovedAt, '')}
              </div>
            )}
          </div>
        );
      }
      if (r.warehouseStatus === 'PENDING') {
        return <Tag color="processing" icon={<ClockCircleFilled />}>Chờ Kho xuất</Tag>;
      }
      if (r.warehouseStatus === 'REJECTED') {
        return <Text type="secondary">Đã dừng (PM từ chối)</Text>;
      }
      return <Text type="secondary">Chờ bước PM</Text>;
    },
  },
  {
    title: 'IQC',
    dataIndex: 'iqcResult',
    key: 'iqcResult',
    width: 80,
    align: 'center',
  },
  {
    title: 'Chi tiết',
    key: 'detail',
    width: 108,
    fixed: 'right',
    align: 'center',
    render: (_, r) => (
      <Button
        size="small"
        className="tx-detail-btn"
        icon={<EyeOutlined />}
        onClick={() => onOpenDetail(r.requestId)}
      >
        Lịch sử
      </Button>
    ),
  },
];

export const NpiRequestHistoryPage = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightedRequestId = Number(searchParams.get('id') || 0) || null;
  const isPrivilegedViewer = canEditWarehouse() || canApproveMaterialRequest();

  const [allRows, setAllRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [dateRange, setDateRange] = useState(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);

  const handleCopyText = useCallback(
    async (value, label) => {
      if (!value) return;
      try {
        await navigator.clipboard.writeText(String(value));
        toast.success(`Đã sao chép ${label}: ${value}`);
      } catch {
        toast.info(`${label}: ${value}`);
      }
    },
    [toast],
  );

  // Tải toàn bộ danh sách trong phạm vi phân quyền để KPI luôn chính xác trên 100% tập dữ liệu
  useEffect(() => {
    const controller = new AbortController();
    const loadAll = async () => {
      setLoading(true);
      try {
        const listRes = await fetchNpiRequests({ includeLines: 1 }, { signal: controller.signal });
        const headersWithLines = Array.isArray(listRes.data?.data) ? listRes.data.data : [];
        setAllRows(flattenRequestRows(headersWithLines));
      } catch (err) {
        if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
          toast.error(
            `Không tải được lịch sử yêu cầu: ${err.response?.data?.message || err.message}`,
          );
          setAllRows([]);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    loadAll();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick]);

  // Lọc theo tìm kiếm + khoảng ngày (chưa áp statusFilter) để tính 4 thẻ KPI chính xác
  const baseFilteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const startMs = Array.isArray(dateRange) && dateRange[0] ? toDayStartMs(dateRange[0]) : null;
    const endMs = Array.isArray(dateRange) && dateRange[1] ? toDayStartMs(dateRange[1]) : null;

    const searchFields = [
      'docNo',
      'modelName',
      'modelConfigName',
      'materialDescription',
      'lgPartNo',
      'config',
      'lotId',
      'requesterName',
      'rejectReason',
    ];

    return allRows.filter((r) => {
      if (startMs !== null || endMs !== null) {
        const rowMs = toDayStartMs(r.requestDate);
        if (rowMs === null) return false;
        if (startMs !== null && rowMs < startMs) return false;
        if (endMs !== null && rowMs > endMs) return false;
      }
      if (q && !searchFields.some((f) => String(r[f] || '').toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
  }, [allRows, searchText, dateRange]);

  const kpiCounts = useMemo(() => {
    let pendingGroup = 0;
    let completed = 0;
    let rejected = 0;
    baseFilteredRows.forEach((r) => {
      if (r.status === 'PENDING_PM' || r.status === 'PENDING_WAREHOUSE') pendingGroup += 1;
      else if (r.status === 'COMPLETED') completed += 1;
      else if (r.status === 'REJECTED') rejected += 1;
    });
    return {
      total: baseFilteredRows.length,
      pendingGroup,
      completed,
      rejected,
    };
  }, [baseFilteredRows]);

  // Áp dụng thêm bộ lọc trạng thái cho bảng hiển thị
  const filteredRows = useMemo(() => {
    if (!statusFilter || statusFilter === 'ALL') return baseFilteredRows;
    if (statusFilter === 'PENDING_GROUP') {
      return baseFilteredRows.filter(
        (r) => r.status === 'PENDING_PM' || r.status === 'PENDING_WAREHOUSE',
      );
    }
    return baseFilteredRows.filter((r) => r.status === statusFilter);
  }, [baseFilteredRows, statusFilter]);

  const hasActiveFilter = Boolean(
    statusFilter !== 'ALL' ||
      searchText.trim() ||
      (Array.isArray(dateRange) && (dateRange[0] || dateRange[1])),
  );

  const handleResetFilters = () => {
    setStatusFilter('ALL');
    setSearchText('');
    setDateRange(null);
  };

  const kpiCards = useMemo(
    () => [
      {
        statusKey: 'ALL',
        label: 'Tổng yêu cầu',
        value: kpiCounts.total,
        icon: ClipboardList,
        toneClass: 'tx-kpi-icon--slate',
      },
      {
        statusKey: 'PENDING_GROUP',
        label: 'Chờ duyệt / Chờ xuất',
        value: kpiCounts.pendingGroup,
        icon: Clock,
        toneClass: 'tx-kpi-icon--amber',
      },
      {
        statusKey: 'COMPLETED',
        label: 'Đã xuất kho · Hoàn tất',
        value: kpiCounts.completed,
        icon: CheckCircle2,
        toneClass: 'tx-kpi-icon--emerald',
      },
      {
        statusKey: 'REJECTED',
        label: 'PM đã từ chối',
        value: kpiCounts.rejected,
        icon: XCircle,
        toneClass: 'tx-kpi-icon--rose',
      },
    ],
    [kpiCounts],
  );

  const openDetailModal = useCallback(
    async (requestId) => {
      setDetailOpen(true);
      setDetailLoading(true);
      setSelectedDetail(null);
      setAuditLogs([]);
      try {
        const [detailRes, logsRes] = await Promise.allSettled([
          fetchNpiRequestDetail(requestId),
          fetchNpiRequestLogs(requestId),
        ]);

        const detailData =
          detailRes.status === 'fulfilled' ? detailRes.value.data?.data || null : null;
        setSelectedDetail(detailData);

        if (logsRes.status === 'fulfilled' && Array.isArray(logsRes.value.data?.data)) {
          setAuditLogs(logsRes.value.data.data);
        } else if (Array.isArray(detailData?.logs)) {
          setAuditLogs(detailData.logs);
        }
      } catch (err) {
        toast.error(`Không tải được chi tiết phiếu: ${err.message}`);
      } finally {
        setDetailLoading(false);
      }
    },
    [toast],
  );

  const handleExportExcel = useCallback(async () => {
    if (exporting) return;
    if (!filteredRows.length) {
      toast.warning('Không có dữ liệu phù hợp bộ lọc để xuất Excel.');
      return;
    }
    setExporting(true);
    try {
      const cols = [
        { key: 'docNo', label: 'Mã phiếu' },
        { key: 'statusLabel', label: 'Trạng thái' },
        { key: 'requestDate', label: 'Ngày yêu cầu' },
        { key: 'modelName', label: 'Model' },
        { key: 'modelConfigName', label: 'Model-Config' },
        { key: 'materialDescription', label: 'Vật tư (Material Description)' },
        { key: 'lgPartNo', label: 'LG PartNo' },
        { key: 'config', label: 'Config' },
        { key: 'lotId', label: 'Lot ID' },
        { key: 'qtyUnit', label: 'Số lượng' },
        { key: 'requesterName', label: 'Người yêu cầu' },
        { key: 'pmConfirmDisplay', label: 'R&D PM Confirm' },
        { key: 'warehouseStaffDisplay', label: 'R&D Warehouse Staff' },
        { key: 'rejectReason', label: 'Lý do từ chối' },
        { key: 'iqcResult', label: 'IQC Result' },
      ];
      const exportRows = filteredRows.map((r) => ({
        ...r,
        statusLabel: STATUS_META[r.status]?.label || r.status || '',
        requestDate: formatVnDate(r.requestDate, ''),
        qtyUnit: `${r.quantity ?? ''} ${r.unit || 'EA'}`.trim(),
      }));
      const { fileName, count } = await exportToExcel({
        filenamePrefix: 'Lich_Su_Phieu_NPI',
        sheetName: 'NPI_History',
        columns: cols,
        rows: exportRows,
      });
      toast.success(`Đã xuất ${count} dòng ra file ${fileName}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể xuất file Excel.');
    } finally {
      setExporting(false);
    }
  }, [exporting, filteredRows, toast]);

  const columns = useMemo(
    () => buildColumns(openDetailModal, handleCopyText),
    [openDetailModal, handleCopyText],
  );

  useEffect(() => {
    if (!highlightedRequestId) return undefined;
    const timer = window.setTimeout(() => {
      openDetailModal(highlightedRequestId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [highlightedRequestId, openDetailModal]);

  return (
    <div className="tx-page">
      {!isPrivilegedViewer && (
        <div className="tx-personal-banner">
          Bạn đang xem danh sách phiếu yêu cầu và lịch sử giao dịch của cá nhân bạn.
        </div>
      )}

      {/* ====== 1. PAGE HEADER RIÊNG (CHUẨN ENTERPRISE UI) ====== */}
      <header className="tx-page-header">
        <div className="tx-header-left">
          <div className="tx-title-group">
            <span className="tx-title-icon">
              <History size={18} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="tx-title">Lịch sử yêu cầu cấp phát vật tư - Kho NPI</h1>
                <span className="tx-count-badge tx-num">
                  {filteredRows.length.toLocaleString('vi-VN')} bản ghi
                </span>
              </div>
              <p className="mt-0.5 mb-0 text-xs text-slate-500">
                Theo dõi trạng thái duyệt PM, lý do từ chối và lịch sử xuất kho đối chiếu.
              </p>
            </div>
          </div>
        </div>

        <div className="tx-header-actions">
          <button
            type="button"
            onClick={() => navigate('/warehouse/material-issuance')}
            className="tx-action-btn tx-action-btn--primary"
          >
            <Plus size={15} />
            <span>Tạo phiếu mới</span>
          </button>
          <button
            type="button"
            disabled={exporting || loading || filteredRows.length === 0}
            onClick={handleExportExcel}
            className="tx-action-btn tx-action-btn--neutral"
          >
            <FileSpreadsheet size={15} />
            <span>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => setReloadTick((t) => t + 1)}
            className="tx-action-btn tx-action-btn--neutral"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </header>

      {/* ====== 2. KHUNG BỘ LỌC ĐỘC LẬP ====== */}
      <section className="tx-filter-card" aria-label="Bộ lọc phiếu yêu cầu NPI">
        <div className="tx-filter-header">
          <Filter size={13} />
          <span>Bộ lọc</span>
        </div>

        <div
          className="tx-filter-row-2"
          style={{
            marginTop: 0,
            gridTemplateColumns: 'minmax(240px, 1.8fr) minmax(200px, 1.1fr) minmax(250px, 1.1fr) auto',
          }}
        >
          <div className="tx-field">
            <label className="tx-label">Tìm kiếm</label>
            <Input
              allowClear
              className="tx-control"
              prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
              placeholder="Tìm mã phiếu, vật tư, PartNo, Lot ID, người yêu cầu..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>

          <div className="tx-field">
            <label className="tx-label">Trạng thái</label>
            <Select
              className="tx-control"
              value={statusFilter}
              onChange={setStatusFilter}
            >
              <Option value="ALL">Tất cả trạng thái</Option>
              <Option value="PENDING_GROUP">Chờ duyệt / Chờ xuất</Option>
              <Option value="PENDING_PM">Chờ PM duyệt</Option>
              <Option value="PENDING_WAREHOUSE">PM đã đồng ý · Chờ Kho xuất</Option>
              <Option value="COMPLETED">Đã xuất kho · Hoàn tất</Option>
              <Option value="REJECTED">PM đã từ chối</Option>
            </Select>
          </div>

          <div className="tx-field">
            <label className="tx-label">Ngày yêu cầu</label>
            <DatePicker.RangePicker
              className="tx-control tx-range-picker"
              value={dateRange}
              onChange={(vals) => setDateRange(vals)}
              placeholder={['Từ ngày', 'Đến ngày']}
              disabledDate={(current) => current && current.valueOf() > Date.now()}
            />
          </div>

          <div className="tx-field tx-field--reset">
            <button
              type="button"
              onClick={handleResetFilters}
              disabled={!hasActiveFilter}
              className="tx-reset-btn"
            >
              <RotateCcw size={13} />
              <span>Xóa bộ lọc</span>
            </button>
          </div>
        </div>
      </section>

      {/* ====== 3. DẢI 4 THẺ KPI TƯƠNG TÁC ====== */}
      <section className="tx-kpi-strip" aria-label="Thống kê yêu cầu cấp phát NPI">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const isActive =
            statusFilter === card.statusKey ||
            (card.statusKey === 'PENDING_GROUP' &&
              (statusFilter === 'PENDING_PM' || statusFilter === 'PENDING_WAREHOUSE'));
          return (
            <button
              key={card.statusKey}
              type="button"
              onClick={() => setStatusFilter(card.statusKey)}
              aria-pressed={isActive}
              className={`tx-kpi-card ${isActive ? 'is-active' : ''}`}
            >
              <div className="tx-kpi-copy">
                <span className="tx-kpi-label" title={card.label}>
                  {card.label}
                </span>
                {loading && allRows.length === 0 ? (
                  <span className="tx-kpi-skeleton" />
                ) : (
                  <span className="tx-kpi-value tx-num">
                    {card.value.toLocaleString('vi-VN')}
                  </span>
                )}
              </div>
              <span className={`tx-kpi-icon ${card.toneClass}`}>
                <Icon size={18} strokeWidth={1.9} />
              </span>
            </button>
          );
        })}
      </section>

      {/* ====== 4. BẢNG DỮ LIỆU (STICKY HEADER + FIXED RIGHT CHI TIẾT) ====== */}
      <div className="tx-card">
        <div className="tx-table-container">
          {loading && filteredRows.length === 0 ? (
            <TableSkeleton rows={6} cols={6} />
          ) : (
            <Table
              rowKey="rowKey"
              columns={columns}
              dataSource={filteredRows}
              loading={loading}
              size="small"
              sticky
              scroll={{ x: 'max-content', y: 'calc(100vh - 340px)' }}
              onRow={(record) => ({
                'data-record-id': String(record.requestId),
              })}
              rowClassName={(record) =>
                highlightedRequestId && Number(record.requestId) === highlightedRequestId
                  ? 'bg-rose-50'
                  : ''
              }
              pagination={{ pageSize: 20, showSizeChanger: true }}
              locale={{ emptyText: 'Chưa có yêu cầu cấp phát NPI nào.' }}
            />
          )}
        </div>
      </div>

      {/* ====== MODAL CHI TIẾT & LỊCH SỬ ĐỐI CHIẾU ====== */}
      <Modal
        title={
          selectedDetail?.DocNo
            ? `Chi tiết & Lịch sử đối chiếu: ${selectedDetail.DocNo}`
            : 'Chi tiết & Lịch sử đối chiếu phiếu'
        }
        open={detailOpen}
        onCancel={() => setDetailOpen(false)}
        footer={[
          <Button key="close" type="primary" onClick={() => setDetailOpen(false)}>
            Đóng
          </Button>,
        ]}
        width={1040}
        style={{ maxWidth: '96vw' }}
      >
        {detailLoading ? (
          <div style={{ padding: 24, textAlign: 'center' }}>Đang tải dữ liệu đối chiếu...</div>
        ) : !selectedDetail ? (
          <div style={{ padding: 24, textAlign: 'center' }}>Không tìm thấy chi tiết phiếu.</div>
        ) : (
          <>
            <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Mã phiếu">
                {selectedDetail.DocNo ? (
                  <button
                    type="button"
                    onClick={() => handleCopyText(selectedDetail.DocNo, 'Mã phiếu')}
                    className="tx-barcode-pill"
                  >
                    <span className="tx-barcode-text">{selectedDetail.DocNo}</span>
                    <Copy size={11} className="tx-barcode-copy-icon" />
                  </button>
                ) : (
                  '—'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái hiện tại">
                <Tag color={STATUS_META[selectedDetail.Status]?.color || 'default'}>
                  {STATUS_META[selectedDetail.Status]?.label || selectedDetail.Status}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Người gửi (R&D DRI)">
                {selectedDetail.RequesterName || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày yêu cầu">
                <span className="tx-num">{formatVnDate(selectedDetail.RequestDate, '—')}</span>
              </Descriptions.Item>
              <Descriptions.Item label="Xác nhận của R&D PM">
                {selectedDetail.Status === 'REJECTED' ? (
                  <Text type="danger">
                    Từ chối bởi {selectedDetail.PmConfirmedByName || '—'} (
                    {formatVnDateTime(selectedDetail.PmConfirmedAt, '—')})
                  </Text>
                ) : selectedDetail.PmConfirmedByName ? (
                  <Text type="success">
                    Đồng ý · Ký tên: {selectedDetail.PmConfirmedByName} (
                    {formatVnDateTime(selectedDetail.PmConfirmedAt, '—')})
                  </Text>
                ) : (
                  'Chờ PM xác nhận'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Lý do từ chối (nếu có)">
                {selectedDetail.Status === 'REJECTED' ? (
                  <Text type="danger">{selectedDetail.RejectReason || '—'}</Text>
                ) : (
                  '—'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="R&D Warehouse Staff">
                {selectedDetail.WarehouseStaffName || '—'}{' '}
                {selectedDetail.WarehouseConfirmedAt
                  ? `(${formatVnDateTime(selectedDetail.WarehouseConfirmedAt, '—')})`
                  : ''}
              </Descriptions.Item>
              <Descriptions.Item label="Xác nhận OP / NPI Line">
                {[
                  selectedDetail.RdOpConfirm ? `OP: ${selectedDetail.RdOpConfirm}` : '',
                  selectedDetail.NpiLineConfirm ? `NPI Line: ${selectedDetail.NpiLineConfirm}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Ghi chú phiếu" span={2}>
                {selectedDetail.Remark || '—'}
              </Descriptions.Item>
            </Descriptions>

            <div style={{ fontWeight: 600, marginBottom: 8 }}>Danh sách vật tư của phiếu</div>
            <Table
              rowKey={(r, idx) => r.LineID ?? r.STT ?? idx}
              columns={NPI_LINE_COLUMNS}
              dataSource={Array.isArray(selectedDetail.lines) ? selectedDetail.lines : []}
              size="small"
              pagination={false}
              scroll={{ x: 'max-content' }}
              style={{ marginBottom: 12 }}
              locale={{ emptyText: 'Phiếu chưa có dòng vật tư.' }}
            />

            <NpiQuantitySummaryBar lines={selectedDetail.lines || []} style={{ marginTop: 0 }} />

            <div style={{ fontWeight: 600, marginBottom: 8 }}>Nhật ký đối chiếu qua các bước</div>
            {auditLogs.length > 0 ? (
              <Timeline
                items={auditLogs.map((log, idx) => ({
                  key: log.LogID ?? idx,
                  color:
                    log.ActionType === 'PM_REJECTED'
                      ? 'red'
                      : log.ActionType === 'WAREHOUSE_COMPLETED'
                        ? 'green'
                        : 'blue',
                  children: (
                    <div>
                      <div>
                        <strong>{log.ActionType}</strong> · Bước:{' '}
                        <span className="tx-config-badge">{log.StepName}</span> ·{' '}
                        <Text type="secondary" className="tx-num">
                          {formatVnDateTime(log.CreatedAt, '—')}
                        </Text>
                      </div>
                      <div>
                        Người thao tác: <strong>{log.ActorName || '—'}</strong> (
                        {log.ActorRole || '—'})
                        {log.SignatureText ? ` · Chữ ký: "${log.SignatureText}"` : ''}
                      </div>
                      {log.Note && <div>Ghi chú: {log.Note}</div>}
                      {log.RejectReason && (
                        <div>
                          <Text type="danger">Lý do từ chối: {log.RejectReason}</Text>
                        </div>
                      )}
                    </div>
                  ),
                }))}
              />
            ) : (
              <Text type="secondary">
                Chưa có bản ghi đối chiếu nào. (Có thể do phiếu này được tạo trước khi hệ thống ghi
                nhật ký.)
              </Text>
            )}
          </>
        )}
      </Modal>
    </div>
  );
};

export default NpiRequestHistoryPage;

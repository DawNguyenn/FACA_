import DataTable from '../../components/common/DataTable';
import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Table,
  Button,
  Select,
  Tag,
  Modal,
  Input,
  InputNumber,
  DatePicker,
  Descriptions,
  AutoComplete,
} from 'antd';
import {
  CheckCircleOutlined,
  EyeOutlined,
  CloseCircleOutlined,
  SendOutlined,
} from '@ant-design/icons';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  FileSpreadsheet,
  Filter,
  FlaskConical,
  History,
  Package,
  PackageSearch,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  fetchLabPickingRequests,
  fetchLabPickingRequestDetail,
  updateLabPickingRequest,
  deliverLabPickingRequest,
} from '../../services/labService';
import { canEditWarehouse } from '../../services/authUtils';
import useLabModelConfigOptions from '../../hooks/useLabModelConfigOptions';
import { filterOptionByText } from '../../utils/filterHelpers';
import { formatDateParam } from '../../utils/vnDateTime';
import { exportToExcel } from '../../utils/exportToExcel';
import { useToast } from '../../hooks/useToast';
import { emitNotificationsRefresh } from '../../services/notificationService';
import '../../styles/InventoryTransactionsPage.css';

const { Option } = Select;

const SAMPLE_TYPE_OPTIONS = [
  { value: 'Module', label: 'Module' },
  { value: 'Cube', label: 'Cube' },
  { value: 'Filter', label: 'Filter' },
];

const getStatusMeta = (areaLabel) => ({
  PENDING: { label: 'Chờ nhặt', color: 'gold' },
  IN_PROGRESS: { label: 'Đang nhặt', color: 'blue' },
  DELIVERED: { label: `Đã bàn giao ${areaLabel}`, color: 'cyan' },
  COMPLETED: { label: 'Hoàn tất', color: 'green' },
  REJECTED: { label: 'Đã từ chối', color: 'red' },
  CANCELLED: { label: 'Đã hủy', color: 'default' },
});

const extractLineField = (row, keys) => {
  const lines = Array.isArray(row.Lines) ? row.Lines : [];
  const first = lines[0] || {};
  for (const k of keys) {
    if (row[k]) return String(row[k]).trim();
    if (first[k]) return String(first[k]).trim();
  }
  return '';
};

export const LabPickingManager = ({ moduleType = 'LAB' }) => {
  const isLeftover = String(moduleType || 'LAB').toUpperCase() === 'LEFTOVER';
  const areaLabel = isLeftover ? 'LeftOver' : 'Lab';
  const pageTitle = isLeftover ? 'Quản lý nhặt mẫu LeftOver' : 'Quản lý nhặt mẫu Lab';
  const backLabel = isLeftover ? 'Quay lại LeftOver-View' : 'Quay lại Lab-View';
  const viewPath = isLeftover ? '/leftover-view' : '/lab-view';
  const historyPath = isLeftover ? '/leftover/transactions' : '/warehouse/transactions';
  const refreshEvent = isLeftover ? 'leftover:updated' : 'lab:updated';
  const statusMeta = useMemo(() => getStatusMeta(areaLabel), [areaLabel]);

  const toast = useToast();
  const navigate = useNavigate();
  const canApprove = canEditWarehouse();

  const [requests, setRequests] = useState([]);
  const [serverSummary, setServerSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [filters, setFilters] = useState({
    status: 'all',
    sampleType: '',
    model: '',
    config: '',
    keyword: new URLSearchParams(window.location.search).get('q') || '',
    startDate: null,
    endDate: null,
  });

  const { models, configs } = useLabModelConfigOptions();

  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
    total: 0,
  });

  const [selectedRequest, setSelectedRequest] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [lineConfirmQty, setLineConfirmQty] = useState({});
  const [totalConfirmQty, setTotalConfirmQty] = useState(0);

  const handleCopyBarcode = useCallback(
    async (code) => {
      if (!code) return;
      try {
        await navigator.clipboard.writeText(String(code));
        toast.success(`Đã sao chép Barcode: ${code}`);
      } catch {
        toast.info(`Barcode: ${code}`);
      }
    },
    [toast],
  );

  const { current: pageCurrent, pageSize } = pagination;

  useEffect(() => {
    const controller = new AbortController();
    const loadPicking = async () => {
      setLoading(true);
      try {
        const res = await fetchLabPickingRequests(
          {
            moduleType: isLeftover ? 'LEFTOVER' : 'LAB',
            status: filters.status || 'all',
            sampleType: filters.sampleType || undefined,
            model: filters.model.trim() || undefined,
            config: filters.config.trim() || undefined,
            keyword: filters.keyword.trim() || undefined,
            startDate: formatDateParam(filters.startDate),
            endDate: formatDateParam(filters.endDate),
            page: pageCurrent,
            limit: pageSize,
          },
          { signal: controller.signal },
        );

        if (res.data?.success) {
          const rows = Array.isArray(res.data.data) ? res.data.data : [];
          setRequests(
            rows.map((r, idx) => ({
              ...r,
              id: r.id ?? r.PickingRequestID ?? idx + 1,
            })),
          );
          setPagination((prev) => ({
            ...prev,
            current: res.data.pagination?.currentPage || prev.current,
            pageSize: res.data.pagination?.limit || prev.pageSize,
            total: res.data.pagination?.totalRows ?? rows.length,
          }));
          setServerSummary(res.data.summary || null);
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        console.error(`Lỗi tải danh sách yêu cầu nhặt mẫu ${areaLabel}:`, err?.message || err);
        toast.error(`Không thể tải danh sách yêu cầu nhặt mẫu ${areaLabel}`);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    loadPicking();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isLeftover,
    reloadTick,
    pageCurrent,
    pageSize,
    filters.status,
    filters.sampleType,
    filters.model,
    filters.config,
    filters.keyword,
    filters.startDate,
    filters.endDate,
  ]);

  // Fallback lọc client-side nếu server cũ chưa hỗ trợ đầy đủ filter
  const filteredRequests = useMemo(() => {
    const kw = filters.keyword.trim().toLowerCase();
    const modelKw = filters.model.trim().toLowerCase();
    const configKw = filters.config.trim().toLowerCase();
    return requests.filter((row) => {
      if (
        filters.sampleType &&
        String(row.sampleType || row.SampleType || '').toLowerCase() !==
          filters.sampleType.toLowerCase()
      ) {
        return false;
      }
      const rowModel = extractLineField(row, ['ModelName', 'Model', 'modelName']);
      if (modelKw && !rowModel.toLowerCase().includes(modelKw)) return false;

      const rowConfig = extractLineField(row, ['Config', 'config']);
      if (configKw && !rowConfig.toLowerCase().includes(configKw)) return false;

      if (kw) {
        const barcode = extractLineField(row, ['Barcode', 'barcode']);
        const vcm = extractLineField(row, ['VCM_ID', 'vcmId', 'vcm_id']);
        const hay = `${row.refNo || row.RefNo || ''} ${row.requesterName || row.RequesterName || ''} ${barcode} ${vcm} ${rowModel} ${rowConfig}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [requests, filters.sampleType, filters.model, filters.config, filters.keyword]);

  const hasActiveFilter = Boolean(
    (filters.status && filters.status !== 'all') ||
      filters.sampleType ||
      filters.model.trim() ||
      filters.config.trim() ||
      filters.keyword.trim() ||
      filters.startDate ||
      filters.endDate,
  );

  // Số liệu 4 thẻ KPI: ưu tiên summary toàn bộ tập dữ liệu từ server
  const kpiCounts = useMemo(() => {
    if (serverSummary) {
      return {
        total: Number(serverSummary.total ?? 0),
        pending: Number(serverSummary.pending ?? 0),
        inProgress: Number(serverSummary.inProgress ?? 0),
        delivered: Number(serverSummary.delivered ?? 0),
      };
    }
    let pending = 0;
    let inProgress = 0;
    let delivered = 0;
    requests.forEach((row) => {
      const st = String(row.status || row.Status || '').toUpperCase();
      if (st === 'PENDING') pending += 1;
      else if (st === 'IN_PROGRESS') inProgress += 1;
      else if (st === 'DELIVERED' || st === 'COMPLETED') delivered += 1;
    });
    return {
      total: pagination.total || requests.length,
      pending,
      inProgress,
      delivered,
    };
  }, [serverSummary, requests, pagination.total]);

  const kpiCards = useMemo(
    () => [
      {
        statusKey: 'all',
        label: 'Tổng yêu cầu',
        value: kpiCounts.total,
        icon: ClipboardList,
        toneClass: 'tx-kpi-icon--slate',
      },
      {
        statusKey: 'PENDING',
        label: 'Chờ nhặt',
        value: kpiCounts.pending,
        icon: Clock,
        toneClass: 'tx-kpi-icon--amber',
      },
      {
        statusKey: 'IN_PROGRESS',
        label: 'Đang nhặt',
        value: kpiCounts.inProgress,
        icon: PackageSearch,
        toneClass: 'tx-kpi-icon--blue',
      },
      {
        statusKey: 'DELIVERED',
        label: `Đã bàn giao ${areaLabel}`,
        value: kpiCounts.delivered,
        icon: CheckCircle2,
        toneClass: 'tx-kpi-icon--emerald',
      },
    ],
    [kpiCounts, areaLabel],
  );

  const onFilterChange = (field, value) => {
    setFilters((prev) => ({ ...prev, [field]: value ?? '' }));
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  const onDateChange = (dates) => {
    if (Array.isArray(dates) && dates.length === 2) {
      setFilters((prev) => ({
        ...prev,
        startDate: dates[0] || null,
        endDate: dates[1] || null,
      }));
    } else {
      setFilters((prev) => ({ ...prev, startDate: null, endDate: null }));
    }
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  const handleResetFilters = () => {
    setFilters({
      status: 'all',
      sampleType: '',
      model: '',
      config: '',
      keyword: '',
      startDate: null,
      endDate: null,
    });
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  const handleExportExcel = async () => {
    if (exporting) return;
    if (!filteredRequests.length) {
      toast.warning('Không có dữ liệu phù hợp bộ lọc để xuất Excel.');
      return;
    }
    setExporting(true);
    try {
      const cols = [
        { key: 'refNo', label: 'Mã phiếu' },
        { key: 'statusLabel', label: 'Trạng thái' },
        { key: 'requesterName', label: 'Kỹ sư yêu cầu' },
        { key: 'sampleType', label: 'Loại mẫu' },
        { key: 'modelName', label: 'Model' },
        { key: 'barcode', label: 'Barcode' },
        { key: 'config', label: 'Config' },
        { key: 'quantity', label: 'SL yêu cầu' },
        { key: 'confirmedQty', label: 'SL đã nhặt' },
        { key: 'createdAtStr', label: 'Ngày tạo' },
      ];
      const exportRows = filteredRequests.map((r) => {
        const st = String(r.status || r.Status || 'PENDING').toUpperCase();
        const rawDate = r.createdAt || r.CreatedAt;
        const d = rawDate ? new Date(rawDate) : null;
        return {
          refNo: r.refNo || r.RefNo || '',
          statusLabel: statusMeta[st]?.label || st,
          requesterName: r.requesterName || r.RequesterName || '',
          sampleType: r.sampleType || r.SampleType || '',
          modelName: extractLineField(r, ['ModelName', 'Model', 'modelName']),
          barcode: extractLineField(r, ['Barcode', 'barcode']),
          config: extractLineField(r, ['Config', 'config']),
          quantity: Number(r.quantity ?? r.Quantity ?? 0),
          confirmedQty: Number(r.confirmedQty ?? r.ConfirmedQty ?? 0),
          createdAtStr: d && !Number.isNaN(d.getTime()) ? d.toLocaleString('vi-VN') : '',
        };
      });
      const { fileName, count } = await exportToExcel({
        filenamePrefix: isLeftover ? 'Quan_Ly_Nhat_Mau_LeftOver' : 'Quan_Ly_Nhat_Mau_Lab',
        sheetName: isLeftover ? 'LeftOver_Picking' : 'Lab_Picking',
        columns: cols,
        rows: exportRows,
      });
      toast.success(`Đã xuất ${count} dòng ra file ${fileName}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể xuất file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const openPickModal = async (record) => {
    const reqId = record.id ?? record.PickingRequestID;
    let detail = record;

    try {
      const res = await fetchLabPickingRequestDetail(reqId);
      if (res.data?.success && res.data.data) {
        detail = { ...record, ...res.data.data };
      }
    } catch (err) {
      console.error(
        'Không tải được chi tiết phiếu yêu cầu, dùng dữ liệu danh sách:',
        err.message,
      );
    }

    const reqLines = Array.isArray(detail.Lines) ? detail.Lines : [];
    const initialMap = {};
    let sumQty = 0;

    reqLines.forEach((line, idx) => {
      const key = line.id ?? line.PickingLineID ?? idx;
      const defaultQty = Number(line.Quantity ?? 1);
      initialMap[key] = defaultQty;
      sumQty += defaultQty;
    });

    const fallbackTotal =
      reqLines.length > 0 ? sumQty : Number(detail.quantity ?? detail.Quantity ?? 1);

    setSelectedRequest(detail);
    setLineConfirmQty(initialMap);
    setTotalConfirmQty(fallbackTotal);
    setModalOpen(true);
  };

  const handleLineQtyChange = (key, val) => {
    const num = Number(val ?? 0);
    setLineConfirmQty((prev) => {
      const next = { ...prev, [key]: num };
      const nextSum = Object.values(next).reduce((acc, v) => acc + Number(v || 0), 0);
      setTotalConfirmQty(nextSum);
      return next;
    });
  };

  const handleConfirmPick = async () => {
    if (!selectedRequest) return;
    const reqId = selectedRequest.id ?? selectedRequest.PickingRequestID;
    const qtyToConfirm = Number(totalConfirmQty);

    if (Number.isNaN(qtyToConfirm) || qtyToConfirm <= 0) {
      toast.warning('Vui lòng nhập số lượng xác nhận lớn hơn 0');
      return;
    }

    setSubmitting(true);
    try {
      const reqLines = Array.isArray(selectedRequest.Lines) ? selectedRequest.Lines : [];
      const lineDetails = reqLines.map((line, idx) => {
        const key = line.id ?? line.PickingLineID ?? idx;
        const modelVal = line.ModelName ?? line.Model ?? line.modelName ?? null;
        const sampleTypeVal = line.SampleType ?? line.Sample_Type ?? null;
        const vcmVal = line.VCM_ID ?? line.vcmId ?? line.vcm_id ?? null;

        return {
          PickingLineID: line.id ?? line.PickingLineID ?? null,
          MaterialID: line.MaterialID ?? null,
          BuildID: line.BuildID ?? null,
          Sample_Type: sampleTypeVal,
          SampleType: sampleTypeVal,
          Model: modelVal,
          ModelName: modelVal,
          Barcode: line.Barcode ?? null,
          VCM_ID: vcmVal,
          Config: line.Config ?? null,
          LotCode: line.LotCode ?? null,
          ConfirmedQty: Number(lineConfirmQty[key] ?? line.Quantity ?? 1),
        };
      });

      const res = await updateLabPickingRequest(reqId, {
        status: 'IN_PROGRESS',
        confirmedQty: qtyToConfirm,
        Lines: lineDetails,
      });

      if (res.data?.success) {
        toast.success(
          `Đã xác nhận phiếu ${selectedRequest.refNo || selectedRequest.RefNo || reqId} và đồng bộ lên ${isLeftover ? 'Quản lý LeftOver' : 'Lab-View'}`,
        );
        emitNotificationsRefresh();
        window.dispatchEvent(new CustomEvent(refreshEvent));
        setModalOpen(false);
        setSelectedRequest(null);
        setReloadTick((t) => t + 1);
      } else {
        toast.error(res.data?.message || 'Xác nhận nhặt hàng thất bại');
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Lỗi xác nhận nhặt hàng';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeliverToLab = async (record) => {
    const reqId = record.id ?? record.PickingRequestID;
    setSubmitting(true);
    try {
      const res = await deliverLabPickingRequest(reqId);
      if (res.data?.success) {
        toast.success(
          `Đã bàn giao mẫu phiếu ${record.refNo || record.RefNo || reqId} sang ${isLeftover ? 'Quản lý LeftOver' : 'Lab-View'}`,
        );
        emitNotificationsRefresh();
        window.dispatchEvent(new CustomEvent(refreshEvent));
        setModalOpen(false);
        setSelectedRequest(null);
        setReloadTick((t) => t + 1);
      } else {
        toast.error(res.data?.message || `Bàn giao mẫu sang ${areaLabel} thất bại`);
      }
    } catch (err) {
      toast.error(
        err.response?.data?.message || err.message || `Lỗi bàn giao mẫu sang ${areaLabel}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async (record) => {
    const reqId = record.id ?? record.PickingRequestID;
    setSubmitting(true);
    try {
      await updateLabPickingRequest(reqId, { status: 'REJECTED', confirmedQty: 0 });
      toast.success(`Đã từ chối phiếu ${record.refNo || record.RefNo || reqId}`);
      emitNotificationsRefresh();
      setReloadTick((t) => t + 1);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Không thể từ chối phiếu');
    } finally {
      setSubmitting(false);
    }
  };

  const columns = [
    {
      title: 'Mã phiếu',
      dataIndex: 'refNo',
      key: 'refNo',
      width: 150,
      render: (val, row) => (
        <span className="tx-num font-semibold text-slate-900">
          {val || row.RefNo || '—'}
        </span>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (val, row) => {
        const st = String(val || row.Status || 'PENDING').toUpperCase();
        const cfg = statusMeta[st] || { label: st, color: 'default' };
        return <Tag color={cfg.color}>{cfg.label}</Tag>;
      },
    },
    {
      title: 'Kỹ sư yêu cầu',
      dataIndex: 'requesterName',
      key: 'requesterName',
      width: 160,
      render: (val, row) => val || row.RequesterName || '—',
    },
    {
      title: 'Loại mẫu',
      dataIndex: 'sampleType',
      key: 'sampleType',
      width: 105,
      render: (val, row) => {
        const st = val || row.SampleType;
        return st ? <Tag>{st}</Tag> : '—';
      },
    },
    {
      title: 'Model',
      key: 'modelName',
      width: 120,
      render: (_, row) => extractLineField(row, ['ModelName', 'Model', 'modelName']) || '—',
    },
    {
      title: 'Barcode',
      key: 'barcode',
      width: 185,
      render: (_, row) => {
        const code = extractLineField(row, ['Barcode', 'barcode']);
        if (!code) return <span className="text-slate-400">—</span>;
        return (
          <button
            type="button"
            onClick={() => handleCopyBarcode(code)}
            title={`Bấm để sao chép: ${code}`}
            className="tx-barcode-pill"
          >
            <span className="tx-barcode-text">{code}</span>
            <Copy size={12} className="tx-barcode-copy-icon" />
          </button>
        );
      },
    },
    {
      title: 'Config',
      key: 'config',
      width: 140,
      render: (_, row) => {
        const cfgVal = extractLineField(row, ['Config', 'config']);
        if (!cfgVal) return <span className="text-slate-400">—</span>;
        return (
          <span className="tx-config-badge" title={cfgVal}>
            {cfgVal}
          </span>
        );
      },
    },
    {
      title: 'SL yêu cầu',
      dataIndex: 'quantity',
      key: 'quantity',
      width: 105,
      align: 'right',
      render: (val, row) => (
        <span className="tx-num">{Number(val ?? row.Quantity ?? 0).toLocaleString('vi-VN')}</span>
      ),
    },
    {
      title: 'SL đã nhặt',
      dataIndex: 'confirmedQty',
      key: 'confirmedQty',
      width: 105,
      align: 'right',
      render: (val, row) => (
        <span className="tx-num">
          {Number(val ?? row.ConfirmedQty ?? 0).toLocaleString('vi-VN')}
        </span>
      ),
    },
    {
      title: 'Ngày tạo',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 150,
      render: (val, row) => {
        const raw = val || row.CreatedAt;
        if (!raw) return '—';
        const d = new Date(raw);
        return (
          <span className="tx-num text-xs text-slate-600">
            {Number.isNaN(d.getTime()) ? raw : d.toLocaleString('vi-VN')}
          </span>
        );
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 245,
      fixed: 'right',
      align: 'center',
      render: (_, record) => {
        const st = String(record.status || record.Status || 'PENDING').toUpperCase();
        const isPending = st === 'PENDING';
        const isInProgress = st === 'IN_PROGRESS';

        return (
          <div className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
            {isPending && canApprove ? (
              <button
                type="button"
                onClick={() => openPickModal(record)}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 cursor-pointer"
              >
                <EyeOutlined />
                <span>Nhận nhặt</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openPickModal(record)}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#C8102E] hover:text-[#C8102E] cursor-pointer"
              >
                <EyeOutlined />
                <span>Chi tiết</span>
              </button>
            )}

            {isInProgress && canApprove && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDeliverToLab(record)}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-600 bg-emerald-600 px-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <SendOutlined />
                <span>Bàn giao</span>
              </button>
            )}

            {isPending && canApprove && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleCancelRequest(record)}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-50 cursor-pointer"
              >
                <CloseCircleOutlined />
                <span>Từ chối</span>
              </button>
            )}
          </div>
        );
      },
    },
  ];

  const lineColumns = [
    {
      title: 'Loại mẫu',
      dataIndex: 'SampleType',
      key: 'SampleType',
      render: (val, row) => val || row.Sample_Type || '—',
    },
    {
      title: 'Model',
      dataIndex: 'ModelName',
      key: 'ModelName',
      render: (val, row) => val || row.Model || row.modelName || '—',
    },
    {
      title: 'Barcode',
      dataIndex: 'Barcode',
      key: 'Barcode',
      render: (val, row) => {
        const code = val || row.barcode;
        if (!code) return '—';
        return (
          <button
            type="button"
            onClick={() => handleCopyBarcode(code)}
            className="tx-barcode-pill"
            title={`Bấm để sao chép: ${code}`}
          >
            <span className="tx-barcode-text">{code}</span>
            <Copy size={12} className="tx-barcode-copy-icon" />
          </button>
        );
      },
    },
    {
      title: 'VCM_ID',
      dataIndex: 'VCM_ID',
      key: 'VCM_ID',
      render: (val, row) => (
        <span className="tx-num">{val || row.vcmId || row.vcm_id || '—'}</span>
      ),
    },
    {
      title: 'Config',
      dataIndex: 'Config',
      key: 'Config',
      render: (val, row) => {
        const cfg = val || row.config;
        return cfg ? <span className="tx-config-badge">{cfg}</span> : '—';
      },
    },
    {
      title: 'SL yêu cầu',
      dataIndex: 'Quantity',
      key: 'Quantity',
      align: 'right',
      render: (val) => (
        <span className="tx-num">{Number(val ?? 1).toLocaleString('vi-VN')}</span>
      ),
    },
    {
      title: 'SL thực nhặt',
      key: 'confirmInput',
      align: 'right',
      render: (_, row, idx) => {
        const st = String(
          selectedRequest?.status || selectedRequest?.Status || '',
        ).toUpperCase();
        const key = row.id ?? row.PickingLineID ?? idx;
        if (st !== 'PENDING') {
          return (
            <span className="tx-num">
              {Number(row.ConfirmedQty ?? row.Quantity ?? 1).toLocaleString('vi-VN')}
            </span>
          );
        }
        return (
          <InputNumber
            size="small"
            min={0}
            max={Number(row.Quantity || 999999)}
            step={1}
            value={lineConfirmQty[key] ?? Number(row.Quantity ?? 1)}
            onChange={(val) => handleLineQtyChange(key, val)}
            style={{ width: 88, fontVariantNumeric: 'tabular-nums' }}
          />
        );
      },
    },
  ];

  const selectedStatus = String(
    selectedRequest?.status || selectedRequest?.Status || '',
  ).toUpperCase();
  const isSelectedPending = selectedStatus === 'PENDING';
  const isSelectedInProgress = selectedStatus === 'IN_PROGRESS';
  const TitleIcon = isLeftover ? Package : FlaskConical;

  return (
    <div className="tx-page">
      {/* ====== 1. PAGE HEADER RIÊNG ====== */}
      <header className="tx-page-header">
        <div className="tx-header-left">
          <button
            type="button"
            onClick={() => navigate(viewPath)}
            className="tx-back-btn"
          >
            <ArrowLeft size={14} />
            <span>{backLabel}</span>
          </button>

          <div className="tx-title-group">
            <span className="tx-title-icon">
              <TitleIcon size={18} />
            </span>
            <h1 className="tx-title">{pageTitle}</h1>
            <span className="tx-count-badge tx-num">
              {Number(pagination.total || filteredRequests.length).toLocaleString('vi-VN')} phiếu
            </span>
          </div>
        </div>

        <div className="tx-header-actions">
          <button
            type="button"
            onClick={() => navigate(historyPath)}
            className="tx-action-btn tx-action-btn--primary"
          >
            <History size={15} />
            <span>Lịch sử giao dịch</span>
          </button>
          <button
            type="button"
            disabled={exporting || loading || filteredRequests.length === 0}
            onClick={handleExportExcel}
            className="tx-action-btn tx-action-btn--excel"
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

      {/* ====== 2. KHUNG BỘ LỌC (2 HÀNG CÂN ĐỐI) ====== */}
      <section className="tx-filter-card" aria-label="Bộ lọc yêu cầu nhặt mẫu">
        <div className="tx-filter-header">
          <Filter size={13} />
          <span>Bộ lọc</span>
        </div>

        {/* Hàng 1: Trạng thái | Loại mẫu | Model | Config */}
        <div className="tx-filter-row-1">
          <div className="tx-field">
            <label className="tx-label">Trạng thái</label>
            <Select
              className="tx-control"
              value={filters.status}
              onChange={(val) => onFilterChange('status', val || 'all')}
            >
              <Option value="all">Tất cả trạng thái</Option>
              <Option value="PENDING">Chờ nhặt</Option>
              <Option value="IN_PROGRESS">Đang nhặt</Option>
              <Option value="DELIVERED">Đã bàn giao {areaLabel}</Option>
              <Option value="COMPLETED">Hoàn tất</Option>
              <Option value="REJECTED">Đã từ chối</Option>
              <Option value="CANCELLED">Đã hủy</Option>
            </Select>
          </div>

          <div className="tx-field">
            <label className="tx-label">Loại mẫu</label>
            <Select
              allowClear
              className="tx-control"
              placeholder=""
              value={filters.sampleType || undefined}
              options={SAMPLE_TYPE_OPTIONS}
              onChange={(val) => onFilterChange('sampleType', val || '')}
            />
          </div>

          <div className="tx-field">
            <label className="tx-label">Model</label>
            <AutoComplete
              allowClear
              className="tx-control"
              placeholder=""
              value={filters.model || undefined}
              options={models.map((m) => ({ value: m, label: m }))}
              filterOption={filterOptionByText}
              onChange={(val) => onFilterChange('model', val || '')}
            />
          </div>

          <div className="tx-field">
            <label className="tx-label">Config</label>
            <AutoComplete
              allowClear
              className="tx-control"
              placeholder=""
              value={filters.config || undefined}
              options={configs.map((c) => ({ value: c, label: c }))}
              filterOption={filterOptionByText}
              onChange={(val) => onFilterChange('config', val || '')}
            />
          </div>
        </div>

        {/* Hàng 2: Barcode / VCM_ID | Khoảng thời gian | Xóa bộ lọc */}
        <div
          className="tx-filter-row-2"
          style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(260px, 1.4fr) auto' }}
        >
          <div className="tx-field">
            <label className="tx-label">Barcode / VCM_ID</label>
            <Input
              allowClear
              className="tx-control"
              placeholder=""
              value={filters.keyword}
              onChange={(e) => onFilterChange('keyword', e.target.value)}
            />
          </div>

          <div className="tx-field">
            <label className="tx-label">Khoảng thời gian</label>
            <DatePicker.RangePicker
              className="tx-control tx-range-picker"
              value={
                filters.startDate && filters.endDate
                  ? [filters.startDate, filters.endDate]
                  : null
              }
              onChange={onDateChange}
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
      <section className="tx-kpi-strip" aria-label="Thống kê yêu cầu nhặt mẫu">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const isActive = filters.status === card.statusKey;
          return (
            <button
              key={card.statusKey}
              type="button"
              onClick={() => onFilterChange('status', card.statusKey)}
              aria-pressed={isActive}
              className={`tx-kpi-card ${isActive ? 'is-active' : ''}`}
            >
              <div className="tx-kpi-copy">
                <span className="tx-kpi-label" title={card.label}>
                  {card.label}
                </span>
                {loading && !serverSummary && requests.length === 0 ? (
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

      {/* ====== 4. BẢNG NHẶT MẪU (STICKY HEADER) ====== */}
      <div className="tx-card">
        <div className="tx-table-container">
          <DataTable
            name={"picking." + moduleType}
            rowKey="id"
            dataSource={filteredRequests}
            columns={columns}
            size="middle"
            sticky
            loading={loading}
            pagination={{
              current: pagination.current,
              pageSize: pagination.pageSize,
              total: pagination.total,
              showSizeChanger: true,
            }}
            onChange={(pag) =>
              setPagination((prev) => ({
                ...prev,
                current: pag.current || 1,
                pageSize: pag.pageSize || 20,
              }))
            }
            scroll={{ x: 'max-content', y: 'calc(100vh - 340px)' }}
          />
        </div>
      </div>

      {/* ====== MODAL CHI TIẾT / XÁC NHẬN NHẶT MẪU ====== */}
      <Modal
        title={
          selectedRequest
            ? `Chi tiết yêu cầu: ${selectedRequest.refNo || selectedRequest.RefNo || ''}`
            : 'Chi tiết yêu cầu'
        }
        open={modalOpen}
        width={920}
        onCancel={() => {
          setModalOpen(false);
          setSelectedRequest(null);
        }}
        footer={
          isSelectedPending && canApprove
            ? [
                <Button
                  key="cancel"
                  onClick={() => {
                    setModalOpen(false);
                    setSelectedRequest(null);
                  }}
                >
                  Đóng
                </Button>,
                <Button
                  key="confirm"
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  loading={submitting}
                  onClick={handleConfirmPick}
                >
                  Xác nhận nhặt mẫu
                </Button>,
              ]
            : isSelectedInProgress && canApprove
              ? [
                  <Button
                    key="close"
                    onClick={() => {
                      setModalOpen(false);
                      setSelectedRequest(null);
                    }}
                  >
                    Đóng
                  </Button>,
                  <Button
                    key="deliver"
                    type="primary"
                    icon={<SendOutlined />}
                    loading={submitting}
                    onClick={() => handleDeliverToLab(selectedRequest)}
                  >
                    Bàn giao mẫu sang {areaLabel}
                  </Button>,
                ]
              : [
                  <Button
                    key="close"
                    type="primary"
                    onClick={() => {
                      setModalOpen(false);
                      setSelectedRequest(null);
                    }}
                  >
                    Đóng
                  </Button>,
                ]
        }
      >
        {selectedRequest && (
          <>
            <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Kỹ sư yêu cầu">
                {selectedRequest.requesterName || selectedRequest.RequesterName || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày cần nhận">
                <span className="tx-num">
                  {selectedRequest.requiredDate
                    ? new Date(selectedRequest.requiredDate).toLocaleDateString('vi-VN')
                    : '—'}
                </span>
              </Descriptions.Item>
              <Descriptions.Item label="Ghi chú" span={2}>
                {selectedRequest.remark || selectedRequest.Remark || '—'}
              </Descriptions.Item>
              {isSelectedPending && canApprove && (
                <Descriptions.Item label="Tổng SL xác nhận" span={2}>
                  <InputNumber
                    size="small"
                    min={1}
                    step={1}
                    value={totalConfirmQty}
                    onChange={(val) => setTotalConfirmQty(Number(val ?? 0))}
                    style={{ width: 110, fontVariantNumeric: 'tabular-nums' }}
                  />
                </Descriptions.Item>
              )}
            </Descriptions>

            <Table
              rowKey={(row, i) => row.id ?? row.PickingLineID ?? i}
              size="small"
              pagination={false}
              dataSource={selectedRequest.Lines || []}
              columns={lineColumns}
              scroll={{ x: 'max-content' }}
            />
          </>
        )}
      </Modal>
    </div>
  );
};

export default LabPickingManager;

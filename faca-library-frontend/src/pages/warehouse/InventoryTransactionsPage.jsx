import DataTable from '../../components/common/DataTable';
import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Button,
  Input,
  Select,
  DatePicker,
  Tag,
  AutoComplete,
  Modal,
  Descriptions,
} from 'antd';
import { EyeOutlined } from '@ant-design/icons';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  FileSpreadsheet,
  Filter,
  History,
  PackageSearch,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { exportToExcel } from '../../utils/exportToExcel';
import { useNavigate } from 'react-router-dom';
import { canEditWarehouse, canApproveMaterialRequest } from '../../services/authUtils';
import { fetchInventoryTransactions } from '../../services/labService';
import useLabModelConfigOptions from '../../hooks/useLabModelConfigOptions';
import {
  formatUtcToVnDateTime as formatVietnamDateTime,
  formatDateParam,
} from '../../utils/vnDateTime';
import '../../styles/InventoryTransactionsPage.css';
import { useToast } from '../../hooks/useToast';

const { Option } = Select;

const STATUS_META = {
  PENDING: { label: 'Chờ nhặt', color: 'gold' },
  IN_PROGRESS: { label: 'Đang nhặt', color: 'blue' },
  DELIVERED: { label: 'Đã bàn giao Lab', color: 'cyan' },
  COMPLETED: { label: 'Hoàn tất', color: 'green' },
  CANCELLED: { label: 'Đã hủy', color: 'default' },
  LAB_INBOUND: { label: 'Nhập mẫu mới', color: 'geekblue' },
  LAB_RETURN: { label: 'Trả mẫu về Lab', color: 'purple' },
};

const SAMPLE_TYPE_OPTIONS = ['Module', 'Cube', 'Filter'];

const ANALYSIS_STATUS_VI_MAP = {
  PENDING: { color: 'gold', text: 'Chờ phân tích' },
  IN_PROGRESS: { color: 'processing', text: 'Đang phân tích' },
  DONE: { color: 'success', text: 'Hoàn tất' },
  CLOSED: { color: 'success', text: 'Hoàn tất' },
  HOLD: { color: 'warning', text: 'Tạm giữ' },
};

const normalizeLabStatus = (rawStatus, referenceNo = '') => {
  const upper = String(rawStatus || '').trim().toUpperCase();
  const refUpper = String(referenceNo || '').trim().toUpperCase();

  if (upper === 'LAB_PICKING') return 'PENDING';
  if (upper === 'CONFIRMED' || upper === 'LAB_PICKING_CONFIRMED') return 'IN_PROGRESS';
  if (upper === 'LAB_DELIVERED') return 'DELIVERED';
  if (upper === 'LAB_RETURN' || refUpper.startsWith('LAB-RET') || refUpper.startsWith('LO-RET'))
    return 'LAB_RETURN';
  if (
    upper === 'LAB_INBOUND' ||
    refUpper.startsWith('LAB-NEW') ||
    refUpper.startsWith('LAB-IN') ||
    refUpper.startsWith('LO-IN')
  )
    return 'LAB_INBOUND';
  if (STATUS_META[upper]) return upper;
  return upper || 'PENDING';
};

const resolvePickedQuantity = (row, normalizedStatus) => {
  const reqQty = Number(row.quantity ?? row.Quantity ?? 0);
  const rawConfirmed = row.confirmedQty ?? row.ConfirmedQty;

  if (rawConfirmed !== undefined && rawConfirmed !== null && rawConfirmed !== '') {
    const numConfirmed = Number(rawConfirmed);
    if (!Number.isNaN(numConfirmed)) {
      if (
        numConfirmed === 0 &&
        reqQty > 0 &&
        ['DELIVERED', 'COMPLETED', 'LAB_INBOUND', 'LAB_RETURN'].includes(normalizedStatus)
      ) {
        return reqQty;
      }
      return numConfirmed;
    }
  }

  if (['DELIVERED', 'COMPLETED', 'LAB_INBOUND', 'LAB_RETURN'].includes(normalizedStatus)) {
    return reqQty;
  }

  return 0;
};

export const InventoryTransactionsPage = ({ moduleType = 'LAB' }) => {
  const isLeftover = String(moduleType || 'LAB').toUpperCase() === 'LEFTOVER';
  const areaLabel = isLeftover ? 'LeftOver' : 'Lab';
  const pageTitle = isLeftover ? 'Lịch sử giao dịch LeftOver' : 'Lịch sử giao dịch Kho';
  const backLabel = isLeftover ? 'Quay lại LeftOver-View' : 'Quay lại Lab-View';
  const viewPath = isLeftover ? '/leftover-view' : '/lab-view';
  const managerPath = isLeftover ? '/leftover-picking-manager' : '/lab-picking-manager';

  const toast = useToast();
  const isPrivilegedViewer = canEditWarehouse() || canApproveMaterialRequest();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [selectedRow, setSelectedRow] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [serverSummary, setServerSummary] = useState(null);

  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
    total: 0,
  });

  const [filterValues, setFilterValues] = useState({
    status: 'all',
    modelName: '',
    config: '',
    sampleType: '',
    analysisStatus: '',
    keyword: '',
    startDate: null,
    endDate: null,
  });

  const { models: modelOptions, configs: configOptions } = useLabModelConfigOptions();

  const navigate = useNavigate();
  const { current: pageCurrent, pageSize } = pagination;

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

  useEffect(() => {
    const controller = new AbortController();

    const fetchLabHistory = async () => {
      setLoading(true);
      try {
        const res = await fetchInventoryTransactions(
          {
            moduleType: isLeftover ? 'LEFTOVER' : 'LAB',
            scope: isLeftover ? 'LEFTOVER' : 'LAB',
            targetLocation: isLeftover ? 'LEFTOVER' : 'LAB',
            status:
              filterValues.status && filterValues.status !== 'all'
                ? filterValues.status
                : undefined,
            model: filterValues.modelName.trim() || undefined,
            config: filterValues.config.trim() || undefined,
            sampleType: filterValues.sampleType || undefined,
            analysisStatus: filterValues.analysisStatus || undefined,
            keyword: filterValues.keyword.trim() || undefined,
            barcode: filterValues.keyword.trim() || undefined,
            startDate: formatDateParam(filterValues.startDate),
            endDate: formatDateParam(filterValues.endDate),
            page: pageCurrent,
            limit: pageSize,
          },
          { signal: controller.signal },
        );

        if (res.data?.success) {
          const rows = Array.isArray(res.data.data) ? res.data.data : [];
          setTransactions(
            rows.map((r, idx) => {
              const refNo = r.refNo || r.RefNo || r.referenceNo || r.ReferenceNo || '';
              const rawStatus =
                r.status || r.Status || r.transactionType || r.TransactionType || 'PENDING';
              const normalizedStatus = normalizeLabStatus(rawStatus, refNo);
              const reqQty = Number(r.quantity ?? r.Quantity ?? 0);
              const pickedQty = resolvePickedQuantity(r, normalizedStatus);

              return {
                ...r,
                id: r.id ?? r.PickingRequestID ?? r.TransactionID ?? idx + 1,
                refNo,
                status: normalizedStatus,
                requesterName: r.requesterName || r.RequesterName || r.DRI_FA || '',
                receiverName: r.receiverName || r.ReceiverName || r.Receiver || '',
                sampleType: r.sampleType || r.SampleType || r.Sample_Type || '',
                modelName: r.modelName || r.ModelName || r.Model || r.modelName || '',
                barcode: r.barcode || r.Barcode || '',
                vcmId: r.vcmId || r.VCM_ID || r.vcm_id || '',
                config: r.config ?? r.Config ?? '',
                quantity: reqQty,
                confirmedQty: pickedQty,
                analysisStatus: r.analysisStatus || r.AnalysisStatus || r.Analysis_Status || '',
                transactionDate:
                  r.transactionDate ||
                  r.TransactionDate ||
                  r.createdAt ||
                  r.CreatedAt ||
                  '',
                note: r.note || r.Note || r.remark || r.Remark || '',
                createdByName: r.createdByName || r.CreatedByName || '',
              };
            }),
          );

          setPagination((prev) => ({
            ...prev,
            current: res.data.pagination?.currentPage || res.data.pageNum || prev.current,
            pageSize: res.data.pagination?.limit || res.data.pageSize || prev.pageSize,
            total: res.data.pagination?.totalRows ?? res.data.total ?? rows.length,
          }));
          setServerSummary(res.data.summary || null);
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        console.error(`Lỗi tải lịch sử giao dịch mẫu ${areaLabel}:`, err?.message || err);
        toast.error(`Không thể tải lịch sử giao dịch mẫu ${areaLabel}`);
      } finally {
        setLoading(false);
      }
    };

    fetchLabHistory();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isLeftover,
    reloadTick,
    pageCurrent,
    pageSize,
    filterValues.status,
    filterValues.modelName,
    filterValues.config,
    filterValues.sampleType,
    filterValues.analysisStatus,
    filterValues.keyword,
    filterValues.startDate,
    filterValues.endDate,
  ]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((row) => {
      if (filterValues.status && filterValues.status !== 'all') {
        const rowStatus = normalizeLabStatus(row.status, row.refNo);
        if (rowStatus !== filterValues.status) return false;
      }

      if (
        filterValues.sampleType &&
        String(row.sampleType || '').toLowerCase() !==
          String(filterValues.sampleType).toLowerCase()
      ) {
        return false;
      }

      if (
        filterValues.analysisStatus &&
        String(row.analysisStatus || '').toUpperCase() !==
          String(filterValues.analysisStatus).toUpperCase()
      ) {
        return false;
      }

      const modelKw = filterValues.modelName.trim().toLowerCase();
      if (modelKw && !String(row.modelName || '').toLowerCase().includes(modelKw)) {
        return false;
      }

      const configKw = filterValues.config.trim().toLowerCase();
      if (configKw && !String(row.config || '').toLowerCase().includes(configKw)) {
        return false;
      }

      const kw = filterValues.keyword.trim().toLowerCase();
      if (kw) {
        const hay =
          `${row.refNo || ''} ${row.barcode || ''} ${row.vcmId || ''} ${row.modelName || ''} ${row.config || ''} ${row.requesterName || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }

      return true;
    });
  }, [transactions, filterValues]);

  const hasActiveClientFilter = Boolean(
    (filterValues.status && filterValues.status !== 'all') ||
      filterValues.sampleType ||
      filterValues.analysisStatus ||
      filterValues.modelName.trim() ||
      filterValues.config.trim() ||
      filterValues.keyword.trim() ||
      filterValues.startDate ||
      filterValues.endDate,
  );

  const totalDisplayCount = hasActiveClientFilter
    ? filteredTransactions.length
    : pagination.total;

  // Số liệu 4 thẻ KPI: ưu tiên summary toàn bộ tập dữ liệu từ server (không bị giới hạn theo trang),
  // fallback an toàn từ transactions nếu server cũ chưa trả field summary.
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
    transactions.forEach((row) => {
      const st = normalizeLabStatus(row.status, row.refNo);
      if (st === 'PENDING') pending += 1;
      else if (st === 'IN_PROGRESS') inProgress += 1;
      else if (st === 'DELIVERED') delivered += 1;
    });
    return {
      total: pagination.total || transactions.length,
      pending,
      inProgress,
      delivered,
    };
  }, [serverSummary, transactions, pagination.total]);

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

  const columns = useMemo(
    () => [
      {
        title: 'Trạng thái',
        dataIndex: 'status',
        key: 'status',
        width: 155,
        render: (val, row) => {
          const st = normalizeLabStatus(val || row.Status || row.transactionType, row.refNo);
          const cfg = STATUS_META[st];
          return cfg ? <Tag color={cfg.color}>{cfg.label}</Tag> : <Tag>{st}</Tag>;
        },
      },
      {
        title: 'Kỹ sư yêu cầu',
        dataIndex: 'requesterName',
        key: 'requesterName',
        width: 170,
        render: (val, row) => val || row.RequesterName || row.createdByName || '—',
      },
      {
        title: 'Loại mẫu',
        dataIndex: 'sampleType',
        key: 'sampleType',
        width: 110,
        render: (val, row) => {
          const st = val || row.SampleType || row.Sample_Type;
          return st ? <Tag>{st}</Tag> : '—';
        },
      },
      {
        title: 'Model',
        dataIndex: 'modelName',
        key: 'modelName',
        width: 125,
        render: (val, row) => val || row.ModelName || row.Model || row.modelName || '—',
      },
      {
        title: 'Barcode',
        dataIndex: 'barcode',
        key: 'barcode',
        width: 190,
        render: (val, row) => {
          const code = val || row.Barcode;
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
        dataIndex: 'config',
        key: 'config',
        width: 145,
        render: (val, row) => {
          const cfgVal = val ?? row.Config;
          if (!cfgVal) return <span className="text-slate-400">—</span>;
          return (
            <span className="tx-config-badge" title={String(cfgVal)}>
              {cfgVal}
            </span>
          );
        },
      },
      {
        title: 'SL yêu cầu',
        dataIndex: 'quantity',
        key: 'quantity',
        width: 110,
        align: 'right',
        render: (val, row) => (
          <span className="tx-num">{Number(val ?? row.Quantity ?? 0).toLocaleString('vi-VN')}</span>
        ),
      },
      {
        title: 'SL đã nhặt',
        dataIndex: 'confirmedQty',
        key: 'confirmedQty',
        width: 110,
        align: 'right',
        render: (val, row) => (
          <span className="tx-num">
            {Number(val ?? row.ConfirmedQty ?? 0).toLocaleString('vi-VN')}
          </span>
        ),
      },
      {
        title: 'Thao tác',
        key: 'actions',
        width: 132,
        fixed: 'right',
        align: 'center',
        render: (_, row) => (
          <Button
            size="small"
            className="tx-detail-btn"
            icon={<EyeOutlined />}
            onClick={() => {
              setSelectedRow(row);
              setDetailOpen(true);
            }}
          >
            Xem chi tiết
          </Button>
        ),
      },
    ],
    [handleCopyBarcode],
  );

  const onFilterChange = (value, name) => {
    setFilterValues((prev) => ({ ...prev, [name]: value ?? '' }));
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  const onDateChange = (dates) => {
    if (Array.isArray(dates) && dates.length === 2) {
      setFilterValues((prev) => ({
        ...prev,
        startDate: dates[0] || null,
        endDate: dates[1] || null,
      }));
    } else {
      setFilterValues((prev) => ({ ...prev, startDate: null, endDate: null }));
    }
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  const handleExportExcel = async () => {
    if (exporting) return;
    if (!filteredTransactions.length) {
      toast.warning('Không có dữ liệu phù hợp bộ lọc để xuất Excel.');
      return;
    }
    setExporting(true);
    try {
      const cols = [
        { key: 'refNo', label: 'Mã phiếu' },
        { key: 'statusLabel', label: 'Trạng thái' },
        { key: 'sampleType', label: 'Loại mẫu' },
        { key: 'modelName', label: 'Model' },
        { key: 'barcode', label: 'Barcode' },
        { key: 'vcmId', label: 'VCM ID' },
        { key: 'config', label: 'Config' },
        { key: 'quantity', label: 'SL yêu cầu' },
        { key: 'confirmedQty', label: 'SL đã nhặt' },
        { key: 'requesterName', label: 'Người yêu cầu' },
        { key: 'receiverName', label: 'Người nhận' },
        { key: 'transactionDateStr', label: 'Thời gian' },
        { key: 'note', label: 'Ghi chú' },
      ];
      const exportRows = filteredTransactions.map((r) => {
        const sKey = normalizeLabStatus(r.status || r.Status || r.transactionType, r.refNo);
        return {
          ...r,
          statusLabel: STATUS_META[sKey]?.label || sKey || '',
          transactionDateStr: formatVietnamDateTime(r.transactionDate, ''),
        };
      });
      const { fileName, count } = await exportToExcel({
        filenamePrefix: isLeftover ? 'Lich_Su_Xuat_Nhap_LeftOver' : 'Lich_Su_Xuat_Nhap_Lab',
        sheetName: isLeftover ? 'LeftOver_Transactions' : 'Lab_Transactions',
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

  const handleResetFilters = () => {
    setFilterValues({
      status: 'all',
      modelName: '',
      config: '',
      sampleType: '',
      analysisStatus: '',
      keyword: '',
      startDate: null,
      endDate: null,
    });
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  const selectedStatusKey = selectedRow
    ? normalizeLabStatus(
        selectedRow.status || selectedRow.Status || selectedRow.transactionType,
        selectedRow.refNo,
      )
    : '';
  const selectedAnalysisMeta = selectedRow?.analysisStatus
    ? ANALYSIS_STATUS_VI_MAP[String(selectedRow.analysisStatus).trim().toUpperCase()]
    : null;

  return (
    <div className="tx-page">
      {!isPrivilegedViewer && (
        <div className="tx-personal-banner">
          Bạn đang xem danh sách phiếu yêu cầu và lịch sử giao dịch của cá nhân bạn.
        </div>
      )}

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
              <History size={18} />
            </span>
            <h1 className="tx-title">{pageTitle}</h1>
            <span className="tx-count-badge tx-num">
              {Number(totalDisplayCount || 0).toLocaleString('vi-VN')} bản ghi
            </span>
          </div>
        </div>

        <div className="tx-header-actions">
          {isPrivilegedViewer && (
            <button
              type="button"
              onClick={() => navigate(managerPath)}
              className="tx-action-btn tx-action-btn--primary"
            >
              <ClipboardList size={15} />
              <span>Quản lý nhặt mẫu</span>
            </button>
          )}
          <button
            type="button"
            disabled={exporting || loading || filteredTransactions.length === 0}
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
      <section className="tx-filter-card" aria-label="Bộ lọc giao dịch">
        <div className="tx-filter-header">
          <Filter size={13} />
          <span>Bộ lọc</span>
        </div>

        {/* Hàng 1: Trạng thái | Loại mẫu | Trạng thái phân tích | Model */}
        <div className="tx-filter-row-1">
          <div className="tx-field">
            <label className="tx-label">Trạng thái</label>
            <Select
              className="tx-control"
              value={filterValues.status}
              onChange={(value) => onFilterChange(value || 'all', 'status')}
            >
              <Option value="all">Tất cả trạng thái</Option>
              <Option value="PENDING">Chờ nhặt</Option>
              <Option value="IN_PROGRESS">Đang nhặt</Option>
              <Option value="DELIVERED">Đã bàn giao {areaLabel}</Option>
              <Option value="COMPLETED">Hoàn tất</Option>
              <Option value="CANCELLED">Đã hủy</Option>
              <Option value="LAB_INBOUND">Nhập mẫu mới</Option>
              <Option value="LAB_RETURN">Trả mẫu về {areaLabel}</Option>
            </Select>
          </div>

          <div className="tx-field">
            <label className="tx-label">Loại mẫu</label>
            <Select
              allowClear
              placeholder=""
              className="tx-control"
              value={filterValues.sampleType || undefined}
              onChange={(value) => onFilterChange(value, 'sampleType')}
            >
              {SAMPLE_TYPE_OPTIONS.map((st) => (
                <Option key={st} value={st}>
                  {st}
                </Option>
              ))}
            </Select>
          </div>

          <div className="tx-field">
            <label className="tx-label">Trạng thái phân tích</label>
            <Select
              allowClear
              placeholder=""
              className="tx-control"
              value={filterValues.analysisStatus || undefined}
              onChange={(value) => onFilterChange(value, 'analysisStatus')}
            >
              <Option value="PENDING">Chờ phân tích</Option>
              <Option value="IN_PROGRESS">Đang phân tích</Option>
              <Option value="DONE">Hoàn tất</Option>
              <Option value="HOLD">Tạm giữ</Option>
            </Select>
          </div>

          <div className="tx-field">
            <label className="tx-label">Model</label>
            <AutoComplete
              allowClear
              className="tx-control"
              placeholder=""
              value={filterValues.modelName || undefined}
              onChange={(value) => onFilterChange(value || '', 'modelName')}
              options={modelOptions.map((m) => ({ value: m, label: m }))}
              filterOption={(input, option) =>
                String(option?.value || '').toLowerCase().includes(input.toLowerCase())
              }
            />
          </div>
        </div>

        {/* Hàng 2: Config | Barcode / VCM_ID | Khoảng ngày | Xóa bộ lọc */}
        <div className="tx-filter-row-2">
          <div className="tx-field">
            <label className="tx-label">Config</label>
            <AutoComplete
              allowClear
              className="tx-control"
              placeholder=""
              value={filterValues.config || undefined}
              onChange={(value) => onFilterChange(value || '', 'config')}
              options={configOptions.map((c) => ({ value: c, label: c }))}
              filterOption={(input, option) =>
                String(option?.value || '').toLowerCase().includes(input.toLowerCase())
              }
            />
          </div>

          <div className="tx-field">
            <label className="tx-label">Barcode / VCM_ID</label>
            <Input
              allowClear
              placeholder=""
              className="tx-control"
              value={filterValues.keyword}
              onChange={(e) => onFilterChange(e.target.value, 'keyword')}
            />
          </div>

          <div className="tx-field">
            <label className="tx-label">Khoảng thời gian</label>
            <DatePicker.RangePicker
              className="tx-control tx-range-picker"
              value={
                filterValues.startDate && filterValues.endDate
                  ? [filterValues.startDate, filterValues.endDate]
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
              disabled={!hasActiveClientFilter}
              className="tx-reset-btn"
            >
              <RotateCcw size={13} />
              <span>Xóa bộ lọc</span>
            </button>
          </div>
        </div>
      </section>

      {/* ====== 3. DẢI 4 THẺ KPI GỌN (INTERACTIVE FILTER) ====== */}
      <section className="tx-kpi-strip" aria-label="Thống kê tiến độ nhặt mẫu">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const isActive = filterValues.status === card.statusKey;
          return (
            <button
              key={card.statusKey}
              type="button"
              onClick={() => onFilterChange(card.statusKey, 'status')}
              aria-pressed={isActive}
              className={`tx-kpi-card ${isActive ? 'is-active' : ''}`}
            >
              <div className="tx-kpi-copy">
                <span className="tx-kpi-label" title={card.label}>
                  {card.label}
                </span>
                {loading && !serverSummary && transactions.length === 0 ? (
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

      {/* ====== 4. BẢNG DỮ LIỆU (STICKY HEADER) ====== */}
      <div className="tx-card">
        <div className="tx-table-container">
          <DataTable
            name={"transactions." + moduleType}
            rowKey="id"
            dataSource={filteredTransactions}
            columns={columns}
            size="middle"
            sticky
            pagination={{
              current: pagination.current,
              pageSize: pagination.pageSize,
              total: totalDisplayCount,
              showSizeChanger: true,
            }}
            onChange={(pag) =>
              setPagination((prev) => ({
                ...prev,
                current: pag.current || 1,
                pageSize: pag.pageSize || 20,
              }))
            }
            loading={loading}
            scroll={{ x: 'max-content', y: 'calc(100vh - 340px)' }}
          />
        </div>
      </div>

      {/* ====== MODAL XEM CHI TIẾT ====== */}
      <Modal
        title={`Chi tiết giao dịch mẫu ${areaLabel}`}
        open={detailOpen}
        width={680}
        onCancel={() => {
          setDetailOpen(false);
          setSelectedRow(null);
        }}
        footer={[
          <Button
            key="close"
            type="primary"
            onClick={() => {
              setDetailOpen(false);
              setSelectedRow(null);
            }}
          >
            Đóng
          </Button>,
        ]}
      >
        {selectedRow && (
          <Descriptions bordered size="small" column={2}>
            <Descriptions.Item label="Mã phiếu">
              {selectedRow.refNo ? (
                <span className="tx-num font-semibold text-slate-900">{selectedRow.refNo}</span>
              ) : (
                '—'
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              {STATUS_META[selectedStatusKey] ? (
                <Tag color={STATUS_META[selectedStatusKey].color}>
                  {STATUS_META[selectedStatusKey].label}
                </Tag>
              ) : (
                selectedStatusKey || '—'
              )}
            </Descriptions.Item>

            <Descriptions.Item label="Kỹ sư yêu cầu">
              {selectedRow.requesterName || '—'}
            </Descriptions.Item>
            <Descriptions.Item label={`Người tiếp nhận ${areaLabel}`}>
              {selectedRow.receiverName || '—'}
            </Descriptions.Item>

            <Descriptions.Item label="Loại mẫu">
              {selectedRow.sampleType || '—'}
            </Descriptions.Item>
            <Descriptions.Item label="Model">
              {selectedRow.modelName || '—'}
            </Descriptions.Item>

            <Descriptions.Item label="Barcode">
              {selectedRow.barcode ? (
                <button
                  type="button"
                  onClick={() => handleCopyBarcode(selectedRow.barcode)}
                  className="tx-barcode-pill"
                  title="Bấm để sao chép Barcode"
                >
                  <span className="tx-barcode-text">{selectedRow.barcode}</span>
                  <Copy size={12} className="tx-barcode-copy-icon" />
                </button>
              ) : (
                '—'
              )}
            </Descriptions.Item>
            <Descriptions.Item label="VCM_ID">
              {selectedRow.vcmId ? (
                <span className="tx-num font-medium text-slate-800">{selectedRow.vcmId}</span>
              ) : (
                '—'
              )}
            </Descriptions.Item>

            <Descriptions.Item label="Config">
              {selectedRow.config ? (
                <span className="tx-config-badge">{selectedRow.config}</span>
              ) : (
                '—'
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái phân tích">
              {selectedAnalysisMeta ? (
                <Tag color={selectedAnalysisMeta.color}>{selectedAnalysisMeta.text}</Tag>
              ) : (
                selectedRow.analysisStatus || '—'
              )}
            </Descriptions.Item>

            <Descriptions.Item label="SL yêu cầu">
              <span className="tx-num">
                {Number(selectedRow.quantity ?? 0).toLocaleString('vi-VN')}
              </span>
            </Descriptions.Item>
            <Descriptions.Item label="SL đã nhặt">
              <span className="tx-num">
                {Number(selectedRow.confirmedQty ?? 0).toLocaleString('vi-VN')}
              </span>
            </Descriptions.Item>

            <Descriptions.Item label="Thời gian" span={2}>
              <span className="tx-num">{formatVietnamDateTime(selectedRow.transactionDate)}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Ghi chú" span={2}>
              {selectedRow.note || '—'}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </div>
  );
};

export default InventoryTransactionsPage;

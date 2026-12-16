import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Alert,
  Table,
  Modal,
  Input,
  InputNumber,
  Select,
  DatePicker,
  Tag,
  Typography,
  Spin,
  Descriptions,
  Tabs,
} from 'antd';
import {
  InboxOutlined,
  CheckCircleOutlined,
  HistoryOutlined,
  EyeOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import {
  Copy,
  Inbox,
  PackageCheck,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  fetchNpiRequests,
  fetchNpiRequestDetail,
  confirmNpiRequestWarehouse,
} from '../../services/npiRequestService';
import { canEditWarehouseUser } from '../../services/authUtils';
import { getCurrentUser, stripEmailPrefix } from '../../utils/userHelpers';
import { formatVnDate, formatVnDateTime } from '../../utils/vnDateTime';
import { useToast } from '../../hooks/useToast';
import { emitNotificationsRefresh } from '../../services/notificationService';
import { IQC_RESULT_OPTIONS, resolveLineModel } from '../../components/npi/npiConfig';
import NpiQuantitySummaryBar from '../../components/npi/NpiQuantitySummaryBar';
import '../../styles/InventoryTransactionsPage.css';

const { Text } = Typography;
const { Option } = Select;

const STATUS_TAG_META = {
  PENDING_PM: { label: 'Chờ PM duyệt', color: 'gold' },
  PENDING_WAREHOUSE: { label: 'PM đã duyệt · Chờ kho xuất', color: 'processing' },
  COMPLETED: { label: 'Đã xuất kho · Hoàn tất', color: 'success' },
  REJECTED: { label: 'PM đã từ chối', color: 'error' },
};

const toDayStartMs = (val) => {
  if (!val) return null;
  const d = typeof val?.toDate === 'function' ? val.toDate() : new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const renderStatusTag = (status) => {
  const cfg = STATUS_TAG_META[status] || { label: status || '—', color: 'default' };
  return (
    <Tag color={cfg.color} style={{ marginInlineEnd: 0, whiteSpace: 'nowrap' }}>
      {cfg.label}
    </Tag>
  );
};

const renderEmptyState = (title, desc) => (
  <div className="py-10 text-center">
    <Inbox size={28} strokeWidth={1.5} className="mx-auto mb-2 text-slate-400" />
    <div className="text-sm font-semibold text-slate-700">{title}</div>
    {desc && <div className="mt-1 text-xs text-slate-400">{desc}</div>}
  </div>
);

export const NpiWarehouseConfirmPage = () => {
  const toast = useToast();
  const currentUser = getCurrentUser();
  const canConfirmWarehouse = canEditWarehouseUser(currentUser);
  const defaultWarehouseSignature = stripEmailPrefix(
    currentUser?.full_name || currentUser?.fullName || currentUser?.username || '',
  );

  const [activeTab, setActiveTab] = useState('pending');
  const [searchText, setSearchText] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [dateRange, setDateRange] = useState(null);

  const [requests, setRequests] = useState([]);
  const [historyList, setHistoryList] = useState([]);
  const [loading, setLoading] = useState(false);

  const [confirmModal, setConfirmModal] = useState(false);
  const [readOnlyModal, setReadOnlyModal] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [confirmLines, setConfirmLines] = useState([]);
  const [rdOpConfirm, setRdOpConfirm] = useState('');
  const [npiLineConfirm, setNpiLineConfirm] = useState('');
  const [warehouseSignature, setWarehouseSignature] = useState('');

  const handleCopyDocNo = useCallback(
    async (docNo) => {
      if (!docNo) return;
      try {
        await navigator.clipboard.writeText(String(docNo));
        toast.success(`Đã sao chép Mã phiếu: ${docNo}`);
      } catch {
        toast.info(`Mã phiếu: ${docNo}`);
      }
    },
    [toast],
  );

  const fetchPendingRequests = useCallback(async () => {
    const res = await fetchNpiRequests({ queue: 'wh_pending' });
    setRequests(Array.isArray(res.data?.data) ? res.data.data : []);
  }, []);

  const fetchHistoryRequests = useCallback(async () => {
    const res = await fetchNpiRequests();
    const all = Array.isArray(res.data?.data) ? res.data.data : [];
    setHistoryList(all.filter((r) => r.Status === 'COMPLETED'));
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([fetchPendingRequests(), fetchHistoryRequests()]);
    } catch (err) {
      toast.error(
        `Không tải được dữ liệu kho NPI: ${err.response?.data?.message || err.message}`,
      );
    } finally {
      setLoading(false);
    }
  }, [fetchPendingRequests, fetchHistoryRequests, toast]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [pendingRes, allRes] = await Promise.all([
          fetchNpiRequests({ queue: 'wh_pending' }),
          fetchNpiRequests(),
        ]);
        if (!active) return;
        setRequests(Array.isArray(pendingRes.data?.data) ? pendingRes.data.data : []);
        const all = Array.isArray(allRes.data?.data) ? allRes.data.data : [];
        setHistoryList(all.filter((r) => r.Status === 'COMPLETED'));
      } catch (err) {
        if (active) {
          toast.error(
            `Không tải được dữ liệu kho NPI: ${err.response?.data?.message || err.message}`,
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [toast]);

  const applyCommonSearchAndDate = useCallback(
    (list, dateField) => {
      const q = searchText.trim().toLowerCase();
      const startMs = Array.isArray(dateRange) && dateRange[0] ? toDayStartMs(dateRange[0]) : null;
      const endMs = Array.isArray(dateRange) && dateRange[1] ? toDayStartMs(dateRange[1]) : null;

      return list.filter((r) => {
        if (startMs !== null || endMs !== null) {
          const ms = toDayStartMs(r[dateField] || r.RequestDate);
          if (ms === null) return false;
          if (startMs !== null && ms < startMs) return false;
          if (endMs !== null && ms > endMs) return false;
        }
        if (q) {
          const hay = `${r.DocNo || ''} ${stripEmailPrefix(r.RequesterName) || ''} ${r.Remark || ''} ${stripEmailPrefix(r.PmConfirmedByName) || ''} ${stripEmailPrefix(r.WarehouseStaffName) || ''} ${r.RdOpConfirm || ''} ${r.NpiLineConfirm || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    },
    [searchText, dateRange],
  );

  const filteredPending = useMemo(
    () => applyCommonSearchAndDate(requests, 'RequestDate'),
    [requests, applyCommonSearchAndDate],
  );

  const filteredHistory = useMemo(
    () => applyCommonSearchAndDate(historyList, 'WarehouseConfirmedAt'),
    [historyList, applyCommonSearchAndDate],
  );

  const hasFilter = Boolean(
    searchText.trim() || (Array.isArray(dateRange) && (dateRange[0] || dateRange[1])),
  );

  const handleResetFilters = () => {
    setSearchText('');
    setDateRange(null);
  };

  const openRequestModal = async (record, isReadOnly = false) => {
    setSelectedRequest(record);
    setReadOnlyModal(isReadOnly);
    setSubmitError('');
    setRdOpConfirm(isReadOnly ? record?.RdOpConfirm || '' : '');
    setNpiLineConfirm(isReadOnly ? record?.NpiLineConfirm || '' : '');
    setWarehouseSignature(
      isReadOnly ? stripEmailPrefix(record?.WarehouseStaffName) || '' : defaultWarehouseSignature,
    );
    setConfirmLines([]);
    setConfirmModal(true);
    setDetailLoading(true);
    try {
      const res = await fetchNpiRequestDetail(record.RequestID);
      const detail = res.data?.data || {};
      setSelectedRequest((prev) => ({ ...prev, ...detail }));
      setConfirmLines(Array.isArray(detail.lines) ? detail.lines : []);
      if (isReadOnly) {
        setRdOpConfirm(detail.RdOpConfirm || '');
        setNpiLineConfirm(detail.NpiLineConfirm || '');
        setWarehouseSignature(stripEmailPrefix(detail.WarehouseStaffName) || '');
      }
    } catch (err) {
      toast.error(`Không tải chi tiết phiếu: ${err.response?.data?.message || err.message}`);
    } finally {
      setDetailLoading(false);
    }
  };

  const updateLineField = (lineId, field, value) => {
    setSubmitError('');
    setConfirmLines((prev) =>
      prev.map((item) => (item.LineID === lineId ? { ...item, [field]: value } : item)),
    );
  };

  const handleConfirmSubmit = async () => {
    const requestId = selectedRequest?.RequestID;
    if (!requestId) return;

    const cleanSig = stripEmailPrefix(warehouseSignature);
    if (!cleanSig) {
      const msg = 'Vui lòng nhập chữ ký xác nhận xuất kho trước khi thực hiện';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    const lines = confirmLines.map((line) => ({
      LineID: line.LineID,
      MaterialID: line.MaterialID || null,
      LotID: line.LotID ? String(line.LotID).trim() : null,
      IQC_Result: line.IQC_Result || null,
      Quantity: line.Quantity != null ? Number(line.Quantity) : 0,
    }));

    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await confirmNpiRequestWarehouse(requestId, {
        rdOpConfirm: rdOpConfirm.trim() || null,
        npiLineConfirm: npiLineConfirm.trim() || null,
        warehouseSignature: cleanSig,
        lines,
      });
      if (res?.data && res.data.success === false) {
        const msg = res.data.message || 'Xác nhận xuất kho thất bại.';
        setSubmitError(msg);
        toast.error(msg);
        return;
      }
      toast.success('Đã xác nhận xuất kho và cập nhật tồn kho.');
      emitNotificationsRefresh();
      setConfirmModal(false);
      setSelectedRequest(null);
      await loadData();

      // Phát sự kiện đồng bộ cross-component và cross-tab để Warehouse View tự refresh
      try {
        const syncDetail = { requestId, docNo: selectedRequest?.DocNo };
        window.dispatchEvent(new CustomEvent('facts:warehouse-updated', { detail: syncDetail }));
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('facts_warehouse_sync');
          bc.postMessage(syncDetail);
          bc.close();
        }
      } catch (ev) {
        console.warn('[NpiWarehouseConfirm] Gửi sự kiện đồng bộ kho thất bại:', ev.message);
      }
    } catch (err) {
      const errMsg = err.response?.data?.message || err.message || 'Xác nhận xuất kho thất bại.';
      setSubmitError(errMsg);
      toast.error(`Xác nhận xuất kho thất bại: ${errMsg}`);
    } finally {
      setSubmitting(false);
    }
  };

  const pendingColumns = [
    {
      title: 'Mã phiếu',
      dataIndex: 'DocNo',
      key: 'DocNo',
      width: 215,
      render: (text) =>
        text ? (
          <button
            type="button"
            onClick={() => handleCopyDocNo(text)}
            title={`Bấm để sao chép: ${text}`}
            className="tx-barcode-pill"
          >
            <span className="tx-barcode-text">{text}</span>
            <Copy size={11} className="tx-barcode-copy-icon" />
          </button>
        ) : (
          '—'
        ),
    },
    {
      title: 'Ngày yêu cầu',
      dataIndex: 'RequestDate',
      key: 'RequestDate',
      width: 115,
      render: (v) => <span className="tx-num whitespace-nowrap">{formatVnDate(v, '—')}</span>,
    },
    {
      title: 'Người yêu cầu',
      dataIndex: 'RequesterName',
      key: 'RequesterName',
      width: 190,
      render: (v) => (
        <span className="whitespace-nowrap font-medium text-slate-800">
          {stripEmailPrefix(v) || '—'}
        </span>
      ),
    },
    {
      title: 'PM duyệt & Thời gian',
      key: 'pmConfirmInfo',
      width: 225,
      render: (_, r) => {
        const pmName = stripEmailPrefix(r.PmConfirmedByName);
        const pmTime = r.PmConfirmedAt ? formatVnDateTime(r.PmConfirmedAt, '') : '';
        if (!pmName && !pmTime) {
          return <Tag color="success" style={{ whiteSpace: 'nowrap' }}>Đã qua PM</Tag>;
        }
        return (
          <div>
            <div>
              <Tag color="success" icon={<CheckCircleOutlined />} style={{ marginInlineEnd: 0 }}>
                {pmName || 'PM đã duyệt'}
              </Tag>
            </div>
            {pmTime && <div className="tx-num mt-0.5 text-xs text-slate-500">{pmTime}</div>}
          </div>
        );
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'Status',
      key: 'Status',
      width: 215,
      render: (text) => renderStatusTag(text),
    },
    {
      title: 'Ghi chú',
      dataIndex: 'Remark',
      key: 'Remark',
      width: 185,
      render: (v) =>
        v ? (
          <span className="block max-w-[175px] truncate text-slate-600" title={v}>
            {v}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 175,
      fixed: 'right',
      align: 'center',
      render: (_, record) => {
        if (!canConfirmWarehouse) {
          return <span className="text-xs text-slate-400">Chỉ WareHouse / Admin</span>;
        }
        return (
          <button
            type="button"
            disabled={loading}
            onClick={() => openRequestModal(record, false)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border-0 bg-[#C8102E] px-3 text-xs font-semibold text-white transition hover:bg-[#A60D26] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <InboxOutlined />
            <span>Xác nhận xuất kho</span>
          </button>
        );
      },
    },
  ];

  const historyColumns = [
    {
      title: 'Mã phiếu',
      dataIndex: 'DocNo',
      key: 'DocNo',
      width: 215,
      render: (text) =>
        text ? (
          <button
            type="button"
            onClick={() => handleCopyDocNo(text)}
            title={`Bấm để sao chép: ${text}`}
            className="tx-barcode-pill"
          >
            <span className="tx-barcode-text">{text}</span>
            <Copy size={11} className="tx-barcode-copy-icon" />
          </button>
        ) : (
          '—'
        ),
    },
    {
      title: 'PM duyệt & Thời gian',
      key: 'pmHistoryInfo',
      width: 220,
      render: (_, r) => (
        <div>
          <div>
            <Tag color="success" icon={<CheckCircleOutlined />} style={{ marginInlineEnd: 0 }}>
              {stripEmailPrefix(r.PmConfirmedByName) || 'PM đã duyệt'}
            </Tag>
          </div>
          <div className="tx-num mt-0.5 text-xs text-slate-500">
            {r.PmConfirmedAt ? formatVnDateTime(r.PmConfirmedAt, '—') : '—'}
          </div>
        </div>
      ),
    },
    {
      title: 'Người xuất kho',
      dataIndex: 'WarehouseStaffName',
      key: 'WarehouseStaffName',
      width: 175,
      render: (v) => (
        <span className="whitespace-nowrap font-medium text-slate-800">
          {stripEmailPrefix(v) || '—'}
        </span>
      ),
    },
    {
      title: 'Thời gian xuất kho',
      dataIndex: 'WarehouseConfirmedAt',
      key: 'WarehouseConfirmedAt',
      width: 165,
      render: (v) => (
        <span className="tx-num whitespace-nowrap text-xs text-slate-600">
          {formatVnDateTime(v, '—')}
        </span>
      ),
    },
    {
      title: 'Ghi chú R&D OP / Line',
      key: 'whNotes',
      width: 200,
      render: (_, r) => {
        const notes = [
          r.RdOpConfirm ? `OP: ${r.RdOpConfirm}` : null,
          r.NpiLineConfirm ? `Line: ${r.NpiLineConfirm}` : null,
        ].filter(Boolean);
        const text = notes.join(' · ');
        return text ? (
          <span className="block max-w-[190px] truncate text-slate-600" title={text}>
            {text}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        );
      },
    },
    {
      title: 'Người yêu cầu',
      dataIndex: 'RequesterName',
      key: 'RequesterName',
      width: 185,
      render: (v) => (
        <span className="whitespace-nowrap font-medium text-slate-800">
          {stripEmailPrefix(v) || '—'}
        </span>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'Status',
      key: 'Status',
      width: 185,
      render: (text) => renderStatusTag(text),
    },
    {
      title: 'Chi tiết',
      key: 'detail',
      width: 112,
      fixed: 'right',
      align: 'center',
      render: (_, r) => (
        <button
          type="button"
          onClick={() => openRequestModal(r, true)}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#C8102E] hover:text-[#C8102E] cursor-pointer whitespace-nowrap"
        >
          <EyeOutlined />
          <span>Xem đơn</span>
        </button>
      ),
    },
  ];

  const editableLineColumns = [
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 52, align: 'center' },
    {
      title: 'Model',
      dataIndex: 'ModelName',
      key: 'ModelName',
      width: 82,
      render: (_, r) => {
        const m = resolveLineModel(r);
        return m !== '-' ? <Tag color="blue">{m}</Tag> : '—';
      },
    },
    {
      title: 'Vật tư / Mô tả',
      dataIndex: 'MaterialDescription',
      key: 'MaterialDescription',
      width: 190,
      render: (v, r) => v || r.MaterialID || '—',
    },
    {
      title: 'LG PartNo',
      dataIndex: 'LG_PartNo',
      key: 'LG_PartNo',
      width: 220,
      render: (v) => (
        <span className="tx-num whitespace-nowrap font-semibold text-slate-800">{v || '—'}</span>
      ),
    },
    {
      title: 'Mã Lô (LotID)',
      dataIndex: 'LotID',
      key: 'LotID',
      width: 135,
      render: (val, record) => (
        <Input
          size="small"
          value={val ?? ''}
          placeholder="Nhập Lot ID"
          onChange={(e) => updateLineField(record.LineID, 'LotID', e.target.value)}
        />
      ),
    },
    {
      title: 'Số lượng',
      dataIndex: 'Quantity',
      key: 'Quantity',
      width: 100,
      render: (val, record) => (
        <InputNumber
          size="small"
          min={0.0001}
          step="any"
          style={{ width: '100%', fontVariantNumeric: 'tabular-nums' }}
          value={val}
          onChange={(v) => updateLineField(record.LineID, 'Quantity', v)}
        />
      ),
    },
    { title: 'Đơn vị', dataIndex: 'Unit', key: 'Unit', width: 64 },
    {
      title: 'Kết quả IQC',
      dataIndex: 'IQC_Result',
      key: 'IQC_Result',
      width: 108,
      render: (val, record) => (
        <Select
          size="small"
          allowClear
          style={{ width: '100%' }}
          value={val || undefined}
          placeholder="IQC"
          onChange={(v) => updateLineField(record.LineID, 'IQC_Result', v || null)}
        >
          {IQC_RESULT_OPTIONS.map((opt) => (
            <Option key={opt} value={opt}>
              {opt}
            </Option>
          ))}
        </Select>
      ),
    },
    {
      title: 'Config',
      dataIndex: 'Config',
      key: 'Config',
      width: 112,
      render: (v) => (v ? <span className="tx-config-badge">{v}</span> : '—'),
    },
    {
      title: 'Model-Config',
      dataIndex: 'ModelConfigName',
      key: 'ModelConfigName',
      width: 130,
      render: (v) => (v ? <span className="tx-config-badge">{v}</span> : '—'),
    },
  ];

  const readOnlyLineColumns = [
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 55, align: 'center' },
    {
      title: 'Model',
      dataIndex: 'ModelName',
      key: 'ModelName',
      width: 95,
      render: (_, r) => {
        const m = resolveLineModel(r);
        return m !== '-' ? <Tag color="blue">{m}</Tag> : '—';
      },
    },
    {
      title: 'Model-Config',
      dataIndex: 'ModelConfigName',
      key: 'ModelConfigName',
      width: 145,
      render: (v) => (v ? <span className="tx-config-badge">{v}</span> : '—'),
    },
    {
      title: 'Vật tư / Mô tả',
      dataIndex: 'MaterialDescription',
      key: 'MaterialDescription',
      width: 210,
      render: (v, r) => v || r.MaterialID || '—',
    },
    {
      title: 'LG PartNo',
      dataIndex: 'LG_PartNo',
      key: 'LG_PartNo',
      width: 165,
      render: (v) => (
        <span className="tx-num whitespace-nowrap font-semibold text-slate-800">{v || '—'}</span>
      ),
    },
    {
      title: 'Config',
      dataIndex: 'Config',
      key: 'Config',
      width: 115,
      render: (v) => (v ? <span className="tx-config-badge">{v}</span> : '—'),
    },
    {
      title: 'Mã Lô (LotID)',
      dataIndex: 'LotID',
      key: 'LotID',
      width: 125,
      render: (v) => <span className="tx-num">{v || '—'}</span>,
    },
    {
      title: 'Số lượng',
      dataIndex: 'Quantity',
      key: 'Quantity',
      width: 95,
      align: 'right',
      render: (v) => <span className="tx-num">{v ?? '—'}</span>,
    },
    { title: 'Đơn vị', dataIndex: 'Unit', key: 'Unit', width: 70 },
    {
      title: 'Kết quả IQC',
      dataIndex: 'IQC_Result',
      key: 'IQC_Result',
      width: 105,
      render: (v) => v || '—',
    },
  ];

  const pmSignerDisplay = stripEmailPrefix(selectedRequest?.PmConfirmedByName) || '—';
  const pmSignedAtDisplay = selectedRequest?.PmConfirmedAt
    ? formatVnDateTime(selectedRequest.PmConfirmedAt, '—')
    : '—';

  const tabItems = [
    {
      key: 'pending',
      label: (
        <span className="mbom-tab-label">
          <InboxOutlined />
          <span>Chờ xuất kho</span>
          <span className="mbom-tab-count">{requests.length}</span>
        </span>
      ),
    },
    {
      key: 'history',
      label: (
        <span className="mbom-tab-label">
          <HistoryOutlined />
          <span>Lịch sử đã xuất</span>
          <span className="mbom-tab-count">{historyList.length}</span>
        </span>
      ),
    },
  ];

  return (
    <div className="tx-page">
      {/* ====== 1. PAGE HEADER TRUNG TÍNH CHUẨN ENTERPRISE ====== */}
      <header className="tx-page-header">
        <div className="tx-header-left">
          <div className="tx-title-group">
            <span
              className="tx-title-icon"
              style={{ background: '#fff5f5', borderColor: '#fecdd3', color: '#C8102E' }}
            >
              <PackageCheck size={18} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="tx-title">Xác nhận xuất kho NPI (R&D Warehouse Staff)</h1>
                <span className="tx-count-badge tx-num">
                  {requests.length.toLocaleString('vi-VN')} chờ xuất
                </span>
              </div>
              <p className="mt-0.5 mb-0 text-xs text-slate-500">
                Xác nhận cấp phát vật tư sau duyệt PM và đối chiếu lịch sử phiếu đã xuất kho.
              </p>
            </div>
          </div>
        </div>

        <div className="tx-header-actions">
          <button
            type="button"
            disabled={loading}
            onClick={loadData}
            className="tx-action-btn tx-action-btn--neutral"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </header>

      {/* ====== 2. CARD NỘI DUNG: TABS + TÌM KIẾM & LỌC + BẢNG ====== */}
      <div className="tx-card">
        <div className="border-b border-slate-200 px-5 pt-2">
          <Tabs
            className="mbom-tabs"
            activeKey={activeTab}
            onChange={(k) => setActiveTab(k)}
            items={tabItems}
            style={{ marginBottom: 0 }}
          />
        </div>

        {/* Thanh tìm kiếm & lọc khoảng ngày gọn gàng */}
        <div className="border-b border-slate-100 bg-slate-50/50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="min-w-[240px] flex-1 max-w-md">
              <Input
                allowClear
                style={{ height: 36, borderRadius: 6 }}
                prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
                placeholder="Tìm mã phiếu (NPI-ISS-...), người yêu cầu, PM duyệt, ghi chú..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>

            <DatePicker.RangePicker
              style={{ height: 36, width: 255, borderRadius: 6 }}
              value={dateRange}
              onChange={(vals) => setDateRange(vals)}
              placeholder={['Từ ngày', 'Đến ngày']}
              disabledDate={(current) => current && current.valueOf() > Date.now()}
            />

            {hasFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="tx-reset-btn"
              >
                <RotateCcw size={13} />
                <span>Đặt lại</span>
              </button>
            )}
          </div>
        </div>

        <div className="tx-table-container">
          {activeTab === 'pending' ? (
            <Table
              rowKey="RequestID"
              columns={pendingColumns}
              dataSource={filteredPending}
              loading={loading}
              size="middle"
              sticky
              pagination={{ pageSize: 20, showSizeChanger: true }}
              scroll={{ x: 'max-content', y: 'calc(100vh - 340px)' }}
              locale={{
                emptyText: renderEmptyState(
                  'Không có phiếu nào chờ kho xác nhận xuất',
                  'Các phiếu sau khi R&D PM duyệt sẽ xuất hiện tại đây.',
                ),
              }}
            />
          ) : (
            <Table
              rowKey="RequestID"
              columns={historyColumns}
              dataSource={filteredHistory}
              loading={loading}
              size="middle"
              sticky
              pagination={{ pageSize: 20, showSizeChanger: true }}
              scroll={{ x: 'max-content', y: 'calc(100vh - 340px)' }}
              locale={{
                emptyText: renderEmptyState(
                  'Chưa có phiếu nào được xác nhận xuất kho',
                  'Thử điều chỉnh từ khóa hoặc khoảng ngày để tra cứu.',
                ),
              }}
            />
          )}
        </div>
      </div>

      {/* ====== MODAL XÁC NHẬN XUẤT KHO / XEM ĐƠN ====== */}
      <Modal
        title={
          selectedRequest?.DocNo
            ? `${readOnlyModal ? 'Chi tiết phiếu đã xuất kho' : 'Xác nhận xuất kho'}: ${selectedRequest.DocNo}`
            : 'Xác nhận xuất kho'
        }
        open={confirmModal}
        onOk={readOnlyModal ? () => setConfirmModal(false) : handleConfirmSubmit}
        onCancel={() => !submitting && setConfirmModal(false)}
        confirmLoading={submitting}
        okText={readOnlyModal ? 'Đóng' : 'Xác nhận xuất kho'}
        okButtonProps={
          !readOnlyModal
            ? { style: { backgroundColor: '#C8102E', borderColor: '#C8102E' } }
            : undefined
        }
        cancelText="Hủy"
        cancelButtonProps={{ style: readOnlyModal ? { display: 'none' } : undefined }}
        width={1240}
        style={{ maxWidth: '96vw' }}
      >
        {detailLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}>
            <Spin />
          </div>
        ) : (
          <>
            <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Mã phiếu">
                {selectedRequest?.DocNo ? (
                  <button
                    type="button"
                    onClick={() => handleCopyDocNo(selectedRequest.DocNo)}
                    className="tx-barcode-pill"
                  >
                    <span className="tx-barcode-text">{selectedRequest.DocNo}</span>
                    <Copy size={11} className="tx-barcode-copy-icon" />
                  </button>
                ) : (
                  '—'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Người yêu cầu">
                {stripEmailPrefix(selectedRequest?.RequesterName) || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày yêu cầu">
                <span className="tx-num">{formatVnDate(selectedRequest?.RequestDate, '—')}</span>
              </Descriptions.Item>
              <Descriptions.Item label="Ghi chú phiếu">
                {selectedRequest?.Remark || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="PM đã duyệt">
                <Tag color="success" icon={<CheckCircleOutlined />}>
                  {pmSignerDisplay}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Thời gian PM duyệt">
                <span className="tx-num">{pmSignedAtDisplay}</span>
              </Descriptions.Item>
              {readOnlyModal && (
                <>
                  <Descriptions.Item label="Người xuất kho">
                    {stripEmailPrefix(selectedRequest?.WarehouseStaffName) || '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Thời gian xuất kho">
                    <span className="tx-num">
                      {selectedRequest?.WarehouseConfirmedAt
                        ? formatVnDateTime(selectedRequest.WarehouseConfirmedAt, '—')
                        : '—'}
                    </span>
                  </Descriptions.Item>
                </>
              )}
            </Descriptions>

            <div style={{ marginBottom: 8, fontWeight: 600 }}>
              Chi tiết nguyên vật liệu cấp phát ({confirmLines.length} dòng)
            </div>
            <Table
              rowKey="LineID"
              columns={readOnlyModal ? readOnlyLineColumns : editableLineColumns}
              dataSource={confirmLines}
              size="small"
              pagination={false}
              scroll={{ x: 'max-content' }}
              style={{ marginBottom: 12 }}
              locale={{ emptyText: 'Không có dòng vật tư.' }}
            />

            <NpiQuantitySummaryBar lines={confirmLines} style={{ marginTop: 0 }} />

            {!readOnlyModal && (
              <>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ marginBottom: 4, fontWeight: 500 }}>
                    Chữ ký xác nhận xuất kho <Text type="danger">*</Text>
                  </div>
                  <Input
                    value={warehouseSignature}
                    onChange={(e) => setWarehouseSignature(e.target.value)}
                    placeholder="Ví dụ: Daw (Nguyen Huu Dat)"
                    maxLength={150}
                  />
                </div>

                <div style={{ marginBottom: 12 }}>
                  <div style={{ marginBottom: 4, fontWeight: 500 }}>Ghi chú R&D OP</div>
                  <Input
                    value={rdOpConfirm}
                    onChange={(e) => setRdOpConfirm(e.target.value)}
                    placeholder="Ghi chú từ R&D OP (nếu có)"
                  />
                </div>

                <div>
                  <div style={{ marginBottom: 4, fontWeight: 500 }}>Ghi chú NPI Line</div>
                  <Input
                    value={npiLineConfirm}
                    onChange={(e) => setNpiLineConfirm(e.target.value)}
                    placeholder="Ghi chú từ NPI Line (nếu có)"
                  />
                </div>

                {submitError && (
                  <Alert
                    showIcon
                    type="error"
                    style={{ marginTop: 14 }}
                    title={submitError}
                  />
                )}
              </>
            )}

            {readOnlyModal && (
              <Descriptions bordered size="small" column={2}>
                <Descriptions.Item label="Ghi chú R&D OP">
                  {selectedRequest?.RdOpConfirm || '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Ghi chú NPI Line">
                  {selectedRequest?.NpiLineConfirm || '—'}
                </Descriptions.Item>
              </Descriptions>
            )}
          </>
        )}
      </Modal>
    </div>
  );
};

export default NpiWarehouseConfirmPage;

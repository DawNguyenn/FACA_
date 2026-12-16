import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Table,
  Button,
  Modal,
  Input,
  DatePicker,
  Tag,
  Typography,
  Spin,
  Descriptions,
  Tabs,
} from 'antd';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  HistoryOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import {
  ClipboardCheck,
  Copy,
  Inbox,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  fetchNpiRequests,
  fetchNpiRequestDetail,
  confirmNpiRequestPm,
} from '../../services/npiRequestService';
import { canApproveMaterialRequestUser } from '../../services/authUtils';
import { getCurrentUser, stripEmailPrefix } from '../../utils/userHelpers';
import { formatVnDate, formatVnDateTime } from '../../utils/vnDateTime';
import { useToast } from '../../hooks/useToast';
import { emitNotificationsRefresh } from '../../services/notificationService';
import { NPI_LINE_COLUMNS as LINE_COLUMNS } from '../../components/npi/npiConfig';
import NpiQuantitySummaryBar from '../../components/npi/NpiQuantitySummaryBar';
import '../../styles/InventoryTransactionsPage.css';

const { Text } = Typography;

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

export const NpiPmConfirmPage = () => {
  const toast = useToast();
  const currentUser = getCurrentUser();
  const canApprovePm = canApproveMaterialRequestUser(currentUser);
  const currentUserId = currentUser?.user_id ?? currentUser?.userId ?? currentUser?.id ?? null;
  const defaultSignature = stripEmailPrefix(
    currentUser?.full_name || currentUser?.fullName || currentUser?.username || '',
  );

  const [activeTab, setActiveTab] = useState('pending');
  const [historyFilter, setHistoryFilter] = useState('ALL');
  const [searchText, setSearchText] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [dateRange, setDateRange] = useState(null);

  const [requests, setRequests] = useState([]);
  const [historyList, setHistoryList] = useState([]);
  const [loading, setLoading] = useState(false);

  const [reviewModal, setReviewModal] = useState(false);
  const [reviewReadOnly, setReviewReadOnly] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [reviewLines, setReviewLines] = useState([]);
  const [pmSignature, setPmSignature] = useState('');

  const [rejectModal, setRejectModal] = useState(false);
  const [rejectId, setRejectId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectSignature, setRejectSignature] = useState('');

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
    const res = await fetchNpiRequests({ queue: 'pm_pending' });
    setRequests(Array.isArray(res.data?.data) ? res.data.data : []);
  }, []);

  const fetchHistoryRequests = useCallback(async () => {
    const res = await fetchNpiRequests();
    const all = Array.isArray(res.data?.data) ? res.data.data : [];
    const processed = all.filter((r) =>
      ['PENDING_WAREHOUSE', 'COMPLETED', 'REJECTED'].includes(r.Status),
    );
    setHistoryList(processed);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([fetchPendingRequests(), fetchHistoryRequests()]);
    } catch (err) {
      toast.error(
        `Không tải được dữ liệu phiếu NPI: ${err.response?.data?.message || err.message}`,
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
          fetchNpiRequests({ queue: 'pm_pending' }),
          fetchNpiRequests(),
        ]);
        if (!active) return;
        setRequests(Array.isArray(pendingRes.data?.data) ? pendingRes.data.data : []);
        const all = Array.isArray(allRes.data?.data) ? allRes.data.data : [];
        setHistoryList(
          all.filter((r) => ['PENDING_WAREHOUSE', 'COMPLETED', 'REJECTED'].includes(r.Status)),
        );
      } catch (err) {
        if (active) {
          toast.error(
            `Không tải được dữ liệu phiếu NPI: ${err.response?.data?.message || err.message}`,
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
          const hay = `${r.DocNo || ''} ${stripEmailPrefix(r.RequesterName) || ''} ${r.Remark || ''} ${stripEmailPrefix(r.PmConfirmedByName) || ''} ${r.RejectReason || ''}`.toLowerCase();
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

  const filteredHistory = useMemo(() => {
    const base =
      historyFilter === 'APPROVED'
        ? historyList.filter((r) => r.Status !== 'REJECTED')
        : historyFilter === 'REJECTED'
          ? historyList.filter((r) => r.Status === 'REJECTED')
          : historyList;
    return applyCommonSearchAndDate(base, 'PmConfirmedAt');
  }, [historyList, historyFilter, applyCommonSearchAndDate]);

  const hasFilter = Boolean(
    searchText.trim() || (Array.isArray(dateRange) && (dateRange[0] || dateRange[1])),
  );

  const handleResetFilters = () => {
    setSearchText('');
    setDateRange(null);
  };

  const openDetailModal = async (record, readOnly = false) => {
    setSelectedRequest(record);
    setReviewReadOnly(readOnly);
    setReviewLines([]);
    setPmSignature(defaultSignature);
    setReviewModal(true);
    setReviewLoading(true);
    try {
      const res = await fetchNpiRequestDetail(record.RequestID);
      const detail = res.data?.data || {};
      setSelectedRequest((prev) => ({ ...prev, ...detail }));
      setReviewLines(Array.isArray(detail.lines) ? detail.lines : []);
    } catch (err) {
      toast.error(
        `Không tải được chi tiết vật tư: ${err.response?.data?.message || err.message}`,
      );
    } finally {
      setReviewLoading(false);
    }
  };

  const handleApproveSubmit = async () => {
    if (!selectedRequest?.RequestID) return;
    const cleanSig = stripEmailPrefix(pmSignature);
    if (!cleanSig) {
      toast.error('Vui lòng nhập chữ ký tên bản thân (R&D PM) trước khi duyệt');
      return;
    }

    setSubmitting(true);
    try {
      await confirmNpiRequestPm(selectedRequest.RequestID, {
        action: 'APPROVE',
        pmSignature: cleanSig,
      });
      toast.success('Đã duyệt phiếu và ký xác nhận. Phiếu chuyển sang Kho xuất kho.');
      emitNotificationsRefresh();
      setReviewModal(false);
      setSelectedRequest(null);
      await loadData();
    } catch (err) {
      toast.error(`Duyệt phiếu thất bại: ${err.response?.data?.message || err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejectOpen = (id) => {
    setRejectId(id);
    setRejectReason('');
    setRejectSignature(defaultSignature);
    setRejectModal(true);
  };

  const handleRejectSubmit = async () => {
    if (!rejectReason.trim()) {
      toast.error('Vui lòng nhập lý do từ chối');
      return;
    }

    const cleanSig = stripEmailPrefix(rejectSignature);
    setSubmitting(true);
    try {
      await confirmNpiRequestPm(rejectId, {
        action: 'REJECT',
        rejectReason: rejectReason.trim(),
        pmSignature: cleanSig || null,
      });
      toast.success('Đã từ chối phiếu và lưu lý do.');
      emitNotificationsRefresh();
      setRejectModal(false);
      setReviewModal(false);
      await loadData();
    } catch (err) {
      toast.error(`Từ chối phiếu thất bại: ${err.response?.data?.message || err.message}`);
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
      width: 120,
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
      title: 'Phân công PM',
      dataIndex: 'AssignedPmUserID',
      key: 'AssignedPmUserID',
      width: 130,
      render: (val) => (
        <span className="tx-num whitespace-nowrap text-xs text-slate-600">
          {val != null ? `PM #${val}` : 'Chưa chỉ định'}
        </span>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'Status',
      key: 'Status',
      width: 155,
      render: (text) => renderStatusTag(text),
    },
    {
      title: 'Ghi chú',
      dataIndex: 'Remark',
      key: 'Remark',
      width: 210,
      render: (v) =>
        v ? (
          <span className="block max-w-[200px] truncate text-slate-600" title={v}>
            {v}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 240,
      fixed: 'right',
      align: 'center',
      render: (_, record) => {
        if (!canApprovePm) {
          return <span className="text-xs text-slate-400">Chỉ PM / Admin duyệt</span>;
        }
        return (
          <div className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
            <button
              type="button"
              disabled={loading}
              onClick={() => openDetailModal(record, false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border-0 bg-[#C8102E] px-3 text-xs font-semibold text-white transition hover:bg-[#A60D26] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <EyeOutlined />
              <span>Kiểm tra & Duyệt</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleRejectOpen(record.RequestID)}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <CloseCircleOutlined />
              <span>Từ chối</span>
            </button>
          </div>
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
      title: 'Quyết định PM',
      key: 'pmDecision',
      width: 140,
      render: (_, r) =>
        r.Status === 'REJECTED' ? (
          <Tag color="error" icon={<CloseCircleOutlined />} style={{ whiteSpace: 'nowrap' }}>
            Đã từ chối
          </Tag>
        ) : (
          <Tag color="success" icon={<CheckCircleOutlined />} style={{ whiteSpace: 'nowrap' }}>
            Đã đồng ý
          </Tag>
        ),
    },
    {
      title: 'PM duyệt & Thời gian',
      key: 'PmConfirmedByName',
      width: 210,
      render: (_, r) => {
        const pmName =
          stripEmailPrefix(r.PmConfirmedByName) ||
          (r.PmConfirmedByUserID === currentUserId ? defaultSignature : '') ||
          '—';
        return (
          <div>
            <div className="font-medium text-slate-800 whitespace-nowrap">{pmName}</div>
            {r.PmConfirmedAt && (
              <div className="tx-num mt-0.5 text-xs text-slate-500">
                {formatVnDateTime(r.PmConfirmedAt, '—')}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: 'Lý do từ chối',
      dataIndex: 'RejectReason',
      key: 'RejectReason',
      width: 200,
      render: (reason, r) =>
        r.Status === 'REJECTED' ? (
          <span className="block max-w-[190px] truncate text-xs text-red-600" title={reason}>
            {reason || 'Không có lý do'}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        ),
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
      title: 'Trạng thái hiện tại',
      dataIndex: 'Status',
      key: 'Status',
      width: 215,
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
          onClick={() => openDetailModal(r, true)}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#C8102E] hover:text-[#C8102E] cursor-pointer whitespace-nowrap"
        >
          <EyeOutlined />
          <span>Xem đơn</span>
        </button>
      ),
    },
  ];

  const tabItems = [
    {
      key: 'pending',
      label: (
        <span className="mbom-tab-label">
          <ClockCircleOutlined />
          <span>Chờ duyệt</span>
          <span className="mbom-tab-count">{requests.length}</span>
        </span>
      ),
    },
    {
      key: 'history',
      label: (
        <span className="mbom-tab-label">
          <HistoryOutlined />
          <span>Lịch sử đã xử lý</span>
          <span className="mbom-tab-count">{historyList.length}</span>
        </span>
      ),
    },
  ];

  const approvedCount = historyList.filter((r) => r.Status !== 'REJECTED').length;
  const rejectedCount = historyList.filter((r) => r.Status === 'REJECTED').length;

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
              <ClipboardCheck size={18} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="tx-title">Duyệt phiếu cấp phát NPI</h1>
                <span className="tx-count-badge tx-num">
                  {requests.length.toLocaleString('vi-VN')} chờ duyệt
                </span>
              </div>
              <p className="mt-0.5 mb-0 text-xs text-slate-500">
                Kiểm tra vật tư, ký tên duyệt hoặc từ chối và theo dõi lịch sử đơn đã xử lý.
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs
              className="mbom-tabs"
              activeKey={activeTab}
              onChange={(k) => setActiveTab(k)}
              items={tabItems}
              style={{ marginBottom: 0 }}
            />

            {activeTab === 'history' && (
              <div className="mb-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                {[
                  { key: 'ALL', label: `Tất cả (${historyList.length})` },
                  { key: 'APPROVED', label: `Đã đồng ý (${approvedCount})` },
                  { key: 'REJECTED', label: `Đã từ chối (${rejectedCount})` },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setHistoryFilter(opt.key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer border-0 ${
                      historyFilter === opt.key
                        ? 'bg-white text-[#C8102E] shadow-2xs'
                        : 'bg-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Thanh tìm kiếm & lọc khoảng ngày gọn gàng */}
        <div className="border-b border-slate-100 bg-slate-50/50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="min-w-[240px] flex-1 max-w-md">
              <Input
                allowClear
                style={{ height: 36, borderRadius: 6 }}
                prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
                placeholder="Tìm mã phiếu (NPI-ISS-...), người yêu cầu, ghi chú..."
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
          {loading ? (
            <div className="flex justify-center py-12">
              <Spin />
            </div>
          ) : !canApprovePm ? (
            <div className="rounded-lg border border-dashed border-red-300 bg-red-50 p-8 text-center text-red-600">
              <ExclamationCircleOutlined style={{ fontSize: 32, marginBottom: 12, display: 'block' }} />
              <div className="text-base font-semibold">Không có quyền duyệt phiếu NPI</div>
              <div className="mt-2 text-sm">
                Chỉ tài khoản có vai trò <strong>PM</strong> hoặc <strong>Admin</strong> mới được duyệt hoặc từ chối phiếu tại bước R&D PM Confirm.
              </div>
            </div>
          ) : activeTab === 'pending' ? (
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
                  'Không có phiếu nào chờ duyệt PM',
                  'Các yêu cầu cấp phát mới gửi lên sẽ hiển thị tại đây.',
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
                  'Chưa có đơn nào được PM duyệt hoặc từ chối',
                  'Thử điều chỉnh từ khóa hoặc khoảng ngày để tra cứu.',
                ),
              }}
            />
          )}
        </div>
      </div>

      {/* ====== MODAL KIỂM TRA & DUYỆT PHIẾU ====== */}
      <Modal
        title={
          selectedRequest?.DocNo
            ? `${reviewReadOnly ? 'Chi tiết đơn đã xử lý' : 'Kiểm tra & Duyệt phiếu'}: ${selectedRequest.DocNo}`
            : 'Chi tiết phiếu cấp phát NPI'
        }
        open={reviewModal}
        onCancel={() => !submitting && setReviewModal(false)}
        width={1060}
        style={{ maxWidth: '96vw' }}
        footer={
          reviewReadOnly
            ? [
                <Button key="close" type="primary" onClick={() => setReviewModal(false)}>
                  Đóng
                </Button>,
              ]
            : [
                <Button
                  key="reject"
                  danger
                  icon={<CloseCircleOutlined />}
                  disabled={submitting || reviewLoading}
                  onClick={() => handleRejectOpen(selectedRequest?.RequestID)}
                >
                  Từ chối phiếu
                </Button>,
                <Button key="cancel" disabled={submitting} onClick={() => setReviewModal(false)}>
                  Hủy
                </Button>,
                <Button
                  key="approve"
                  type="primary"
                  style={{ backgroundColor: '#C8102E', borderColor: '#C8102E' }}
                  icon={<CheckCircleOutlined />}
                  loading={submitting}
                  disabled={reviewLoading}
                  onClick={handleApproveSubmit}
                >
                  Ký tên & Đồng ý duyệt
                </Button>,
              ]
        }
      >
        {reviewLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 36 }}>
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
              {reviewReadOnly && (
                <>
                  <Descriptions.Item label="Quyết định PM">
                    {selectedRequest?.Status === 'REJECTED' ? (
                      <Text type="danger">
                        Từ chối ({stripEmailPrefix(selectedRequest?.PmConfirmedByName) || '—'})
                      </Text>
                    ) : (
                      <Text type="success">
                        Đồng ý ({stripEmailPrefix(selectedRequest?.PmConfirmedByName) || '—'})
                      </Text>
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label="Lý do từ chối">
                    {selectedRequest?.Status === 'REJECTED' ? (
                      <Text type="danger">{selectedRequest?.RejectReason || '—'}</Text>
                    ) : (
                      '—'
                    )}
                  </Descriptions.Item>
                </>
              )}
            </Descriptions>

            <div style={{ marginBottom: 8, fontWeight: 600 }}>
              Danh sách vật tư yêu cầu cấp phát ({reviewLines.length} dòng)
            </div>
            <Table
              rowKey={(row, idx) => row.LineID ?? row.STT ?? idx}
              columns={LINE_COLUMNS}
              dataSource={reviewLines}
              size="small"
              pagination={false}
              scroll={{ x: 'max-content' }}
              style={{ marginBottom: 12 }}
              locale={{ emptyText: 'Không có dòng vật tư.' }}
            />

            <NpiQuantitySummaryBar lines={reviewLines} style={{ marginTop: 0 }} />

            {!reviewReadOnly && (
              <div>
                <div style={{ marginBottom: 6, fontWeight: 600 }}>
                  Chữ ký xác nhận của R&D PM <Text type="danger">*</Text>
                </div>
                <Input
                  value={pmSignature}
                  onChange={(e) => setPmSignature(e.target.value)}
                  maxLength={150}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Bằng việc ký tên và bấm đồng ý, bạn xác nhận đã kiểm tra danh sách vật tư trên.
                </Text>
              </div>
            )}
          </>
        )}
      </Modal>

      {/* ====== MODAL TỪ CHỐI PHIẾU ====== */}
      <Modal
        title="Từ chối phiếu cấp phát"
        open={rejectModal}
        onOk={handleRejectSubmit}
        onCancel={() => !submitting && setRejectModal(false)}
        confirmLoading={submitting}
        okText="Xác nhận từ chối"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
      >
        <div style={{ marginBottom: 12 }}>
          <div style={{ marginBottom: 4, fontWeight: 500 }}>
            Lý do từ chối <Text type="danger">*</Text>
          </div>
          <Input.TextArea
            rows={4}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Nhập lý do từ chối phiếu..."
          />
        </div>
        <div>
          <div style={{ marginBottom: 4, fontWeight: 500 }}>Chữ ký / Tên người từ chối</div>
          <Input
            value={rejectSignature}
            onChange={(e) => setRejectSignature(e.target.value)}
            placeholder="VD: Daw (Nguyen Huu Dat)"
            maxLength={150}
          />
        </div>
      </Modal>
    </div>
  );
};

export default NpiPmConfirmPage;

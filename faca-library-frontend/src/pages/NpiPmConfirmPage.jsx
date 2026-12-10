import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Table,
  Button,
  Modal,
  Input,
  Tag,
  Space,
  Typography,
  Badge,
  Spin,
  Descriptions,
  Segmented,
} from 'antd';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  ReloadOutlined,
  HistoryOutlined,
} from '@ant-design/icons';
import {
  fetchNpiRequests,
  fetchNpiRequestDetail,
  confirmNpiRequestPm,
} from '../services/npiRequestService';
import { canApproveMaterialRequestUser } from '../services/authUtils';
import { getCurrentUser, stripEmailPrefix } from '../utils/userHelpers';
import { formatVnDate, formatVnDateTime } from '../utils/vnDateTime';
import { useToast } from '../hooks/useToast';
import { emitNotificationsRefresh } from '../services/notificationService';
import { NPI_LINE_COLUMNS as LINE_COLUMNS, NPI_PM_STATUS_BADGE as STATUS_BADGE } from '../components/npi/npiConfig';
import NpiQuantitySummaryBar from '../components/npi/NpiQuantitySummaryBar';
import {
  PageContainer,
  PageHeaderCard,
  PageContentCard,
} from '../components/common/PageContainer';

const { Text } = Typography;

export const NpiPmConfirmPage = () => {
  const toast = useToast();
  const currentUser = getCurrentUser();
  const canApprovePm = canApproveMaterialRequestUser(currentUser);
  const currentUserId = currentUser?.user_id ?? currentUser?.userId ?? currentUser?.id ?? null;
  const defaultSignature = stripEmailPrefix(
    currentUser?.full_name || currentUser?.fullName || currentUser?.username || ''
  );

  const [activeTab, setActiveTab] = useState('pending');
  const [historyFilter, setHistoryFilter] = useState('ALL');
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

  const fetchPendingRequests = useCallback(async () => {
    const res = await fetchNpiRequests({ queue: 'pm_pending' });
    setRequests(Array.isArray(res.data?.data) ? res.data.data : []);
  }, []);

  const fetchHistoryRequests = useCallback(async () => {
    const res = await fetchNpiRequests();
    const all = Array.isArray(res.data?.data) ? res.data.data : [];
    const processed = all.filter((r) =>
      ['PENDING_WAREHOUSE', 'COMPLETED', 'REJECTED'].includes(r.Status)
    );
    setHistoryList(processed);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([fetchPendingRequests(), fetchHistoryRequests()]);
    } catch (err) {
      toast.error(`Không tải được dữ liệu phiếu NPI: ${err.response?.data?.message || err.message}`);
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
        setHistoryList(all.filter((r) => ['PENDING_WAREHOUSE', 'COMPLETED', 'REJECTED'].includes(r.Status)));
      } catch (err) {
        if (active) {
          toast.error(`Không tải được dữ liệu phiếu NPI: ${err.response?.data?.message || err.message}`);
        }
      }
    })();
    return () => { active = false; };
  }, [toast]);

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'APPROVED') {
      return historyList.filter((r) => r.Status !== 'REJECTED');
    }
    if (historyFilter === 'REJECTED') {
      return historyList.filter((r) => r.Status === 'REJECTED');
    }
    return historyList;
  }, [historyList, historyFilter]);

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
      toast.error(`Không tải được chi tiết vật tư: ${err.response?.data?.message || err.message}`);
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
      width: 170,
      render: (text) => <Text code>{text}</Text>,
    },
    {
      title: 'Ngày yêu cầu',
      dataIndex: 'RequestDate',
      key: 'RequestDate',
      width: 120,
      render: (v) => formatVnDate(v, '-'),
    },
    {
      title: 'Người yêu cầu',
      dataIndex: 'RequesterName',
      key: 'RequesterName',
      width: 160,
      render: (v) => stripEmailPrefix(v) || '-',
    },
    {
      title: 'Phân công PM',
      dataIndex: 'AssignedPmUserID',
      key: 'AssignedPmUserID',
      width: 115,
      render: (val) => (val != null ? String(val) : 'Chưa chỉ định'),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'Status',
      key: 'Status',
      width: 135,
      render: (text) => {
        const cfg = STATUS_BADGE[text] || { text, badgeStatus: 'default' };
        return <Badge status={cfg.badgeStatus} text={cfg.text} />;
      },
    },
    { title: 'Ghi chú', dataIndex: 'Remark', key: 'Remark', ellipsis: true },
    {
      title: 'Thao tác',
      key: 'action',
      width: 235,
      align: 'center',
      render: (_, record) => {
        if (!canApprovePm) {
          return <span style={{ color: '#999', fontSize: 12 }}>Chỉ PM / Admin duyệt</span>;
        }
        return (
          <Space size="small">
            <Button
              type="primary"
              icon={<EyeOutlined />}
              onClick={() => openDetailModal(record, false)}
              disabled={loading}
            >
              Kiểm tra & Duyệt
            </Button>
            <Button
              icon={<CloseCircleOutlined />}
              danger
              onClick={() => handleRejectOpen(record.RequestID)}
              disabled={loading}
            >
              Từ chối
            </Button>
          </Space>
        );
      },
    },
  ];

  const historyColumns = [
    {
      title: 'Mã phiếu',
      dataIndex: 'DocNo',
      key: 'DocNo',
      width: 170,
      render: (text) => <Text code>{text}</Text>,
    },
    {
      title: 'Quyết định PM',
      key: 'pmDecision',
      width: 150,
      render: (_, r) =>
        r.Status === 'REJECTED' ? (
          <Tag color="error" icon={<CloseCircleOutlined />}>
            Đã từ chối
          </Tag>
        ) : (
          <Tag color="success" icon={<CheckCircleOutlined />}>
            Đã đồng ý
          </Tag>
        ),
    },
    {
      title: 'Chữ ký / PM xử lý',
      dataIndex: 'PmConfirmedByName',
      key: 'PmConfirmedByName',
      width: 170,
      render: (v, r) =>
        stripEmailPrefix(v) ||
        (r.PmConfirmedByUserID === currentUserId ? defaultSignature : '') ||
        '-',
    },
    {
      title: 'Lý do từ chối',
      dataIndex: 'RejectReason',
      key: 'RejectReason',
      width: 220,
      render: (reason, r) =>
        r.Status === 'REJECTED' ? (
          <Text type="danger">{reason || 'Không có lý do'}</Text>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: 'Thời gian PM xử lý',
      dataIndex: 'PmConfirmedAt',
      key: 'PmConfirmedAt',
      width: 165,
      render: (v) => formatVnDateTime(v, '-'),
    },
    {
      title: 'Người yêu cầu',
      dataIndex: 'RequesterName',
      key: 'RequesterName',
      width: 160,
      render: (v) => stripEmailPrefix(v) || '-',
    },
    {
      title: 'Trạng thái hiện tại',
      dataIndex: 'Status',
      key: 'Status',
      width: 180,
      render: (text) => {
        const cfg = STATUS_BADGE[text] || { text, badgeStatus: 'default' };
        return <Badge status={cfg.badgeStatus} text={cfg.text} />;
      },
    },
    {
      title: 'Chi tiết',
      key: 'detail',
      width: 110,
      align: 'center',
      render: (_, r) => (
        <Button size="small" icon={<EyeOutlined />} onClick={() => openDetailModal(r, true)}>
          Xem đơn
        </Button>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeaderCard
        accent="amber"
        icon={<ClockCircleOutlined />}
        title="Duyệt phiếu cấp phát NPI"
        subtitle="Kiểm tra vật tư, ký tên duyệt/từ chối và theo dõi lịch sử đơn đã xử lý."
        actions={
          <Button icon={<ReloadOutlined />} onClick={loadData} loading={loading}>
            Làm mới
          </Button>
        }
        filters={
          <div className="flex flex-wrap items-center justify-between gap-3 w-full">
            <Segmented
              value={activeTab}
              onChange={(val) => setActiveTab(val)}
              options={[
                {
                  label: `Chờ duyệt (${requests.length})`,
                  value: 'pending',
                  icon: <ClockCircleOutlined />,
                },
                {
                  label: `Lịch sử đã xử lý (${historyList.length})`,
                  value: 'history',
                  icon: <HistoryOutlined />,
                },
              ]}
            />
            {activeTab === 'history' && (
              <Segmented
                size="small"
                value={historyFilter}
                onChange={setHistoryFilter}
                options={[
                  { label: `Tất cả (${historyList.length})`, value: 'ALL' },
                  {
                    label: `Đã đồng ý (${historyList.filter((r) => r.Status !== 'REJECTED').length})`,
                    value: 'APPROVED',
                  },
                  {
                    label: `Đã từ chối (${historyList.filter((r) => r.Status === 'REJECTED').length})`,
                    value: 'REJECTED',
                  },
                ]}
              />
            )}
          </div>
        }
      />

      <PageContentCard padded>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
            <Spin />
          </div>
        ) : !canApprovePm ? (
          <div
            style={{
              padding: 32,
              textAlign: 'center',
              color: '#f5222d',
              backgroundColor: '#fff1f0',
              border: '1px dashed #ffa39e',
              borderRadius: 8,
            }}
          >
            <ExclamationCircleOutlined style={{ fontSize: 32, marginBottom: 12, display: 'block' }} />
            <div style={{ fontSize: 16, fontWeight: 600 }}>Không có quyền duyệt phiếu NPI</div>
            <div style={{ marginTop: 8 }}>
              Chỉ tài khoản có vai trò <strong>PM</strong> hoặc <strong>Admin</strong> mới được duyệt hoặc từ chối phiếu tại bước R&D PM Confirm.
            </div>
          </div>
        ) : activeTab === 'pending' ? (
          <Table
            rowKey="RequestID"
            columns={pendingColumns}
            dataSource={requests}
            loading={loading}
            size="middle"
            scroll={{ x: 'max-content', y: 'calc(100vh - 300px)' }}
            locale={{ emptyText: 'Không có phiếu nào chờ duyệt PM.' }}
          />
        ) : (
          <Table
            rowKey="RequestID"
            columns={historyColumns}
            dataSource={filteredHistory}
            loading={loading}
            size="middle"
            scroll={{ x: 'max-content', y: 'calc(100vh - 300px)' }}
            locale={{ emptyText: 'Chưa có đơn nào được PM duyệt hoặc từ chối.' }}
          />
        )}
      </PageContentCard>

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
                <Text code>{selectedRequest?.DocNo || '-'}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="Người yêu cầu">
                {stripEmailPrefix(selectedRequest?.RequesterName) || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày yêu cầu">
                {formatVnDate(selectedRequest?.RequestDate, '-')}
              </Descriptions.Item>
              <Descriptions.Item label="Ghi chú phiếu">
                {selectedRequest?.Remark || '-'}
              </Descriptions.Item>
              {reviewReadOnly && (
                <>
                  <Descriptions.Item label="Quyết định PM">
                    {selectedRequest?.Status === 'REJECTED' ? (
                      <Text type="danger">
                        Từ chối ({stripEmailPrefix(selectedRequest?.PmConfirmedByName) || '-'})
                      </Text>
                    ) : (
                      <Text type="success">
                        Đồng ý ({stripEmailPrefix(selectedRequest?.PmConfirmedByName) || '-'})
                      </Text>
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label="Lý do từ chối">
                    {selectedRequest?.Status === 'REJECTED' ? (
                      <Text type="danger">{selectedRequest?.RejectReason || '-'}</Text>
                    ) : (
                      '-'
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

      <Modal
        title="Từ chối phiếu cấp phát"
        open={rejectModal}
        onOk={handleRejectSubmit}
        onCancel={() => !submitting && setRejectModal(false)}
        confirmLoading={submitting}
        okText="Xác nhận từ chối"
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
    </PageContainer>
  );
};

export default NpiPmConfirmPage;
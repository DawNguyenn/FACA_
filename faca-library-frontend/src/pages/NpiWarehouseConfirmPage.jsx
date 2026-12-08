import { useState, useEffect, useCallback } from 'react';
import {
  Table,
  Button,
  Modal,
  Input,
  InputNumber,
  Select,
  Tag,
  message,
  Space,
  Typography,
  Badge,
  Spin,
  Descriptions,
  Segmented,
} from 'antd';
import {
  InboxOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  HistoryOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import axios from 'axios';
import { formatVnDate, formatVnDateTime } from '../utils/vnDateTime';

const { Text } = Typography;
const { Option } = Select;

const API_BASE = '/api/npi-requests';
const IQC_RESULT_OPTIONS = ['PASS', 'FAIL', 'HOLD', 'PENDING', 'WAIVED'];

const stripEmailPrefix = (val) => {
  if (!val) return '';
  return String(val)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
    .replace(/^[-–—|:/,\s]+/, '')
    .trim();
};

const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const getCurrentUser = () => {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const STATUS_BADGE = {
  PENDING_PM: { text: 'Chờ PM duyệt', badgeStatus: 'warning' },
  PENDING_WAREHOUSE: { text: 'PM đã duyệt · Chờ kho xuất', badgeStatus: 'processing' },
  COMPLETED: { text: 'Đã xuất kho · Hoàn tất', badgeStatus: 'success' },
  REJECTED: { text: 'Từ chối', badgeStatus: 'error' },
};

export const NpiWarehouseConfirmPage = () => {
  const currentUser = getCurrentUser();
  const defaultWarehouseSignature = stripEmailPrefix(
    currentUser?.full_name || currentUser?.fullName || currentUser?.username || ''
  );

  const [activeTab, setActiveTab] = useState('pending');
  const [requests, setRequests] = useState([]);
  const [historyList, setHistoryList] = useState([]);
  const [loading, setLoading] = useState(false);

  const [confirmModal, setConfirmModal] = useState(false);
  const [readOnlyModal, setReadOnlyModal] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [confirmLines, setConfirmLines] = useState([]);
  const [rdOpConfirm, setRdOpConfirm] = useState('');
  const [npiLineConfirm, setNpiLineConfirm] = useState('');
  const [warehouseSignature, setWarehouseSignature] = useState('');

  const fetchPendingRequests = useCallback(async () => {
    const res = await axios.get(`${API_BASE}?queue=wh_pending`, {
      headers: getAuthHeaders(),
    });
    setRequests(Array.isArray(res.data?.data) ? res.data.data : []);
  }, []);

  const fetchHistoryRequests = useCallback(async () => {
    const res = await axios.get(API_BASE, {
      headers: getAuthHeaders(),
    });
    const all = Array.isArray(res.data?.data) ? res.data.data : [];
    setHistoryList(all.filter((r) => r.Status === 'COMPLETED'));
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([fetchPendingRequests(), fetchHistoryRequests()]);
    } catch (err) {
      message.error(
        `Không tải được dữ liệu kho NPI: ${err.response?.data?.message || err.message}`
      );
    } finally {
      setLoading(false);
    }
  }, [fetchPendingRequests, fetchHistoryRequests]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openRequestModal = async (record, isReadOnly = false) => {
    setSelectedRequest(record);
    setReadOnlyModal(isReadOnly);
    setRdOpConfirm(isReadOnly ? record?.RdOpConfirm || '' : '');
    setNpiLineConfirm(isReadOnly ? record?.NpiLineConfirm || '' : '');
    setWarehouseSignature(
      isReadOnly ? stripEmailPrefix(record?.WarehouseStaffName) || '' : defaultWarehouseSignature
    );
    setConfirmLines([]);
    setConfirmModal(true);
    setDetailLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/${record.RequestID}`, {
        headers: getAuthHeaders(),
      });
      const detail = res.data?.data || {};
      setSelectedRequest((prev) => ({ ...prev, ...detail }));
      setConfirmLines(Array.isArray(detail.lines) ? detail.lines : []);
      if (isReadOnly) {
        setRdOpConfirm(detail.RdOpConfirm || '');
        setNpiLineConfirm(detail.NpiLineConfirm || '');
        setWarehouseSignature(stripEmailPrefix(detail.WarehouseStaffName) || '');
      }
    } catch (err) {
      message.error(`Không tải chi tiết phiếu: ${err.response?.data?.message || err.message}`);
    } finally {
      setDetailLoading(false);
    }
  };

  const updateLineField = (lineId, field, value) => {
    setConfirmLines((prev) =>
      prev.map((item) => (item.LineID === lineId ? { ...item, [field]: value } : item))
    );
  };

  const handleConfirmSubmit = async () => {
    const requestId = selectedRequest?.RequestID;
    if (!requestId) return;

    const cleanSig = stripEmailPrefix(warehouseSignature);
    if (!cleanSig) {
      message.error('Vui lòng nhập chữ ký xác nhận xuất kho trước khi thực hiện');
      return;
    }

    const lines = confirmLines.map((line) => ({
      LineID: line.LineID,
      LotID: line.LotID ? String(line.LotID).trim() : null,
      IQC_Result: line.IQC_Result || null,
      Quantity: line.Quantity != null ? Number(line.Quantity) : 0,
    }));

    setSubmitting(true);
    try {
      await axios.patch(
        `${API_BASE}/${requestId}/warehouse-confirm`,
        {
          rdOpConfirm: rdOpConfirm.trim() || null,
          npiLineConfirm: npiLineConfirm.trim() || null,
          warehouseSignature: cleanSig,
          lines,
        },
        { headers: getAuthHeaders() }
      );
      message.success('Đã xác nhận xuất kho và cập nhật tồn kho.');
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
      message.error(
        `Xác nhận xuất kho thất bại: ${err.response?.data?.message || err.message}`
      );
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
      width: 165,
      render: (v) => stripEmailPrefix(v) || '-',
    },
    {
      title: 'PM duyệt & Thời gian',
      key: 'pmConfirmInfo',
      width: 225,
      render: (_, r) => {
        const pmName = stripEmailPrefix(r.PmConfirmedByName);
        const pmTime = r.PmConfirmedAt ? formatVnDateTime(r.PmConfirmedAt, '') : '';
        if (!pmName && !pmTime) {
          return <Tag color="success">Đã qua PM</Tag>;
        }
        return (
          <div>
            <div>
              <Tag color="success" icon={<CheckCircleOutlined />}>
                {pmName || 'PM đã duyệt'}
              </Tag>
            </div>
            {pmTime && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {pmTime}
              </Text>
            )}
          </div>
        );
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'Status',
      key: 'Status',
      width: 185,
      render: (text) => {
        const cfg = STATUS_BADGE[text] || { text, badgeStatus: 'default' };
        return <Badge status={cfg.badgeStatus} text={cfg.text} />;
      },
    },
    {
      title: 'Ghi chú',
      dataIndex: 'Remark',
      key: 'Remark',
      ellipsis: true,
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 155,
      align: 'center',
      render: (_, record) => (
        <Button
          type="primary"
          icon={<InboxOutlined />}
          onClick={() => openRequestModal(record, false)}
          disabled={loading}
        >
          Xác nhận xuất kho
        </Button>
      ),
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
      title: 'PM duyệt & Thời gian',
      key: 'pmHistoryInfo',
      width: 215,
      render: (_, r) => (
        <div>
          <div>
            <Tag color="success" icon={<CheckCircleOutlined />}>
              {stripEmailPrefix(r.PmConfirmedByName) || 'PM đã duyệt'}
            </Tag>
          </div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {r.PmConfirmedAt ? formatVnDateTime(r.PmConfirmedAt, '-') : '-'}
          </Text>
        </div>
      ),
    },
    {
      title: 'Người xuất kho',
      dataIndex: 'WarehouseStaffName',
      key: 'WarehouseStaffName',
      width: 165,
      render: (v) => stripEmailPrefix(v) || '-',
    },
    {
      title: 'Thời gian xuất kho',
      dataIndex: 'WarehouseConfirmedAt',
      key: 'WarehouseConfirmedAt',
      width: 165,
      render: (v) => formatVnDateTime(v, '-'),
    },
    {
      title: 'Ghi chú R&D OP / Line',
      key: 'whNotes',
      width: 210,
      render: (_, r) => {
        const notes = [
          r.RdOpConfirm ? `OP: ${r.RdOpConfirm}` : null,
          r.NpiLineConfirm ? `Line: ${r.NpiLineConfirm}` : null,
        ].filter(Boolean);
        return notes.length ? notes.join(' · ') : '-';
      },
    },
    {
      title: 'Người yêu cầu',
      dataIndex: 'RequesterName',
      key: 'RequesterName',
      width: 160,
      render: (v) => stripEmailPrefix(v) || '-',
    },
    {
      title: 'Trạng thái',
      dataIndex: 'Status',
      key: 'Status',
      width: 175,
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
        <Button size="small" icon={<EyeOutlined />} onClick={() => openRequestModal(r, true)}>
          Xem đơn
        </Button>
      ),
    },
  ];

  const editableLineColumns = [
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 55 },
    {
      title: 'Model-Config',
      dataIndex: 'ModelConfigName',
      key: 'ModelConfigName',
      width: 135,
      render: (v) => v || '-',
    },
    {
      title: 'Vật tư / Mô tả',
      dataIndex: 'MaterialDescription',
      key: 'MaterialDescription',
      width: 210,
      render: (v, r) => v || r.MaterialID || '-',
    },
    {
      title: 'LG PartNo',
      dataIndex: 'LG_PartNo',
      key: 'LG_PartNo',
      width: 120,
      render: (v) => v || '-',
    },
    {
      title: 'Config',
      dataIndex: 'Config',
      key: 'Config',
      width: 95,
      render: (v) => v || '-',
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
      width: 105,
      render: (val, record) => (
        <InputNumber
          size="small"
          min={0.0001}
          step="any"
          style={{ width: '100%' }}
          value={val}
          onChange={(v) => updateLineField(record.LineID, 'Quantity', v)}
        />
      ),
    },
    { title: 'Đơn vị', dataIndex: 'Unit', key: 'Unit', width: 70 },
    {
      title: 'Kết quả IQC',
      dataIndex: 'IQC_Result',
      key: 'IQC_Result',
      width: 115,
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
  ];

  const readOnlyLineColumns = [
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 55 },
    {
      title: 'Model-Config',
      dataIndex: 'ModelConfigName',
      key: 'ModelConfigName',
      width: 135,
      render: (v) => v || '-',
    },
    {
      title: 'Vật tư / Mô tả',
      dataIndex: 'MaterialDescription',
      key: 'MaterialDescription',
      width: 210,
      render: (v, r) => v || r.MaterialID || '-',
    },
    {
      title: 'LG PartNo',
      dataIndex: 'LG_PartNo',
      key: 'LG_PartNo',
      width: 120,
      render: (v) => v || '-',
    },
    {
      title: 'Config',
      dataIndex: 'Config',
      key: 'Config',
      width: 95,
      render: (v) => v || '-',
    },
    {
      title: 'Mã Lô (LotID)',
      dataIndex: 'LotID',
      key: 'LotID',
      width: 125,
      render: (v) => v || '-',
    },
    { title: 'Số lượng', dataIndex: 'Quantity', key: 'Quantity', width: 95 },
    { title: 'Đơn vị', dataIndex: 'Unit', key: 'Unit', width: 70 },
    {
      title: 'Kết quả IQC',
      dataIndex: 'IQC_Result',
      key: 'IQC_Result',
      width: 105,
      render: (v) => v || '-',
    },
  ];

  const pmSignerDisplay = stripEmailPrefix(selectedRequest?.PmConfirmedByName) || '-';
  const pmSignedAtDisplay = selectedRequest?.PmConfirmedAt
    ? formatVnDateTime(selectedRequest.PmConfirmedAt, '-')
    : '-';

  return (
    <div style={{ padding: 24 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          marginBottom: 20,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
            <InboxOutlined /> Xác nhận xuất kho NPI (R&D Warehouse Staff)
          </h2>
          <Text type="secondary">
            Xác nhận cấp phát vật tư sau duyệt PM và đối chiếu lịch sử phiếu đã xuất kho.
          </Text>
        </div>
        <Space>
          <Segmented
            value={activeTab}
            onChange={(val) => setActiveTab(val)}
            options={[
              {
                label: `Chờ xuất kho (${requests.length})`,
                value: 'pending',
                icon: <InboxOutlined />,
              },
              {
                label: `Lịch sử đã xuất (${historyList.length})`,
                value: 'history',
                icon: <HistoryOutlined />,
              },
            ]}
          />
          <Button icon={<ReloadOutlined />} onClick={loadData} loading={loading}>
            Làm mới
          </Button>
        </Space>
      </div>

      {activeTab === 'pending' ? (
        <Table
          rowKey="RequestID"
          columns={pendingColumns}
          dataSource={requests}
          loading={loading}
          size="middle"
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'Không có phiếu nào chờ kho xác nhận xuất.' }}
        />
      ) : (
        <Table
          rowKey="RequestID"
          columns={historyColumns}
          dataSource={historyList}
          loading={loading}
          size="middle"
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'Chưa có phiếu nào được xác nhận xuất kho.' }}
        />
      )}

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
        cancelText="Hủy"
        cancelButtonProps={{ style: readOnlyModal ? { display: 'none' } : undefined }}
        width={920}
      >
        {detailLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}>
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
              <Descriptions.Item label="PM đã duyệt">
                <Tag color="success" icon={<CheckCircleOutlined />}>
                  {pmSignerDisplay}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Thời gian PM duyệt">
                {pmSignedAtDisplay}
              </Descriptions.Item>
              {readOnlyModal && (
                <>
                  <Descriptions.Item label="Người xuất kho">
                    {stripEmailPrefix(selectedRequest?.WarehouseStaffName) || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Thời gian xuất kho">
                    {selectedRequest?.WarehouseConfirmedAt
                      ? formatVnDateTime(selectedRequest.WarehouseConfirmedAt, '-')
                      : '-'}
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
              style={{ marginBottom: 16 }}
              locale={{ emptyText: 'Không có dòng vật tư.' }}
            />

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
              </>
            )}

            {readOnlyModal && (
              <Descriptions bordered size="small" column={2}>
                <Descriptions.Item label="Ghi chú R&D OP">
                  {selectedRequest?.RdOpConfirm || '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Ghi chú NPI Line">
                  {selectedRequest?.NpiLineConfirm || '-'}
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
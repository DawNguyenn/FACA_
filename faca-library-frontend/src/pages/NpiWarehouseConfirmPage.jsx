import { useState, useEffect, useCallback } from 'react';
import {
  Table,
  Button,
  Modal,
  Input,
  InputNumber,
  Select,
  Tag,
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
import {
  fetchNpiRequests,
  fetchNpiRequestDetail,
  confirmNpiRequestWarehouse,
} from '../services/npiRequestService';
import { canEditWarehouseUser } from '../services/authUtils';
import { getCurrentUser, stripEmailPrefix } from '../utils/userHelpers';
import { formatVnDate, formatVnDateTime } from '../utils/vnDateTime';
import { useToast } from '../hooks/useToast';
import { emitNotificationsRefresh } from '../services/notificationService';
import {
  IQC_RESULT_OPTIONS,
  NPI_WH_STATUS_BADGE as STATUS_BADGE,
  resolveLineModel,
} from '../components/npi/npiConfig';
import NpiQuantitySummaryBar from '../components/npi/NpiQuantitySummaryBar';
import {
  PageContainer,
  PageHeaderCard,
  PageContentCard,
} from '../components/common/PageContainer';

const { Text } = Typography;
const { Option } = Select;

export const NpiWarehouseConfirmPage = () => {
  const toast = useToast();
  const currentUser = getCurrentUser();
  const canConfirmWarehouse = canEditWarehouseUser(currentUser);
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
        `Không tải được dữ liệu kho NPI: ${err.response?.data?.message || err.message}`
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
            `Không tải được dữ liệu kho NPI: ${err.response?.data?.message || err.message}`
          );
        }
      }
    })();
    return () => { active = false; };
  }, [toast]);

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
    setConfirmLines((prev) =>
      prev.map((item) => (item.LineID === lineId ? { ...item, [field]: value } : item))
    );
  };

  const handleConfirmSubmit = async () => {
    const requestId = selectedRequest?.RequestID;
    if (!requestId) return;

    const cleanSig = stripEmailPrefix(warehouseSignature);
    if (!cleanSig) {
      toast.error('Vui lòng nhập chữ ký xác nhận xuất kho trước khi thực hiện');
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
      await confirmNpiRequestWarehouse(requestId, {
        rdOpConfirm: rdOpConfirm.trim() || null,
        npiLineConfirm: npiLineConfirm.trim() || null,
        warehouseSignature: cleanSig,
        lines,
      });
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
      toast.error(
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
      render: (_, record) => {
        if (!canConfirmWarehouse) {
          return <span style={{ color: '#999', fontSize: 12 }}>Chỉ WareHouse / Admin</span>;
        }
        return (
          <Button
            type="primary"
            icon={<InboxOutlined />}
            onClick={() => openRequestModal(record, false)}
            disabled={loading}
          >
            Xác nhận xuất kho
          </Button>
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
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 55, align: 'center' },
    {
      title: 'Model',
      dataIndex: 'ModelName',
      key: 'ModelName',
      width: 95,
      render: (_, r) => {
        const m = resolveLineModel(r);
        return m !== '-' ? <Tag color="blue">{m}</Tag> : '-';
      },
    },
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
    { title: 'STT', dataIndex: 'STT', key: 'STT', width: 55, align: 'center' },
    {
      title: 'Model',
      dataIndex: 'ModelName',
      key: 'ModelName',
      width: 95,
      render: (_, r) => {
        const m = resolveLineModel(r);
        return m !== '-' ? <Tag color="blue">{m}</Tag> : '-';
      },
    },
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
    <PageContainer>
      <PageHeaderCard
        accent="emerald"
        icon={<InboxOutlined />}
        title="Xác nhận xuất kho NPI (R&D Warehouse Staff)"
        subtitle="Xác nhận cấp phát vật tư sau duyệt PM và đối chiếu lịch sử phiếu đã xuất kho."
        actions={
          <Button icon={<ReloadOutlined />} onClick={loadData} loading={loading}>
            Làm mới
          </Button>
        }
        filters={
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
        }
      />

      <PageContentCard padded>
        {activeTab === 'pending' ? (
          <Table
            rowKey="RequestID"
            columns={pendingColumns}
            dataSource={requests}
            loading={loading}
            size="middle"
            scroll={{ x: 'max-content', y: 'calc(100vh - 300px)' }}
            locale={{ emptyText: 'Không có phiếu nào chờ kho xác nhận xuất.' }}
          />
        ) : (
          <Table
            rowKey="RequestID"
            columns={historyColumns}
            dataSource={historyList}
            loading={loading}
            size="middle"
            scroll={{ x: 'max-content', y: 'calc(100vh - 300px)' }}
            locale={{ emptyText: 'Chưa có phiếu nào được xác nhận xuất kho.' }}
          />
        )}
      </PageContentCard>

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
        width={1120}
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
    </PageContainer>
  );
};

export default NpiWarehouseConfirmPage;
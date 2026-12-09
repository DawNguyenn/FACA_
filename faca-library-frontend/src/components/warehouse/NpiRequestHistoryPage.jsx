import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Table,
  Button,
  Modal,
  Input,
  Select,
  Tag,
  Space,
  Typography,
  Descriptions,
  Timeline,
  message,
} from 'antd';
import {
  HistoryOutlined,
  ReloadOutlined,
  EyeOutlined,
  SearchOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  ClockCircleFilled,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import {
  fetchNpiRequests,
  fetchNpiRequestDetail,
  fetchNpiRequestLogs,
} from '../../services/npiRequestService';
import '../../styles/WarehouseForms.css';
import { formatVnDate, formatVnDateTime } from '../../utils/vnDateTime';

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
      modelConfigName: line.ModelConfigName || '-',
      materialDescription:
        line.MaterialDescription || (line.MaterialID ? `Material #${line.MaterialID}` : '-'),
      lgPartNo: line.LG_PartNo || '-',
      config: line.Config || '-',
      lotId: line.LotID || '-',
      quantity: line.Quantity ?? '-',
      unit: line.Unit || 'EA',
      requesterName: req.RequesterName || '-',
      pmConfirmDisplay:
        req.Status === 'REJECTED'
          ? `Từ chối (${req.PmConfirmedByName || 'PM'})`
          : req.PmConfirmedByName || (req.Status === 'PENDING_PM' ? 'Chờ duyệt' : '-'),
      warehouseStaffDisplay:
        req.WarehouseStaffName || (req.Status === 'PENDING_WAREHOUSE' ? 'Chờ xuất' : '-'),
      rdOpConfirm: req.RdOpConfirm || '-',
      npiLineConfirm: req.NpiLineConfirm || '-',
      remark: req.Remark || '-',
      iqcResult: line.IQC_Result || '-',
    }));
  });

const buildColumns = (onOpenDetail) => [
  {
    title: 'Mã phiếu / Trạng thái PM',
    key: 'docAndPmStatus',
    width: 210,
    fixed: 'left',
    render: (_, r) => {
      const meta = STATUS_META[r.status] || { label: r.status, color: 'default' };
      return (
        <div>
          <div><Text code>{r.docNo}</Text></div>
          <Tag color={meta.color} icon={meta.icon} style={{ marginTop: 4 }}>
            {meta.label}
          </Tag>
        </div>
      );
    },
  },
  {
    title: 'Lý do từ chối (PM)',
    dataIndex: 'rejectReason',
    key: 'rejectReason',
    width: 190,
    render: (reason, r) =>
      r.status === 'REJECTED' ? (
        <Text type="danger">{reason || 'Không ghi lý do'}</Text>
      ) : (
        <Text type="secondary">-</Text>
      ),
  },
  { title: 'STT', dataIndex: 'stt', key: 'stt', width: 65, align: 'center' },
  {
    title: 'Request Date',
    dataIndex: 'requestDate',
    key: 'requestDate',
    width: 120,
    render: (v) => formatVnDate(v, '-'),
  },
  { title: 'Model-Config Name', dataIndex: 'modelConfigName', key: 'modelConfigName', width: 155 },
  {
    title: 'Material Description (Tên NVL_Vendor_Config)',
    dataIndex: 'materialDescription',
    key: 'materialDescription',
    width: 240,
  },
  { title: 'LG PartNo', dataIndex: 'lgPartNo', key: 'lgPartNo', width: 130 },
  { title: 'Config', dataIndex: 'config', key: 'config', width: 100 },
  { title: 'Lot ID', dataIndex: 'lotId', key: 'lotId', width: 125 },
  { title: 'Quantity', dataIndex: 'quantity', key: 'quantity', width: 95, align: 'right' },
  { title: 'Unit', dataIndex: 'unit', key: 'unit', width: 75, align: 'center' },
  { title: 'R&D DRI Requester', dataIndex: 'requesterName', key: 'requesterName', width: 150 },
  { title: 'R&D PM Confirm', dataIndex: 'pmConfirmDisplay', key: 'pmConfirmDisplay', width: 165 },
  {
    title: 'R&D Warehouse Staff',
    dataIndex: 'warehouseStaffDisplay',
    key: 'warehouseStaffDisplay',
    width: 165,
  },
  { title: 'R&D OP Confirm', dataIndex: 'rdOpConfirm', key: 'rdOpConfirm', width: 135 },
  { title: 'NPI Line Confirm', dataIndex: 'npiLineConfirm', key: 'npiLineConfirm', width: 135 },
  {
    title: 'Ghi chú (Qty cả lô hàng/Bill-Invoice)',
    dataIndex: 'remark',
    key: 'remark',
    width: 210,
    ellipsis: true,
  },
  { title: 'IQC Result', dataIndex: 'iqcResult', key: 'iqcResult', width: 105, align: 'center' },
  {
    title: 'Đối chiếu',
    key: 'detail',
    width: 110,
    fixed: 'right',
    align: 'center',
    render: (_, r) => (
      <Button size="small" icon={<EyeOutlined />} onClick={() => onOpenDetail(r.requestId)}>
        Lịch sử
      </Button>
    ),
  },
];

export const NpiRequestHistoryPage = () => {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);

  const loadHistoryRows = useCallback(async (status) => {
    const params = status && status !== 'ALL' ? { status } : {};
    const listRes = await fetchNpiRequests(params);
    const headers = Array.isArray(listRes.data?.data) ? listRes.data.data : [];

    const details = await Promise.all(
      headers.map(async (h) => {
        try {
          const dRes = await fetchNpiRequestDetail(h.RequestID);
          return dRes.data?.data || { ...h, lines: [] };
        } catch {
          return { ...h, lines: [] };
        }
      })
    );
    return flattenRequestRows(details);
  }, []);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await loadHistoryRows(statusFilter));
    } catch (err) {
      message.error(`Không tải được lịch sử yêu cầu: ${err.response?.data?.message || err.message}`);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, loadHistoryRows]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const nextRows = await loadHistoryRows(statusFilter);
        if (active) setRows(nextRows);
      } catch (err) {
        if (active) {
          message.error(`Không tải được lịch sử yêu cầu: ${err.response?.data?.message || err.message}`);
          setRows([]);
        }
      }
    })();
    return () => { active = false; };
  }, [statusFilter, loadHistoryRows]);

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rows;
    const fields = [
      'docNo',
      'materialDescription',
      'lgPartNo',
      'lotId',
      'requesterName',
      'rejectReason',
    ];
    return rows.filter((r) => fields.some((f) => String(r[f] || '').toLowerCase().includes(q)));
  }, [rows, searchText]);

  const openDetailModal = useCallback(async (requestId) => {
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
      message.error(`Không tải được chi tiết phiếu: ${err.message}`);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const columns = useMemo(() => buildColumns(openDetailModal), [openDetailModal]);

  return (
    <div className="warehouse-form-page">
      <style>{`
        .npi-clean-search.ant-input-affix-wrapper {
          padding: 4px 11px !important;
          border-radius: 8px !important;
          background: #fff !important;
        }
        .npi-clean-search.ant-input-affix-wrapper > input.ant-input,
        .npi-clean-search.ant-input-affix-wrapper input {
          border: none !important;
          outline: none !important;
          box-shadow: none !important;
          background: transparent !important;
          padding: 0 !important;
          border-radius: 0 !important;
        }
      `}</style>

      <div className="warehouse-form-card" style={{ maxWidth: '100%', width: '100%' }}>
        <div className="warehouse-form-header">
          <div className="warehouse-form-header-row">
            <div className="warehouse-form-title-content">
              <h2 className="warehouse-form-title">
                <HistoryOutlined /> Lịch sử yêu cầu cấp phát vật tư - Kho NPI
              </h2>
              <p className="warehouse-form-subtitle">
                Công ty TNHH LG Innotek Việt Nam Hải Phòng · Theo dõi trạng thái duyệt PM, lý do từ chối và lịch sử xuất kho đối chiếu.
              </p>
            </div>
            <Space>
              <Button icon={<ReloadOutlined />} onClick={fetchHistory} loading={loading}>
                Làm mới
              </Button>
              <button
                type="button"
                className="warehouse-form-back-btn"
                onClick={() => navigate('/warehouse/material-issuance')}
              >
                + Tạo phiếu mới
              </button>
            </Space>
          </div>
        </div>

        <div className="warehouse-form-body">
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <Input
              allowClear
              className="npi-clean-search"
              prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
              placeholder="Tìm mã phiếu, vật tư, PartNo, Lot ID, người yêu cầu..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 340 }}
            />
            <Select
              value={statusFilter}
              onChange={setStatusFilter}
              style={{ width: 230 }}
            >
              <Option value="ALL">Tất cả trạng thái</Option>
              <Option value="PENDING_PM">Chờ PM duyệt</Option>
              <Option value="PENDING_WAREHOUSE">PM đã đồng ý · Chờ Kho xuất</Option>
              <Option value="COMPLETED">Đã xuất kho · Hoàn tất</Option>
              <Option value="REJECTED">PM đã từ chối</Option>
            </Select>
          </div>

          <Table
            rowKey="rowKey"
            columns={columns}
            dataSource={filteredRows}
            loading={loading}
            size="small"
            scroll={{ x: 2450 }}
            pagination={{ pageSize: 20, showSizeChanger: true }}
            locale={{ emptyText: 'Chưa có yêu cầu cấp phát NPI nào.' }}
          />
        </div>
      </div>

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
        width={820}
      >
        {detailLoading ? (
          <div style={{ padding: 24, textAlign: 'center' }}>Đang tải dữ liệu đối chiếu...</div>
        ) : !selectedDetail ? (
          <div style={{ padding: 24, textAlign: 'center' }}>Không tìm thấy chi tiết phiếu.</div>
        ) : (
          <>
            <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Mã phiếu">
                <Text code>{selectedDetail.DocNo}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái hiện tại">
                <Tag color={STATUS_META[selectedDetail.Status]?.color || 'default'}>
                  {STATUS_META[selectedDetail.Status]?.label || selectedDetail.Status}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Người gửi (R&D DRI)">
                {selectedDetail.RequesterName || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày yêu cầu">
                {formatVnDate(selectedDetail.RequestDate, '-')}
              </Descriptions.Item>
              <Descriptions.Item label="Xác nhận của R&D PM">
                {selectedDetail.Status === 'REJECTED' ? (
                  <Text type="danger">
                    Từ chối bởi {selectedDetail.PmConfirmedByName || '-'} ({formatVnDateTime(selectedDetail.PmConfirmedAt, '-')})
                  </Text>
                ) : selectedDetail.PmConfirmedByName ? (
                  <Text type="success">
                    Đồng ý · Ký tên: {selectedDetail.PmConfirmedByName} ({formatVnDateTime(selectedDetail.PmConfirmedAt, '-')})
                  </Text>
                ) : (
                  'Chờ PM xác nhận'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Lý do từ chối (nếu có)">
                {selectedDetail.Status === 'REJECTED' ? (
                  <Text type="danger">{selectedDetail.RejectReason || '-'}</Text>
                ) : (
                  '-'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="R&D Warehouse Staff">
                {selectedDetail.WarehouseStaffName || '-'}{' '}
                {selectedDetail.WarehouseConfirmedAt
                  ? `(${formatVnDateTime(selectedDetail.WarehouseConfirmedAt, '-')})`
                  : ''}
              </Descriptions.Item>
              <Descriptions.Item label="Ghi chú phiếu">
                {selectedDetail.Remark || '-'}
              </Descriptions.Item>
            </Descriptions>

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
                        <strong>{log.ActionType}</strong> · Bước: <Text code>{log.StepName}</Text> ·{' '}
                        <Text type="secondary">{formatVnDateTime(log.CreatedAt, '-')}</Text>
                      </div>
                      <div>
                        Người thao tác: <strong>{log.ActorName || '-'}</strong> ({log.ActorRole || '-'})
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
                Chưa có bản ghi đối chiếu nào. (Có thể do phiếu này được tạo trước khi hệ thống ghi nhật ký.)
              </Text>
            )}
          </>
        )}
      </Modal>
    </div>
  );
};

export default NpiRequestHistoryPage;
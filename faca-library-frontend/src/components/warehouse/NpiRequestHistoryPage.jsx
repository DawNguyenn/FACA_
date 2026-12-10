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
} from 'antd';
import {
  HistoryOutlined,
  ReloadOutlined,
  EyeOutlined,
  SearchOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  ClockCircleFilled,
  FileExcelOutlined,
} from '@ant-design/icons';
import { exportToExcel } from '../../utils/exportToExcel';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { canEditWarehouse, canApproveMaterialRequest } from '../../services/authUtils';
import {
  fetchNpiRequests,
  fetchNpiRequestDetail,
  fetchNpiRequestLogs,
} from '../../services/npiRequestService';
import '../../styles/WarehouseForms.css';
import { useToast } from '../../hooks/useToast';
import { formatVnDate, formatVnDateTime } from '../../utils/vnDateTime';
import { NPI_LINE_COLUMNS, resolveLineModel } from '../npi/npiConfig';
import NpiQuantitySummaryBar from '../npi/NpiQuantitySummaryBar';
import {
  PageContainer,
  PageHeaderCard,
  PageContentCard,
} from '../common/PageContainer';
import TableSkeleton from '../common/TableSkeleton';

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
      pmStatus: req.PmStatus || (req.Status === 'REJECTED' ? 'REJECTED' : req.Status === 'PENDING_PM' ? 'PENDING' : 'APPROVED'),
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

const buildColumns = (onOpenDetail) => [
  {
    title: 'Mã phiếu / Trạng thái',
    key: 'docAndPmStatus',
    width: 215,
    fixed: 'left',
    render: (_, r) => {
      const meta = STATUS_META[r.status] || { label: r.status, color: 'default' };
      return (
        <div>
          <div>
            <Text code>{r.docNo}</Text>
            <span className="ml-1.5 text-[11px] text-slate-400">#{r.stt}</span>
          </div>
          <Tag color={meta.color} icon={meta.icon} style={{ marginTop: 4 }}>
            {meta.label}
          </Tag>
        </div>
      );
    },
  },
  {
    title: 'Ngày YC',
    dataIndex: 'requestDate',
    key: 'requestDate',
    width: 105,
    render: (v) => formatVnDate(v, '-'),
  },
  {
    title: 'Model',
    dataIndex: 'modelName',
    key: 'modelName',
    width: 90,
    render: (v) => (v && v !== '-' ? <Tag color="blue">{v}</Tag> : '-'),
  },
  { title: 'Model-Config', dataIndex: 'modelConfigName', key: 'modelConfigName', width: 145 },
  {
    title: 'Vật tư (Material Description)',
    dataIndex: 'materialDescription',
    key: 'materialDescription',
    width: 225,
    ellipsis: true,
  },
  { title: 'LG PartNo', dataIndex: 'lgPartNo', key: 'lgPartNo', width: 125 },
  { title: 'Config', dataIndex: 'config', key: 'config', width: 95 },
  { title: 'Lot ID', dataIndex: 'lotId', key: 'lotId', width: 120 },
  {
    title: 'Số lượng',
    key: 'quantityWithUnit',
    width: 105,
    align: 'right',
    render: (_, r) => (
      <span className="font-semibold text-slate-800">
        {r.quantity ?? '-'}{' '}
        <span className="text-xs font-normal text-slate-500">{r.unit || 'EA'}</span>
      </span>
    ),
  },
  { title: 'Người yêu cầu', dataIndex: 'requesterName', key: 'requesterName', width: 145 },
  {
    title: 'Phê duyệt R&D PM',
    key: 'pmApproval',
    width: 205,
    render: (_, r) => {
      if (r.pmStatus === 'REJECTED') {
        return (
          <div>
            <Tag color="error" icon={<CloseCircleFilled />}>PM từ chối</Tag>
            {r.pmApprovedBy && <div className="mt-0.5 text-xs font-medium text-slate-700">{r.pmApprovedBy}</div>}
            {r.rejectReason && (
              <div className="mt-0.5 text-[11px] text-red-600">Lý do: {r.rejectReason}</div>
            )}
            {r.pmApprovedAt && <div className="text-[11px] text-slate-400">{formatVnDateTime(r.pmApprovedAt, '')}</div>}
          </div>
        );
      }
      if (r.pmStatus === 'APPROVED') {
        return (
          <div>
            <Tag color="success" icon={<CheckCircleFilled />}>PM đã duyệt</Tag>
            {r.pmApprovedBy && <div className="mt-0.5 text-xs font-medium text-slate-700">{r.pmApprovedBy}</div>}
            {r.pmApprovedAt && <div className="text-[11px] text-slate-400">{formatVnDateTime(r.pmApprovedAt, '')}</div>}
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
            {r.warehouseApprovedBy && <div className="mt-0.5 text-xs font-medium text-slate-700">{r.warehouseApprovedBy}</div>}
            {r.warehouseApprovedAt && <div className="text-[11px] text-slate-400">{formatVnDateTime(r.warehouseApprovedAt, '')}</div>}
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
  { title: 'IQC', dataIndex: 'iqcResult', key: 'iqcResult', width: 80, align: 'center' },
  {
    title: 'Chi tiết',
    key: 'detail',
    width: 100,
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
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightedRequestId = Number(searchParams.get('id') || 0) || null;
  const isPrivilegedViewer = canEditWarehouse() || canApproveMaterialRequest();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);

  const loadHistoryRows = useCallback(async (status) => {
    const params = { includeLines: 1 };
    if (status && status !== 'ALL') params.status = status;
    const listRes = await fetchNpiRequests(params);
    const headersWithLines = Array.isArray(listRes.data?.data) ? listRes.data.data : [];
    return flattenRequestRows(headersWithLines);
  }, []);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await loadHistoryRows(statusFilter));
    } catch (err) {
      toast.error(`Không tải được lịch sử yêu cầu: ${err.response?.data?.message || err.message}`);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, loadHistoryRows, toast]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const nextRows = await loadHistoryRows(statusFilter);
        if (active) setRows(nextRows);
      } catch (err) {
        if (active) {
          toast.error(`Không tải được lịch sử yêu cầu: ${err.response?.data?.message || err.message}`);
          setRows([]);
        }
      }
    })();
    return () => { active = false; };
  }, [statusFilter, loadHistoryRows, toast]);

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rows;
    const fields = [
      'docNo',
      'modelName',
      'modelConfigName',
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
      toast.error(`Không tải được chi tiết phiếu: ${err.message}`);
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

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

  const columns = useMemo(() => buildColumns(openDetailModal), [openDetailModal]);

  // Tự động mở chi tiết phiếu khi điều hướng từ Chuông thông báo (?id=<RequestID>)
  useEffect(() => {
    if (highlightedRequestId) {
      openDetailModal(highlightedRequestId);
    }
  }, [highlightedRequestId, openDetailModal]);

  return (
    <PageContainer>
      {!isPrivilegedViewer && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-800">
          <span>
            Bạn đang xem danh sách phiếu yêu cầu và lịch sử giao dịch của cá nhân bạn.
          </span>
        </div>
      )}
      <PageHeaderCard
        accent="emerald"
        icon={<HistoryOutlined />}
        title="Lịch sử yêu cầu cấp phát vật tư - Kho NPI"
        subtitle="Công ty TNHH LG Innotek Việt Nam Hải Phòng · Theo dõi trạng thái duyệt PM, lý do từ chối và lịch sử xuất kho đối chiếu."
        actions={
          <Space wrap>
            <Button
              icon={<FileExcelOutlined />}
              onClick={handleExportExcel}
              loading={exporting}
              disabled={loading || filteredRows.length === 0}
              style={{ borderColor: '#10b981', color: '#047857', background: '#ecfdf5' }}
            >
              Xuất Excel
            </Button>
            <Button icon={<ReloadOutlined />} onClick={fetchHistory} loading={loading}>
              Làm mới
            </Button>
            <Button
              type="primary"
              onClick={() => navigate('/warehouse/material-issuance')}
            >
              + Tạo phiếu mới
            </Button>
          </Space>
        }
        filters={
          <Space wrap size="middle">
            <Input
              allowClear
              prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
              placeholder="Tìm mã phiếu, vật tư, PartNo, Lot ID, người yêu cầu..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 340, maxWidth: '100%' }}
            />
            <Select
              value={statusFilter}
              onChange={setStatusFilter}
              style={{ width: 240 }}
            >
              <Option value="ALL">Tất cả trạng thái</Option>
              <Option value="PENDING_PM">Chờ PM duyệt</Option>
              <Option value="PENDING_WAREHOUSE">PM đã đồng ý · Chờ Kho xuất</Option>
              <Option value="COMPLETED">Đã xuất kho · Hoàn tất</Option>
              <Option value="REJECTED">PM đã từ chối</Option>
            </Select>
          </Space>
        }
      />

      <PageContentCard padded>
        {loading && filteredRows.length === 0 ? (
          <TableSkeleton rows={6} cols={6} />
        ) : (
          <Table
            rowKey="rowKey"
            columns={columns}
            dataSource={filteredRows}
            loading={loading}
            size="small"
            scroll={{ x: 'max-content', y: 'calc(100vh - 280px)' }}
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
      </PageContentCard>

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
              <Descriptions.Item label="Xác nhận OP / NPI Line">
                {[
                  selectedDetail.RdOpConfirm ? `OP: ${selectedDetail.RdOpConfirm}` : '',
                  selectedDetail.NpiLineConfirm ? `NPI Line: ${selectedDetail.NpiLineConfirm}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ghi chú phiếu" span={2}>
                {selectedDetail.Remark || '-'}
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
    </PageContainer>
  );
};

export default NpiRequestHistoryPage;
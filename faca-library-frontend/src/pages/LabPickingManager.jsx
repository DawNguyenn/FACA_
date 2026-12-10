import { useState, useEffect, useCallback } from 'react';
import {
  Table,
  Button,
  Select,
  Tag,
  Modal,
  InputNumber,
  Space,
  Descriptions,
  AutoComplete,
} from 'antd';
import {
  CheckCircleOutlined,
  EyeOutlined,
  ReloadOutlined,
  CloseCircleOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import {
  fetchLabPickingRequests,
  fetchLabPickingRequestDetail,
  updateLabPickingRequest,
  deliverLabPickingRequest,
} from '../services/labService';
import { canEditWarehouse } from '../services/authUtils';
import useLabModelConfigOptions from '../hooks/useLabModelConfigOptions';
import { filterOptionByText } from '../utils/filterHelpers';
import { useToast } from '../hooks/useToast';
import { emitNotificationsRefresh } from '../services/notificationService';
import { FlaskConical } from 'lucide-react';
import {
  PageContainer,
  PageHeaderCard,
  PageContentCard,
} from '../components/common/PageContainer';

const { Option } = Select;

const STATUS_META = {
  PENDING: { label: 'Chờ duyệt / chờ nhặt', color: 'gold' },
  IN_PROGRESS: { label: 'Đã xác nhận / đang nhặt', color: 'blue' },
  DELIVERED: { label: 'Đã bàn giao Lab', color: 'cyan' },
  COMPLETED: { label: 'Hoàn tất', color: 'green' },
  REJECTED: { label: 'Đã từ chối', color: 'red' },
  CANCELLED: { label: 'Đã hủy', color: 'default' },
};

const SAMPLE_TYPE_OPTIONS = [
  { value: 'Module', label: 'Module' },
  { value: 'Cube', label: 'Cube' },
  { value: 'Filter', label: 'Filter' },
];

export const LabPickingManager = () => {
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [sampleTypeFilter, setSampleTypeFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [configFilter, setConfigFilter] = useState('');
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

  const navigate = useNavigate();
  const canApprove = canEditWarehouse();

  const queryRequests = useCallback(
    async (pageNum = 1, pageSize = 20, status = 'PENDING') => {
      const res = await fetchLabPickingRequests({
        status: status || 'PENDING',
        sampleType: sampleTypeFilter || undefined,
        model: modelFilter.trim() || undefined,
        config: configFilter.trim() || undefined,
        page: pageNum,
        limit: pageSize,
      });

      if (res.data?.success) {
        const rows = Array.isArray(res.data.data) ? res.data.data : [];
        return {
          rows: rows.map((r, idx) => ({
            ...r,
            id: r.id ?? r.PickingRequestID ?? idx + 1,
          })),
          pagination: {
            current: res.data.pagination?.currentPage || pageNum,
            pageSize: res.data.pagination?.limit || pageSize,
            total: res.data.pagination?.totalRows ?? rows.length,
          },
        };
      }
      return null;
    },
    [sampleTypeFilter, modelFilter, configFilter]
  );

  const fetchRequests = useCallback(
    async (pageNum = 1, pageSize = 20, status = 'PENDING') => {
      setLoading(true);
      try {
        const result = await queryRequests(pageNum, pageSize, status);
        if (result) {
          setRequests(result.rows);
          setPagination(result.pagination);
        }
      } catch (err) {
        console.error('Lỗi tải danh sách yêu cầu nhặt mẫu:', err.message);
        toast.error('Không thể tải danh sách yêu cầu nhặt mẫu Lab');
      } finally {
        setLoading(false);
      }
    },
    [queryRequests, toast]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const result = await queryRequests(1, pagination.pageSize, statusFilter);
        if (active && result) {
          setRequests(result.rows);
          setPagination(result.pagination);
        }
      } catch (err) {
        if (active) {
          console.error('Lỗi tải danh sách yêu cầu nhặt mẫu:', err.message);
          toast.error('Không thể tải danh sách yêu cầu nhặt mẫu Lab');
        }
      }
    })();
    return () => { active = false; };
  }, [statusFilter, queryRequests, pagination.pageSize, toast]);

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
        err.message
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
          `Đã xác nhận phiếu ${selectedRequest.refNo || selectedRequest.RefNo || reqId} và đồng bộ lên Lab-View`
        );
        emitNotificationsRefresh();
        window.dispatchEvent(new CustomEvent('lab:updated'));
        setModalOpen(false);
        setSelectedRequest(null);
        fetchRequests(pagination.current, pagination.pageSize, statusFilter);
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
          `Đã bàn giao mẫu phiếu ${record.refNo || record.RefNo || reqId} sang Lab-View`
        );
        emitNotificationsRefresh();
        window.dispatchEvent(new CustomEvent('lab:updated'));
        setModalOpen(false);
        setSelectedRequest(null);
        fetchRequests(pagination.current, pagination.pageSize, statusFilter);
      } else {
        toast.error(res.data?.message || 'Bàn giao mẫu sang Lab thất bại');
      }
    } catch (err) {
      toast.error(
        err.response?.data?.message || err.message || 'Lỗi bàn giao mẫu sang Lab'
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
      fetchRequests(pagination.current, pagination.pageSize, statusFilter);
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
      render: (val, row) => <strong>{val || row.RefNo || '-'}</strong>,
    },
    {
      title: 'Kỹ sư yêu cầu',
      dataIndex: 'requesterName',
      key: 'requesterName',
      render: (val, row) => val || row.RequesterName || '-',
    },
    {
      title: 'Loại mẫu',
      dataIndex: 'sampleType',
      key: 'sampleType',
      render: (val, row) => val || row.SampleType || '-',
    },
    {
      title: 'SL yêu cầu',
      dataIndex: 'quantity',
      key: 'quantity',
      align: 'right',
      render: (val, row) => Number(val ?? row.Quantity ?? 0),
    },
    {
      title: 'SL đã nhặt',
      dataIndex: 'confirmedQty',
      key: 'confirmedQty',
      align: 'right',
      render: (val, row) => Number(val ?? row.ConfirmedQty ?? 0),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (val, row) => {
        const st = String(val || row.Status || 'PENDING').toUpperCase();
        const cfg = STATUS_META[st] || { label: st, color: 'default' };
        return <Tag color={cfg.color}>{cfg.label}</Tag>;
      },
    },
    {
      title: 'Ngày tạo',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (val, row) => {
        const raw = val || row.CreatedAt;
        if (!raw) return '-';
        const d = new Date(raw);
        return Number.isNaN(d.getTime()) ? raw : d.toLocaleString('vi-VN');
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, record) => {
        const st = String(record.status || record.Status || 'PENDING').toUpperCase();
        const isPending = st === 'PENDING';
        const isInProgress = st === 'IN_PROGRESS';

        return (
          <Space>
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => openPickModal(record)}
            >
              {isPending && canApprove ? 'Nhặt & xác nhận' : 'Xem chi tiết'}
            </Button>

            {isInProgress && canApprove && (
              <Button
                size="small"
                type="primary"
                icon={<SendOutlined />}
                disabled={submitting}
                onClick={() => handleDeliverToLab(record)}
              >
                Bàn giao Lab
              </Button>
            )}

            {isPending && canApprove && (
              <Button
                size="small"
                danger
                icon={<CloseCircleOutlined />}
                disabled={submitting}
                onClick={() => handleCancelRequest(record)}
              >
                Từ chối
              </Button>
            )}
          </Space>
        );
      },
    },
  ];

  const lineColumns = [
    {
      title: 'Loại mẫu',
      dataIndex: 'SampleType',
      key: 'SampleType',
      render: (val, row) => val || row.Sample_Type || '-',
    },
    {
      title: 'Model',
      dataIndex: 'ModelName',
      key: 'ModelName',
      render: (val, row) => val || row.Model || row.modelName || '-',
    },
    {
      title: 'Barcode',
      dataIndex: 'Barcode',
      key: 'Barcode',
      render: (val, row) => val || row.barcode || '-',
    },
    {
      title: 'VCM_ID',
      dataIndex: 'VCM_ID',
      key: 'VCM_ID',
      render: (val, row) => val || row.vcmId || row.vcm_id || '-',
    },
    {
      title: 'Config',
      dataIndex: 'Config',
      key: 'Config',
      render: (val, row) => val || row.config || '-',
    },
    {
      title: 'SL yêu cầu',
      dataIndex: 'Quantity',
      key: 'Quantity',
      align: 'right',
      render: (val) => Number(val ?? 1),
    },
    {
      title: 'SL thực nhặt',
      key: 'confirmInput',
      align: 'right',
      render: (_, row, idx) => {
        const st = String(
          selectedRequest?.status || selectedRequest?.Status || ''
        ).toUpperCase();
        const key = row.id ?? row.PickingLineID ?? idx;
        if (st !== 'PENDING') {
          return Number(row.ConfirmedQty ?? row.Quantity ?? 1);
        }
        return (
          <InputNumber
            min={0}
            max={Number(row.Quantity || 999999)}
            step={1}
            value={lineConfirmQty[key] ?? Number(row.Quantity ?? 1)}
            onChange={(val) => handleLineQtyChange(key, val)}
          />
        );
      },
    },
  ];

  const selectedStatus = String(
    selectedRequest?.status || selectedRequest?.Status || ''
  ).toUpperCase();
  const isSelectedPending = selectedStatus === 'PENDING';
  const isSelectedInProgress = selectedStatus === 'IN_PROGRESS';

  return (
    <PageContainer>
      <PageHeaderCard
        accent="rose"
        icon={<FlaskConical className="h-5 w-5" />}
        title="Quản lý nhặt mẫu & cấp hàng Lab"
        subtitle="Tiếp nhận yêu cầu PENDING, đối chiếu mẫu/barcode và bàn giao sang Lab-View (không trừ tồn kho lô)"
        actions={
          <>
            <Button
              icon={<ReloadOutlined />}
              onClick={() => fetchRequests(pagination.current, pagination.pageSize, statusFilter)}
              loading={loading}
            >
              Làm mới
            </Button>
            <Button onClick={() => navigate('/lab-view')}>
              Mở Lab-View
            </Button>
            <Button type="primary" onClick={() => navigate('/picking-request')}>
              + Tạo yêu cầu mới
            </Button>
          </>
        }
        filters={
          <Space wrap size="middle">
            <Select
              style={{ width: 210 }}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val)}
            >
              <Option value="PENDING">Chờ nhặt (PENDING)</Option>
              <Option value="IN_PROGRESS">Đang nhặt / Đã xác nhận</Option>
              <Option value="DELIVERED">Đã bàn giao Lab (DELIVERED)</Option>
              <Option value="COMPLETED">Hoàn tất (COMPLETED)</Option>
              <Option value="CANCELLED">Đã hủy (CANCELLED)</Option>
              <Option value="all">Tất cả trạng thái</Option>
            </Select>

            <Select
              allowClear
              style={{ width: 135 }}
              placeholder="Loại mẫu"
              value={sampleTypeFilter || undefined}
              options={SAMPLE_TYPE_OPTIONS}
              onChange={(val) => setSampleTypeFilter(val || '')}
            />

            <AutoComplete
              allowClear
              style={{ width: 165 }}
              placeholder="Lọc Model"
              value={modelFilter || undefined}
              options={models.map((m) => ({ value: m, label: m }))}
              filterOption={filterOptionByText}
              onChange={(val) => setModelFilter(val || '')}
            />

            <AutoComplete
              allowClear
              style={{ width: 150 }}
              placeholder="Lọc Config"
              value={configFilter || undefined}
              options={configs.map((c) => ({ value: c, label: c }))}
              filterOption={filterOptionByText}
              onChange={(val) => setConfigFilter(val || '')}
            />
          </Space>
        }
      />

      <PageContentCard padded>
        <Table
          rowKey="id"
          dataSource={requests}
          columns={columns}
          loading={loading}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: pagination.total,
            showSizeChanger: true,
          }}
          onChange={(pag) => {
            const nextPage = pag.current || 1;
            const nextSize = pag.pageSize || 20;
            fetchRequests(nextPage, nextSize, statusFilter);
          }}
          scroll={{ x: 'max-content' }}
        />
      </PageContentCard>

      <Modal
        title={
          selectedRequest
            ? `Chi tiết yêu cầu: ${selectedRequest.refNo || selectedRequest.RefNo || ''}`
            : 'Chi tiết yêu cầu'
        }
        open={modalOpen}
        width={900}
        onCancel={() => {
          setModalOpen(false);
          setSelectedRequest(null);
        }}
        footer={
          isSelectedPending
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
            : isSelectedInProgress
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
                    Bàn giao mẫu sang Lab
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
                {selectedRequest.requesterName || selectedRequest.RequesterName || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày cần nhận">
                {selectedRequest.requiredDate
                  ? new Date(selectedRequest.requiredDate).toLocaleDateString('vi-VN')
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ghi chú" span={2}>
                {selectedRequest.remark || selectedRequest.Remark || '-'}
              </Descriptions.Item>
              {isSelectedPending && (
                <Descriptions.Item label="Tổng SL xác nhận" span={2}>
                  <InputNumber
                    min={1}
                    step={1}
                    value={totalConfirmQty}
                    onChange={(val) => setTotalConfirmQty(Number(val ?? 0))}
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
              scroll={{ x: '100%' }}
            />
          </>
        )}
      </Modal>
    </PageContainer>
  );
};

export default LabPickingManager;
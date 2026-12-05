import { useState, useEffect, useCallback } from 'react';
import {
  Table,
  Button,
  Select,
  Tag,
  Modal,
  InputNumber,
  message,
  Space,
  Descriptions,
} from 'antd';
import {
  CheckCircleOutlined,
  EyeOutlined,
  ReloadOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';

const { Option } = Select;

const STATUS_META = {
  PENDING: { label: 'Chờ nhặt', color: 'gold' },
  CONFIRMED: { label: 'Đã xác nhận', color: 'blue' },
  COMPLETED: { label: 'Hoàn tất', color: 'green' },
  CANCELLED: { label: 'Đã hủy', color: 'default' },
};

export const LabPickingManager = () => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState('PENDING');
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

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchRequests = useCallback(async (pageNum = 1, pageSize = 20, status = 'PENDING') => {
    setLoading(true);
    try {
      const res = await axios.get('/api/warehouse/picking-requests', {
        params: {
          status: status || 'PENDING',
          page: pageNum,
          limit: pageSize,
        },
        headers: getAuthHeaders(),
      });

      if (res.data?.success) {
        const rows = Array.isArray(res.data.data) ? res.data.data : [];
        setRequests(
          rows.map((r, idx) => ({
            ...r,
            id: r.id ?? r.PickingRequestID ?? idx + 1,
          }))
        );
        setPagination({
          current: res.data.pagination?.currentPage || pageNum,
          pageSize: res.data.pagination?.limit || pageSize,
          total: res.data.pagination?.totalRows ?? rows.length,
        });
      }
    } catch (err) {
      console.error('Lỗi tải danh sách yêu cầu nhặt hàng:', err.message);
      message.error('Không thể tải danh sách yêu cầu Yêu cầu cấp liệu');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests(1, pagination.pageSize, statusFilter);
  }, [statusFilter, fetchRequests]);

  const openPickModal = (record) => {
    const reqLines = Array.isArray(record.Lines) ? record.Lines : [];
    const initialMap = {};
    let sumQty = 0;

    reqLines.forEach((line, idx) => {
      const key = line.id ?? line.PickingLineID ?? idx;
      const defaultQty = Number(line.Quantity || 0);
      initialMap[key] = defaultQty;
      sumQty += defaultQty;
    });

    const fallbackTotal =
      reqLines.length > 0 ? sumQty : Number(record.quantity ?? record.Quantity ?? 0);

    setSelectedRequest(record);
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
      message.warning('Vui lòng nhập số lượng xác nhận lớn hơn 0');
      return;
    }

    setSubmitting(true);
    try {
      const reqLines = Array.isArray(selectedRequest.Lines) ? selectedRequest.Lines : [];
      const lineDetails = reqLines.map((line, idx) => {
        const key = line.id ?? line.PickingLineID ?? idx;
        return {
          PickingLineID: line.id ?? line.PickingLineID ?? null,
          MaterialID: line.MaterialID,
          BuildID: line.BuildID ?? null,
          Barcode: line.Barcode ?? null,
          LotCode: line.LotCode ?? null,
          ConfirmedQty: Number(lineConfirmQty[key] ?? line.Quantity ?? 0),
        };
      });

      const res = await axios.put(
        `/api/warehouse/picking-request/${reqId}`,
        {
          status: 'CONFIRMED',
          confirmedQty: qtyToConfirm,
          Lines: lineDetails,
        },
        { headers: getAuthHeaders() }
      );

      if (res.data?.success) {
        message.success(
          `Đã xác nhận nhặt phiếu ${selectedRequest.refNo || selectedRequest.RefNo || reqId}`
        );
        setModalOpen(false);
        setSelectedRequest(null);
        fetchRequests(pagination.current, pagination.pageSize, statusFilter);
      } else {
        message.error(res.data?.message || 'Xác nhận nhặt hàng thất bại');
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Lỗi xác nhận nhặt hàng';
      message.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async (record) => {
    const reqId = record.id ?? record.PickingRequestID;
    setSubmitting(true);
    try {
      await axios.put(
        `/api/warehouse/picking-request/${reqId}`,
        { status: 'CANCELLED', confirmedQty: 0 },
        { headers: getAuthHeaders() }
      );
      message.success(`Đã hủy phiếu ${record.refNo || record.RefNo || reqId}`);
      fetchRequests(pagination.current, pagination.pageSize, statusFilter);
    } catch (err) {
      message.error(err.response?.data?.message || 'Không thể hủy phiếu');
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
      title: 'BuildID',
      dataIndex: 'buildId',
      key: 'buildId',
      render: (val, row) => val ?? row.BuildID ?? '-',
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
        return (
          <Space>
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => openPickModal(record)}
            >
              {isPending ? 'Nhặt & xác nhận' : 'Xem chi tiết'}
            </Button>
            {isPending && (
              <Button
                size="small"
                danger
                icon={<CloseCircleOutlined />}
                disabled={submitting}
                onClick={() => handleCancelRequest(record)}
              >
                Hủy
              </Button>
            )}
          </Space>
        );
      },
    },
  ];

  const lineColumns = [
    {
      title: 'Vật liệu',
      dataIndex: 'MaterialName',
      key: 'MaterialName',
      render: (val, row) => val || `ID: ${row.MaterialID}`,
    },
    {
      title: 'Model',
      dataIndex: 'ModelName',
      key: 'ModelName',
      render: (val) => val || '-',
    },
    {
      title: 'Loại mẫu',
      dataIndex: 'SampleType',
      key: 'SampleType',
      render: (val) => val || '-',
    },
    {
      title: 'Barcode',
      dataIndex: 'Barcode',
      key: 'Barcode',
      render: (val) => val || '-',
    },
    {
      title: 'Config',
      dataIndex: 'Config',
      key: 'Config',
      render: (val) => val || '-',
    },
    {
      title: 'BuildID',
      dataIndex: 'BuildID',
      key: 'BuildID',
      render: (val) => val ?? '-',
    },
    {
      title: 'SL yêu cầu',
      dataIndex: 'Quantity',
      key: 'Quantity',
      align: 'right',
    },
    {
      title: 'SL thực nhặt',
      key: 'confirmInput',
      align: 'right',
      render: (_, row, idx) => {
        const st = String(selectedRequest?.status || selectedRequest?.Status || '').toUpperCase();
        const key = row.id ?? row.PickingLineID ?? idx;
        if (st !== 'PENDING') {
          return Number(row.ConfirmedQty ?? row.Quantity ?? 0);
        }
        return (
          <InputNumber
            min={0}
            max={Number(row.Quantity || 999999)}
            step={1}
            value={lineConfirmQty[key] ?? Number(row.Quantity || 0)}
            onChange={(val) => handleLineQtyChange(key, val)}
          />
        );
      },
    },
  ];

  const isSelectedPending =
    String(selectedRequest?.status || selectedRequest?.Status || '').toUpperCase() === 'PENDING';

  return (
    <div style={{ padding: 20 }}>
      <div
        style={{
          marginBottom: 16,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: 12,
          alignItems: 'center',
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>Quản lý nhặt mẫu &amp; cấp hàng Lab</h2>
          <span style={{ color: '#666', fontSize: 13 }}>
            Tiếp nhận yêu cầu PENDING, đối chiếu mẫu/barcode và xác nhận trừ tồn kho
          </span>
        </div>

        <Space wrap>
          <Select
            style={{ width: 190 }}
            value={statusFilter}
            onChange={(val) => setStatusFilter(val)}
          >
            <Option value="PENDING">Chờ nhặt (PENDING)</Option>
            <Option value="CONFIRMED">Đã xác nhận (CONFIRMED)</Option>
            <Option value="COMPLETED">Hoàn tất (COMPLETED)</Option>
            <Option value="CANCELLED">Đã hủy (CANCELLED)</Option>
            <Option value="all">Tất cả trạng thái</Option>
          </Select>

          <Button
            icon={<ReloadOutlined />}
            onClick={() => fetchRequests(pagination.current, pagination.pageSize, statusFilter)}
            loading={loading}
          >
            Làm mới
          </Button>

          <Button type="primary" onClick={() => navigate('/picking-request')}>
            + Tạo yêu cầu mới
          </Button>
        </Space>
      </div>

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
        scroll={{ x: '100%' }}
      />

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
                  Xác nhận nhặt &amp; Yêu cầu cấp liệu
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
                    min={0.0001}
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
    </div>
  );
};

export default LabPickingManager;
import { useState, useEffect, useMemo } from 'react';
import {
  Button,
  Input,
  Select,
  Table,
  DatePicker,
  Tag,
  AutoComplete,
  Modal,
  Descriptions,
} from 'antd';
import { ReloadOutlined, EyeOutlined, FileExcelOutlined } from '@ant-design/icons';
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
  if (upper === 'LAB_RETURN' || refUpper.startsWith('LAB-RET')) return 'LAB_RETURN';
  if (upper === 'LAB_INBOUND' || refUpper.startsWith('LAB-NEW')) return 'LAB_INBOUND';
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

export const InventoryTransactionsPage = () => {
  const toast = useToast();
  const isPrivilegedViewer = canEditWarehouse() || canApproveMaterialRequest();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [selectedRow, setSelectedRow] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);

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

  useEffect(() => {
    const controller = new AbortController();

    const fetchLabHistory = async () => {
      setLoading(true);
      try {
        const res = await fetchInventoryTransactions(
          {
            scope: 'LAB',
            targetLocation: 'LAB',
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
          { signal: controller.signal }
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
            })
          );

          setPagination((prev) => ({
            ...prev,
            current:
              res.data.pagination?.currentPage || res.data.pageNum || prev.current,
            pageSize:
              res.data.pagination?.limit || res.data.pageSize || prev.pageSize,
            total: res.data.pagination?.totalRows ?? res.data.total ?? rows.length,
          }));
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        console.error('Lỗi tải lịch sử giao dịch mẫu Lab:', err?.message || err);
        toast.error('Không thể tải lịch sử giao dịch mẫu Lab');
      } finally {
        setLoading(false);
      }
    };

    fetchLabHistory();
    return () => controller.abort();
  }, [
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
      filterValues.keyword.trim()
  );

  const columns = useMemo(
    () => [
      {
        title: 'Trạng thái',
        dataIndex: 'status',
        key: 'status',
        width: 165,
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
        render: (val, row) => val || row.RequesterName || row.createdByName || '-',
      },
      {
        title: 'Loại mẫu',
        dataIndex: 'sampleType',
        key: 'sampleType',
        width: 115,
        render: (val, row) => {
          const st = val || row.SampleType || row.Sample_Type;
          return st ? <Tag>{st}</Tag> : '-';
        },
      },
      {
        title: 'Model',
        dataIndex: 'modelName',
        key: 'modelName',
        width: 130,
        render: (val, row) => val || row.ModelName || row.Model || row.modelName || '-',
      },
      {
        title: 'Barcode',
        dataIndex: 'barcode',
        key: 'barcode',
        width: 155,
        render: (val, row) => {
          const code = val || row.Barcode;
          return code ? <span className="tx-mono">{code}</span> : '-';
        },
      },
      {
        title: 'Config',
        dataIndex: 'config',
        key: 'config',
        width: 125,
        render: (val, row) => {
          const cfgVal = val ?? row.Config;
          return cfgVal ? <span className="tx-mono">{cfgVal}</span> : '-';
        },
      },
      {
        title: 'SL yêu cầu',
        dataIndex: 'quantity',
        key: 'quantity',
        width: 105,
        align: 'right',
        render: (val, row) => <span className="tx-num">{Number(val ?? row.Quantity ?? 0)}</span>,
      },
      {
        title: 'SL đã nhặt',
        dataIndex: 'confirmedQty',
        key: 'confirmedQty',
        width: 110,
        align: 'right',
        render: (val, row) => (
          <span className="tx-num">{Number(val ?? row.ConfirmedQty ?? 0)}</span>
        ),
      },
      {
        title: 'Thao tác',
        key: 'actions',
        width: 130,
        fixed: 'right',
        render: (_, row) => (
          <Button
            size="small"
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
    []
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
        filenamePrefix: 'Lich_Su_Xuat_Nhap_Lab',
        sheetName: 'Lab_Transactions',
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
        selectedRow.refNo
      )
    : '';
  const selectedAnalysisMeta = selectedRow?.analysisStatus
    ? ANALYSIS_STATUS_VI_MAP[String(selectedRow.analysisStatus).trim().toUpperCase()]
    : null;

  return (
    <div className="tx-page">
      {!isPrivilegedViewer && (
        <div
          style={{
            marginBottom: 12,
            padding: '10px 14px',
            borderRadius: 12,
            border: '1px solid #bae6fd',
            background: '#f0f9ff',
            color: '#075985',
            fontSize: 12.5,
            fontWeight: 500,
          }}
        >
          Bạn đang xem danh sách phiếu yêu cầu và lịch sử giao dịch của cá nhân bạn.
        </div>
      )}
      <div className="tx-card">
        <div className="tx-toolbar">
          <div className="tx-filters">
            <Select
              style={{ width: 200 }}
              value={filterValues.status}
              onChange={(value) => onFilterChange(value || 'all', 'status')}
            >
              <Option value="all">Tất cả trạng thái</Option>
              <Option value="PENDING">Chờ nhặt</Option>
              <Option value="IN_PROGRESS">Đang nhặt</Option>
              <Option value="DELIVERED">Đã bàn giao Lab</Option>
              <Option value="COMPLETED">Hoàn tất</Option>
              <Option value="CANCELLED">Đã hủy</Option>
              <Option value="LAB_INBOUND">Nhập mẫu mới</Option>
              <Option value="LAB_RETURN">Trả mẫu về Lab</Option>
            </Select>

            <Select
              allowClear
              placeholder="Loại mẫu"
              className="tx-select-type"
              value={filterValues.sampleType || undefined}
              onChange={(value) => onFilterChange(value, 'sampleType')}
            >
              {SAMPLE_TYPE_OPTIONS.map((st) => (
                <Option key={st} value={st}>
                  {st}
                </Option>
              ))}
            </Select>

            <Select
              allowClear
              placeholder="Trạng thái phân tích"
              className="tx-select-type"
              value={filterValues.analysisStatus || undefined}
              onChange={(value) => onFilterChange(value, 'analysisStatus')}
            >
              <Option value="PENDING">Chờ phân tích</Option>
              <Option value="IN_PROGRESS">Đang phân tích</Option>
              <Option value="DONE">Hoàn tất</Option>
              <Option value="HOLD">Tạm giữ</Option>
            </Select>

            <AutoComplete
              allowClear
              style={{ width: 165 }}
              placeholder="Model"
              value={filterValues.modelName || undefined}
              onChange={(value) => onFilterChange(value || '', 'modelName')}
              options={modelOptions.map((m) => ({ value: m, label: m }))}
              filterOption={(input, option) =>
                String(option?.value || '').toLowerCase().includes(input.toLowerCase())
              }
            />

            <AutoComplete
              allowClear
              style={{ width: 150 }}
              placeholder="Config"
              value={filterValues.config || undefined}
              onChange={(value) => onFilterChange(value || '', 'config')}
              options={configOptions.map((c) => ({ value: c, label: c }))}
              filterOption={(input, option) =>
                String(option?.value || '').toLowerCase().includes(input.toLowerCase())
              }
            />

            <Input
              allowClear
              placeholder="Barcode / VCM_ID / Mã phiếu"
              className="tx-select-lot"
              value={filterValues.keyword}
              onChange={(e) => onFilterChange(e.target.value, 'keyword')}
            />

            <DatePicker.RangePicker
              className="tx-date-range"
              value={
                filterValues.startDate && filterValues.endDate
                  ? [filterValues.startDate, filterValues.endDate]
                  : null
              }
              onChange={onDateChange}
              placeholder={['Ngày bắt đầu', 'Ngày kết thúc']}
              disabledDate={(current) => current && current.valueOf() > Date.now()}
            />

            <Button onClick={handleResetFilters}>Xóa bộ lọc</Button>
          </div>

          <div className="tx-actions">
            <Button
              icon={<FileExcelOutlined />}
              loading={exporting}
              disabled={loading || filteredTransactions.length === 0}
              onClick={handleExportExcel}
              style={{ borderColor: '#10b981', color: '#047857', background: '#ecfdf5' }}
            >
              Xuất Excel
            </Button>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => setReloadTick((t) => t + 1)}
            >
              Làm mới
            </Button>
            {isPrivilegedViewer && (
              <Button onClick={() => navigate('/lab-picking-manager')}>
                Quản lý nhặt mẫu
              </Button>
            )}
            <Button className="tx-btn-back" onClick={() => navigate('/lab-view')}>
              Quay lại Lab-View
            </Button>
          </div>
        </div>

        <div className="tx-table-container">
          <Table
            rowKey="id"
            dataSource={filteredTransactions}
            columns={columns}
            size="middle"
            pagination={{
              current: pagination.current,
              pageSize: pagination.pageSize,
              total: hasActiveClientFilter ? filteredTransactions.length : pagination.total,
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
            scroll={{ x: 'max-content', y: 'calc(100vh - 280px)' }}
          />
        </div>
      </div>

      <Modal
        title="Chi tiết giao dịch mẫu Lab"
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
              {selectedRow.refNo ? <span className="tx-mono">{selectedRow.refNo}</span> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              {STATUS_META[selectedStatusKey] ? (
                <Tag color={STATUS_META[selectedStatusKey].color}>
                  {STATUS_META[selectedStatusKey].label}
                </Tag>
              ) : (
                selectedStatusKey || '-'
              )}
            </Descriptions.Item>

            <Descriptions.Item label="Kỹ sư yêu cầu">
              {selectedRow.requesterName || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Người tiếp nhận Lab">
              {selectedRow.receiverName || '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Loại mẫu">
              {selectedRow.sampleType || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Model">
              {selectedRow.modelName || '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Barcode">
              {selectedRow.barcode ? <span className="tx-mono">{selectedRow.barcode}</span> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="VCM_ID">
              {selectedRow.vcmId ? <span className="tx-mono">{selectedRow.vcmId}</span> : '-'}
            </Descriptions.Item>

            <Descriptions.Item label="Config">
              {selectedRow.config ? <span className="tx-mono">{selectedRow.config}</span> : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái phân tích">
              {selectedAnalysisMeta ? (
                <Tag color={selectedAnalysisMeta.color}>{selectedAnalysisMeta.text}</Tag>
              ) : (
                selectedRow.analysisStatus || '-'
              )}
            </Descriptions.Item>

            <Descriptions.Item label="SL yêu cầu">
              {Number(selectedRow.quantity ?? 0)}
            </Descriptions.Item>
            <Descriptions.Item label="SL đã nhặt">
              {Number(selectedRow.confirmedQty ?? 0)}
            </Descriptions.Item>

            <Descriptions.Item label="Thời gian" span={2}>
              {formatVietnamDateTime(selectedRow.transactionDate)}
            </Descriptions.Item>
            <Descriptions.Item label="Ghi chú" span={2}>
              {selectedRow.note || '-'}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </div>
  );
};

export default InventoryTransactionsPage;
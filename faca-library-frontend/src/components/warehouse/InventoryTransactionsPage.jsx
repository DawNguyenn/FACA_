import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, Input, Select, Table, message, DatePicker, Tag } from 'antd';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import '../../styles/InventoryTransactionsPage.css';

const { Option } = Select;

// Đồng bộ trực tiếp với OrderKind / ReturnCondition / luồng nhặt & nhập trả Lab
const LAB_TRANSACTION_TYPE_OPTIONS = [
  {
    value: 'RETURN_TO_LAB',
    label: 'Trả hàng / mẫu về Lab',
    matchCodes: [
      'RETURN_TO_LAB',
      'RETURN_LAB_OK',
      'LAB_RETURN',
      'LAB_INBOUND',
      'INBOUND',
    ],
  },
  {
    value: 'NEW_LAB_INBOUND',
    label: 'Nhập mẫu mới vào Lab',
    matchCodes: [
      'NEW_LAB_INBOUND',
      'NEW_LAB_STOCK',
      'LAB_INBOUND',
      'INBOUND',
    ],
  },
  {
    value: 'OUT_FA_ANALYSIS',
    label: 'Xuất phân tích FA',
    matchCodes: ['OUT_FA_ANALYSIS', 'FA_OUT', 'OUT_FA'],
  },
  {
    value: 'SCRAP_DESTROYED',
    label: 'Mẫu hỏng / Hủy sau FA',
    matchCodes: ['SCRAP_DESTROYED', 'SCRAPPED', 'SCRAP'],
  },
  {
    value: 'LAB_PICKING_CONFIRMED',
    label: 'Xác nhận nhặt / Xuất mẫu Lab',
    matchCodes: [
      'ADJUSTMENT',
      'LAB_ADJUSTMENT',
      'LAB_PICKING_CONFIRMED',
      'LAB_PICKING',
      'LAB_ISSUE',
      'CONFIRMED',
      'COMPLETED',
      'OUTBOUND',
    ],
  },
];

const LAB_TYPE_BADGE_MAP = {
  RETURN_TO_LAB: { label: 'Trả mẫu về Lab', cls: 'tx-badge--return' },
  RETURN_LAB_OK: { label: 'Trả mẫu về Lab OK', cls: 'tx-badge--return' },
  NEW_LAB_INBOUND: { label: 'Nhập mẫu mới Lab', cls: 'tx-badge--inbound' },
  NEW_LAB_STOCK: { label: 'Nhập tồn Lab mới', cls: 'tx-badge--inbound' },
  INBOUND: { label: 'Nhập / Trả Lab', cls: 'tx-badge--inbound' },
  OUTBOUND: { label: 'Xuất / Nhặt Lab', cls: 'tx-badge--outbound' },
  OUT_FA_ANALYSIS: { label: 'Xuất phân tích FA', cls: 'tx-badge--fa' },
  SCRAP_DESTROYED: { label: 'Hủy sau FA', cls: 'tx-badge--scrap' },
  SCRAPPED: { label: 'Mẫu hỏng / Hủy', cls: 'tx-badge--scrap' },
  LAB_PICKING: { label: 'Nhặt mẫu Lab', cls: 'tx-badge--outbound' },
  LAB_PICKING_CONFIRMED: { label: 'Đã nhặt mẫu Lab', cls: 'tx-badge--outbound' },
  LAB_ISSUE: { label: 'Cấp mẫu Lab', cls: 'tx-badge--outbound' },
  CONFIRMED: { label: 'Đã xác nhận nhặt', cls: 'tx-badge--outbound' },
  COMPLETED: { label: 'Hoàn tất nhặt', cls: 'tx-badge--stocktake' },
  ADJUSTMENT: { label: 'Nhặt / Điều chỉnh Lab', cls: 'tx-badge--outbound' },
  LAB_ADJUSTMENT: { label: 'Nhặt / Điều chỉnh Lab', cls: 'tx-badge--outbound' },
};

const SAMPLE_TYPE_OPTIONS = [
  'Pilot',
  'Engineering Sample',
  'EVT',
  'DVT',
  'PVT',
  'MP',
  'Routine',
  'Critical',
  'NPI',
  'Validation',
];

const ANALYSIS_STATUS_TAG_MAP = {
  Pending: { color: 'gold', text: 'Chờ phân tích (Pending)' },
  'In Progress': { color: 'processing', text: 'Đang phân tích (In Progress)' },
  Closed: { color: 'success', text: 'Hoàn tất (Closed)' },
};

const RETURN_CONDITION_LABEL_MAP = {
  RETURN_LAB_OK: 'Trả mẫu về Lab OK (+Tồn Lab)',
  NEW_LAB_STOCK: 'Nhập mẫu mới vào Lab (+Tồn Lab)',
  SCRAPPED: 'Mẫu hỏng / Hủy sau FA',
};

const resolveLabTypeInfo = (rawType, row = {}) => {
  const upper = String(rawType || row.orderKind || row.returnCondition || row.status || '')
    .trim()
    .toUpperCase();
  const refUpper = String(row.referenceNo || '').trim().toUpperCase();

  if (upper === 'INBOUND' && refUpper.startsWith('LAB-RET')) {
    return {
      filterGroup: 'RETURN_TO_LAB',
      label: 'Trả hàng / mẫu về Lab',
      cls: 'tx-badge--return',
    };
  }
  if (upper === 'INBOUND' && refUpper.startsWith('LAB-NEW')) {
    return {
      filterGroup: 'NEW_LAB_INBOUND',
      label: 'Nhập mẫu mới vào Lab',
      cls: 'tx-badge--inbound',
    };
  }
  if (upper === 'OUTBOUND' && refUpper.startsWith('LAB-')) {
    return {
      filterGroup: 'LAB_PICKING_CONFIRMED',
      label: 'Xuất / Nhặt mẫu Lab',
      cls: 'tx-badge--outbound',
    };
  }

  let matchedGroup = '';
  for (const opt of LAB_TRANSACTION_TYPE_OPTIONS) {
    if (opt.value === upper || opt.matchCodes.includes(upper)) {
      matchedGroup = opt.value;
      break;
    }
  }

  const badgeCfg =
    LAB_TYPE_BADGE_MAP[upper] || (matchedGroup ? LAB_TYPE_BADGE_MAP[matchedGroup] : null);

  return {
    filterGroup: matchedGroup || upper,
    label: badgeCfg ? badgeCfg.label : upper || '-',
    cls: badgeCfg ? badgeCfg.cls : 'tx-badge--inbound',
  };
};

const formatTransactionDateTime = (text) => {
  if (!text) return '-';
  const raw = String(text).trim();
  if (/^\d{2}:\d{2}:\d{2}\s+\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
    return raw;
  }
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
  if (match) {
    const [, yyyy, mm, dd, hh, min, ss] = match;
    return `${hh}:${min}:${ss} ${dd}/${mm}/${yyyy}`;
  }
  return raw;
};

const columns = [
  {
    title: 'Loại giao dịch Lab',
    dataIndex: 'transactionType',
    key: 'transactionType',
    width: 165,
    render: (text, row) => {
      const info = resolveLabTypeInfo(text, row);
      if (!info.label || info.label === '-') return '-';
      return <span className={`tx-badge ${info.cls}`}>{info.label}</span>;
    },
  },
  {
    title: 'Mã phiếu (PO_No / RefNo)',
    dataIndex: 'referenceNo',
    key: 'referenceNo',
    width: 170,
    render: (v) => (v ? <span className="tx-mono">{v}</span> : '-'),
  },
  {
    title: 'Barcode',
    dataIndex: 'barcode',
    key: 'barcode',
    width: 130,
    render: (v, row) => {
      const code = v || row.lotCode;
      return code ? <span className="tx-mono">{code}</span> : '-';
    },
  },
  {
    title: 'Vật tư / Mẫu',
    dataIndex: 'materialName',
    key: 'materialName',
    width: 135,
    render: (v) => v || '-',
  },
  {
    title: 'Model',
    dataIndex: 'modelName',
    key: 'modelName',
    width: 120,
    render: (v) => v || '-',
  },
  {
    title: 'Loại mẫu',
    dataIndex: 'sampleType',
    key: 'sampleType',
    width: 135,
    render: (v) => (v ? <Tag>{v}</Tag> : '-'),
  },
  {
    title: 'Config',
    dataIndex: 'config',
    key: 'config',
    width: 110,
    render: (v) => (v ? <span className="tx-mono">{v}</span> : '-'),
  },
  {
    title: 'VCM ID',
    dataIndex: 'vcmId',
    key: 'vcmId',
    width: 110,
    render: (v) => (v ? <span className="tx-mono">{v}</span> : '-'),
  },
  {
    title: 'BuildID',
    dataIndex: 'buildId',
    key: 'buildId',
    width: 80,
    render: (v) =>
      v !== undefined && v !== null && v !== '' ? (
        <span className="tx-num">{v}</span>
      ) : (
        '-'
      ),
  },
  {
    title: 'Tồn Lab trước',
    dataIndex: 'previousQty',
    key: 'previousQty',
    width: 115,
    align: 'right',
    render: (v) =>
      v !== undefined && v !== null ? <span className="tx-num">{v}</span> : '-',
  },
  {
    title: 'Tồn Lab sau',
    dataIndex: 'newQty',
    key: 'newQty',
    width: 110,
    align: 'right',
    render: (v) =>
      v !== undefined && v !== null ? <span className="tx-num">{v}</span> : '-',
  },
  {
    title: 'Số lượng',
    dataIndex: 'quantity',
    key: 'quantity',
    width: 110,
    align: 'right',
    render: (v) => {
      if (v === undefined || v === null || v === '') return '-';
      const n = Number(v);
      const cls =
        !Number.isNaN(n) && n < 0
          ? 'tx-qty-neg'
          : !Number.isNaN(n) && n > 0
          ? 'tx-qty-pos'
          : 'tx-num';
      return <span className={cls}>{String(v)}</span>;
    },
  },
  {
    title: 'Trạng thái phân tích',
    dataIndex: 'analysisStatus',
    key: 'analysisStatus',
    width: 175,
    render: (v) => {
      if (!v) return '-';
      const cfg = ANALYSIS_STATUS_TAG_MAP[v];
      return cfg ? <Tag color={cfg.color}>{cfg.text}</Tag> : <Tag>{v}</Tag>;
    },
  },
  {
    title: 'Hướng xử lý Lab',
    dataIndex: 'returnCondition',
    key: 'returnCondition',
    width: 185,
    render: (v) => (v ? RETURN_CONDITION_LABEL_MAP[v] || v : '-'),
  },
  {
    title: 'Người bàn giao / DRI_FA',
    dataIndex: 'requesterName',
    key: 'requesterName',
    width: 170,
    render: (v, row) => v || row.createdByName || '-',
  },
  {
    title: 'Người tiếp nhận Lab',
    dataIndex: 'receiverName',
    key: 'receiverName',
    width: 150,
    render: (v) => v || '-',
  },
  {
    title: 'Thời gian',
    dataIndex: 'transactionDate',
    key: 'transactionDate',
    width: 165,
    render: (text) => (
      <span className="tx-num" style={{ whiteSpace: 'nowrap' }}>
        {formatTransactionDateTime(text)}
      </span>
    ),
  },
  {
    title: 'Ghi chú',
    dataIndex: 'note',
    key: 'note',
    width: 280,
    render: (v) => (v ? <div className="tx-note-cell">{v}</div> : '-'),
  },
];

const formatDateParam = (val) => {
  if (!val) return undefined;
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
};

export const InventoryTransactionsPage = () => {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 50,
    total: 0,
  });
  const [filterValues, setFilterValues] = useState({
    transactionType: '',
    materialName: '',
    sampleType: '',
    analysisStatus: '',
    barcodeOrLot: '',
    startDate: null,
    endDate: null,
  });
  const [materialOptions, setMaterialOptions] = useState([]);
  const navigate = useNavigate();

  const getAuthHeaders = useCallback(() => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fetchLabTransactions = async () => {
      setLoading(true);
      try {
        const selectedOption = LAB_TRANSACTION_TYPE_OPTIONS.find(
          (opt) => opt.value === filterValues.transactionType
        );
        const typeCodes =
          selectedOption?.matchCodes ||
          (filterValues.transactionType ? [filterValues.transactionType] : undefined);

        const res = await axios.get('/api/warehouse/inventory-transactions', {
          params: {
            targetLocation: 'LAB',
            transactionType: filterValues.transactionType || undefined,
            orderKind: filterValues.transactionType || undefined,
            returnCondition:
              filterValues.transactionType === 'RETURN_TO_LAB'
                ? 'RETURN_LAB_OK'
                : filterValues.transactionType === 'NEW_LAB_INBOUND'
                ? 'NEW_LAB_STOCK'
                : filterValues.transactionType === 'SCRAP_DESTROYED'
                ? 'SCRAPPED'
                : undefined,
            transactionTypes: typeCodes ? typeCodes.join(',') : undefined,
            materialName: filterValues.materialName || undefined,
            sampleType: filterValues.sampleType || undefined,
            analysisStatus: filterValues.analysisStatus || undefined,
            barcode: filterValues.barcodeOrLot.trim() || undefined,
            lotCode: filterValues.barcodeOrLot.trim() || undefined,
            startDate: formatDateParam(filterValues.startDate),
            endDate: formatDateParam(filterValues.endDate),
            page: pagination.current,
            limit: pagination.pageSize,
          },
          headers: getAuthHeaders(),
          signal: controller.signal,
        });

        if (res.data?.success) {
          const rows = Array.isArray(res.data.data) ? res.data.data : [];
          setTransactions(
            rows.map((r, idx) => {
              const rawType =
                r.transactionType ||
                r.TransactionType ||
                r.OrderKind ||
                r.orderKind ||
                r.ReturnCondition ||
                r.returnCondition ||
                r.transaction_type ||
                '';
              const refNo =
                r.referenceNo || r.ReferenceNo || r.PO_No || r.RefNo || '';
              const info = resolveLabTypeInfo(rawType, {
                ...r,
                referenceNo: refNo,
              });

              return {
                ...r,
                id: r.id ?? r.TransactionID ?? idx + 1,
                transactionType: info.filterGroup || rawType,
                orderKind: r.OrderKind || r.orderKind || '',
                referenceNo: refNo,
                barcode: r.barcode || r.Barcode || r.barcode_value || '',
                lotCode: r.lotCode || r.LotCode || r.LotNo || '',
                modelName: r.modelName || r.ModelName || r.Model || r.model || '',
                sampleType:
                  r.sampleType || r.SampleType || r.Sample_Type || r.sample_type || '',
                config: r.config ?? r.Config ?? null,
                vcmId: r.vcmId || r.VcmID || r.VCM_ID || '',
                requesterName:
                  r.requesterName ||
                  r.RequesterName ||
                  r.DRI_FA ||
                  r.SupplierName ||
                  r.requester ||
                  '',
                receiverName:
                  r.receiverName || r.ReceiverName || r.Receiver || '',
                analysisStatus: r.analysisStatus || r.AnalysisStatus || '',
                returnCondition: r.returnCondition || r.ReturnCondition || '',
                materialName: r.materialName || r.MaterialName || r.material || '',
                buildId: r.buildId ?? r.BuildID ?? r.build ?? null,
                previousQty:
                  r.previousQty ?? r.PreviousQty ?? r.prev_qty ?? r.previous_quantity ?? null,
                newQty: r.newQty ?? r.NewQty ?? r.new_qty ?? r.newQuantity ?? null,
                quantity: r.quantity ?? r.Quantity ?? r.qty ?? null,
                transactionDate:
                  r.TransactionDateFormatted ||
                  r.transactionDate ||
                  r.TransactionDate ||
                  r.ReturnDate ||
                  r.ExpectedDate ||
                  r.transaction_date ||
                  r.createdAt ||
                  '',
                note: r.note || r.Note || r.Remark || r.note_text || '',
                createdByName:
                  r.createdByName || r.CreatedByName || r.created_by || r.userName || '',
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
        console.error('Lỗi tải lịch sử giao dịch Lab:', err?.message || err);
        message.error('Không thể tải lịch sử giao dịch Lab');
      } finally {
        setLoading(false);
      }
    };

    fetchLabTransactions();
    return () => controller.abort();
  }, [
    getAuthHeaders,
    pagination.current,
    pagination.pageSize,
    filterValues.transactionType,
    filterValues.materialName,
    filterValues.sampleType,
    filterValues.analysisStatus,
    filterValues.barcodeOrLot,
    filterValues.startDate,
    filterValues.endDate,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const fetchMasterFilters = async () => {
      try {
        const matRes = await axios.get('/api/warehouse/materials', {
          params: { page: 1, limit: 200 },
          headers: getAuthHeaders(),
          signal: controller.signal,
        });
        if (matRes.data?.success && Array.isArray(matRes.data.data)) {
          const names = matRes.data.data.map((m) => m.MaterialName).filter(Boolean);
          setMaterialOptions(Array.from(new Set(names)));
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        console.error('Lỗi tải danh sách vật tư / mẫu:', err?.message || err);
      }
    };
    fetchMasterFilters();
    return () => controller.abort();
  }, [getAuthHeaders]);

  const filteredTransactions = useMemo(() => {
    const selectedOption = LAB_TRANSACTION_TYPE_OPTIONS.find(
      (opt) => opt.value === filterValues.transactionType
    );
    const allowedCodes = selectedOption
      ? selectedOption.matchCodes.map((c) => c.toUpperCase())
      : null;

    return transactions.filter((row) => {
      if (allowedCodes) {
        const rowCodes = [
          row.transactionType,
          row.orderKind,
          row.returnCondition,
          row.status,
        ]
          .filter(Boolean)
          .map((v) => String(v).trim().toUpperCase());

        const matchesCode = rowCodes.some(
          (code) =>
            code === filterValues.transactionType.toUpperCase() ||
            allowedCodes.includes(code)
        );
        const isLabOut =
          filterValues.transactionType === 'LAB_PICKING_CONFIRMED' &&
          String(row.referenceNo || '').toUpperCase().startsWith('LAB-');
        const isLabReturn =
          filterValues.transactionType === 'RETURN_TO_LAB' &&
          String(row.referenceNo || '').toUpperCase().startsWith('LAB-RET');

        if (!matchesCode && !isLabOut && !isLabReturn) return false;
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
        String(row.analysisStatus || '').toLowerCase() !==
          String(filterValues.analysisStatus).toLowerCase()
      ) {
        return false;
      }

      if (
        filterValues.materialName &&
        String(row.materialName || '').toLowerCase() !==
          String(filterValues.materialName).toLowerCase()
      ) {
        return false;
      }

      const keyword = filterValues.barcodeOrLot.trim().toLowerCase();
      if (keyword) {
        const hay = `${row.barcode || ''} ${row.lotCode || ''} ${row.referenceNo || ''} ${row.modelName || ''} ${row.vcmId || ''}`.toLowerCase();
        if (!hay.includes(keyword)) return false;
      }

      return true;
    });
  }, [transactions, filterValues]);

  const hasActiveClientFilter = Boolean(
    filterValues.transactionType ||
      filterValues.sampleType ||
      filterValues.analysisStatus ||
      filterValues.materialName ||
      filterValues.barcodeOrLot.trim()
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

  const handleResetFilters = () => {
    setFilterValues({
      transactionType: '',
      materialName: '',
      sampleType: '',
      analysisStatus: '',
      barcodeOrLot: '',
      startDate: null,
      endDate: null,
    });
    setPagination((prev) => ({ ...prev, current: 1 }));
  };

  return (
    <div className="tx-page">
      <div className="tx-card">
        <div className="tx-toolbar">
          <div className="tx-filters">
            <Select
              allowClear
              placeholder="Loại giao dịch Lab"
              className="tx-select-type"
              value={filterValues.transactionType || undefined}
              onChange={(value) => onFilterChange(value, 'transactionType')}
            >
              {LAB_TRANSACTION_TYPE_OPTIONS.map((item) => (
                <Option key={item.value} value={item.value}>
                  {item.label}
                </Option>
              ))}
            </Select>

            <Select
              allowClear
              placeholder="Loại mẫu (Sample Type)"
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
              <Option value="Pending">Chờ phân tích (Pending)</Option>
              <Option value="In Progress">Đang phân tích (In Progress)</Option>
              <Option value="Closed">Hoàn tất (Closed)</Option>
            </Select>

            <Select
              allowClear
              showSearch
              placeholder="Vật tư / Mẫu"
              className="tx-select-material"
              value={filterValues.materialName || undefined}
              onChange={(value) => onFilterChange(value, 'materialName')}
            >
              {materialOptions.map((opt) => (
                <Option key={opt} value={opt}>
                  {opt}
                </Option>
              ))}
            </Select>

            <Input
              allowClear
              placeholder="Barcode / Mã phiếu / Model"
              className="tx-select-lot"
              value={filterValues.barcodeOrLot}
              onChange={(e) => onFilterChange(e.target.value, 'barcodeOrLot')}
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
            <Button className="tx-btn-back" onClick={() => navigate('/lab-view')}>
              Quay lại Lab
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
                pageSize: pag.pageSize || 50,
              }))
            }
            loading={loading}
            scroll={{ x: 'max-content' }}
          />
        </div>
      </div>
    </div>
  );
};

export default InventoryTransactionsPage;
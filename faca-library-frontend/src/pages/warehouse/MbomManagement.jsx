import { useState, useEffect, useCallback, useMemo } from 'react';
import { Table, Spin, Tabs } from 'antd';
import { useTranslation } from 'react-i18next';
import {
  AppstoreOutlined,
  BarcodeOutlined,
  NodeIndexOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { Copy, Layers, RefreshCw, Search, X } from 'lucide-react';
import {
  fetchMbomConfigs,
  fetchMbomItems,
  fetchMbomProcesses,
} from '../../services/mbomService';
import { useToast } from '../../hooks/useToast';
import '../../styles/InventoryTransactionsPage.css';

const MATERIAL_COLS = [
  'HTCC',
  'Sensor',
  'IRCF',
  'Actuator',
  'Lens',
  'Flex',
  'Stiffener',
  'Shipping tray',
  'Module cap',
];

const PROCESS_COLS = [
  'Underfill epoxy',
  'Dust Trap',
  'LI epoxy',
  'ACF Film',
  'SA thermal epoxy',
  'SA Ag epoxy',
  'Neck epoxy',
];

const normalizeKey = (val) => String(val || '').trim().toLowerCase();

const renderFlowSteps = (flowText) => {
  const raw = String(flowText || '').trim();
  if (!raw) return <span className="text-slate-400">—</span>;
  const parts = raw
    .split(/\s*(?:→|->|=>|>)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 1) {
    return <span className="whitespace-nowrap font-medium text-slate-700">{raw}</span>;
  }
  return (
    <span className="mbom-flow-wrap" title={raw}>
      {parts.map((step, idx) => (
        <span key={`${step}-${idx}`} className="inline-flex items-center gap-1">
          <span className="mbom-flow-step">{step}</span>
          {idx < parts.length - 1 && <span className="mbom-flow-arrow">→</span>}
        </span>
      ))}
    </span>
  );
};

const renderCopyPill = (value, label, onCopy) => {
  if (!value) return <span className="text-slate-400">—</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCopy(value, label);
      }}
      title={`Bấm để sao chép ${label}: ${value}`}
      className="tx-barcode-pill"
    >
      <span className="tx-barcode-text">{value}</span>
      <Copy size={11} className="tx-barcode-copy-icon" />
    </button>
  );
};

const renderConfigBadge = (value, label, onCopy) => {
  if (!value) return <span className="text-slate-400">—</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCopy(value, label);
      }}
      title={`Bấm để sao chép ${label}: ${value}`}
      className="tx-config-badge cursor-pointer"
    >
      {value}
    </button>
  );
};

const buildTab1Columns = (onCopy) => [
  {
    title: 'Config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 145,
    fixed: 'left',
    render: (v) => renderConfigBadge(v, 'Config', onCopy),
  },
  {
    title: 'Model',
    dataIndex: 'ModelName',
    key: 'ModelName',
    width: 110,
    render: (v) =>
      v ? (
        <span className="whitespace-nowrap font-semibold text-slate-800">{v}</span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  },
  {
    title: 'Flow',
    dataIndex: 'Flow',
    key: 'Flow',
    width: 230,
    render: (v) => renderFlowSteps(v),
  },
  {
    title: 'ID',
    dataIndex: 'BomRefCode',
    key: 'BomRefCode',
    width: 200,
    render: (v) => renderCopyPill(v, 'ID', onCopy),
  },
  {
    title: 'ZE Code',
    dataIndex: 'ZeCode',
    key: 'ZeCode',
    width: 140,
    render: (v) =>
      v ? (
        <span className="tx-num whitespace-nowrap font-medium text-slate-800">{v}</span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  },
  {
    title: 'Packaging',
    dataIndex: 'Packaging',
    key: 'Packaging',
    width: 165,
    ellipsis: true,
    render: (v) => v || <span className="text-slate-400">—</span>,
  },
  {
    title: 'Config Code',
    dataIndex: 'ConfigCode',
    key: 'ConfigCode',
    width: 165,
    render: (v) => renderConfigBadge(v, 'Config Code', onCopy),
  },
  {
    title: 'APN',
    dataIndex: 'Apn',
    key: 'Apn',
    width: 150,
    render: (v) =>
      v ? (
        <span className="tx-num whitespace-nowrap font-medium text-slate-800">{v}</span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  },
  {
    title: 'Main Input Quantity',
    dataIndex: 'MainInputQty',
    key: 'MainInputQty',
    width: 170,
    align: 'right',
    render: (v) => (
      <span className="tx-num whitespace-nowrap font-semibold text-slate-800">
        {v == null ? '—' : Number(v).toLocaleString('vi-VN')}
      </span>
    ),
  },
];

const buildPartNoColumns = (onCopy) => [
  {
    title: 'Config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 145,
    fixed: 'left',
    render: (v) => renderConfigBadge(v, 'Config', onCopy),
  },
  ...MATERIAL_COLS.map((mat) => ({
    title: mat,
    dataIndex: ['partNoMap', mat],
    key: `part_${mat}`,
    width: 215,
    render: (v) => renderCopyPill(v, `${mat} Part No`, onCopy),
  })),
];

const buildMaterialCombColumns = (onCopy) => [
  {
    title: 'Config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 145,
    fixed: 'left',
    render: (v) => renderConfigBadge(v, 'Config', onCopy),
  },
  {
    title: 'ID',
    dataIndex: 'BomRefCode',
    key: 'BomRefCode',
    width: 200,
    render: (v) => renderCopyPill(v, 'ID', onCopy),
  },
  {
    title: 'Config Code',
    dataIndex: 'ConfigCode',
    key: 'ConfigCode',
    width: 165,
    render: (v) => renderConfigBadge(v, 'Config Code', onCopy),
  },
  ...MATERIAL_COLS.map((mat) => ({
    title: mat,
    dataIndex: ['descMap', mat],
    key: `desc_${mat}`,
    width: 225,
    ellipsis: true,
    render: (v) =>
      v ? (
        <span title={v} className="text-slate-700">
          {v}
        </span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  })),
];

const buildProcessColumns = (onCopy) => [
  {
    title: 'Config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 145,
    fixed: 'left',
    render: (v) => renderConfigBadge(v, 'Config', onCopy),
  },
  {
    title: 'ID',
    dataIndex: 'BomRefCode',
    key: 'BomRefCode',
    width: 200,
    render: (v) => renderCopyPill(v, 'ID', onCopy),
  },
  ...PROCESS_COLS.map((proc) => ({
    title: proc,
    dataIndex: ['processMap', proc],
    key: `proc_${proc}`,
    width: 200,
    ellipsis: true,
    render: (v) =>
      v ? (
        <span title={v} className="text-slate-700">
          {v}
        </span>
      ) : (
        <span className="text-slate-400">—</span>
      ),
  })),
];

export const MbomManagement = () => {
  const { t } = useTranslation();
  const toast = useToast();
  const [configs, setConfigs] = useState([]);
  const [items, setItems] = useState([]);
  const [processes, setProcesses] = useState([]);
  const [selectedConfig, setSelectedConfig] = useState(null);
  const [configsLoading, setConfigsLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('general');

  const handleCopyText = useCallback(
    async (value, label) => {
      if (!value) return;
      try {
        await navigator.clipboard.writeText(String(value));
        toast.success(`Đã sao chép ${label}: ${value}`);
      } catch {
        toast.info(`${label}: ${value}`);
      }
    },
    [toast],
  );

  const loadConfigs = useCallback(async () => {
    setConfigsLoading(true);
    try {
      const res = await fetchMbomConfigs();
      if (res.data?.success) {
        const list = res.data.data || [];
        setConfigs(list);
        if (list.length > 0) {
          setSelectedConfig((prev) => {
            if (!prev) return list[0];
            return list.find((c) => c.MbomId === prev.MbomId) || list[0];
          });
        } else {
          setSelectedConfig(null);
          setItems([]);
          setProcesses([]);
        }
      } else {
        toast.error(res.data?.message || 'Không tải được danh sách cấu hình MBOM');
      }
    } catch (err) {
      toast.error(`Lỗi tải cấu hình MBOM: ${err.response?.data?.message || err.message}`);
    } finally {
      setConfigsLoading(false);
    }
  }, [toast]);

  const loadConfigDetails = useCallback(
    async (mbomId) => {
      if (!mbomId) {
        setItems([]);
        setProcesses([]);
        return;
      }
      setDetailLoading(true);
      try {
        const [itemsRes, procsRes] = await Promise.allSettled([
          fetchMbomItems({ mbomId }),
          typeof fetchMbomProcesses === 'function'
            ? fetchMbomProcesses(mbomId)
            : Promise.resolve({ data: { success: true, data: [] } }),
        ]);

        if (itemsRes.status === 'fulfilled' && itemsRes.value.data?.success) {
          setItems(itemsRes.value.data.data || []);
          if (itemsRes.value.data.warning) {
            toast.warning(itemsRes.value.data.warning);
          }
        } else {
          setItems([]);
        }

        if (procsRes.status === 'fulfilled' && procsRes.value.data?.success) {
          setProcesses(procsRes.value.data.data || []);
        } else {
          setProcesses([]);
        }
      } catch (err) {
        toast.error(`Lỗi tải chi tiết MBOM: ${err.message}`);
      } finally {
        setDetailLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetchMbomConfigs();
        if (!active) return;
        if (res.data?.success) {
          const list = Array.isArray(res.data.data) ? res.data.data : [];
          setConfigs(list);
          if (list.length > 0) {
            setSelectedConfig((prev) => {
              if (!prev) return list[0];
              return list.find((c) => c.MbomId === prev.MbomId) || list[0];
            });
          } else {
            setSelectedConfig(null);
            setItems([]);
            setProcesses([]);
          }
        } else {
          toast.error(res.data?.message || 'Không tải được danh sách cấu hình MBOM');
        }
      } catch (err) {
        if (active) {
          toast.error(`Lỗi tải cấu hình MBOM: ${err.response?.data?.message || err.message}`);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [toast]);

  useEffect(() => {
    const mbomId = selectedConfig?.MbomId;
    if (!mbomId) return undefined;
    let active = true;
    (async () => {
      try {
        const [itemsRes, procsRes] = await Promise.allSettled([
          fetchMbomItems({ mbomId }),
          typeof fetchMbomProcesses === 'function'
            ? fetchMbomProcesses(mbomId)
            : Promise.resolve({ data: { success: true, data: [] } }),
        ]);
        if (!active) return;
        if (itemsRes.status === 'fulfilled' && itemsRes.value.data?.success) {
          setItems(itemsRes.value.data.data || []);
          if (itemsRes.value.data.warning) {
            toast.warning(itemsRes.value.data.warning);
          }
        } else {
          setItems([]);
        }
        if (procsRes.status === 'fulfilled' && procsRes.value.data?.success) {
          setProcesses(procsRes.value.data.data || []);
        } else {
          setProcesses([]);
        }
      } catch (err) {
        if (active) toast.error(`Lỗi tải chi tiết MBOM: ${err.message}`);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedConfig?.MbomId, toast]);

  const filteredConfigs = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return configs;
    return configs.filter(
      (c) =>
        String(c.ConfigName || '').toLowerCase().includes(kw) ||
        String(c.ConfigCode || '').toLowerCase().includes(kw) ||
        String(c.BomRefCode || '').toLowerCase().includes(kw) ||
        String(c.ZeCode || '').toLowerCase().includes(kw) ||
        String(c.Apn || '').toLowerCase().includes(kw) ||
        String(c.Flow || '').toLowerCase().includes(kw) ||
        String(c.MbomId || '').includes(kw),
    );
  }, [configs, search]);

  // Dựng dữ liệu ngang cho Tab 2, Tab 3, Tab 4 từ cấu hình đang chọn
  const { pivotedRows, partCount, matCount, procCount } = useMemo(() => {
    const partNoMap = {};
    const descMap = {};
    const processMap = {};

    items.forEach((it) => {
      const matKey = MATERIAL_COLS.find(
        (m) => normalizeKey(m) === normalizeKey(it.MaterialType),
      );
      if (matKey) {
        if (it.LgPartNo) partNoMap[matKey] = it.LgPartNo;
        if (it.MaterialDescription) descMap[matKey] = it.MaterialDescription;
      }
    });

    processes.forEach((pr) => {
      const procKey = PROCESS_COLS.find(
        (p) => normalizeKey(p) === normalizeKey(pr.ProcessName),
      );
      if (procKey && pr.MaterialSpec) {
        processMap[procKey] = pr.MaterialSpec;
      }
    });

    if (!selectedConfig) {
      return { pivotedRows: [], partCount: 0, matCount: 0, procCount: 0 };
    }
    return {
      pivotedRows: [{ ...selectedConfig, partNoMap, descMap, processMap }],
      partCount: Object.keys(partNoMap).length,
      matCount: Object.keys(descMap).length,
      procCount: Object.keys(processMap).length,
    };
  }, [selectedConfig, items, processes]);

  const tab1Columns = useMemo(() => buildTab1Columns(handleCopyText), [handleCopyText]);
  const partNoColumns = useMemo(() => buildPartNoColumns(handleCopyText), [handleCopyText]);
  const materialCombColumns = useMemo(
    () => buildMaterialCombColumns(handleCopyText),
    [handleCopyText],
  );
  const processColumns = useMemo(() => buildProcessColumns(handleCopyText), [handleCopyText]);

  const tabItems = [
    {
      key: 'general',
      label: (
        <span className="mbom-tab-label">
          <AppstoreOutlined />
          <span>1. Thông tin chung</span>
          <span className="mbom-tab-count">{filteredConfigs.length}</span>
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={tab1Columns}
          dataSource={filteredConfigs}
          loading={configsLoading}
          size="middle"
          sticky
          scroll={{ x: 'max-content', y: 'calc(100vh - 360px)' }}
          pagination={{ pageSize: 20, showSizeChanger: true }}
          rowClassName={(record) =>
            selectedConfig?.MbomId === record.MbomId ? 'mbom-row-selected' : 'mbom-row'
          }
          onRow={(record) => ({
            onClick: () => setSelectedConfig(record),
          })}
          locale={{ emptyText: 'Không có dữ liệu cấu hình MBOM.' }}
        />
      ),
    },
    {
      key: 'part_no',
      label: (
        <span className="mbom-tab-label">
          <BarcodeOutlined />
          <span>2. Combination IBOM LGIT Part No</span>
          <span className="mbom-tab-count">{partCount}</span>
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={partNoColumns}
          dataSource={pivotedRows}
          loading={detailLoading}
          size="middle"
          sticky
          scroll={{ x: 'max-content' }}
          pagination={false}
          locale={{
            emptyText: 'Chọn một cấu hình ở Tab 1 để xem Combination IBOM LGIT Part No.',
          }}
        />
      ),
    },
    {
      key: 'material_comb',
      label: (
        <span className="mbom-tab-label">
          <NodeIndexOutlined />
          <span>3. Material Combination</span>
          <span className="mbom-tab-count">{matCount}</span>
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={materialCombColumns}
          dataSource={pivotedRows}
          loading={detailLoading}
          size="middle"
          sticky
          scroll={{ x: 'max-content' }}
          pagination={false}
          locale={{
            emptyText: 'Chọn một cấu hình ở Tab 1 để xem Material Combination.',
          }}
        />
      ),
    },
    {
      key: 'process',
      label: (
        <span className="mbom-tab-label">
          <ToolOutlined />
          <span>4. Process</span>
          <span className="mbom-tab-count">{procCount}</span>
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={processColumns}
          dataSource={pivotedRows}
          loading={detailLoading}
          size="middle"
          sticky
          scroll={{ x: 'max-content' }}
          pagination={false}
          locale={{
            emptyText: 'Chọn một cấu hình ở Tab 1 để xem Process.',
          }}
        />
      ),
    },
  ];

  const isRefreshing = configsLoading || detailLoading;

  return (
    <div className="tx-page">
      {/* ====== 1. PAGE HEADER CHUẨN ENTERPRISE ====== */}
      <header className="tx-page-header">
        <div className="tx-header-left">
          <div className="tx-title-group">
            <span className="tx-title-icon">
              <Layers size={18} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="tx-title">Quản lý MBOM</h1>
                <span className="tx-count-badge tx-num">
                  {configs.length.toLocaleString('vi-VN')} cấu hình
                </span>
              </div>
              <p className="mt-0.5 mb-0 text-xs text-slate-500">
                Tra cứu cấu trúc định mức MBOM theo 4 nhóm: Thông tin chung, IBOM LGIT Part No,
                Material Combination và Process.
              </p>
            </div>
          </div>
        </div>

        <div className="tx-header-actions">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => {
              loadConfigs();
              if (selectedConfig?.MbomId) loadConfigDetails(selectedConfig.MbomId);
            }}
            className="tx-action-btn tx-action-btn--neutral"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </header>

      {/* ====== 2. THANH TÌM KIẾM & NGỮ CẢNH MBOM ĐANG CHỌN ====== */}
      <section className="tx-filter-card" aria-label="Tìm kiếm và cấu hình MBOM đang chọn">
        <div className="mbom-toolbar-bar">
          <div className="mbom-search-wrap">
            <div className="mbom-search-box">
              <span className="mbom-search-icon" aria-hidden="true">
                <Search size={16} />
              </span>
              <input
                type="text"
                className="mbom-search-input"
                placeholder={t('mbom.searchPlaceholder', {
                  defaultValue: 'Tìm theo Config, Model, ID, ZE Code, APN...',
                })}
                aria-label={t('mbom.searchPlaceholder', {
                  defaultValue: 'Tìm theo Config, Model, ID, ZE Code, APN...',
                })}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="mbom-search-clear"
                  aria-label={t('workspace.clearSearch', { defaultValue: 'Xóa tìm kiếm' })}
                  onClick={() => setSearch('')}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {selectedConfig && (
            <div className="mbom-selected-banner">
              <span className="mbom-selected-label">Đang chọn:</span>

              <span className="mbom-selected-meta">
                <span className="mbom-selected-key">Config</span>
                {renderConfigBadge(selectedConfig.ConfigName, 'Config', handleCopyText)}
              </span>

              {selectedConfig.ConfigCode && (
                <span className="mbom-selected-meta">
                  <span className="mbom-selected-key">Code</span>
                  {renderConfigBadge(selectedConfig.ConfigCode, 'Config Code', handleCopyText)}
                </span>
              )}

              {selectedConfig.BomRefCode && (
                <span className="mbom-selected-meta">
                  <span className="mbom-selected-key">ID</span>
                  {renderCopyPill(selectedConfig.BomRefCode, 'ID', handleCopyText)}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ====== 3. BẢNG 4 TAB MBOM ====== */}
      <div className="tx-card">
        <div className="tx-table-container">
          <Spin spinning={configsLoading}>
            <Tabs
              className="mbom-tabs"
              activeKey={activeTab}
              onChange={setActiveTab}
              items={tabItems}
            />
          </Spin>
        </div>
      </div>
    </div>
  );
};

export default MbomManagement;

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Table,
  Input,
  Button,
  message,
  Space,
  Typography,
  Spin,
  Tabs,
} from 'antd';
import {
  SearchOutlined,
  ReloadOutlined,
  TabletOutlined,
  AppstoreOutlined,
  BarcodeOutlined,
  NodeIndexOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import {
  fetchMbomConfigs,
  fetchMbomItems,
  fetchMbomProcesses,
} from '../services/mbomService';

const { Text } = Typography;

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

const TAB1_GENERAL_COLUMNS = [
  {
    title: 'Model',
    dataIndex: 'ModelName',
    key: 'ModelName',
    width: 100,
    render: (v) => <Text code>{v || '-'}</Text>,
  },
  {
    title: 'Config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 140,
    fixed: 'left',
  },
  {
    title: 'Flow',
    dataIndex: 'Flow',
    key: 'Flow',
    width: 190,
  },
  {
    title: 'ID',
    dataIndex: 'BomRefCode',
    key: 'BomRefCode',
    width: 160,
    render: (v) => <Text code>{v || '-'}</Text>,
  },
  {
    title: 'ZE Code',
    dataIndex: 'ZeCode',
    key: 'ZeCode',
    width: 130,
  },
  {
    title: 'Packking',
    dataIndex: 'Packaging',
    key: 'Packaging',
    width: 160,
  },
  {
    title: 'Config Code',
    dataIndex: 'ConfigCode',
    key: 'ConfigCode',
    width: 150,
    render: (v) => <Text code>{v || '-'}</Text>,
  },
  {
    title: 'APN',
    dataIndex: 'Apn',
    key: 'Apn',
    width: 140,
  },
  {
    title: 'Main Input Quantity',
    dataIndex: 'MainInputQty',
    key: 'MainInputQty',
    width: 150,
    align: 'right',
    render: (v) => (v == null ? '-' : Number(v).toLocaleString('en-US')),
  },
];

const buildPartNoColumns = () => [
  {
    title: 'Config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 140,
    fixed: 'left',
  },
  ...MATERIAL_COLS.map((mat) => ({
    title: mat,
    dataIndex: ['partNoMap', mat],
    key: `part_${mat}`,
    width: 185,
    ellipsis: true,
    render: (v) => (v ? <Text code>{v}</Text> : <Text type="secondary">-</Text>),
  })),
];

const buildMaterialCombColumns = () => [
  {
    title: 'config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 130,
    fixed: 'left',
  },
  {
    title: 'id',
    dataIndex: 'BomRefCode',
    key: 'BomRefCode',
    width: 150,
    render: (v) => <Text code>{v || '-'}</Text>,
  },
  {
    title: 'config code',
    dataIndex: 'ConfigCode',
    key: 'ConfigCode',
    width: 150,
    render: (v) => <Text code>{v || '-'}</Text>,
  },
  ...MATERIAL_COLS.map((mat) => ({
    title: mat,
    dataIndex: ['descMap', mat],
    key: `desc_${mat}`,
    width: 220,
    ellipsis: true,
    render: (v) => v || <Text type="secondary">-</Text>,
  })),
];

const buildProcessColumns = () => [
  {
    title: 'Config',
    dataIndex: 'ConfigName',
    key: 'ConfigName',
    width: 140,
    fixed: 'left',
  },
  {
    title: 'ID',
    dataIndex: 'BomRefCode',
    key: 'BomRefCode',
    width: 160,
    render: (v) => <Text code>{v || '-'}</Text>,
  },
  ...PROCESS_COLS.map((proc) => ({
    title: proc,
    dataIndex: ['processMap', proc],
    key: `proc_${proc}`,
    width: 190,
    ellipsis: true,
    render: (v) => v || <Text type="secondary">-</Text>,
  })),
];

export const MbomManagement = () => {
  const [configs, setConfigs] = useState([]);
  const [items, setItems] = useState([]);
  const [processes, setProcesses] = useState([]);
  const [selectedConfig, setSelectedConfig] = useState(null);
  const [configsLoading, setConfigsLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('general');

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
        message.error(res.data?.message || 'Không tải được danh sách cấu hình MBOM');
      }
    } catch (err) {
      message.error(`Lỗi tải cấu hình MBOM: ${err.response?.data?.message || err.message}`);
    } finally {
      setConfigsLoading(false);
    }
  }, []);

  const loadConfigDetails = useCallback(async (mbomId) => {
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
          message.warning(itemsRes.value.data.warning);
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
      message.error(`Lỗi tải chi tiết MBOM: ${err.message}`);
    } finally {
      setDetailLoading(false);
    }
  }, []);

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
          message.error(res.data?.message || 'Không tải được danh sách cấu hình MBOM');
        }
      } catch (err) {
        if (active) {
          message.error(`Lỗi tải cấu hình MBOM: ${err.response?.data?.message || err.message}`);
        }
      }
    })();
    return () => { active = false; };
  }, []);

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
            message.warning(itemsRes.value.data.warning);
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
        if (active) message.error(`Lỗi tải chi tiết MBOM: ${err.message}`);
      }
    })();
    return () => { active = false; };
  }, [selectedConfig?.MbomId]);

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
        String(c.MbomId || '').includes(kw)
    );
  }, [configs, search]);

  // Dựng dữ liệu ngang cho Tab 2, Tab 3, Tab 4 từ cấu hình đang chọn (hoặc toàn bộ cấu hình)
  const pivotedRows = useMemo(() => {
    const partNoMap = {};
    const descMap = {};
    const processMap = {};

    items.forEach((it) => {
      const matKey = MATERIAL_COLS.find(
        (m) => normalizeKey(m) === normalizeKey(it.MaterialType)
      );
      if (matKey) {
        if (it.LgPartNo) partNoMap[matKey] = it.LgPartNo;
        if (it.MaterialDescription) descMap[matKey] = it.MaterialDescription;
      }
    });

    processes.forEach((pr) => {
      const procKey = PROCESS_COLS.find(
        (p) => normalizeKey(p) === normalizeKey(pr.ProcessName)
      );
      if (procKey && pr.MaterialSpec) {
        processMap[procKey] = pr.MaterialSpec;
      }
    });

    if (!selectedConfig) return [];
    return [
      {
        ...selectedConfig,
        partNoMap,
        descMap,
        processMap,
      },
    ];
  }, [selectedConfig, items, processes]);

  const partNoColumns = useMemo(() => buildPartNoColumns(), []);
  const materialCombColumns = useMemo(() => buildMaterialCombColumns(), []);
  const processColumns = useMemo(() => buildProcessColumns(), []);

  const tabItems = [
    {
      key: 'general',
      label: (
        <span>
          <AppstoreOutlined /> 1. Thông tin chung
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={TAB1_GENERAL_COLUMNS}
          dataSource={filteredConfigs}
          loading={configsLoading}
          size="middle"
          scroll={{ x: 'max-content' }}
          onRow={(record) => ({
            onClick: () => setSelectedConfig(record),
            style: {
              cursor: 'pointer',
              backgroundColor:
                selectedConfig?.MbomId === record.MbomId ? '#e6f4ff' : undefined,
            },
          })}
          locale={{ emptyText: 'Không có dữ liệu cấu hình MBOM.' }}
        />
      ),
    },
    {
      key: 'part_no',
      label: (
        <span>
          <BarcodeOutlined /> 2. Combination IBOM LGIT Part No
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={partNoColumns}
          dataSource={pivotedRows}
          loading={detailLoading}
          size="middle"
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
        <span>
          <NodeIndexOutlined /> 3. Material Combination
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={materialCombColumns}
          dataSource={pivotedRows}
          loading={detailLoading}
          size="middle"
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
        <span>
          <ToolOutlined /> 4. Process
        </span>
      ),
      children: (
        <Table
          rowKey="MbomId"
          columns={processColumns}
          dataSource={pivotedRows}
          loading={detailLoading}
          size="middle"
          scroll={{ x: 'max-content' }}
          pagination={false}
          locale={{
            emptyText: 'Chọn một cấu hình ở Tab 1 để xem Process.',
          }}
        />
      ),
    },
  ];

  return (
    <div style={{ padding: 24 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          marginBottom: 16,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <TabletOutlined style={{ fontSize: 22, color: '#1677ff' }} />
          <div>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>Quản lý MBOM</h2>
            <Text type="secondary">
              Chia 4 tab theo cấu trúc file MBOM: Thông tin chung, Combination IBOM LGIT Part No, Material Combination và Process.
            </Text>
          </div>
        </div>

        <Space wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Tìm Config / Config Code / ID / ZE Code / APN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 280 }}
          />
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              loadConfigs();
              if (selectedConfig?.MbomId) loadConfigDetails(selectedConfig.MbomId);
            }}
            loading={configsLoading || detailLoading}
          >
            Làm mới
          </Button>
        </Space>
      </div>

      {selectedConfig && (
        <div
          style={{
            marginBottom: 12,
            padding: '8px 14px',
            borderRadius: 6,
            background: '#f5f8ff',
            border: '1px solid #d6e4ff',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <Text strong>Đang chọn cấu hình:</Text>
          <Text code>{selectedConfig.ConfigName}</Text>
          {selectedConfig.ConfigCode && (
            <Text type="secondary">
              Config Code: <Text strong>{selectedConfig.ConfigCode}</Text>
            </Text>
          )}
          {selectedConfig.BomRefCode && (
            <Text type="secondary">
              ID: <Text strong>{selectedConfig.BomRefCode}</Text>
            </Text>
          )}
        </div>
      )}

      <Spin spinning={configsLoading}>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={tabItems}
          type="card"
        />
      </Spin>
    </div>
  );
};

export default MbomManagement;
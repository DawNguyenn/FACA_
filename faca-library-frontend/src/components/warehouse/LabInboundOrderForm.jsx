import { useState, useEffect } from 'react';
import { Input, Select, Form, message } from 'antd';
import {
  PlusCircleOutlined,
  CloseCircleOutlined,
  EditOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import '../../styles/WarehouseForms.css';

const FormItem = Form.Item;
const { Option } = Select;

const SAMPLE_TYPE_SUGGESTIONS = [
  'Module',
  'Cube',
  'Filter',
];

const ANALYSIS_STATUS_OPTIONS = [
  { value: 'Pending', label: 'Pending (Chờ phân tích FA)' },
  { value: 'In Progress', label: 'In Progress (Đang phân tích)' },
  { value: 'Closed', label: 'Closed (Đã xong FA)' },
];

const LAB_CONDITION_OPTIONS = [
  { value: 'RETURN_LAB_OK', label: 'Trả mẫu về Lab OK (+Tồn Lab)' },
  { value: 'NEW_LAB_STOCK', label: 'Nhập mẫu mới vào Lab (+Tồn Lab)' },
  { value: 'SCRAPPED', label: 'Mẫu hỏng / Hủy sau FA (Không cộng tồn OK)' },
];

const createEmptyLine = (id = Date.now(), orderKind = 'RETURN_TO_LAB') => ({
  id,
  materialId: '',
  buildId: '',
  quantity: '1',
  barcode: '',
  modelName: '',
  sampleType: '',
  config: '',
  vcmId: '',
  analysisStatus: 'Pending',
  returnCondition: orderKind === 'NEW_LAB_INBOUND' ? 'NEW_LAB_STOCK' : 'RETURN_LAB_OK',
});

export const LabInboundOrderForm = () => {
  const [form] = Form.useForm();
  const [materials, setMaterials] = useState([]);
  const [builds, setBuilds] = useState([]);
  const [orderKind, setOrderKind] = useState('RETURN_TO_LAB');
  const [dynamicMaterials, setDynamicMaterials] = useState(() => [
    createEmptyLine(1, 'RETURN_TO_LAB'),
  ]);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  useEffect(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    let defaultReceiver = '';
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        const parsed = JSON.parse(userStr);
        defaultReceiver = parsed?.full_name || parsed?.fullName || parsed?.username || '';
      }
    } catch (_) {
  
    }
    form.setFieldsValue({
      orderKind: 'RETURN_TO_LAB',
      expectedDate: todayStr,
      receiverName: defaultReceiver,
    });
  }, [form]);

  useEffect(() => {
    const controller = new AbortController();
    const loadMasterData = async () => {
      try {
        const [matRes, buildRes] = await Promise.all([
          axios.get('/api/warehouse/materials?page=1&limit=200', {
            headers: getAuthHeaders(),
            signal: controller.signal,
          }),
          axios.get('/api/warehouse/builds?page=1&limit=200', {
            headers: getAuthHeaders(),
            signal: controller.signal,
          }),
        ]);
        if (matRes.data?.success && Array.isArray(matRes.data.data)) {
          setMaterials(
            matRes.data.data.map((m) => ({
              value: String(m.MaterialID),
              label: `${m.MaterialName}${m.Config ? ` (${m.Config})` : ''} - ID: ${m.MaterialID}`,
              defaultConfig: m.Config || '',
            }))
          );
        }
        if (buildRes.data?.success && Array.isArray(buildRes.data.data)) {
          setBuilds(
            buildRes.data.data.map((b) => ({
              value: String(b.BuildID),
              label: `${b.BuildCode}${b.ProjectCode ? ` - ${b.ProjectCode}` : ''}`,
              projectCode: b.ProjectCode || '',
            }))
          );
        }
      } catch (err) {
        if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
        console.error('Không load được master data Lab:', err.message);
      }
    };
    loadMasterData();
    return () => controller.abort();
  }, []);

  const updateLine = (id, patch) => {
    setDynamicMaterials((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleOrderKindChange = (nextKind) => {
    setOrderKind(nextKind);
    setDynamicMaterials((prev) =>
      prev.map((item) => ({
        ...item,
        returnCondition:
          nextKind === 'NEW_LAB_INBOUND'
            ? 'NEW_LAB_STOCK'
            : item.returnCondition === 'NEW_LAB_STOCK'
            ? 'RETURN_LAB_OK'
            : item.returnCondition,
      }))
    );
  };

  // Tự động điền thông tin mẫu từ Barcode nếu có trên Lab / phiếu xuất trước đó
  const handleBarcodeLookup = async (lineId, rawBarcode) => {
    const code = (rawBarcode || '').trim();
    if (!code) return;
    try {
      const res = await axios.get('/api/warehouse/lab-sample-lookup', {
        params: { barcode: code },
        headers: getAuthHeaders(),
      });
      const sample = res.data?.data;
      if (res.data?.success && sample) {
        updateLine(lineId, {
          materialId: sample.MaterialID ? String(sample.MaterialID) : undefined,
          buildId: sample.BuildID ? String(sample.BuildID) : undefined,
          modelName: sample.ModelName || sample.Model || undefined,
          sampleType: sample.SampleType || sample.Sample_Type || undefined,
          config: sample.Config || undefined,
          vcmId: sample.VcmID || sample.VCM_ID || undefined,
        });
        if (sample.RequesterName || sample.DRI_FA) {
          const currentRequester = form.getFieldValue('requesterName');
          if (!currentRequester) {
            form.setFieldsValue({ requesterName: sample.RequesterName || sample.DRI_FA });
          }
        }
      }
    } catch (_) {

    }
  };

  const onFinish = async (values) => {
    try {
      const requesterName = (values.requesterName || '').trim();
      if (!requesterName) {
        message.error('Vui lòng nhập tên người bàn giao / kỹ sư yêu cầu');
        return;
      }

      const lineItems = dynamicMaterials.map((m) => {
        const qty = parseFloat(m.quantity);
        if (!m.materialId || Number.isNaN(qty) || qty <= 0) {
          throw new Error(
            'Dòng nhập/trả Lab không hợp lệ: vui lòng chọn vật liệu và nhập số lượng > 0'
          );
        }
        return {
          MaterialID: parseInt(m.materialId, 10),
          BuildID: m.buildId ? parseInt(m.buildId, 10) : null,
          Quantity: qty,
          Barcode: (m.barcode || '').trim() || null,
          ModelName: (m.modelName || '').trim() || null,
          SampleType: (m.sampleType || '').trim() || null,
          Config: (m.config || '').trim() || null,
          VcmID: (m.vcmId || '').trim() || null,
          AnalysisStatus: m.analysisStatus || null,
          ReturnCondition: m.returnCondition || 'RETURN_LAB_OK',
        };
      });

      const kindPrefix = orderKind === 'NEW_LAB_INBOUND' ? 'LAB-NEW' : 'LAB-RET';
      const autoRefCode = `${kindPrefix}-${new Date()
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

      setLoading(true);
      await axios.post(
        '/api/warehouse/inbound',
        {
          PO_No: autoRefCode,
          SupplierName: requesterName,
          TargetLocation: 'LAB',
          OrderKind: orderKind,
          RequesterName: requesterName,
          ReceiverName: (values.receiverName || '').trim() || null,
          ExpectedDate: values.expectedDate || new Date().toISOString().slice(0, 10),
          ReturnDate: values.expectedDate || new Date().toISOString().slice(0, 10),
          Remark: (values.remark || '').trim() || `Bàn giao về Lab bởi: ${requesterName}`,
          Lines: lineItems,
        },
        { headers: getAuthHeaders() }
      );
      message.success('Tạo phiếu nhập Lab / trả hàng về Lab thành công');
      navigate('/lab-view');
    } catch (error) {
      const msg = error.response?.data?.message || error.message || 'Lỗi không xác định';
      message.error(`Lỗi tạo phiếu nhập/trả Lab: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="warehouse-form-page">
      <div className="warehouse-form-card">
        <div className="warehouse-form-header">
          <div className="warehouse-form-header-row">
            <div className="warehouse-form-title-content">
              <h2 className="warehouse-form-title">
                 Phiếu nhập Lab / Trả hàng về Lab
              </h2>
              <p className="warehouse-form-subtitle">
                Tiếp nhận mẫu trả về Lab hoặc nhập mẫu mới vào Lab, lưu thông tin DRI_FA & trạng thái phân tích.
              </p>
            </div>
            <button
              type="button"
              className="warehouse-form-back-btn"
              onClick={() => navigate('/lab-view')}
            >
              Quay lại
            </button>
          </div>
        </div>

        <div className="warehouse-form-body">
          <Form form={form} onFinish={onFinish} layout="vertical">
            <div className="warehouse-form-section">
              <div className="warehouse-form-grid">
                <FormItem label="Loại phiếu Lab" name="orderKind">
                  <Select value={orderKind} onChange={handleOrderKindChange}>
                    <Option value="RETURN_TO_LAB">Trả hàng / mẫu về Lab</Option>
                    <Option value="NEW_LAB_INBOUND">Nhập mẫu mới vào Lab</Option>
                  </Select>
                </FormItem>

                <FormItem
                  label="Người bàn giao / Kỹ sư FA (DRI_FA)"
                  name="requesterName"
                  rules={[{ required: true, message: 'Vui lòng nhập tên người bàn giao/kỹ sư FA' }]}
                >
                  <Input placeholder="" />
                </FormItem>

                <FormItem label="Người tiếp nhận tại Lab" name="receiverName">
                  <Input placeholder="" />
                </FormItem>

                <FormItem
                  label="Ngày nhập / trả về Lab"
                  name="expectedDate"
                  rules={[{ required: true, message: 'Vui lòng chọn ngày nhập/trả về Lab' }]}
                >
                  <Input type="date" />
                </FormItem>

                <FormItem label="Ghi chú / Tình trạng mẫu" name="remark">
                  <Input placeholder="" />
                </FormItem>
              </div>
            </div>

            <div className="warehouse-form-section">
              <div className="warehouse-form-section-header">
                <h3 className="warehouse-form-section-title">
                  Danh sách mẫu / vật liệu nhập trả Lab
                </h3>
                <button
                  className="warehouse-add-btn"
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    setDynamicMaterials((prev) => [
                      ...prev,
                      createEmptyLine(Date.now(), orderKind),
                    ])
                  }
                >
                  {loading ? <LoadingOutlined spin /> : <PlusCircleOutlined />} Thêm dòng mẫu
                </button>
              </div>

              <div className="warehouse-materials-list">
                {dynamicMaterials.map((item) => (
                  <div
                    key={item.id}
                    className="warehouse-material-row"
                    style={{ flexWrap: 'wrap', gap: 10 }}
                  >
                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>Barcode</label>
                      <Input
                
                        value={item.barcode}
                        onChange={(e) => updateLine(item.id, { barcode: e.target.value })}
                        onBlur={(e) => handleBarcodeLookup(item.id, e.target.value)}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '2 1 210px' }}>
                      <label>Vật liệu</label>
                      <Select
                        showSearch
                   
                        value={item.materialId || undefined}
                        options={materials}
                        filterOption={(inputValue, option) =>
                          (option?.label || '').toLowerCase().includes(inputValue.toLowerCase())
                        }
                        onChange={(val, option) => {
                          updateLine(item.id, {
                            materialId: val || '',
                            config: item.config || option?.defaultConfig || '',
                          });
                        }}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>Model</label>
                      <Input
                   
                        value={item.modelName}
                        onChange={(e) => updateLine(item.id, { modelName: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>Loại mẫu (Sample Type)</label>
                      <Select
                        showSearch
                        allowClear
      
                        value={item.sampleType || undefined}
                        onChange={(val) => updateLine(item.id, { sampleType: val || '' })}
                        onSearch={(val) => {
                          if (val && !SAMPLE_TYPE_SUGGESTIONS.includes(val)) {
                            updateLine(item.id, { sampleType: val });
                          }
                        }}
                      >
                        {SAMPLE_TYPE_SUGGESTIONS.map((st) => (
                          <Option key={st} value={st}>
                            {st}
                          </Option>
                        ))}
                      </Select>
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>Config</label>
                      <Input
             
                        value={item.config}
                        onChange={(e) => updateLine(item.id, { config: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1 1 120px' }}>
                      <label>VCM ID</label>
                      <Input
          
                        value={item.vcmId}
                        onChange={(e) => updateLine(item.id, { vcmId: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>BuildID</label>
                      <Select
                        showSearch
                        allowClear
            
                        value={item.buildId || undefined}
                        options={builds}
                        filterOption={(inputValue, option) =>
                          (option?.label || '').toLowerCase().includes(inputValue.toLowerCase()) ||
                          String(option?.value || '').includes(inputValue)
                        }
                        onChange={(val, option) => {
                          updateLine(item.id, {
                            buildId: val || '',
                            modelName: item.modelName || option?.projectCode || '',
                          });
                        }}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '0.9 1 105px' }}>
                      <label>Số lượng</label>
                      <Input
                        type="number"
                        min={0.0001}
                        step="any"
                  
                        value={item.quantity}
                        onChange={(e) => updateLine(item.id, { quantity: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>Tình trạng phân tích</label>
                      <Select
                        value={item.analysisStatus}
                        onChange={(val) => updateLine(item.id, { analysisStatus: val })}
                      >
                        {ANALYSIS_STATUS_OPTIONS.map((opt) => (
                          <Option key={opt.value} value={opt.value}>
                            {opt.label}
                          </Option>
                        ))}
                      </Select>
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.4 1 180px' }}>
                      <label>Hướng xử lý tại Lab</label>
                      <Select
                        value={item.returnCondition}
                        onChange={(val) => updateLine(item.id, { returnCondition: val })}
                      >
                        {LAB_CONDITION_OPTIONS.map((opt) => (
                          <Option key={opt.value} value={opt.value}>
                            {opt.label}
                          </Option>
                        ))}
                      </Select>
                    </div>

                    {dynamicMaterials.length > 1 && (
                      <button
                        className="warehouse-material-delete-btn"
                        type="button"
                        disabled={loading}
                        title="Xoá dòng này"
                        onClick={() =>
                          setDynamicMaterials((prev) => prev.filter((m) => m.id !== item.id))
                        }
                      >
                        <CloseCircleOutlined />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="warehouse-form-actions">
              <button
                className="warehouse-cancel-btn"
                type="button"
                onClick={() => navigate('/lab-view')}
              >
                Hủy
              </button>
              <button className="warehouse-save-btn" type="submit" disabled={loading}>
                {loading ? <LoadingOutlined spin /> : <EditOutlined />} Lưu phiếu nhập/trả Lab
              </button>
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
};

export default LabInboundOrderForm;
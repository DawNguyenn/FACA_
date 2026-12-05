import { useState, useEffect } from 'react';
import { Input, Select, Form, message } from 'antd';
import {
  PlusCircleOutlined,
  CloseCircleOutlined,
  SendOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import '../../styles/WarehouseForms.css';

const FormItem = Form.Item;
const { Option } = Select;

const SAMPLE_TYPE_OPTIONS = [
  { value: 'Module', label: 'Module' },
  { value: 'Cube', label: 'Cube' },
  { value: 'Filter', label: 'Filter' },
];

const createEmptyLine = (id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`) => ({
  id,
  materialId: '',
  buildId: '',
  quantity: '1',
  sampleType: '',
  modelName: '',
  barcode: '',
  config: '',
});

const formatRequiredDate = (val) => {
  if (!val) return new Date().toISOString().slice(0, 10);
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? new Date().toISOString().slice(0, 10)
    : d.toISOString().slice(0, 10);
};

export const PickingRequestForm = ({ onRequestCreated }) => {
  const [form] = Form.useForm();
  const [materials, setMaterials] = useState([]);
  const [builds, setBuilds] = useState([]);
  const [lines, setLines] = useState(() => [createEmptyLine('line-1')]);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  useEffect(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    let defaultRequester = '';
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        const parsed = JSON.parse(userStr);
        defaultRequester =
          parsed?.full_name || parsed?.fullName || parsed?.username || '';
      }
    } catch (_) {
      // bỏ qua lỗi parse localStorage
    }

    form.setFieldsValue({
      requesterName: defaultRequester,
      requiredDate: todayStr,
      remark: '',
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
        message.warning('Không tải được danh mục vật liệu hoặc Build.');
      }
    };

    loadMasterData();
    return () => controller.abort();
  }, []);

  const updateLine = (id, patch) => {
    setLines((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const onFinish = async (values) => {
    try {
      const requesterName = (values.requesterName || '').trim();
      if (!requesterName) {
        message.error('Vui lòng nhập tên kỹ sư yêu cầu');
        return;
      }

      const validLines = lines.map((item, index) => {
        const qty = parseFloat(item.quantity);
        if (!item.materialId || Number.isNaN(qty) || qty <= 0) {
          throw new Error(
            `Dòng thứ ${index + 1} không hợp lệ: vui lòng chọn vật liệu và nhập số lượng > 0`
          );
        }
        return {
          MaterialID: parseInt(item.materialId, 10),
          BuildID: item.buildId ? parseInt(item.buildId, 10) : null,
          Quantity: qty,
          SampleType: (item.sampleType || '').trim() || null,
          ModelName: (item.modelName || '').trim() || null,
          Barcode: (item.barcode || '').trim() || null,
          Config: (item.config || '').trim() || null,
        };
      });

      if (validLines.length === 0) {
        throw new Error('Vui lòng thêm ít nhất 1 dòng mẫu/vật liệu hợp lệ');
      }

      setLoading(true);
      const refNo = `LAB-REQ-${new Date()
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

      const headerSampleType =
        validLines.find((l) => l.SampleType)?.SampleType || null;

      await axios.post(
        '/api/warehouse/picking-request',
        {
          RefNo: refNo,
          RequesterName: requesterName,
          RequiredDate: formatRequiredDate(values.requiredDate),
          SampleType: headerSampleType,
          Remark: (values.remark || '').trim() || null,
          Lines: validLines,
        },
        { headers: getAuthHeaders() }
      );

      message.success(`Tạo phiếu yêu cầu mẫu Lab (${refNo}) thành công — Trạng thái: PENDING`);
      onRequestCreated?.();
      navigate('/lab-picking-manager');
    } catch (error) {
      const msg =
        error.response?.data?.message || error.message || 'Lỗi không xác định';
      message.error(`Lỗi tạo phiếu yêu cầu mẫu Lab: ${msg}`);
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
                Phiếu yêu cầu cấp mẫu / nhặt hàng Lab
              </h2>
              <p className="warehouse-form-subtitle">
                Gửi yêu cầu lấy mẫu sau chạy line sang hàng đợi phân tích &amp; kiểm nghiệm chất lượng của Lab.
              </p>
            </div>
            <button
              type="button"
              className="warehouse-form-back-btn"
              onClick={() => navigate('/lab-picking-manager')}
            >
              Sang trang Lab nhặt hàng
            </button>
          </div>
        </div>

        <div className="warehouse-form-body">
          <Form form={form} onFinish={onFinish} layout="vertical">
            <div className="warehouse-form-section">
              <div className="warehouse-form-grid">
                <FormItem
                  label="Kỹ sư yêu cầu"
                  name="requesterName"
                  rules={[{ required: true, message: 'Vui lòng nhập tên kỹ sư yêu cầu' }]}
                >
                  <Input placeholder="Nhập tên kỹ sư yêu cầu" />
                </FormItem>

                <FormItem
                  label="Ngày cần nhận"
                  name="requiredDate"
                  rules={[{ required: true, message: 'Vui lòng chọn ngày cần nhận' }]}
                >
                  <Input type="date" />
                </FormItem>

                <FormItem label="Ghi chú" name="remark">
                  <Input placeholder="Mục đích kiểm nghiệm / ghi chú thêm" />
                </FormItem>
              </div>
            </div>

            <div className="warehouse-form-section">
              <div className="warehouse-form-section-header">
                <h3 className="warehouse-form-section-title">
                  Danh sách mẫu / vật liệu cần nhặt
                </h3>
                <button
                  className="warehouse-add-btn"
                  type="button"
                  disabled={loading}
                  onClick={() => setLines((prev) => [...prev, createEmptyLine()])}
                >
                  {loading ? <LoadingOutlined spin /> : <PlusCircleOutlined />} Thêm dòng
                </button>
              </div>

              <div className="warehouse-materials-list">
                {lines.map((item) => (
                  <div
                    key={item.id}
                    className="warehouse-material-row"
                    style={{ flexWrap: 'wrap', gap: 10 }}
                  >
                    <div className="warehouse-material-field" style={{ flex: '2 1 210px' }}>
                      <label>Vật liệu</label>
                      <Select
                        showSearch
                        allowClear
                        value={item.materialId || undefined}
                        options={materials}
                        filterOption={(inputValue, option) =>
                          (option?.label || '').toLowerCase().includes(inputValue.toLowerCase())
                        }
                        onChange={(val, option) =>
                          updateLine(item.id, {
                            materialId: val || '',
                            config: item.config || option?.defaultConfig || '',
                          })
                        }
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>Model</label>
                      <Input
                        value={item.modelName}
                        onChange={(e) => updateLine(item.id, { modelName: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 140px' }}>
                      <label>Loại mẫu</label>
                      <Select
                        allowClear
                        value={item.sampleType || undefined}
                        onChange={(val) => updateLine(item.id, { sampleType: val || '' })}
                      >
                        {SAMPLE_TYPE_OPTIONS.map((opt) => (
                          <Option key={opt.value} value={opt.value}>
                            {opt.label}
                          </Option>
                        ))}
                      </Select>
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 140px' }}>
                      <label>Barcode</label>
                      <Input
                        value={item.barcode}
                        onChange={(e) => updateLine(item.id, { barcode: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>Config</label>
                      <Input
                        value={item.config}
                        onChange={(e) => updateLine(item.id, { config: e.target.value })}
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
                        onChange={(val, option) =>
                          updateLine(item.id, {
                            buildId: val || '',
                            modelName: item.modelName || option?.projectCode || '',
                          })
                        }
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

                    {lines.length > 1 && (
                      <button
                        className="warehouse-material-delete-btn"
                        type="button"
                        disabled={loading}
                        title="Xoá dòng này"
                        onClick={() =>
                          setLines((prev) => prev.filter((m) => m.id !== item.id))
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
                onClick={() => navigate('/')}
              >
                Hủy
              </button>
              <button className="warehouse-save-btn" type="submit" disabled={loading}>
                {loading ? <LoadingOutlined spin /> : <SendOutlined />} Gửi yêu cầu nhặt hàng
              </button>
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
};

export default PickingRequestForm;
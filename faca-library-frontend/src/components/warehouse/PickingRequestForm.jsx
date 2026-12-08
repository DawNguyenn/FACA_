import { useState, useEffect, useCallback } from 'react';
import { Input, Select, Form, AutoComplete, message } from 'antd';
import {
  PlusCircleOutlined,
  CloseCircleOutlined,
  SendOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { fetchLabModelConfigOptions } from '../../services/labService';
import '../../styles/WarehouseForms.css';

const FormItem = Form.Item;

const SAMPLE_TYPE_OPTIONS = [
  { value: 'Module', label: 'Module' },
  { value: 'Cube', label: 'Cube' },
  { value: 'Filter', label: 'Filter' },
];

const PROCESS_STAGE_OPTIONS = [
  { value: 'POST_LINE', label: 'Sau Line (Post-Line)' },
  { value: 'AGING', label: 'Aging' },
  { value: 'FINAL_TEST', label: 'Final Test' },
  { value: 'REWORK', label: 'Rework' },
];

const createEmptySampleLine = () => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  Sample_Type: '',
  Model: '',
  Barcode: '',
  VCM_ID: '',
  Config: '',
  Process_Stage: 'POST_LINE',
});

const formatDateOnly = (val) => {
  if (!val) return new Date().toISOString().slice(0, 10);
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? new Date().toISOString().slice(0, 10)
    : d.toISOString().slice(0, 10);
};

const filterOptionByText = (input, option) =>
  String(option?.value ?? option?.label ?? '')
    .toLowerCase()
    .includes(String(input || '').trim().toLowerCase());

export const LabPickingRequestForm = ({ onRequestCreated }) => {
  const [form] = Form.useForm();
  const [lines, setLines] = useState(() => [createEmptySampleLine()]);
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState([]);
  const [configs, setConfigs] = useState([]);
  const navigate = useNavigate();

  const totalSamples = lines.length;

  const getAuthHeaders = useCallback(() => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  // Lấy danh sách Model / Config gợi ý từ DB khi component mount
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    fetchLabModelConfigOptions()
      .then((res) => {
        if (cancelled) return;
        const data = res && res.success ? res : {};
        setModels(Array.isArray(data.models) ? data.models : []);
        setConfigs(Array.isArray(data.configs) ? data.configs : []);
      })
      .catch((err) => {
        if (cancelled || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          return;
        }
        console.warn('Không tải được danh sách Model/Config Lab:', err.message);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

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
    } catch {
      // intentionally empty
    }

    form.setFieldsValue({
      RequesterName: defaultRequester,
      RequiredDate: todayStr,
      Process_Stage: 'POST_LINE',
      Note: '',
    });
  }, [form]);

  const updateLine = (id, patch) => {
    setLines((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const onFinish = async (values) => {
    try {
      const requesterName = (values.RequesterName || '').trim();
      if (!requesterName) {
        message.error('Vui lòng nhập tên kỹ sư yêu cầu');
        return;
      }

      const headerStage = values.Process_Stage || 'POST_LINE';
      const requiredDate = formatDateOnly(values.RequiredDate);
      const noteText = (values.Note || '').trim() || null;

      const validLines = lines.map((item, idx) => {
        const barcode = (item.Barcode || '').trim();
        const model = (item.Model || '').trim();
        const vcmId = (item.VCM_ID || '').trim();

        if (!barcode && !model && !vcmId) {
          throw new Error(
            `Dòng ${idx + 1}: cần nhập ít nhất Barcode, VCM_ID hoặc Model`
          );
        }

        const sampleType = item.Sample_Type || null;
        const config = (item.Config || '').trim() || null;

        return {
          Sample_Type: sampleType,
          SampleType: sampleType,
          Model: model || null,
          ModelName: model || null,
          Barcode: barcode || null,
          VCM_ID: vcmId || null,
          Config: config,
          Process_Stage: item.Process_Stage || headerStage,
          Quantity: 1,
          Received_Date: requiredDate,
          Receiver: requesterName,
          DRI_FA: requesterName,
          Analysis_Status: 'PENDING',
          Note: noteText,
        };
      });

      setLoading(true);
      const refNo = `LAB-REQ-${new Date()
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

      await axios.post(
        '/api/warehouse/picking-request',
        {
          RefNo: refNo,
          RequesterName: requesterName,
          RequiredDate: requiredDate,
          SampleType: validLines[0]?.Sample_Type || null,
          Remark: noteText,
          TotalSamples: validLines.length,
          Lines: validLines,
        },
        { headers: getAuthHeaders() }
      );

      message.success(
        `Đã gửi phiếu yêu cầu ${validLines.length} mẫu Lab (${refNo}) — hiển thị trên Lab-View`
      );
      onRequestCreated?.();
      navigate('/lab-view');
    } catch (error) {
      const msg =
        error.response?.data?.message || error.message || 'Lỗi gửi yêu cầu mẫu Lab';
      message.error(msg);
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
                Phiếu yêu cầu cấp / lấy mẫu Lab
              </h2>
              <p className="warehouse-form-subtitle">
                Mỗi dòng là 1 mẫu theo Barcode / VCM_ID phục vụ kiểm nghiệm chất lượng — không trừ tồn kho lô.
              </p>
            </div>
            <button
              type="button"
              className="warehouse-form-back-btn"
              onClick={() => navigate('/lab-view')}
            >
              Mở bảng Lab-View
            </button>
          </div>
        </div>

        <div className="warehouse-form-body">
          <Form form={form} onFinish={onFinish} layout="vertical">
            <div className="warehouse-form-section">
              <div className="warehouse-form-grid">
                <FormItem
                  label="Kỹ sư yêu cầu (Receiver / DRI_FA)"
                  name="RequesterName"
                  rules={[{ required: true, message: 'Vui lòng nhập tên kỹ sư yêu cầu' }]}
                >
                  <Input placeholder="Tên kỹ sư yêu cầu mẫu" />
                </FormItem>

                <FormItem
                  label="Ngày cần nhận (Received_Date)"
                  name="RequiredDate"
                  rules={[{ required: true, message: 'Vui lòng chọn ngày cần nhận' }]}
                >
                  <Input type="date" />
                </FormItem>

                <FormItem label="Công đoạn lấy mẫu (Process_Stage)" name="Process_Stage">
                  <Select options={PROCESS_STAGE_OPTIONS} />
                </FormItem>

                <FormItem label="Ghi chú (Note)" name="Note">
                  <Input placeholder="Mục đích kiểm nghiệm / ghi chú" />
                </FormItem>
              </div>
            </div>

            <div className="warehouse-form-section">
              <div className="warehouse-form-section-header">
                <h3 className="warehouse-form-section-title">
                  Danh sách mẫu cần lấy vào Lab (Tổng: {totalSamples} mẫu)
                </h3>
                <button
                  className="warehouse-add-btn"
                  type="button"
                  disabled={loading}
                  onClick={() => setLines((prev) => [...prev, createEmptySampleLine()])}
                >
                  {loading ? <LoadingOutlined spin /> : <PlusCircleOutlined />} Thêm mẫu
                </button>
              </div>

              <div className="warehouse-materials-list">
                {lines.map((item, index) => (
                  <div
                    key={item.id}
                    className="warehouse-material-row"
                    style={{ flexWrap: 'wrap', gap: 10 }}
                  >
                    <div
                      style={{
                        minWidth: 34,
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      #{index + 1}
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>Loại mẫu (Sample_Type)</label>
                      <Select
                        allowClear
                        value={item.Sample_Type || undefined}
                        options={SAMPLE_TYPE_OPTIONS}
                        onChange={(val) => updateLine(item.id, { Sample_Type: val || '' })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 140px' }}>
                      <label>Model</label>
                      <AutoComplete
                        allowClear
                        value={item.Model || undefined}
                        options={models.map((m) => ({ value: m, label: m }))}
                        filterOption={filterOptionByText}
                        onChange={(val) => updateLine(item.id, { Model: val || '' })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.4 1 170px' }}>
                      <label>Barcode</label>
                      <Input
                        value={item.Barcode}
                        onChange={(e) => updateLine(item.id, { Barcode: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>VCM_ID</label>
                      <Input
                        value={item.VCM_ID}
                        onChange={(e) => updateLine(item.id, { VCM_ID: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1 1 120px' }}>
                      <label>Config</label>
                      <AutoComplete
                        allowClear
                        value={item.Config || undefined}
                        options={configs.map((c) => ({ value: c, label: c }))}
                        filterOption={filterOptionByText}
                        onChange={(val) => updateLine(item.id, { Config: val || '' })}
                      />
                    </div>

                    {lines.length > 1 && (
                      <button
                        className="warehouse-material-delete-btn"
                        type="button"
                        disabled={loading}
                        title="Xoá mẫu này"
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
                onClick={() => navigate('/lab-view')}
              >
                Hủy
              </button>
              <button className="warehouse-save-btn" type="submit" disabled={loading}>
                {loading ? <LoadingOutlined spin /> : <SendOutlined />} Gửi yêu cầu mẫu Lab
              </button>
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
};

export default LabPickingRequestForm;
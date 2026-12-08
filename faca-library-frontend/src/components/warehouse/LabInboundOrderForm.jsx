import { useState, useEffect, useCallback } from 'react';
import { Input, Select, Form, AutoComplete, message } from 'antd';
import {
  PlusCircleOutlined,
  CloseCircleOutlined,
  SaveOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { fetchLabModelConfigOptions } from '../../services/labService';
import '../../styles/WarehouseForms.css';

const FormItem = Form.Item;

const ENTRY_TYPE_OPTIONS = [
  { value: 'LAB_INBOUND', label: 'Nhập mẫu mới vào Lab' },
  { value: 'LAB_RETURN', label: 'Trả mẫu về Lab sau phân tích' },
];

const SAMPLE_TYPE_OPTIONS = [
  { value: 'Module', label: 'Module' },
  { value: 'Cube', label: 'Cube' },
  { value: 'Filter', label: 'Filter' },
];

const ANALYSIS_STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending (Chờ phân tích)' },
  { value: 'IN_PROGRESS', label: 'In Progress (Đang phân tích)' },
  { value: 'DONE', label: 'Done (Hoàn tất phân tích)' },
  { value: 'HOLD', label: 'Hold (Tạm giữ)' },
];

const getCurrentTimeHHmm = () => {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
};

const createEmptySampleRow = (defaultTimeHour = '') => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  Barcode: '',
  VCM_ID: '',
  Sample_Type: '',
  Model: '',
  Config: '',
  Process_Stage: 'LAB_INBOUND',
  Failure_Type: '',
  Error_No: '',
  Current_Symptom: '',
  Analysis_Status: 'PENDING',
  Time_Hour: defaultTimeHour,
  Delivery_Date: '',
  Return_Date: '',
  Note: '',
});

const toDateOrNull = (val) => {
  if (!val) return null;
  if (typeof val.format === 'function') return val.format('YYYY-MM-DD');
  const s = String(val).trim();
  return s ? s.slice(0, 10) : null;
};

const normalizeReturnTime = (val) => {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s || null;
};

const filterOptionByText = (input, option) =>
  String(option?.value ?? option?.label ?? '')
    .toLowerCase()
    .includes(String(input || '').trim().toLowerCase());

export const LabInboundReturnForm = ({ onSaved }) => {
  const [form] = Form.useForm();
  const [samples, setSamples] = useState(() => [createEmptySampleRow()]);
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState([]);
  const [configs, setConfigs] = useState([]);
  const navigate = useNavigate();

  const watchedEntryType = Form.useWatch('entryType', form);

  const getAuthHeaders = useCallback(() => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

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
    let defaultReceiver = '';
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        const parsed = JSON.parse(userStr);
        defaultReceiver =
          parsed?.full_name || parsed?.fullName || parsed?.username || '';
      }
    } catch {
      // intentionally empty
    }

    form.setFieldsValue({
      entryType: 'LAB_INBOUND',
      DRI_FA: '',
      Receiver: defaultReceiver,
      Received_Date: todayStr,
      Note: '',
    });
  }, [form]);

  const handleEntryTypeChange = (nextType) => {
    form.setFieldValue('entryType', nextType);
    if (nextType === 'LAB_RETURN') {
      const nowTime = getCurrentTimeHHmm();
      setSamples((prev) =>
        prev.map((row) => ({
          ...row,
          Time_Hour: row.Time_Hour || nowTime,
        }))
      );
    }
  };

  const updateSample = (id, patch) => {
    setSamples((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const onFinish = async (values) => {
    try {
      const entryType = values.entryType || 'LAB_INBOUND';
      const driFa = (values.DRI_FA || '').trim();
      const receiver = (values.Receiver || '').trim() || null;
      const eventDate =
        toDateOrNull(values.Received_Date) || new Date().toISOString().slice(0, 10);
      const headerNote = (values.Note || '').trim() || null;

      if (!driFa) {
        message.error('Vui lòng nhập người bàn giao / kỹ sư phụ trách (DRI_FA)');
        return;
      }

      const items = samples.map((row, idx) => {
        const barcode = (row.Barcode || '').trim();
        const vcmId = (row.VCM_ID || '').trim();
        const model = (row.Model || '').trim();

        if (!barcode && !vcmId && !model) {
          throw new Error(
            `Dòng ${idx + 1}: vui lòng nhập ít nhất Barcode, VCM_ID hoặc Model`
          );
        }

        const sampleType = row.Sample_Type || null;
        const config = (row.Config || '').trim() || null;
        const returnTime = normalizeReturnTime(row.Time_Hour);

        return {
          Sample_Type: sampleType,
          SampleType: sampleType,
          Model: model || null,
          ModelName: model || null,
          Barcode: barcode || null,
          VCM_ID: vcmId || null,
          Config: config,
          Process_Stage:
            (row.Process_Stage || '').trim() ||
            (entryType === 'LAB_RETURN' ? 'LAB_RETURN' : 'LAB_INBOUND'),
          Failure_Type: (row.Failure_Type || '').trim() || null,
          Error_No: (row.Error_No || '').trim() || null,
          Received_Date: entryType === 'LAB_INBOUND' ? eventDate : null,
          Receiver: receiver,
          Analysis_Status: row.Analysis_Status || 'PENDING',
          DRI_FA: driFa,
          Delivery_Date: toDateOrNull(row.Delivery_Date),
          Time_Hour: returnTime,
          Current_Symptom: (row.Current_Symptom || '').trim() || null,
          Return_Date:
            toDateOrNull(row.Return_Date) ||
            (entryType === 'LAB_RETURN' ? eventDate : null),
          Note: (row.Note || '').trim() || headerNote,
          Quantity: 1,
          ConfirmedQty: 1,
        };
      });

      setLoading(true);
      await axios.post(
        '/api/warehouse/inbound',
        {
          OrderKind: entryType,
          updateInventoryLots: false,
          DRI_FA: driFa,
          Receiver: receiver,
          Received_Date: eventDate,
          Remark: headerNote,
          Lines: items,
          Items: items,
        },
        { headers: getAuthHeaders() }
      );

      window.dispatchEvent(new Event('lab:updated'));
      message.success('Đã lưu dữ liệu mẫu Lab và đồng bộ lên Lab-View');
      onSaved?.();
      navigate('/lab-view');
    } catch (error) {
      const msg =
        error.response?.data?.message || error.message || 'Lỗi lưu phiếu mẫu Lab';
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
                Phiếu nhập / trả mẫu Lab
              </h2>
              <p className="warehouse-form-subtitle">
                Ghi nhận mẫu vào hoặc trả về Lab theo Barcode/VCM_ID, lưu ngày &amp; giờ trả lại hàng về Lab lên Lab-View.
              </p>
            </div>
            <button
              type="button"
              className="warehouse-form-back-btn"
              onClick={() => navigate('/lab-view')}
            >
              Quay lại Lab-View
            </button>
          </div>
        </div>

        <div className="warehouse-form-body">
          <Form form={form} onFinish={onFinish} layout="vertical">
            <div className="warehouse-form-section">
              <div className="warehouse-form-grid">
                <FormItem label="Loại thao tác Lab" name="entryType">
                  <Select options={ENTRY_TYPE_OPTIONS} onChange={handleEntryTypeChange} />
                </FormItem>

                <FormItem
                  label="Kỹ sư phụ trách / Bàn giao (DRI_FA)"
                  name="DRI_FA"
                  rules={[{ required: true, message: 'Vui lòng nhập DRI_FA' }]}
                >
                  <Input placeholder="Tên kỹ sư phụ trách / bàn giao" />
                </FormItem>

                <FormItem label="Người tiếp nhận tại Lab (Receiver)" name="Receiver">
                  <Input placeholder="Tên người tiếp nhận tại Lab" />
                </FormItem>

                <FormItem
                  label="Ngày thực hiện (Received / Return Date)"
                  name="Received_Date"
                  rules={[{ required: true, message: 'Vui lòng chọn ngày' }]}
                >
                  <Input type="date" />
                </FormItem>

                <FormItem label="Ghi chú chung (Note)" name="Note">
                  <Input placeholder="Ghi chú chung" />
                </FormItem>
              </div>
            </div>

            <div className="warehouse-form-section">
              <div className="warehouse-form-section-header">
                <h3 className="warehouse-form-section-title">
                  Danh sách mẫu Lab (Tổng: {samples.length} mẫu)
                </h3>
                <button
                  className="warehouse-add-btn"
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    setSamples((prev) => [
                      ...prev,
                      createEmptySampleRow(
                        watchedEntryType === 'LAB_RETURN' ? getCurrentTimeHHmm() : ''
                      ),
                    ])
                  }
                >
                  {loading ? <LoadingOutlined spin /> : <PlusCircleOutlined />} Thêm mẫu
                </button>
              </div>

              <div className="warehouse-materials-list">
                {samples.map((row) => (
                  <div
                    key={row.id}
                    className="warehouse-material-row"
                    style={{ flexWrap: 'wrap', gap: 10 }}
                  >
                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>Barcode</label>
                      <Input
                        value={row.Barcode}
                        onChange={(e) => updateSample(row.id, { Barcode: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>VCM_ID</label>
                      <Input
                        value={row.VCM_ID}
                        onChange={(e) => updateSample(row.id, { VCM_ID: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1 1 120px' }}>
                      <label>Loại mẫu</label>
                      <Select
                        allowClear
                        value={row.Sample_Type || undefined}
                        options={SAMPLE_TYPE_OPTIONS}
                        onChange={(val) => updateSample(row.id, { Sample_Type: val || '' })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>Model</label>
                      <AutoComplete
                        allowClear
                        value={row.Model || undefined}
                        options={models.map((m) => ({ value: m, label: m }))}
                        filterOption={filterOptionByText}
                        onChange={(val) => updateSample(row.id, { Model: val || '' })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1 1 115px' }}>
                      <label>Config</label>
                      <AutoComplete
                        allowClear
                        value={row.Config || undefined}
                        options={configs.map((c) => ({ value: c, label: c }))}
                        filterOption={filterOptionByText}
                        onChange={(val) => updateSample(row.id, { Config: val || '' })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>Loại lỗi</label>
                      <Input
                        value={row.Failure_Type}
                        onChange={(e) => updateSample(row.id, { Failure_Type: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1 1 115px' }}>
                      <label>Mã lỗi</label>
                      <Input
                        value={row.Error_No}
                        onChange={(e) => updateSample(row.id, { Error_No: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.4 1 180px' }}>
                      <label>Tình trạng lỗi</label>
                      <Input
                        value={row.Current_Symptom}
                        onChange={(e) =>
                          updateSample(row.id, { Current_Symptom: e.target.value })
                        }
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 150px' }}>
                      <label>Trạng thái</label>
                      <Select
                        value={row.Analysis_Status}
                        options={ANALYSIS_STATUS_OPTIONS}
                        onChange={(val) => updateSample(row.id, { Analysis_Status: val })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 135px' }}>
                      <label>Ngày giao</label>
                      <Input
                        type="date"
                        value={row.Delivery_Date}
                        onChange={(e) =>
                          updateSample(row.id, { Delivery_Date: e.target.value })
                        }
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 135px' }}>
                      <label>Ngày trả về</label>
                      <Input
                        type="date"
                        value={row.Return_Date}
                        onChange={(e) => updateSample(row.id, { Return_Date: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1 1 125px' }}>
                      <label>Giờ trả về Lab</label>
                      <Input
                        type="time"
                        value={row.Time_Hour}
                        onChange={(e) => updateSample(row.id, { Time_Hour: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.3 1 160px' }}>
                      <label>Ghi chú</label>
                      <Input
                        value={row.Note}
                        onChange={(e) => updateSample(row.id, { Note: e.target.value })}
                      />
                    </div>

                    {samples.length > 1 && (
                      <button
                        className="warehouse-material-delete-btn"
                        type="button"
                        disabled={loading}
                        title="Xoá mẫu này"
                        onClick={() =>
                          setSamples((prev) => prev.filter((m) => m.id !== row.id))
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
                {loading ? <LoadingOutlined spin /> : <SaveOutlined />} Lưu phiếu Lab
              </button>
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
};

export default LabInboundReturnForm;
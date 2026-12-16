import { useState, useEffect } from 'react';
import { Input, Select, Form, AutoComplete } from 'antd';
import {
  PlusCircleOutlined,
  CloseCircleOutlined,
  SaveOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { createLabInboundOrder } from '../../services/labService';
import useLabModelConfigOptions from '../../hooks/useLabModelConfigOptions';
import { getDefaultUserName } from '../../utils/userHelpers';
import { filterOptionByText } from '../../utils/filterHelpers';
import { getCurrentTimeHHmm, getTodayDateStr, toDateOrNull } from '../../utils/vnDateTime';
import '../../styles/WarehouseForms.css';
import { useToast } from '../../hooks/useToast';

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

const normalizeReturnTime = (val) => {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s || null;
};

export const LabInboundReturnForm = ({ onSaved, moduleType = 'LAB' }) => {
  const isLeftover = String(moduleType || 'LAB').toUpperCase() === 'LEFTOVER';
  const areaLabel = isLeftover ? 'LeftOver' : 'Lab';
  const viewPath = isLeftover ? '/leftover-view' : '/lab-view';
  const refreshEvent = isLeftover ? 'leftover:updated' : 'lab:updated';
  const entryTypeOptions = isLeftover
    ? [
        { value: 'LAB_INBOUND', label: 'Nhập mẫu mới vào LeftOver' },
        { value: 'LAB_RETURN', label: 'Trả mẫu về LeftOver sau phân tích' },
      ]
    : ENTRY_TYPE_OPTIONS;

  const toast = useToast();
  const [form] = Form.useForm();
  const [samples, setSamples] = useState(() => [createEmptySampleRow()]);
  const [loading, setLoading] = useState(false);
  const { models, configs } = useLabModelConfigOptions();
  const navigate = useNavigate();

  const watchedEntryType = Form.useWatch('entryType', form);

  useEffect(() => {
    form.setFieldsValue({
      entryType: 'LAB_INBOUND',
      DRI_FA: '',
      Receiver: getDefaultUserName(),
      Received_Date: getTodayDateStr(),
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
        toast.error('Vui lòng nhập người bàn giao / kỹ sư phụ trách (DRI_FA)');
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
      await createLabInboundOrder({
        moduleType: isLeftover ? 'LEFTOVER' : 'LAB',
        OrderKind: isLeftover
          ? (entryType === 'LAB_RETURN' ? 'LEFTOVER_RETURN' : 'LEFTOVER_INBOUND')
          : entryType,
        updateInventoryLots: false,
        DRI_FA: driFa,
        Receiver: receiver,
        Received_Date: eventDate,
        Remark: headerNote,
        Lines: items,
        Items: items,
      });

      window.dispatchEvent(new Event(refreshEvent));
      toast.success(
        `Đã lưu dữ liệu mẫu ${areaLabel} và đồng bộ lên ${isLeftover ? 'Quản lý LeftOver' : 'Lab-View'}`
      );
      onSaved?.();
      navigate(viewPath);
    } catch (error) {
      const msg =
        error.response?.data?.message || error.message || `Lỗi lưu phiếu mẫu ${areaLabel}`;
      toast.error(msg);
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
                Phiếu nhập / trả mẫu {areaLabel}
              </h2>
              <p className="warehouse-form-subtitle">
                Ghi nhận mẫu vào hoặc trả về {areaLabel} theo Barcode/VCM_ID, lưu ngày &amp; giờ trả lại hàng về {areaLabel}.
              </p>
            </div>
            <button
              type="button"
              className="warehouse-form-back-btn"
              onClick={() => navigate(viewPath)}
            >
              {isLeftover ? 'Quay lại LeftOver' : 'Quay lại Lab-View'}
            </button>
          </div>
        </div>

        <div className="warehouse-form-body">
          <Form form={form} onFinish={onFinish} layout="vertical">
            <div className="warehouse-form-section">
              <div className="warehouse-form-grid">
                <FormItem label={`Loại thao tác ${areaLabel}`} name="entryType">
                  <Select options={entryTypeOptions} onChange={handleEntryTypeChange} />
                </FormItem>

                <FormItem
                  label="Kỹ sư phụ trách / Bàn giao (DRI_FA)"
                  name="DRI_FA"
                  rules={[{ required: true, message: 'Vui lòng nhập DRI_FA' }]}
                >
                  <Input placeholder="" />
                </FormItem>

                <FormItem label={`Người tiếp nhận tại ${areaLabel} (Receiver)`} name="Receiver">
                  <Input placeholder="" />
                </FormItem>

                <FormItem
                  label="Ngày thực hiện (Received / Return Date)"
                  name="Received_Date"
                  rules={[{ required: true, message: 'Vui lòng chọn ngày' }]}
                >
                  <Input type="date" />
                </FormItem>

                <FormItem label="Ghi chú chung (Note)" name="Note">
                  <Input placeholder="" />
                </FormItem>
              </div>
            </div>

            <div className="warehouse-form-section">
              <div className="warehouse-form-section-header">
                <h3 className="warehouse-form-section-title">
                  Danh sách mẫu {areaLabel} (Tổng: {samples.length} mẫu)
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
                onClick={() => navigate(viewPath)}
              >
                Hủy
              </button>
              <button className="warehouse-save-btn" type="submit" disabled={loading}>
                {loading ? <LoadingOutlined spin /> : <SaveOutlined />} Lưu phiếu {areaLabel}
              </button>
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
};

export default LabInboundReturnForm;
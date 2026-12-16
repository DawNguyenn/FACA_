import { useState, useEffect } from 'react';
import { Input, Select, Form, AutoComplete } from 'antd';
import {
  PlusCircleOutlined,
  CloseCircleOutlined,
  SendOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { createLabPickingRequest } from '../../services/labService';
import { canEditWarehouse } from '../../services/authUtils';
import useLabModelConfigOptions from '../../hooks/useLabModelConfigOptions';
import { getDefaultUserName } from '../../utils/userHelpers';
import { filterOptionByText } from '../../utils/filterHelpers';
import { formatDateOnly, getTodayDateStr } from '../../utils/vnDateTime';
import { useToast } from '../../hooks/useToast';
import { emitNotificationsRefresh } from '../../services/notificationService';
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

export const LabPickingRequestForm = ({ onRequestCreated, moduleType = 'LAB' }) => {
  const isLeftover = String(moduleType || 'LAB').toUpperCase() === 'LEFTOVER';
  const areaLabel = isLeftover ? 'LeftOver' : 'Lab';
  const viewPath = isLeftover ? '/leftover-view' : '/lab-view';
  const managerPath = isLeftover ? '/leftover-picking-manager' : '/lab-picking-manager';
  const refPrefix = isLeftover ? 'LO-REQ' : 'LAB-REQ';

  const toast = useToast();
  const [form] = Form.useForm();
  const [lines, setLines] = useState(() => [createEmptySampleLine()]);
  const [loading, setLoading] = useState(false);
  const { models, configs } = useLabModelConfigOptions();
  const navigate = useNavigate();

  const totalSamples = lines.length;

  useEffect(() => {
    form.setFieldsValue({
      RequesterName: getDefaultUserName(),
      RequiredDate: getTodayDateStr(),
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
        toast.error('Vui lòng nhập tên kỹ sư yêu cầu');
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
      const refNo = `${refPrefix}-${new Date()
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

      await createLabPickingRequest({
        moduleType: isLeftover ? 'LEFTOVER' : 'LAB',
        RefNo: refNo,
        RequesterName: requesterName,
        RequiredDate: requiredDate,
        SampleType: validLines[0]?.Sample_Type || null,
        Remark: noteText,
        TotalSamples: validLines.length,
        Lines: validLines,
      });

      toast.success(
        `Đã gửi phiếu yêu cầu ${validLines.length} mẫu ${areaLabel} (${refNo}) — đang chờ nhân viên kho xác nhận tại Quản lý nhặt hàng ${areaLabel}`
      );
      emitNotificationsRefresh();
      onRequestCreated?.();
      setLines([createEmptySampleLine()]);
      form.setFieldsValue({ Note: '' });
      if (canEditWarehouse()) {
        navigate(managerPath);
      }
    } catch (error) {
      const msg =
        error.response?.data?.message || error.message || `Lỗi gửi yêu cầu mẫu ${areaLabel}`;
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
                Phiếu yêu cầu cấp / lấy mẫu {areaLabel}
              </h2>
              <p className="warehouse-form-subtitle">
                Mỗi dòng là 1 mẫu {areaLabel} theo Barcode / VCM_ID.
              </p>
            </div>
            <button
              type="button"
              className="warehouse-form-back-btn"
              onClick={() => navigate(viewPath)}
            >
              {isLeftover ? 'Mở Quản lý LeftOver' : 'Mở bảng Lab-View'}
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
                  <Input placeholder="" />
                </FormItem>
              </div>
            </div>

            <div className="warehouse-form-section">
              <div className="warehouse-form-section-header">
                <h3 className="warehouse-form-section-title">
                  Danh sách mẫu cần lấy vào {areaLabel} (Tổng: {totalSamples} mẫu)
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
                      <label>Loại mẫu</label>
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
                onClick={() => navigate(viewPath)}
              >
                Hủy
              </button>
              <button className="warehouse-save-btn" type="submit" disabled={loading}>
                {loading ? <LoadingOutlined spin /> : <SendOutlined />} Gửi yêu cầu mẫu {areaLabel}
              </button>
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
};

export default LabPickingRequestForm;
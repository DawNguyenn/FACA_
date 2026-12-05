import { useState, useEffect, useCallback } from 'react';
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

const UNIT_OPTIONS = ['EA', 'PCS', 'SET', 'ROLL', 'PACK', 'LOT', 'KG', 'G'];
const IQC_OPTIONS = ['PASS', 'FAIL', 'HOLD', 'PENDING', 'WAIVED'];

const createEmptyLine = (id = Date.now()) => ({
  id,
  materialId: '',
  modelConfigName: '',
  materialDescription: '',
  lgPartNo: '',
  config: '',
  lotId: '',
  quantity: '1',
  unit: 'EA',
  iqcResult: 'PASS',
});

const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const getDefaultUserName = () => {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return '';
    const user = JSON.parse(raw);
    return user?.full_name || user?.fullName || user?.username || '';
  } catch {
    return '';
  }
};

const filterByLabel = (inputValue, option) =>
  String(option?.label || '').toLowerCase().includes(String(inputValue || '').toLowerCase());

export const MaterialIssuanceForm = () => {
  const [form] = Form.useForm();
  const navigate = useNavigate();

  const [materials, setMaterials] = useState([]);
  const [builds, setBuilds] = useState([]);
  const [pmUsers, setPmUsers] = useState([]);
  const [pmLoading, setPmLoading] = useState(false);
  const [pmError, setPmError] = useState('');
  const [lines, setLines] = useState(() => [createEmptyLine(1)]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    form.setFieldsValue({
      requestDate: new Date().toISOString().slice(0, 10),
      rdDriRequester: getDefaultUserName(),
      rdWarehouseStaff: 'Chờ R&D Warehouse Staff xác nhận',
      rdOpConfirm: 'Chờ R&D OP xác nhận',
      npiLineConfirm: 'Chờ NPI Line xác nhận',
    });
  }, [form]);

  useEffect(() => {
    const controller = new AbortController();
    const headers = getAuthHeaders();

    const loadMasterAndPm = async () => {
      try {
        const [matRes, buildRes] = await Promise.all([
          axios.get('/api/warehouse/materials?page=1&limit=200', {
            headers,
            signal: controller.signal,
          }),
          axios.get('/api/warehouse/builds?page=1&limit=200', {
            headers,
            signal: controller.signal,
          }),
        ]);

        if (matRes.data?.success && Array.isArray(matRes.data.data)) {
          setMaterials(
            matRes.data.data.map((m) => ({
              value: String(m.MaterialID),
              label: `${m.MaterialName}${m.Config ? ` (${m.Config})` : ''} - ID: ${m.MaterialID}`,
              materialName: m.MaterialName || '',
              partNo: m.LG_PartNo || m.PartNo || m.MaterialCode || '',
              defaultConfig: m.Config || '',
              defaultUnit: m.Unit || 'EA',
            }))
          );
        }

        if (buildRes.data?.success && Array.isArray(buildRes.data.data)) {
          setBuilds(
            buildRes.data.data.map((b) => ({
              value: b.ModelConfigName ||
                (b.ProjectCode && b.BuildCode ? `${b.ProjectCode}-${b.BuildCode}` : b.BuildCode || String(b.BuildID)),
              label: `${b.BuildCode}${b.ProjectCode ? ` - ${b.ProjectCode}` : ''}`,
            }))
          );
        }
      } catch (err) {
        if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
        console.error('Không load được master data kho NPI:', err.message);
      }

      setPmLoading(true);
      setPmError('');
      try {
        const pmRes = await axios.get('/api/npi-requests/pm-users', {
          params: { limit: 200 },
          headers,
          signal: controller.signal,
        });
        const rawList = Array.isArray(pmRes.data?.data)
          ? pmRes.data.data
          : Array.isArray(pmRes.data?.users)
          ? pmRes.data.users
          : Array.isArray(pmRes.data)
          ? pmRes.data
          : [];

        const mappedPms = rawList
          .map((u) => {
            const id = u.user_id ?? u.userId ?? u.UserId ?? u.id;
            if (id == null) return null;
            const name = u.full_name || u.fullName || u.username || u.email || `User #${id}`;
            const roleStr = String(u.role_name || u.roleName || u.role || '').toUpperCase();
            return {
              value: Number(id),
              label: roleStr ? `${name} (${roleStr})` : name,
            };
          })
          .filter(Boolean);

        setPmUsers(mappedPms);
        if (mappedPms.length === 0) {
          setPmError('Không có user ADMIN nào đang hoạt động trong hệ thống.');
        }
      } catch (err) {
        if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
        setPmError(err.response?.data?.message || err.message || 'Không load được danh sách PM');
      } finally {
        setPmLoading(false);
      }
    };

    loadMasterAndPm();
    return () => controller.abort();
  }, []);

  const updateLine = useCallback((id, patch) => {
    setLines((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const removeLine = useCallback((id) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }, []);

  const onFinish = async (values) => {
    const requester = (values.rdDriRequester || '').trim();
    if (!requester) {
      message.error('Vui lòng nhập R&D DRI Requester');
      return;
    }

    let formattedLines;
    try {
      formattedLines = lines.map((line, index) => {
        const qty = Number(line.quantity);
        const desc = (line.materialDescription || '').trim();
        if ((!line.materialId && !desc) || Number.isNaN(qty) || qty <= 0) {
          throw new Error(
            `Dòng STT ${index + 1} không hợp lệ: cần chọn/nhập vật liệu và số lượng > 0`
          );
        }
        return {
          STT: index + 1,
          MaterialID: line.materialId ? Number(line.materialId) : null,
          ModelConfigName: (line.modelConfigName || '').trim() || null,
          MaterialDescription: desc || null,
          LG_PartNo: (line.lgPartNo || '').trim() || null,
          Config: (line.config || '').trim() || null,
          LotID: (line.lotId || '').trim() || null,
          Quantity: qty,
          Unit: (line.unit || 'EA').trim() || 'EA',
          IQC_Result: line.iqcResult || null,
        };
      });
    } catch (err) {
      message.error(err.message);
      return;
    }

    const docNo = `NPI-ISS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;

    setSubmitting(true);
    try {
      await axios.post(
        '/api/npi-requests',
        {
          docNo,
          requestDate: values.requestDate || new Date().toISOString().slice(0, 10),
          assignedPmUserId: values.assignedPmUserId ? Number(values.assignedPmUserId) : null,
          remark: (values.remark || '').trim() || null,
          lines: formattedLines,
        },
        { headers: getAuthHeaders() }
      );
      message.success('Đã gửi phiếu cấp phát NPI tới R&D PM để xin xác nhận');
      navigate('/');
    } catch (error) {
      const msg = error.response?.data?.message || error.message || 'Lỗi không xác định';
      message.error(`Lỗi gửi phiếu cấp phát vật tư: ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="warehouse-form-page">
      <div className="warehouse-form-card">
        <div className="warehouse-form-header">
          <div className="warehouse-form-header-row">
            <div className="warehouse-form-title-content">
              <div style={{ fontSize: 12.5, fontWeight: 600, opacity: 0.9, marginBottom: 2 }}>
                Công ty TNHH LG Innotek Việt Nam Hải Phòng
              </div>
              <h2 className="warehouse-form-title">PHIẾU CẤP PHÁT VẬT TƯ - KHO NPI</h2>
              <p className="warehouse-form-subtitle">
                <strong>Lưu ý:</strong> Phiếu sẽ được gửi tới R&D PM xác nhận trước khi Kho NPI cấp phát vật tư.
              </p>
            </div>
            <button
              type="button"
              className="warehouse-form-back-btn"
              onClick={() => navigate('/')}
            >
              Quay lại
            </button>
          </div>
        </div>

        <div className="warehouse-form-body">
          <Form form={form} onFinish={onFinish} layout="vertical">
            <div className="warehouse-form-section">
              <div className="warehouse-form-grid">
                <FormItem
                  label="Request Date"
                  name="requestDate"
                  rules={[{ required: true, message: 'Vui lòng chọn Request Date' }]}
                >
                  <Input type="date" />
                </FormItem>

                <FormItem
                  label="R&D DRI Requester"
                  name="rdDriRequester"
                  rules={[{ required: true, message: 'Vui lòng nhập R&D DRI Requester' }]}
                >
                  <Input readOnly />
                </FormItem>

                <FormItem
                  label="R&D PM Confirm"
                  name="assignedPmUserId"
                  rules={[{ required: true, message: 'Vui lòng chọn R&D PM để gửi xác nhận' }]}
                >
                  <Select
                    showSearch
                    allowClear
                    loading={pmLoading}
                    placeholder="Chọn R&D PM xác nhận (ADMIN)"
                    options={pmUsers}
                    filterOption={filterByLabel}
                  />
                </FormItem>

                <FormItem label="R&D Warehouse Staff" name="rdWarehouseStaff">
                  <Input disabled />
                </FormItem>

                <FormItem label="R&D OP Confirm" name="rdOpConfirm">
                  <Input disabled />
                </FormItem>

                <FormItem label="NPI Line Confirm" name="npiLineConfirm">
                  <Input disabled />
                </FormItem>

                <FormItem
                  label="Ghi chú (Qty cả lô hàng / Bill-Invoice)"
                  name="remark"
                  style={{ gridColumn: '1 / -1' }}
                >
                  <Input />
                </FormItem>
              </div>

              {pmError && (
                <div style={{ marginTop: 4, color: '#ff4d4f', fontSize: 12 }}>
                  ⚠️ {pmError}
                </div>
              )}
            </div>

            <div className="warehouse-form-section">
              <div className="warehouse-form-section-header">
                <h3 className="warehouse-form-section-title">
                  Danh sách yêu cầu cấp nguyên vật liệu
                </h3>
                <button
                  className="warehouse-add-btn"
                  type="button"
                  disabled={submitting}
                  onClick={() => setLines((prev) => [...prev, createEmptyLine(Date.now())])}
                >
                  {submitting ? <LoadingOutlined spin /> : <PlusCircleOutlined />} Thêm dòng vật tư
                </button>
              </div>

              <div className="warehouse-materials-list">
                {lines.map((line, index) => (
                  <div
                    key={line.id}
                    className="warehouse-material-row"
                    style={{ flexWrap: 'wrap', gap: 10 }}
                  >
                    <div className="warehouse-material-field" style={{ flex: '0 0 54px' }}>
                      <label>STT</label>
                      <Input value={index + 1} readOnly />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.4 1 170px' }}>
                      <label>Model-Config Name</label>
                      {builds.length > 0 ? (
                        <Select
                          showSearch
                          allowClear
                          value={line.modelConfigName || undefined}
                          options={builds}
                          filterOption={filterByLabel}
                          onChange={(val) => updateLine(line.id, { modelConfigName: val || '' })}
                          onSearch={(val) => val && updateLine(line.id, { modelConfigName: val })}
                        />
                      ) : (
                        <Input
                          value={line.modelConfigName}
                          onChange={(e) =>
                            updateLine(line.id, { modelConfigName: e.target.value })
                          }
                        />
                      )}
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '2.2 1 240px' }}>
                      <label>Material Description (Tên NVL_Vendor_Config)</label>
                      <Select
                        showSearch
                        allowClear
                        value={line.materialDescription || line.materialId || undefined}
                        options={materials}
                        filterOption={filterByLabel}
                        onChange={(val, option) => {
                          if (!val) {
                            updateLine(line.id, { materialId: '', materialDescription: '' });
                            return;
                          }
                          updateLine(line.id, {
                            materialId: option?.value || '',
                            materialDescription: option?.materialName || val,
                            lgPartNo: line.lgPartNo || option?.partNo || '',
                            config: line.config || option?.defaultConfig || '',
                            unit: option?.defaultUnit || line.unit || 'EA',
                          });
                        }}
                        onSearch={(val) => {
                          if (val !== undefined) {
                            updateLine(line.id, { materialDescription: val });
                          }
                        }}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 140px' }}>
                      <label>LG PartNo</label>
                      <Input
                        value={line.lgPartNo}
                        onChange={(e) => updateLine(line.id, { lgPartNo: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.1 1 130px' }}>
                      <label>Config</label>
                      <Input
                        value={line.config}
                        onChange={(e) => updateLine(line.id, { config: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1.2 1 140px' }}>
                      <label>Lot ID</label>
                      <Input
                        value={line.lotId}
                        onChange={(e) => updateLine(line.id, { lotId: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '0.9 1 105px' }}>
                      <label>Quantity</label>
                      <Input
                        type="number"
                        min={0.0001}
                        step="any"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.id, { quantity: e.target.value })}
                      />
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '0.9 1 105px' }}>
                      <label>Unit</label>
                      <Select
                        showSearch
                        allowClear
                        value={line.unit || undefined}
                        onChange={(val) => updateLine(line.id, { unit: val || 'EA' })}
                        onSearch={(val) => val && updateLine(line.id, { unit: val })}
                      >
                        {UNIT_OPTIONS.map((u) => (
                          <Option key={u} value={u}>
                            {u}
                          </Option>
                        ))}
                      </Select>
                    </div>

                    <div className="warehouse-material-field" style={{ flex: '1 1 120px' }}>
                      <label>IQC Result</label>
                      <Select
                        allowClear
                        value={line.iqcResult || undefined}
                        onChange={(val) => updateLine(line.id, { iqcResult: val || '' })}
                      >
                        {IQC_OPTIONS.map((res) => (
                          <Option key={res} value={res}>
                            {res}
                          </Option>
                        ))}
                      </Select>
                    </div>

                    {lines.length > 1 && (
                      <button
                        className="warehouse-material-delete-btn"
                        type="button"
                        disabled={submitting}
                        title="Xoá dòng này"
                        onClick={() => removeLine(line.id)}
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
              <button className="warehouse-save-btn" type="submit" disabled={submitting}>
                {submitting ? <LoadingOutlined spin /> : <SendOutlined />} Gửi xin xác nhận PM
              </button>
            </div>
          </Form>
        </div>
      </div>
    </div>
  );
};

export default MaterialIssuanceForm;
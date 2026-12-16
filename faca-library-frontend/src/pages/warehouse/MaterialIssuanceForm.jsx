import { useState, useEffect, useCallback, useRef } from 'react';
import { Input, Select, Form } from 'antd';
import {
  PlusCircleOutlined,
  CloseCircleOutlined,
  SendOutlined,
  LoadingOutlined,
  FileExcelOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import {
  fetchMbomConfigs,
  fetchMbomModels,
  fetchMbomItems,
} from '../../services/mbomService';
import {
  fetchNpiPmUsers,
  createNpiRequest,
  exportNpiRequestExcel,
} from '../../services/npiRequestService';
import { UNIT_OPTIONS, IQC_RESULT_OPTIONS as IQC_OPTIONS } from '../../components/npi/npiConfig';
import NpiQuantitySummaryBar from '../../components/npi/NpiQuantitySummaryBar';
import { getDefaultUserName } from '../../utils/userHelpers';
import { filterByLabel } from '../../utils/filterHelpers';
import { getTodayDateStr } from '../../utils/vnDateTime';
import { useToast } from '../../hooks/useToast';
import { emitNotificationsRefresh } from '../../services/notificationService';
import '../../styles/WarehouseForms.css';

const FormItem = Form.Item;
const { Option } = Select;

const createEmptyLine = (id = Date.now()) => ({
  id,
  model: '',
  mbomId: '',
  modelConfigName: '',
  materialType: '',
  lgPartNo: '',
  materialDescription: '',
  config: '',
  lotId: '',
  quantity: '1',
  unit: 'EA',
  iqcResult: 'PASS',
});

const distinctMaterialTypes = (items) => {
  const seen = new Set();
  const types = [];
  for (const it of items || []) {
    const t = String(it.MaterialType || '').trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      types.push(t);
    }
  }
  return types;
};

const extractModelFromConfig = (c) => {
  if (!c) return '';
  const dbModel = String(c.ModelName || '').trim();
  if (dbModel) return dbModel;
  const code = String(c.ConfigCode || c.BomRefCode || '').toUpperCase();
  const known = ['PSM', 'PDX', 'ATW', 'BOS', 'CHS', 'CLO', 'RENO', 'SBN', 'SC_A'];
  for (const m of known) {
    if (code.startsWith(`${m}_`) || code.includes(`-${m}-`) || code.includes(`_${m}_`) || code === m) {
      return m;
    }
  }
  return '';
};

export const MaterialIssuanceForm = () => {
  const toast = useToast();
  const [form] = Form.useForm();
  const navigate = useNavigate();

  const [models, setModels] = useState([]);
  const [mbomConfigs, setMbomConfigs] = useState([]);
  const [itemsByMbomId, setItemsByMbomId] = useState({});
  const [loadingMbomIds, setLoadingMbomIds] = useState({});
  const [pmUsers, setPmUsers] = useState([]);
  const [pmLoading, setPmLoading] = useState(false);
  const [pmError, setPmError] = useState('');
  const [mbomLoading, setMbomLoading] = useState(false);
  const nextLineIdRef = useRef(2);
  const [lines, setLines] = useState(() => [createEmptyLine(1)]);
  const [submitting, setSubmitting] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  useEffect(() => {
    form.setFieldsValue({
      requestDate: getTodayDateStr(),
      rdDriRequester: getDefaultUserName(),
      rdWarehouseStaff: 'Chờ R&D Warehouse Staff xác nhận',
      rdOpConfirm: 'Chờ R&D OP xác nhận',
      npiLineConfirm: 'Chờ NPI Line xác nhận',
    });
  }, [form]);

  const loadItemsForMbom = useCallback(async (mbomId) => {
    if (!mbomId) return;
    setLoadingMbomIds((prev) => ({ ...prev, [mbomId]: true }));
    try {
      const res = await fetchMbomItems({ mbomId });
      if (res.data?.success) {
        setItemsByMbomId((prev) => ({ ...prev, [mbomId]: res.data.data || [] }));
        if (res.data.warning) {
          toast.warning(res.data.warning);
        }
      } else {
        toast.error(res.data?.message || 'Không tải được danh sách vật tư MBOM');
        setItemsByMbomId((prev) => ({ ...prev, [mbomId]: [] }));
      }
    } catch (err) {
      toast.error(`Lỗi tải vật tư MBOM: ${err.response?.data?.message || err.message}`);
      setItemsByMbomId((prev) => ({ ...prev, [mbomId]: [] }));
    } finally {
      setLoadingMbomIds((prev) => ({ ...prev, [mbomId]: false }));
    }
  }, [toast]);

  useEffect(() => {
    const controller = new AbortController();

    const initData = async () => {
      setMbomLoading(true);
      setPmLoading(true);
      setPmError('');

      try {
        const [modelsRes, configsRes, pmRes] = await Promise.allSettled([
          fetchMbomModels({ signal: controller.signal }),
          fetchMbomConfigs(undefined, { signal: controller.signal }),
          fetchNpiPmUsers({ limit: 200 }, { signal: controller.signal }),
        ]);

        if (modelsRes.status === 'fulfilled' && modelsRes.value.data?.success) {
          const list = modelsRes.value.data.data || [];
          setModels(list.map((m) => ({ value: m, label: m })));
        }

        if (configsRes.status === 'fulfilled' && configsRes.value.data?.success) {
          setMbomConfigs(configsRes.value.data.data || []);
        } else if (configsRes.status === 'rejected' && configsRes.reason?.code !== 'ERR_CANCELED') {
          toast.error(
            `Lỗi tải cấu hình MBOM: ${configsRes.reason?.response?.data?.message || configsRes.reason?.message}`
          );
        }

        if (pmRes.status === 'fulfilled') {
          const rawList = Array.isArray(pmRes.value.data?.data)
            ? pmRes.value.data.data
            : Array.isArray(pmRes.value.data?.users)
            ? pmRes.value.data.users
            : Array.isArray(pmRes.value.data)
            ? pmRes.value.data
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
            setPmError('Không có tài khoản PM hoặc Admin nào đang hoạt động trong hệ thống.');
          }
        } else if (pmRes.reason?.code !== 'ERR_CANCELED') {
          setPmError(
            pmRes.reason?.response?.data?.message ||
              pmRes.reason?.message ||
              'Không load được danh sách PM'
          );
        }
      } finally {
        setMbomLoading(false);
        setPmLoading(false);
      }
    };

    initData();
    return () => controller.abort();
  }, [toast]);

  const updateLine = useCallback((id, patch) => {
    setLines((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const removeLine = useCallback((id) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }, []);

  const handleLineModelChange = useCallback(
    (lineId, val) => {
      updateLine(lineId, {
        model: val || '',
        mbomId: '',
        modelConfigName: '',
        materialType: '',
        lgPartNo: '',
        materialDescription: '',
        config: '',
        lotId: '',
      });
    },
    [updateLine]
  );

  const handleLineConfigChange = useCallback(
    async (lineId, val) => {
      if (!val) {
        updateLine(lineId, {
          mbomId: '',
          modelConfigName: '',
          materialType: '',
          lgPartNo: '',
          materialDescription: '',
          config: '',
          lotId: '',
        });
        return;
      }

      const found = mbomConfigs.find((c) => String(c.MbomId) === String(val));
      if (!found) return;

      updateLine(lineId, {
        model: extractModelFromConfig(found) || '',
        mbomId: found.MbomId,
        modelConfigName: found.ConfigName || '',
        config: found.ConfigName || '',
        materialType: '',
        lgPartNo: '',
        materialDescription: '',
        lotId: '',
      });

      if (!itemsByMbomId[found.MbomId]) {
        await loadItemsForMbom(found.MbomId);
      }
    },
    [mbomConfigs, itemsByMbomId, loadItemsForMbom, updateLine]
  );

  const handleLineMaterialTypeChange = useCallback(
    (lineId, val) => {
      updateLine(lineId, {
        materialType: val || '',
        lgPartNo: '',
        materialDescription: '',
        lotId: '',
      });
    },
    [updateLine]
  );

  const handleLineLgPartNoChange = useCallback(
    (lineId, val, option) => {
      if (!val) {
        updateLine(lineId, {
          lgPartNo: '',
          materialDescription: '',
          lotId: '',
        });
        return;
      }

      const currentLine = lines.find((l) => l.id === lineId);
      const items = itemsByMbomId[currentLine?.mbomId] || [];
      const selected =
        option?.item ||
        items.find(
          (it) =>
            it.LgPartNo === val &&
            (!currentLine?.materialType || it.MaterialType === currentLine.materialType)
        );

      if (!selected) {
        updateLine(lineId, { lgPartNo: val });
        return;
      }

      updateLine(lineId, {
        lgPartNo: selected.LgPartNo || val,
        materialDescription: selected.MaterialDescription || '',
        config: selected.ConfigName || currentLine?.config || '',
        modelConfigName: selected.ConfigName || currentLine?.modelConfigName || '',
        lotId: selected.SuggestedLotId || '',
      });
    },
    [lines, itemsByMbomId, updateLine]
  );

  const handleExportExcel = async () => {
    const hasAnyLineData = lines.some(
      (l) =>
        (l.materialDescription || '').trim() ||
        (l.lgPartNo || '').trim() ||
        (l.modelConfigName || '').trim() ||
        (l.lotId || '').trim() ||
        (l.model || '').trim()
    );
    if (!hasAnyLineData) {
      toast.warning('Vui lòng nhập ít nhất 1 dòng vật tư trước khi xuất Excel.');
      return;
    }

    const values = form.getFieldsValue();
    const requestDate = values.requestDate || getTodayDateStr();
    const requesterName = (values.rdDriRequester || '').trim();
    const remark = (values.remark || '').trim();

    // Neu user da chon san PM thi dien ten PM (bo hau to vai tro), con lai de trong de ky tay
    let pmName = '';
    if (values.assignedPmUserId) {
      const matchedPm = pmUsers.find((u) => Number(u.value) === Number(values.assignedPmUserId));
      if (matchedPm?.label) {
        pmName = matchedPm.label.replace(/\s*\([^)]*\)\s*$/, '').trim();
      }
    }

    const exportLines = lines.map((line, index) => ({
      STT: index + 1,
      ModelName: (line.model || '').trim() || '',
      ModelConfigName: (line.modelConfigName || '').trim() || '',
      MaterialDescription: (line.materialDescription || '').trim() || '',
      LG_PartNo: (line.lgPartNo || '').trim() || '',
      Config: (line.config || '').trim() || '',
      LotID: (line.lotId || '').trim() || '',
      Quantity: line.quantity,
      Unit: (line.unit || 'EA').trim() || 'EA',
      IQC_Result: (line.iqcResult || '').trim() || '',
    }));

    setExportingExcel(true);
    try {
      const res = await exportNpiRequestExcel({
        requestDate,
        requesterName,
        pmName,
        remark,
        lines: exportLines,
      });

      const ymd = String(requestDate).replace(/-/g, '').slice(0, 8) || getTodayDateStr().replace(/-/g, '');
      const fileName = `Phieu_Cap_Phat_Vat_Tu_NPI_${ymd}.xlsx`;

      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      toast.success(`Đã xuất file Excel: ${fileName}`);
    } catch (error) {
      const msg = error.response?.data?.message || error.message || 'Lỗi không xác định';
      toast.error(`Không thể xuất file Excel: ${msg}`);
    } finally {
      setExportingExcel(false);
    }
  };

  const onFinish = async (values) => {
    const requester = (values.rdDriRequester || '').trim();
    if (!requester) {
      toast.error('Vui lòng nhập R&D DRI Requester');
      return;
    }

    let formattedLines;
    try {
      formattedLines = lines.map((line, index) => {
        const qty = Number(line.quantity);
        const desc = (line.materialDescription || '').trim();
        const partNo = (line.lgPartNo || '').trim();

        if ((!desc && !partNo) || Number.isNaN(qty) || qty <= 0) {
          throw new Error(
            `Dòng STT ${index + 1} không hợp lệ: cần chọn/nhập LG Part No hoặc Material Description và số lượng > 0`
          );
        }

        return {
          STT: index + 1,
          MbomId: line.mbomId ? Number(line.mbomId) : null,
          ModelName: (line.model || '').trim() || null,
          ModelConfigName: (line.modelConfigName || '').trim() || null,
          MaterialType: (line.materialType || '').trim() || null,
          MaterialDescription: desc || null,
          LG_PartNo: partNo || null,
          Config: (line.config || '').trim() || null,
          LotID: (line.lotId || '').trim() || null,
          Quantity: qty,
          Unit: (line.unit || 'EA').trim() || 'EA',
          IQC_Result: line.iqcResult || null,
        };
      });
    } catch (err) {
      toast.error(err.message);
      return;
    }

    const docNo = `NPI-ISS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;

    setSubmitting(true);
    try {
      await createNpiRequest({
        docNo,
        requestDate: values.requestDate || getTodayDateStr(),
        assignedPmUserId: values.assignedPmUserId ? Number(values.assignedPmUserId) : null,
        remark: (values.remark || '').trim() || null,
        lines: formattedLines,
      });
      toast.success('Đã gửi phiếu cấp phát NPI tới R&D PM để xin xác nhận');
      emitNotificationsRefresh();
      navigate('/');
    } catch (error) {
      const msg = error.response?.data?.message || error.message || 'Lỗi không xác định';
      toast.error(`Lỗi gửi phiếu cấp phát vật tư: ${msg}`);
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
                  rules={[{ required: true, message: '' }]}
                >
                  <Input type="date" />
                </FormItem>

                <FormItem
                  label="R&D DRI Requester"
                  name="rdDriRequester"
                  rules={[{ required: true, message: '' }]}
                >
                  <Input readOnly />
                </FormItem>

                <FormItem
                  label="R&D PM Confirm"
                  name="assignedPmUserId"
                  rules={[{ required: true, message: '' }]}
                >
                  <Select
                    showSearch
                    allowClear
                    loading={pmLoading}
                    placeholder=""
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
                  onClick={() => {
                    const nextId = nextLineIdRef.current++;
                    setLines((prev) => [...prev, createEmptyLine(nextId)]);
                  }}
                >
                  {submitting ? <LoadingOutlined spin /> : <PlusCircleOutlined />} Thêm dòng vật tư
                </button>
              </div>

              <div className="warehouse-materials-list">
                {lines.map((line, index) => {
                  const configOptions = line.model
                    ? mbomConfigs.filter(
                        (c) => extractModelFromConfig(c).toUpperCase() === String(line.model).toUpperCase()
                      )
                    : mbomConfigs;

                  const lineItems = itemsByMbomId[line.mbomId] || [];
                  const isLineItemsLoading = Boolean(loadingMbomIds[line.mbomId]);
                  const materialTypeOptions = distinctMaterialTypes(lineItems);
                  const lgPartNoOptions = line.materialType
                    ? lineItems.filter(
                        (it) => String(it.MaterialType || '') === String(line.materialType)
                      )
                    : [];

                  return (
                    <div
                      key={line.id}
                      className="warehouse-material-row"
                      style={{ flexWrap: 'wrap', gap: 10 }}
                    >
                      <div className="warehouse-material-field" style={{ flex: '0 0 54px' }}>
                        <label>STT</label>
                        <Input value={index + 1} readOnly />
                      </div>

                      <div className="warehouse-material-field" style={{ flex: '0 0 105px' }}>
                        <label>Model</label>
                        <Select
                          showSearch
                          allowClear
                          placeholder=""
                          value={line.model || undefined}
                          options={models}
                          filterOption={filterByLabel}
                          onChange={(val) => handleLineModelChange(line.id, val)}
                        />
                      </div>

                      <div className="warehouse-material-field" style={{ flex: '1.1 1 165px' }}>
                        <label>Model-Config Name (MBOM)</label>
                        <Select
                          showSearch
                          allowClear
                          loading={mbomLoading || isLineItemsLoading}
                          value={line.mbomId ? String(line.mbomId) : undefined}
                          options={configOptions.map((c) => ({
                            value: String(c.MbomId),
                            label: `${c.ConfigName}${c.ConfigCode ? ` (${c.ConfigCode})` : ''}`,
                            config: c,
                          }))}
                          filterOption={filterByLabel}
                          placeholder=""
                          onChange={(val) => handleLineConfigChange(line.id, val)}
                        />
                      </div>

                      <div className="warehouse-material-field" style={{ flex: '0 0 130px' }}>
                        <label>Loại nguyên vật liệu</label>
                        <Select
                          showSearch
                          allowClear
                          disabled={!line.mbomId || isLineItemsLoading}
                          value={line.materialType || undefined}
                          options={materialTypeOptions.map((t) => ({ value: t, label: t }))}
                          filterOption={filterByLabel}
                          placeholder=""
                          onChange={(val) => handleLineMaterialTypeChange(line.id, val)}
                        />
                      </div>

                      <div className="warehouse-material-field" style={{ flex: '1.3 1 200px' }}>
                        <label>LG Part No</label>
                        <Select
                          showSearch
                          allowClear
                          disabled={!line.materialType || isLineItemsLoading}
                          value={line.lgPartNo || undefined}
                          options={lgPartNoOptions.map((it) => ({
                            value: it.LgPartNo || '',
                            label: it.MaterialDescription
                              ? `${it.LgPartNo} — ${it.MaterialDescription}`
                              : it.LgPartNo || '',
                            item: it,
                          }))}
                          filterOption={filterByLabel}
                          placeholder=""
                          onChange={(val, option) => handleLineLgPartNoChange(line.id, val, option)}
                        />
                      </div>

                      <div className="warehouse-material-field" style={{ flex: '1.6 1 220px' }}>
                        <label>Material Description (Tên NVL_Vendor_Config)</label>
                        <Input
                          value={line.materialDescription || ''}
                          onChange={(e) =>
                            updateLine(line.id, { materialDescription: e.target.value })
                          }
                          placeholder=""
                        />
                      </div>

                      <div className="warehouse-material-field" style={{ flex: '0 0 130px' }}>
                        <label>Config</label>
                        <Input
                          value={line.config || ''}
                          onChange={(e) => updateLine(line.id, { config: e.target.value })}
                          placeholder=""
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
                  );
                })}
              </div>

              <NpiQuantitySummaryBar lines={lines} style={{ marginBottom: 0 }} />
            </div>

            <div className="warehouse-form-actions">
              <button
                className="warehouse-cancel-btn"
                type="button"
                onClick={() => navigate('/')}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={exportingExcel || submitting}
                onClick={handleExportExcel}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 18px',
                  borderRadius: 10,
                  border: '1px solid #059669',
                  background: '#ecfdf5',
                  color: '#047857',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: exportingExcel || submitting ? 'not-allowed' : 'pointer',
                  opacity: exportingExcel || submitting ? 0.65 : 1,
                }}
                title="Xuất trực tiếp bản cứng Excel để in và ký tay (không bắt buộc chọn PM)"
              >
                {exportingExcel ? <LoadingOutlined spin /> : <FileExcelOutlined />} Xuất Excel
              </button>
              <button className="warehouse-save-btn" type="submit" disabled={submitting || exportingExcel}>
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
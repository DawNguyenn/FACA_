import { useEffect, useState } from 'react';
import { Alert, Input, Modal, Progress, Table, Tooltip, Upload } from 'antd';
import {
    AlertCircle,
    ArrowRight,
    Check,
    CheckCircle2,
    ChevronRight,
    Copy,
    Download,
    FileSpreadsheet,
    History,
    Info,
    RefreshCw,
    Trash2,
    UploadCloud,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import OperationsPage from '../../components/layout/OperationsPage';
import apiClient from '../../services/apiClient';
import { useToast } from '../../hooks/useToast';
import { exportToExcel } from '../../utils/exportToExcel';

const base = '/inventory/workbook';
const fields = [
    'LotID',
    'ProjectCode',
    'MaterialID',
    'Quantity',
    'ReceivedDate',
    'Location',
    'BuildCode',
    'ItemCategory',
];

export default function ImportLots() {
    const { t } = useTranslation();
    const toast = useToast();
    const cache = useQueryClient();
    const [rows, setRows] = useState([]);
    const [name, setName] = useState('');
    const [error, setError] = useState('');
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState('');
    const [progress, setProgress] = useState(0);
    const [onlyErrors, setOnlyErrors] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [batch, setBatch] = useState('');
    const [page, setPage] = useState(1);
    const [copied, setCopied] = useState(false);
    const [isDragging, setIsDragging] = useState(false);

    const bad = rows.filter((r) => r.problem);
    const validCount = rows.length - bad.length;
    const currentStep = batch ? 3 : rows.length > 0 ? 2 : 1;

    useEffect(() => {
        if (!dirty && busy !== 'commit') return;
        const warn = (event) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty, busy]);

    async function download() {
        try {
            const { data } = await apiClient.get(base + '/template', { responseType: 'blob' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(data);
            link.download = 'FACTS-Inventory.xlsx';
            link.click();
            URL.revokeObjectURL(link.href);
        } catch {
            setError(t('importLots.templateError', { defaultValue: 'Không tải được tệp mẫu.' }));
        }
    }

    function accept(result) {
        setRows(result.rows);
        setDirty(false);
        setOnlyErrors(result.errors > 0);
        setPage(1);
    }

    async function processRows(action, file) {
        if (busy) return;
        setError('');
        if (file) {
            if (
                dirty &&
                !window.confirm(
                    t('importLots.confirmReplace', {
                        defaultValue: 'Bỏ các chỉnh sửa và chọn tệp khác?',
                    })
                )
            ) {
                return;
            }
            setRows([]);
            setName(file.name);
            setDirty(false);
            setProgress(0);
            if (!/\.xlsx$/i.test(file.name) || file.size > 5242880) {
                setError(
                    t('importLots.invalidFile', {
                        defaultValue: 'Chọn một tệp .xlsx tối đa 5 MB.',
                    })
                );
                return;
            }
        }
        setBusy(action);
        try {
            const payload = file ? new FormData() : { rows };
            if (file) payload.append('file', file);
            const requestConfig = {
                onUploadProgress: (e) =>
                    e.total && setProgress(Math.round((100 * e.loaded) / e.total)),
                ...(file ? { headers: { 'Content-Type': undefined } } : {}),
            };
            const { data } = await apiClient.post(base + '/' + action, payload, requestConfig);
            if (data.batch) {
                setBatch(data.batch);
                toast.success(
                    t('importLots.successTitle', {
                        count: rows.length,
                        defaultValue: 'Đã nhập thành công {{count}} lô vào kho',
                    })
                );
                for (const key of ['home', 'inventoryLots', 'inventoryList', 'trace', 'profileHistory']) {
                    cache.invalidateQueries({ queryKey: [key] });
                }
            } else {
                accept(data);
            }
        } catch (e) {
            const status = e.response?.status;
            const data = e.response?.data;
            if (data?.rows) {
                accept(data);
                const msg = t('importLots.changedDataError', {
                    defaultValue:
                        'Dữ liệu đã thay đổi. Chưa nhập dòng nào, hãy kiểm tra các dòng lỗi.',
                });
                setError(msg);
                toast.error(msg);
            } else {
                if (action === 'commit') setDirty(true);
                const baseMsg =
                    data?.message ||
                    e.message ||
                    t('importLots.genericError', {
                        defaultValue:
                            'Không nhận được kết quả. Kiểm tra lại dữ liệu trước khi tiếp tục.',
                    });
                const detailPart = data?.details ? ` (${data.details})` : '';
                const statusPart = status ? `[HTTP ${status}] ` : '';
                const fullMsg = `${statusPart}${baseMsg}${detailPart}`;
                setError(fullMsg);
                toast.error(fullMsg);
            }
        } finally {
            setBusy('');
            setConfirm(false);
        }
    }

    function update(line, key, value) {
        setDirty(true);
        setRows((old) =>
            old.map((row) =>
                row.line === line
                    ? {
                          ...row,
                          [key]: value,
                          MaterialName: key === 'MaterialID' ? '' : row.MaterialName,
                      }
                    : row
            )
        );
    }

    function handleCopyBatch() {
        const code = 'XLS-' + batch;
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(code).catch(() => {});
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    }

    const steps = [
        { num: 1, label: t('importLots.step1', { defaultValue: 'Tải & chọn tệp' }) },
        { num: 2, label: t('importLots.step2', { defaultValue: 'Xem trước & sửa lỗi' }) },
        { num: 3, label: t('importLots.step3', { defaultValue: 'Xác nhận nhập kho' }) },
    ];

    const headerStepper = (
        <ol className="op-stepper" aria-label={t('importLots.stepsAria', { defaultValue: 'Các bước nhập Excel' })}>
            {steps.map((step, idx) => {
                const isDone = currentStep > step.num || (batch && step.num === 3);
                const isActive = currentStep === step.num && !isDone;
                return (
                    <li
                        key={step.num}
                        className={`op-step ${isActive ? 'is-active' : ''} ${isDone ? 'is-done' : ''}`}
                    >
                        <span className="op-step-num">
                            {isDone ? <Check size={12} strokeWidth={2.6} /> : step.num}
                        </span>
                        <span className="op-step-label">{step.label}</span>
                        {idx < steps.length - 1 && (
                            <ChevronRight size={14} className="op-step-sep" aria-hidden="true" />
                        )}
                    </li>
                );
            })}
        </ol>
    );

    const headerToolbar = (
        <>
            <Link to="/warehouse/transactions" className="ops-button">
                <History size={15} />
                <span>{t('importLots.historyBtn', { defaultValue: 'Lịch sử nhập (XLS)' })}</span>
            </Link>
            <button
                type="button"
                className="ops-button ops-button--brand-soft"
                onClick={download}
            >
                <Download size={15} />
                <span>{t('importLots.downloadTemplate', { defaultValue: 'Tải mẫu Excel (.xlsx)' })}</span>
            </button>
        </>
    );

    const columns = [
        {
            title: t('importLots.colLine', { defaultValue: 'Dòng' }),
            dataIndex: 'line',
            fixed: 'left',
            width: 72,
            render: (line) => <span className="ops-tabular font-semibold text-slate-600">#{line}</span>,
        },
        {
            title: t('importLots.colResult', { defaultValue: 'Kết quả' }),
            dataIndex: 'problem',
            width: 240,
            render: (problem) =>
                problem ? (
                    <Tooltip title={problem}>
                        <span className="op-cell-status op-cell-status--error">
                            <AlertCircle size={13} />
                            <span>{problem}</span>
                        </span>
                    </Tooltip>
                ) : (
                    <span className="op-cell-status op-cell-status--ok">
                        <CheckCircle2 size={13} />
                        <span>{t('importLots.statusValid', { defaultValue: 'Hợp lệ' })}</span>
                    </span>
                ),
        },
        ...fields.map((key) => ({
            title: key,
            dataIndex: key,
            width: 162,
            render: (value, row) => (
                <Input
                    size="small"
                    disabled={!!busy}
                    status={row.problem ? 'error' : undefined}
                    aria-label={`${key} ${t('importLots.colLine', { defaultValue: 'Dòng' })} ${row.line}`}
                    value={value}
                    onChange={(e) => update(row.line, key, e.target.value)}
                />
            ),
        })),
        {
            title: t('importLots.colMaterial', { defaultValue: 'Vật tư' }),
            dataIndex: 'MaterialName',
            width: 210,
        },
        {
            title: '',
            width: 82,
            fixed: 'right',
            render: (_, row) => (
                <button
                    type="button"
                    className="op-row-delete-btn"
                    disabled={!!busy}
                    onClick={() => {
                        setRows((old) => old.filter((r) => r.line !== row.line));
                        setDirty(true);
                        setPage(1);
                    }}
                >
                    <Trash2 size={13} />
                    <span>{t('importLots.removeRow', { defaultValue: 'Loại' })}</span>
                </button>
            ),
        },
    ];

    const totalQuantity = rows.reduce((n, r) => n + (Number(r.Quantity) || 0), 0);

    return (
        <OperationsPage
            title={t('importLots.title', { defaultValue: 'Nhập lô từ Excel' })}
            description={t('importLots.description', {
                defaultValue:
                    'Chỉ tạo lô mới. Hệ thống kiểm tra toàn bộ tệp trước khi ghi vào kho.',
            })}
            headerExtra={headerStepper}
            toolbar={headerToolbar}
        >
            {batch ? (
                <article className="ops-panel op-success-banner">
                    <div className="op-success-icon">
                        <CheckCircle2 size={32} strokeWidth={2} />
                    </div>
                    <div className="op-success-content">
                        <h2>
                            {t('importLots.successTitle', {
                                count: rows.length,
                                defaultValue: 'Đã nhập thành công {{count}} lô vào kho',
                            })}
                        </h2>
                        <p>
                            {t('importLots.successSubtitle', {
                                qty: totalQuantity.toLocaleString('vi-VN'),
                                defaultValue:
                                    'Tổng số lượng {{qty}} đã được ghi nhận và tạo giao dịch nhập kho tương ứng.',
                            })}
                        </p>
                        <div className="op-batch-pill">
                            <span>{t('importLots.batchCodeLabel', { defaultValue: 'Mã giao dịch:' })}</span>
                            <code className="ops-tabular">XLS-{batch}</code>
                            <button
                                type="button"
                                className="op-copy-btn"
                                onClick={handleCopyBatch}
                                title={t('importLots.copyCode', { defaultValue: 'Sao chép mã' })}
                            >
                                {copied ? <Check size={13} /> : <Copy size={13} />}
                                <span>
                                    {copied
                                        ? t('importLots.copied', { defaultValue: 'Đã chép' })
                                        : t('importLots.copy', { defaultValue: 'Sao chép' })}
                                </span>
                            </button>
                        </div>
                    </div>
                    <div className="op-success-actions">
                        <Link
                            to="/warehouse/transactions"
                            className="ops-button ops-button--primary"
                        >
                            <span>
                                {t('importLots.openTransactions', {
                                    defaultValue: 'Mở trang giao dịch kho',
                                })}
                            </span>
                            <ArrowRight size={15} />
                        </Link>
                        <Link to={`/samples?code=XLS-${batch}`} className="ops-button">
                            <span>
                                {t('importLots.viewBatchTrace', {
                                    defaultValue: 'Tra cứu mã giao dịch',
                                })}
                            </span>
                        </Link>
                        <button
                            type="button"
                            className="ops-button"
                            onClick={() => {
                                setRows([]);
                                setName('');
                                setBatch('');
                                setError('');
                            }}
                        >
                            <UploadCloud size={15} />
                            <span>
                                {t('importLots.importAnother', { defaultValue: 'Nhập tệp khác' })}
                            </span>
                        </button>
                    </div>
                </article>
            ) : (
                <>
                    {/* Upload Dropzone & Format Rules Card (auto height, never overflows) */}
                    {rows.length === 0 && (
                        <article className="ops-panel op-upload-card">
                            <div
                                className={`op-dropzone ${isDragging ? 'is-dragging' : ''}`}
                                onDragEnter={() => setIsDragging(true)}
                                onDragLeave={() => setIsDragging(false)}
                                onDrop={() => setIsDragging(false)}
                            >
                                <Upload.Dragger
                                    disabled={!!busy}
                                    showUploadList={false}
                                    accept=".xlsx"
                                    multiple={false}
                                    beforeUpload={(file) => {
                                        processRows('preview', file);
                                        return false;
                                    }}
                                >
                                    <div className="op-dropzone-inner">
                                        <div className="op-dropzone-icon">
                                            <FileSpreadsheet size={24} strokeWidth={1.9} />
                                        </div>
                                        <strong className="op-dropzone-title">
                                            {name ||
                                                t('importLots.dropTitle', {
                                                    defaultValue:
                                                        'Thả tệp Excel (.xlsx) vào đây hoặc nhấn để chọn',
                                                })}
                                        </strong>
                                        <p className="op-dropzone-sub">
                                            {t('importLots.dropSubtitle', {
                                                defaultValue:
                                                    'Hỗ trợ 1 sheet dữ liệu · Tối đa 5 MB và 10.000 dòng',
                                            })}
                                        </p>
                                    </div>
                                </Upload.Dragger>
                            </div>

                            {busy === 'preview' && (
                                <div className="op-progress-wrap">
                                    <Progress
                                        percent={progress}
                                        strokeColor="#C8102E"
                                        format={(n) =>
                                            n === 100
                                                ? t('importLots.validating', {
                                                      defaultValue: 'Đang kiểm tra dữ liệu...',
                                                  })
                                                : `${n}%`
                                        }
                                    />
                                </div>
                            )}

                            {/* 2-Column Format Rules Guide */}
                            <div className="op-rules-grid">
                                <div className="op-rule-box">
                                    <div className="op-rule-title">
                                        <span className="op-rule-dot op-rule-dot--required" />
                                        <span>
                                            {t('importLots.requiredColsTitle', {
                                                defaultValue: '5 cột bắt buộc',
                                            })}
                                        </span>
                                    </div>
                                    <div className="op-code-pills">
                                        <span className="op-code-pill op-code-pill--req">LotID</span>
                                        <span className="op-code-pill op-code-pill--req">ProjectCode</span>
                                        <span className="op-code-pill op-code-pill--req">MaterialID</span>
                                        <span className="op-code-pill op-code-pill--req">
                                            Quantity
                                            <em>
                                                {' '}
                                                ({t('importLots.qtyHint', { defaultValue: 'số nguyên dương' })})
                                            </em>
                                        </span>
                                        <span className="op-code-pill op-code-pill--req">
                                            ReceivedDate
                                            <em> (YYYY-MM-DD)</em>
                                        </span>
                                    </div>
                                </div>

                                <div className="op-rule-box">
                                    <div className="op-rule-title">
                                        <span className="op-rule-dot op-rule-dot--optional" />
                                        <span>
                                            {t('importLots.optionalColsTitle', {
                                                defaultValue: '3 cột tùy chọn & lưu ý',
                                            })}
                                        </span>
                                    </div>
                                    <div className="op-code-pills">
                                        <span className="op-code-pill op-code-pill--opt">Location</span>
                                        <span className="op-code-pill op-code-pill--opt">BuildCode</span>
                                        <span className="op-code-pill op-code-pill--opt">
                                            ItemCategory
                                            <em>
                                                {' '}
                                                ({t('importLots.categoryHint', {
                                                    defaultValue: 'mặc định NVL; hỗ trợ SMT, TRAY, SPARE_PART',
                                                })})
                                            </em>
                                        </span>
                                    </div>
                                    <p className="op-rule-note">
                                        <Info size={14} />
                                        <span>
                                            {t('importLots.leadingZeroNote', {
                                                defaultValue:
                                                    'Định dạng các mã có số 0 ở đầu thành Text trước khi lưu.',
                                            })}
                                        </span>
                                    </p>
                                </div>
                            </div>
                        </article>
                    )}

                    {error && <Alert showIcon title={error} type="error" />}

                    {/* Preview, Validation & Fix Panel */}
                    {rows.length > 0 && (
                        <article className="ops-panel op-preview-card">
                            <div className="op-preview-header">
                                <div className="op-file-meta">
                                    <div className="op-file-badge">
                                        <FileSpreadsheet size={18} />
                                        <strong className="op-file-name" title={name}>
                                            {name}
                                        </strong>
                                    </div>
                                    <Upload
                                        disabled={!!busy}
                                        showUploadList={false}
                                        accept=".xlsx"
                                        multiple={false}
                                        beforeUpload={(file) => {
                                            processRows('preview', file);
                                            return false;
                                        }}
                                    >
                                        <button type="button" className="ops-button op-btn-sm" disabled={!!busy}>
                                            <UploadCloud size={14} />
                                            <span>
                                                {t('importLots.changeFile', {
                                                    defaultValue: 'Đổi tệp khác',
                                                })}
                                            </span>
                                        </button>
                                    </Upload>
                                </div>

                                <div className="op-summary-badges">
                                    <span className="op-count-badge op-count-badge--total ops-tabular">
                                        {t('importLots.totalRows', { defaultValue: 'Tổng dòng' })}:{' '}
                                        <strong>{rows.length}</strong>
                                    </span>
                                    <span className="op-count-badge op-count-badge--valid ops-tabular">
                                        {t('importLots.validRows', { defaultValue: 'Hợp lệ' })}:{' '}
                                        <strong>{validCount}</strong>
                                    </span>
                                    <span className="op-count-badge op-count-badge--error ops-tabular">
                                        {t('importLots.errorRows', { defaultValue: 'Cần sửa' })}:{' '}
                                        <strong>{bad.length}</strong>
                                    </span>
                                    {dirty && (
                                        <span className="op-count-badge op-count-badge--warn">
                                            {t('importLots.needRevalidate', {
                                                defaultValue: 'Cần kiểm tra lại',
                                            })}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className="op-preview-toolbar">
                                <div className="ops-actions">
                                    <button
                                        type="button"
                                        className={`ops-button op-btn-sm ${onlyErrors ? 'ops-button--brand-soft' : ''}`}
                                        disabled={!!busy}
                                        onClick={() => {
                                            setOnlyErrors(!onlyErrors);
                                            setPage(1);
                                        }}
                                    >
                                        {onlyErrors
                                            ? t('importLots.showAllRows', { defaultValue: 'Hiện tất cả' })
                                            : t('importLots.showOnlyErrors', { defaultValue: 'Chỉ dòng lỗi' })}
                                    </button>
                                    {bad.length > 0 && (
                                        <button
                                            type="button"
                                            className="ops-button op-btn-sm"
                                            disabled={dirty || !bad.length || !!busy}
                                            onClick={() =>
                                                exportToExcel({
                                                    filenamePrefix: 'Inventory_Errors',
                                                    rows: bad,
                                                    columns: ['line', ...fields, 'problem'].map((key) => ({
                                                        key,
                                                        label: key,
                                                    })),
                                                }).catch(() =>
                                                    setError(
                                                        t('importLots.exportErrorsFailed', {
                                                            defaultValue: 'Không tải được danh sách lỗi.',
                                                        })
                                                    )
                                                )
                                            }
                                        >
                                            <Download size={14} />
                                            <span>
                                                {t('importLots.downloadErrors', {
                                                    defaultValue: 'Tải danh sách lỗi',
                                                })}
                                            </span>
                                        </button>
                                    )}
                                </div>

                                <button
                                    type="button"
                                    className="ops-button op-btn-sm"
                                    disabled={!!busy}
                                    onClick={() => processRows('validate')}
                                >
                                    <RefreshCw
                                        size={14}
                                        className={busy === 'validate' ? 'ops-spin' : ''}
                                    />
                                    <span>
                                        {t('importLots.revalidate', { defaultValue: 'Kiểm tra lại' })}
                                    </span>
                                </button>
                            </div>

                            <div className="op-table-wrap">
                                <Table
                                    rowKey="line"
                                    size="small"
                                    sticky
                                    scroll={{ x: 1860, y: 460 }}
                                    columns={columns}
                                    dataSource={onlyErrors ? bad : rows}
                                    rowClassName={(row) => (row.problem ? 'op-row-error' : '')}
                                    pagination={{
                                        current: page,
                                        onChange: setPage,
                                        pageSize: 20,
                                        showSizeChanger: false,
                                    }}
                                />
                            </div>

                            <div className="op-preview-footer">
                                <p className="op-footer-hint">
                                    {dirty
                                        ? t('importLots.hintDirty', {
                                              defaultValue:
                                                  'Bạn vừa chỉnh sửa dữ liệu. Hãy bấm "Kiểm tra lại" trước khi xác nhận nhập kho.',
                                          })
                                        : bad.length > 0
                                          ? t('importLots.hintHasErrors', {
                                                count: bad.length,
                                                defaultValue:
                                                    'Còn {{count}} dòng lỗi cần chỉnh sửa hoặc loại bỏ trước khi nhập kho.',
                                            })
                                          : t('importLots.hintReady', {
                                                count: rows.length,
                                                qty: totalQuantity.toLocaleString('vi-VN'),
                                                defaultValue:
                                                    'Tất cả {{count}} dòng hợp lệ (tổng số lượng: {{qty}}). Sẵn sàng ghi vào kho.',
                                            })}
                                </p>

                                <button
                                    type="button"
                                    className="ops-button ops-button--primary"
                                    disabled={!!busy || dirty || !!bad.length}
                                    onClick={() => setConfirm(true)}
                                >
                                    <CheckCircle2 size={16} />
                                    <span>
                                        {t('importLots.commitBtn', {
                                            count: rows.length,
                                            defaultValue: 'Xác nhận nhập kho ({{count}} lô)',
                                        })}
                                    </span>
                                </button>
                            </div>
                        </article>
                    )}

                    <Modal
                        open={confirm}
                        title={t('importLots.modalTitle', { defaultValue: 'Xác nhận nhập kho' })}
                        okText={t('importLots.modalOk', { defaultValue: 'Ghi vào kho' })}
                        cancelText={t('importLots.modalCancel', { defaultValue: 'Quay lại' })}
                        okButtonProps={{
                            style: { backgroundColor: '#C8102E', borderColor: '#C8102E' },
                        }}
                        confirmLoading={busy === 'commit'}
                        onCancel={() => !busy && setConfirm(false)}
                        onOk={() => processRows('commit')}
                    >
                        {t('importLots.modalBody', {
                            count: rows.length,
                            qty: totalQuantity.toLocaleString('vi-VN'),
                            file: name,
                            defaultValue:
                                'Nhập {{count}} lô với tổng số lượng {{qty}} từ tệp {{file}} và tạo giao dịch nhập tương ứng?',
                        })}
                    </Modal>
                </>
            )}
        </OperationsPage>
    );
}

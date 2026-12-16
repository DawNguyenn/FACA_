import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Empty, Pagination, Spin } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
    ArrowRight,
    Barcode,
    Calendar,
    ClipboardList,
    Clock,
    FileSearch,
    FlaskConical,
    Package,
    ScanLine,
    Search,
    User,
    Wrench,
    X,
} from 'lucide-react';
import { useOperations } from '../../hooks/useOperations';
import { useAuth } from '../../hooks/useAuth';
import OperationsPage from '../../components/layout/OperationsPage';
import CodeCamera from '../../components/warehouse/CodeCamera';
import { getInventoryTransactions } from '../../services/inventoryService';
import { getOperationsStatusMeta } from '../../utils/operationsStatus';

const formatDate = (value) => (value ? new Date(value).toLocaleDateString('vi-VN') : '—');
const formatDateTime = (value) => (value ? new Date(value).toLocaleString('vi-VN') : '—');

function SampleDetailContent({ code, t }) {
    const { user } = useAuth();
    const [page, setPage] = useState(1);
    const [recordIndex, setRecordIndex] = useState(0);

    const samples = useOperations('samples', { code });
    const history = useQuery({
        queryKey: [
            'profileHistory',
            user?.user_id ?? user?.id ?? user?.userId ?? user?.username,
            user?.role_id,
            code,
            page,
        ],
        queryFn: ({ signal }) => getInventoryTransactions({ trace: code, page, limit: 15, signal }),
        gcTime: 0,
        staleTime: 0,
    });

    const records = samples.data?.records || [];
    const requests = samples.data?.requests || [];
    const txRows = history.data?.data || [];
    const activeRecord = records[recordIndex] || records[0] || null;
    const primaryCode = activeRecord?.Barcode || activeRecord?.VCM_ID || code;
    const statusMeta = activeRecord
        ? getOperationsStatusMeta(activeRecord.Analysis_Status, t)
        : null;

    const milestones = activeRecord
        ? [
              {
                  key: 'Received_Date',
                  label: t('samples.stepReceived', { defaultValue: 'Tiếp nhận mẫu' }),
                  date: activeRecord.Received_Date,
                  actor: activeRecord.Receiver,
              },
              {
                  key: 'Delivery_Date',
                  label: t('samples.stepDelivered', { defaultValue: 'Bàn giao phân tích' }),
                  date: activeRecord.Delivery_Date,
                  actor: activeRecord.DRI_FA,
              },
              {
                  key: 'Return_Date',
                  label: t('samples.stepReturned', { defaultValue: 'Trả mẫu hoàn tất' }),
                  date: activeRecord.Return_Date,
                  actor: activeRecord.Receiver || activeRecord.DRI_FA,
              },
          ]
              .filter((m) => m.date)
              .sort((a, b) => new Date(a.date) - new Date(b.date))
        : [];

    const identityTags = activeRecord
        ? [
              activeRecord.Model,
              activeRecord.Sample_Type,
              activeRecord.BuildCode,
              activeRecord.Config,
              activeRecord.SourceKey,
          ].filter(Boolean)
        : [];

    const metadataFields = activeRecord
        ? [
              [t('samples.fieldBarcode', { defaultValue: 'Barcode' }), activeRecord.Barcode],
              [t('samples.fieldVcmId', { defaultValue: 'VCM ID' }), activeRecord.VCM_ID],
              [t('samples.fieldStage', { defaultValue: 'Công đoạn' }), activeRecord.Process_Stage],
              [t('samples.fieldReceiver', { defaultValue: 'Người nhận' }), activeRecord.Receiver],
              [t('samples.fieldDri', { defaultValue: 'DRI phụ trách' }), activeRecord.DRI_FA],
              [t('samples.fieldFailureType', { defaultValue: 'Loại lỗi' }), activeRecord.Failure_Type],
              [
                  t('samples.fieldSymptom', { defaultValue: 'Triệu chứng' }),
                  activeRecord.Current_Symptom || activeRecord.symptom,
              ],
          ]
        : [];

    return (
        <div className="op-sample-results">
            {/* Top Identity Card */}
            <article className="ops-panel op-identity-card">
                <div className="op-identity-main">
                    <div className="op-identity-icon">
                        <FlaskConical size={22} strokeWidth={1.9} />
                    </div>
                    <div className="op-identity-copy">
                        <div className="op-identity-top">
                            <h2 className="op-identity-code ops-tabular">{primaryCode}</h2>
                            {statusMeta && (
                                <span className={`ops-status-pill ops-status-pill--${statusMeta.tone}`}>
                                    <span className="ops-status-dot" aria-hidden="true" />
                                    <span>{statusMeta.label}</span>
                                </span>
                            )}
                            {activeRecord && (
                                <span className="op-record-id ops-tabular">#{activeRecord.id}</span>
                            )}
                        </div>
                        {identityTags.length > 0 ? (
                            <div className="op-identity-tags">
                                {identityTags.map((tag, i) => (
                                    <span key={`${tag}-${i}`} className="op-meta-tag">
                                        {tag}
                                    </span>
                                ))}
                            </div>
                        ) : (
                            <p className="op-identity-sub">
                                {t('samples.identityTraceOnly', {
                                    defaultValue: 'Hiển thị kết quả truy vết giao dịch & phiếu liên quan theo mã.',
                                })}
                            </p>
                        )}
                    </div>
                </div>

                <div className="op-identity-actions">
                    {records.length > 1 && (
                        <select
                            className="op-record-select"
                            aria-label={t('samples.selectRecord', { defaultValue: 'Chọn hồ sơ FA' })}
                            value={recordIndex}
                            onChange={(e) => setRecordIndex(Number(e.target.value))}
                        >
                            {records.map((row, idx) => (
                                <option key={row.id} value={idx}>
                                    #{row.id} · {row.Model || 'FA'} · {row.SourceKey || '—'} ·{' '}
                                    {formatDate(row.Received_Date)}
                                </option>
                            ))}
                        </select>
                    )}

                    <Link
                        to={'/search?q=' + encodeURIComponent(primaryCode)}
                        className="ops-button ops-button--brand-soft"
                    >
                        <FileSearch size={15} />
                        <span>
                            {t('samples.openFacaSearch', {
                                defaultValue: 'Mở tìm kiếm FACA theo mã',
                            })}
                        </span>
                        <ArrowRight size={14} />
                    </Link>
                </div>
            </article>

            {/* 2-Column Desktop Grid (1.25fr / 0.75fr) */}
            <div className="op-sample-grid">
                {/* LEFT COLUMN: FA Details, Root Cause & Solution, Delivery Timeline */}
                <div className="op-sample-col">
                    {samples.isLoading ? (
                        <article className="ops-panel op-center-box">
                            <Spin />
                        </article>
                    ) : samples.isError ? (
                        <article className="ops-panel op-center-box">
                            <button
                                type="button"
                                className="ops-button"
                                onClick={() => samples.refetch()}
                            >
                                {t('samples.retryProfile', { defaultValue: 'Thử tải lại hồ sơ' })}
                            </button>
                        </article>
                    ) : !activeRecord ? (
                        <article className="ops-panel op-empty-card">
                            <Empty
                                description={t('samples.emptyFaRecord', {
                                    defaultValue: 'Chưa có hồ sơ FA cho mã này',
                                })}
                            />
                        </article>
                    ) : (
                        <>
                            {/* Technical Metadata Card */}
                            <article className="ops-panel op-section-card">
                                <div className="op-section-head">
                                    <h3>
                                        {t('samples.sectionOverview', {
                                            defaultValue: 'Thông tin mẫu FA',
                                        })}
                                    </h3>
                                </div>
                                <dl className="op-meta-grid">
                                    {metadataFields.map(([label, value]) => (
                                        <div key={label} className="op-meta-item">
                                            <dt>{label}</dt>
                                            <dd>{value || '—'}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </article>

                            {/* Root Cause & Corrective Action Card */}
                            <article className="ops-panel op-section-card">
                                <div className="op-section-head">
                                    <h3>
                                        <Wrench size={15} />
                                        <span>
                                            {t('samples.sectionRca', {
                                                defaultValue: 'Nguyên nhân & Biện pháp khắc phục',
                                            })}
                                        </span>
                                    </h3>
                                </div>
                                <div className="op-rca-stack">
                                    <div className="op-rca-box">
                                        <span className="op-rca-label">
                                            {t('samples.rootCauseLabel', {
                                                defaultValue: 'Nguyên nhân gốc rễ',
                                            })}
                                        </span>
                                        <p className="op-rca-text">
                                            {activeRecord.root_cause ||
                                                t('samples.notUpdated', {
                                                    defaultValue: 'Chưa cập nhật thông tin.',
                                                })}
                                        </p>
                                    </div>
                                    <div className="op-rca-box">
                                        <span className="op-rca-label">
                                            {t('samples.solutionLabel', {
                                                defaultValue: 'Biện pháp xử lý',
                                            })}
                                        </span>
                                        <p className="op-rca-text">
                                            {activeRecord.solution ||
                                                t('samples.notUpdated', {
                                                    defaultValue: 'Chưa cập nhật thông tin.',
                                                })}
                                        </p>
                                    </div>
                                </div>
                            </article>

                            {/* Handover Timeline Card */}
                            <article className="ops-panel op-section-card">
                                <div className="op-section-head">
                                    <h3>
                                        <Clock size={15} />
                                        <span>
                                            {t('samples.sectionTimeline', {
                                                defaultValue: 'Các mốc bàn giao',
                                            })}
                                        </span>
                                    </h3>
                                </div>
                                {milestones.length > 0 ? (
                                    <ol className="op-vtimeline">
                                        {milestones.map((step, idx) => (
                                            <li
                                                key={step.key}
                                                className={`op-vtimeline-item ${idx === milestones.length - 1 ? 'is-latest' : ''}`}
                                            >
                                                <span className="op-vtimeline-dot" aria-hidden="true" />
                                                <div className="op-vtimeline-body">
                                                    <div className="op-vtimeline-top">
                                                        <strong>{step.label}</strong>
                                                        <span className="op-vtimeline-date ops-tabular">
                                                            <Calendar size={12} />
                                                            {formatDate(step.date)}
                                                        </span>
                                                    </div>
                                                    {step.actor && (
                                                        <span className="op-vtimeline-actor">
                                                            <User size={12} />
                                                            {step.actor}
                                                        </span>
                                                    )}
                                                </div>
                                            </li>
                                        ))}
                                    </ol>
                                ) : (
                                    <p className="op-muted-empty">
                                        {t('samples.noMilestones', {
                                            defaultValue: 'Chưa ghi nhận mốc bàn giao cho mẫu này.',
                                        })}
                                    </p>
                                )}
                            </article>
                        </>
                    )}
                </div>

                {/* RIGHT COLUMN: Related Picking Requests & Matching Inventory Transactions */}
                <div className="op-sample-col">
                    {/* Related Picking Requests */}
                    <article className="ops-panel op-section-card">
                        <div className="op-section-head">
                            <h3>
                                <ClipboardList size={15} />
                                <span>
                                    {t('samples.sectionPicking', {
                                        defaultValue: 'Phiếu nhặt mẫu liên quan',
                                    })}
                                </span>
                            </h3>
                            <span className="op-section-count ops-tabular">{requests.length}</span>
                        </div>

                        {samples.isLoading ? (
                            <div className="op-center-box">
                                <Spin size="small" />
                            </div>
                        ) : requests.length > 0 ? (
                            <div className="op-trace-list">
                                {requests.map((req) => {
                                    const st = getOperationsStatusMeta(req.Status, t);
                                    const reqSteps = Object.entries({
                                        CreatedAt: t('samples.reqCreated', { defaultValue: 'Tạo phiếu' }),
                                        ConfirmedAt: t('samples.reqConfirmed', { defaultValue: 'Xác nhận' }),
                                        DeliveredAt: t('samples.reqDelivered', { defaultValue: 'Bàn giao' }),
                                        ReceivedAt: t('samples.reqReceived', { defaultValue: 'Nhận mẫu' }),
                                    }).filter(([k]) => req[k]);

                                    return (
                                        <div key={req.id} className="op-trace-card">
                                            <div className="op-trace-top">
                                                <strong className="op-trace-code ops-tabular">
                                                    {req.RefNo}
                                                </strong>
                                                <span className={`ops-status-pill ops-status-pill--${st.tone}`}>
                                                    <span className="ops-status-dot" aria-hidden="true" />
                                                    <span>{st.label}</span>
                                                </span>
                                            </div>
                                            {req.RequesterName && (
                                                <div className="op-trace-sub">
                                                    <User size={12} />
                                                    <span>{req.RequesterName}</span>
                                                </div>
                                            )}
                                            {reqSteps.length > 0 && (
                                                <ul className="op-mini-steps">
                                                    {reqSteps.map(([k, label]) => (
                                                        <li key={k}>
                                                            <span>{label}</span>
                                                            <span className="ops-tabular">
                                                                {formatDateTime(req[k])}
                                                            </span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="op-muted-empty">
                                {t('samples.emptyPicking', {
                                    defaultValue: 'Không có phiếu nhặt mẫu liên quan.',
                                })}
                            </p>
                        )}
                    </article>

                    {/* Matching Inventory Transactions */}
                    <article className="ops-panel op-section-card">
                        <div className="op-section-head">
                            <div className="op-section-head-copy">
                                <h3>
                                    <Package size={15} />
                                    <span>
                                        {t('samples.sectionTransactions', {
                                            defaultValue: 'Giao dịch kho khớp mã',
                                        })}
                                    </span>
                                </h3>
                                <p className="op-section-subtitle">
                                    {t('samples.txSubtitle', {
                                        defaultValue: 'Gần nhất trước · Chỉ hiển thị giao dịch bạn được xem.',
                                    })}
                                </p>
                            </div>
                            {history.data?.pagination?.totalItems != null && (
                                <span className="op-section-count ops-tabular">
                                    {history.data.pagination.totalItems}
                                </span>
                            )}
                        </div>

                        {history.isLoading ? (
                            <div className="op-center-box">
                                <Spin size="small" />
                            </div>
                        ) : history.isError ? (
                            <div className="op-center-box">
                                <button
                                    type="button"
                                    className="ops-button"
                                    onClick={() => history.refetch()}
                                >
                                    {t('samples.retryHistory', { defaultValue: 'Tải lại lịch sử' })}
                                </button>
                            </div>
                        ) : txRows.length > 0 ? (
                            <>
                                <div className="op-trace-list">
                                    {txRows.map((row) => {
                                        const txMeta = getOperationsStatusMeta(row.transactionType, t);
                                        const qty = row.quantity ?? row.Quantity ?? row.qty;
                                        const codeTitle = row.refNo || row.LotId || `#${row.id}`;
                                        const extraMeta = [row.LotId, row.modelName, row.config]
                                            .filter((v) => v && v !== codeTitle)
                                            .join(' · ');

                                        return (
                                            <div key={row.id} className="op-trace-card">
                                                <div className="op-trace-top">
                                                    <strong className="op-trace-code ops-tabular">
                                                        {codeTitle}
                                                    </strong>
                                                    <span
                                                        className={`ops-status-pill ops-status-pill--${txMeta.tone}`}
                                                    >
                                                        <span className="ops-status-dot" aria-hidden="true" />
                                                        <span>{txMeta.label}</span>
                                                    </span>
                                                </div>

                                                {extraMeta && (
                                                    <div className="op-trace-meta">{extraMeta}</div>
                                                )}

                                                <div className="op-trace-row">
                                                    <span className="op-trace-sub ops-tabular">
                                                        <Calendar size={12} />
                                                        {formatDate(row.transactionDate)}
                                                    </span>
                                                    {qty != null && (
                                                        <span className="op-trace-qty ops-tabular">
                                                            {t('samples.qtyLabel', { defaultValue: 'SL:' })}{' '}
                                                            <strong>{Number(qty).toLocaleString('vi-VN')}</strong>
                                                        </span>
                                                    )}
                                                </div>

                                                {(row.requesterName || row.CreatedByName || row.receiverName) && (
                                                    <div className="op-trace-sub">
                                                        <User size={12} />
                                                        <span>
                                                            {row.requesterName || row.CreatedByName}
                                                            {row.receiverName ? ` → ${row.receiverName}` : ''}
                                                        </span>
                                                    </div>
                                                )}

                                                {row.NpiRequestID && (
                                                    <div className="op-trace-link">
                                                        <Link to={'/warehouse/stocktake?id=' + row.NpiRequestID}>
                                                            <span>
                                                                {t('samples.viewApprovalHistory', {
                                                                    defaultValue: 'Lịch sử duyệt phiếu',
                                                                })}
                                                            </span>
                                                            <ArrowRight size={12} />
                                                        </Link>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="op-trace-pagination">
                                    <Pagination
                                        size="small"
                                        current={page}
                                        pageSize={15}
                                        total={history.data.pagination.totalItems}
                                        onChange={setPage}
                                        hideOnSinglePage
                                        showSizeChanger={false}
                                    />
                                </div>
                            </>
                        ) : (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={t('samples.emptyTransactions', {
                                    defaultValue: 'Chưa có giao dịch phù hợp',
                                })}
                            />
                        )}
                    </article>
                </div>
            </div>
        </div>
    );
}

export default function SampleProfile() {
    const { t } = useTranslation();
    const [params, setParams] = useSearchParams();
    const code = params.get('code')?.trim() || '';
    const [inputValue, setInputValue] = useState(code);
    const [prevCode, setPrevCode] = useState(code);
    const [mode, setMode] = useState('barcode');

    if (code !== prevCode) {
        setPrevCode(code);
        setInputValue(code);
    }

    function runSearch(rawValue) {
        const cleaned = String(rawValue || '').trim();
        if (cleaned) {
            setParams({ code: cleaned });
        } else {
            setParams({});
        }
    }

    function handleSubmit(e) {
        e.preventDefault();
        runSearch(inputValue);
    }

    const searchPlaceholder =
        mode === 'lot'
            ? t('samples.placeholderLot', {
                  defaultValue: 'Nhập mã lô (Lot ID) hoặc số phiếu (NPI-ISS-..., XLS-...)...',
              })
            : t('samples.placeholderBarcode', {
                  defaultValue: 'Quét hoặc nhập chính xác mã Barcode / VCM ID...',
              });

    return (
        <OperationsPage
            title={t('samples.title', { defaultValue: 'Hồ sơ mẫu FA' })}
            description={t('samples.description', {
                defaultValue:
                    'Tra cứu hồ sơ phân tích lỗi, tiến trình bàn giao và giao dịch kho theo mã định danh.',
            })}
        >
            {/* Central Search Header Card */}
            <section className="ops-panel op-sample-search-card">
                <div className="op-mode-pills" role="tablist">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'barcode'}
                        className={`op-mode-pill ${mode === 'barcode' ? 'is-active' : ''}`}
                        onClick={() => setMode('barcode')}
                    >
                        <Barcode size={15} />
                        <span className="op-mode-label">
                            <strong>{t('samples.modeBarcodeTitle', { defaultValue: 'Barcode / VCM ID' })}</strong>
                            <em>
                                {t('samples.modeBarcodeDesc', {
                                    defaultValue: 'Xem hồ sơ FA & lịch sử nhặt mẫu',
                                })}
                            </em>
                        </span>
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'lot'}
                        className={`op-mode-pill ${mode === 'lot' ? 'is-active' : ''}`}
                        onClick={() => setMode('lot')}
                    >
                        <Package size={15} />
                        <span className="op-mode-label">
                            <strong>{t('samples.modeLotTitle', { defaultValue: 'Mã lô / Số phiếu' })}</strong>
                            <em>
                                {t('samples.modeLotDesc', {
                                    defaultValue: 'Tra cứu giao dịch kho',
                                })}
                            </em>
                        </span>
                    </button>
                </div>

                <form className="op-sample-form" onSubmit={handleSubmit}>
                    <div className="op-sample-input-wrap">
                        <Search size={17} className="op-sample-input-icon" />
                        <input
                            type="text"
                            maxLength={160}
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            placeholder={searchPlaceholder}
                            aria-label={t('samples.inputAria', { defaultValue: 'Mã mẫu hoặc số phiếu' })}
                        />
                        {inputValue && (
                            <button
                                type="button"
                                className="ops-search-clear"
                                aria-label={t('workspace.clearSearch', { defaultValue: 'Xóa tìm kiếm' })}
                                onClick={() => {
                                    setInputValue('');
                                    if (code) setParams({});
                                }}
                            >
                                <X size={13} />
                            </button>
                        )}
                    </div>
                    <button type="submit" className="ops-button ops-button--primary op-sample-submit">
                        <ScanLine size={16} />
                        <span>{t('samples.searchBtn', { defaultValue: 'Tra cứu' })}</span>
                    </button>
                </form>

                <CodeCamera onCode={runSearch} />
            </section>

            {code.length > 160 ? (
                <Alert
                    showIcon
                    type="warning"
                    title={t('samples.codeTooLong', { defaultValue: 'Mã tra cứu vượt quá 160 ký tự.' })}
                />
            ) : code ? (
                <SampleDetailContent key={code} code={code} t={t} />
            ) : (
                <article className="ops-panel op-sample-guide">
                    <div className="op-guide-icon">
                        <ScanLine size={28} strokeWidth={1.8} />
                    </div>
                    <h2>
                        {t('samples.guideTitle', {
                            defaultValue: 'Nhập hoặc quét mã để bắt đầu truy vết',
                        })}
                    </h2>
                    <p>
                        {t('samples.guideSubtitle', {
                            defaultValue:
                                'Hệ thống tự động tổng hợp hồ sơ phân tích FA, các mốc bàn giao, phiếu nhặt mẫu và lịch sử giao dịch kho liên quan.',
                        })}
                    </p>
                    <div className="op-guide-chips">
                        <div className="op-guide-chip">
                            <strong>Barcode / VCM ID</strong>
                            <span>
                                {t('samples.guideChipBarcode', {
                                    defaultValue: 'Hồ sơ FA, nguyên nhân, biện pháp & mốc bàn giao',
                                })}
                            </span>
                        </div>
                        <div className="op-guide-chip">
                            <strong>{t('samples.guideChipLotTitle', { defaultValue: 'Mã lô (Lot ID)' })}</strong>
                            <span>
                                {t('samples.guideChipLotDesc', {
                                    defaultValue: 'Lịch sử nhập/xuất tồn kho theo từng lô vật tư',
                                })}
                            </span>
                        </div>
                        <div className="op-guide-chip">
                            <strong>{t('samples.guideChipRefTitle', { defaultValue: 'Số phiếu (NPI / XLS)' })}</strong>
                            <span>
                                {t('samples.guideChipRefDesc', {
                                    defaultValue: 'Truy vết giao dịch cấp liệu hoặc lô nhập Excel',
                                })}
                            </span>
                        </div>
                    </div>
                </article>
            )}
        </OperationsPage>
    );
}

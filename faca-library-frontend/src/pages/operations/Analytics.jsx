import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, Table } from 'antd';
import { useTranslation } from 'react-i18next';
import {
    CheckCircle2,
    Clock,
    Download,
    ExternalLink,
    FileSearch,
    Inbox,
    MousePointerClick,
    TrendingUp,
    X,
} from 'lucide-react';
import { useOperations } from '../../hooks/useOperations';
import OperationsPage from '../../components/layout/OperationsPage';
import { useToast } from '../../hooks/useToast';
import { exportToExcel } from '../../utils/exportToExcel';

const format = (n) => Number(n || 0).toLocaleString('vi-VN');

function DrilldownPanel({ point, filters, onClear, dimensionTitle, t }) {
    const [page, setPage] = useState(1);
    const query = useOperations('analytics', {
        ...filters,
        page,
        dimension: point.dimension,
        label: point.label,
    });

    const columns = [
        {
            title: t('analytics.colSample', { defaultValue: 'Mã mẫu' }),
            key: 'code',
            width: 190,
            render: (_, r) => {
                const code = r.Barcode || r.VCM_ID;
                return code ? (
                    <Link
                        to={'/samples?code=' + encodeURIComponent(code)}
                        className="ops-tabular font-semibold"
                    >
                        {code}
                    </Link>
                ) : (
                    <span className="ops-tabular text-slate-500">#{r.issue_id}</span>
                );
            },
        },
        {
            title: t('analytics.colModel', { defaultValue: 'Model' }),
            dataIndex: 'modelName',
            width: 150,
            render: (v) => v || '—',
        },
        {
            title: t('analytics.colDefect', { defaultValue: 'Nhóm lỗi' }),
            dataIndex: 'defect',
            width: 220,
            render: (v) => v || '—',
        },
        {
            title: t('analytics.colOwner', { defaultValue: 'DRI' }),
            dataIndex: 'ownerName',
            width: 150,
            render: (v) => v || '—',
        },
        {
            title: t('analytics.colStatus', { defaultValue: 'Trạng thái' }),
            dataIndex: 'done',
            width: 130,
            render: (done) => (
                <span className={`ops-status-pill ${done ? 'ops-status-pill--success' : 'ops-status-pill--info'}`}>
                    <span className="ops-status-dot" aria-hidden="true" />
                    <span>
                        {done
                            ? t('workspace.stageCompleted', { defaultValue: 'Hoàn tất' })
                            : t('workspace.stageOpen', { defaultValue: 'Đang mở' })}
                    </span>
                </span>
            ),
        },
        {
            title: t('analytics.colAction', { defaultValue: 'Liên kết' }),
            key: 'links',
            width: 150,
            render: (_, r) => {
                const code = r.Barcode || r.VCM_ID;
                if (!code) return '—';
                return (
                    <div className="op-inline-links">
                        <Link to={'/samples?code=' + encodeURIComponent(code)}>
                            <span>{t('analytics.openProfile', { defaultValue: 'Hồ sơ' })}</span>
                            <ExternalLink size={12} />
                        </Link>
                        <Link to={'/search?q=' + encodeURIComponent(code)}>
                            <span>FACA</span>
                            <FileSearch size={12} />
                        </Link>
                    </div>
                );
            },
        },
    ];

    return (
        <section className="ops-panel op-drilldown-card">
            <div className="op-drilldown-header">
                <div className="op-drilldown-meta">
                    <span className="op-filter-badge">
                        <span>{t('analytics.filteringBy', { defaultValue: 'Đang lọc theo:' })}</span>
                        <strong>
                            {dimensionTitle} · {point.label}
                        </strong>
                        <span className="op-filter-badge-count ops-tabular">
                            {format(point.amount)}
                        </span>
                    </span>
                </div>
                <button type="button" className="ops-reset-link" onClick={onClear}>
                    <X size={13} />
                    <span>{t('analytics.clearFilter', { defaultValue: 'Bỏ lọc' })}</span>
                </button>
            </div>

            {query.isError ? (
                <div className="op-drilldown-error">
                    <button
                        type="button"
                        className="ops-button"
                        onClick={() => query.refetch()}
                    >
                        {t('analytics.reloadList', { defaultValue: 'Tải lại danh sách' })}
                    </button>
                </div>
            ) : (
                <div className="op-table-wrap">
                    <Table
                        rowKey="issue_id"
                        loading={query.isLoading}
                        dataSource={query.data || []}
                        size="small"
                        scroll={{ x: 960 }}
                        pagination={{
                            current: page,
                            pageSize: 20,
                            total: point.amount,
                            onChange: setPage,
                            showSizeChanger: false,
                        }}
                        columns={columns}
                    />
                </div>
            )}
        </section>
    );
}

export default function Analytics() {
    const { t } = useTranslation();
    const [days, setDays] = useState(30);
    const [group, setGroup] = useState('all');
    const [point, setPoint] = useState(null);
    const [busy, setBusy] = useState(false);
    const drilldownRef = useRef(null);
    const toast = useToast();

    const query = useOperations('analytics', { days, group });
    const data = query.data;

    const titles = {
        trend: t('analytics.chartTrend', { defaultValue: 'Mẫu nhận theo ngày' }),
        defects: t('analytics.chartDefects', { defaultValue: 'Nhóm lỗi' }),
        models: t('analytics.chartModels', { defaultValue: 'Model' }),
        owners: t('analytics.chartOwners', { defaultValue: 'Người phụ trách' }),
    };

    const sourceOptions = [
        { key: 'all', label: t('analytics.sourceAll', { defaultValue: 'Tất cả' }) },
        { key: 'lab', label: 'Lab' },
        { key: 'leftover', label: 'LeftOver' },
    ];

    const dayOptions = [7, 30, 90, 365];

    const scopeLabel =
        group === 'lab'
            ? 'Lab'
            : group === 'leftover'
              ? 'LeftOver'
              : t('analytics.sourceLabAndLeftover', { defaultValue: 'Lab & LeftOver' });

    const selectPoint = (nextPoint) => {
        setPoint(nextPoint);
        window.requestAnimationFrame(() => {
            drilldownRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
    };

    async function download() {
        if (!data) return;
        setBusy(true);
        try {
            await exportToExcel({
                filenamePrefix: 'FA_' + group + '_' + days,
                sheetName: 'FA',
                columns: [
                    { key: 'category', label: t('analytics.exportMetric', { defaultValue: 'Chỉ tiêu' }) },
                    { key: 'label', label: t('analytics.exportGroup', { defaultValue: 'Nhóm' }) },
                    { key: 'amount', label: t('analytics.exportCount', { defaultValue: 'Số mẫu' }) },
                    { key: 'completed', label: t('analytics.exportCompleted', { defaultValue: 'Hoàn tất' }) },
                ],
                rows: Object.entries(titles).flatMap(([k, v]) =>
                    (data[k] || []).map((row) => ({ ...row, category: v }))
                ),
            });
        } catch {
            toast.error(t('analytics.exportError', { defaultValue: 'Không xuất được báo cáo.' }));
        } finally {
            setBusy(false);
        }
    }

    const completionRate =
        data?.total > 0 ? Math.round((1000 * data.completed) / data.total) / 10 + '%' : '0%';

    const kpis = data
        ? [
              {
                  key: 'total',
                  label: t('analytics.kpiReceived', { defaultValue: 'Mẫu đã nhận' }),
                  value: format(data.total),
                  icon: Inbox,
              },
              {
                  key: 'completed',
                  label: t('analytics.kpiCompleted', { defaultValue: 'Đã hoàn tất' }),
                  value: format(data.completed),
                  icon: CheckCircle2,
              },
              {
                  key: 'rate',
                  label: t('analytics.kpiRate', { defaultValue: 'Tỷ lệ hoàn tất' }),
                  value: completionRate,
                  icon: TrendingUp,
              },
              {
                  key: 'avgDays',
                  label: t('analytics.kpiAvgDays', { defaultValue: 'Thời gian đến khi trả' }),
                  value:
                      data.avgDays == null
                          ? '—'
                          : t('analytics.daysAvgValue', {
                                count: data.avgDays.toFixed(1),
                                defaultValue: '{{count}} ngày',
                            }),
                  icon: Clock,
              },
          ]
        : [];

    const maxTrendAmount =
        data?.trend?.length > 0 ? Math.max(...data.trend.map((row) => row.amount), 1) : 1;

    return (
        <OperationsPage
            title={t('analytics.title', { defaultValue: 'Phân tích FA' })}
            description={t('analytics.description', {
                scope: scopeLabel,
                days,
                defaultValue: 'Phạm vi: {{scope}} · {{days}} ngày qua (tính theo ngày nhận mẫu).',
            })}
            query={query}
            toolbar={
                <div className="op-analytics-toolbar">
                    <div
                        className="ops-segmented op-seg-compact"
                        role="tablist"
                        aria-label={t('analytics.sourceAria', { defaultValue: 'Nguồn dữ liệu' })}
                    >
                        {sourceOptions.map((opt) => (
                            <button
                                key={opt.key}
                                type="button"
                                role="tab"
                                aria-selected={group === opt.key}
                                className={`ops-seg-pill op-seg-pill--sm ${group === opt.key ? 'is-active' : ''}`}
                                onClick={() => {
                                    setGroup(opt.key);
                                    setPoint(null);
                                }}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    <div
                        className="ops-segmented op-seg-compact"
                        role="tablist"
                        aria-label={t('analytics.rangeAria', { defaultValue: 'Khoảng thời gian' })}
                    >
                        {dayOptions.map((n) => (
                            <button
                                key={n}
                                type="button"
                                role="tab"
                                aria-selected={days === n}
                                className={`ops-seg-pill op-seg-pill--sm ${days === n ? 'is-active' : ''}`}
                                onClick={() => {
                                    setDays(n);
                                    setPoint(null);
                                }}
                            >
                                {t('analytics.daysShort', { count: n, defaultValue: '{{count}} ngày' })}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        className="ops-button ops-button--brand-soft op-btn-36"
                        disabled={!data?.total || busy}
                        onClick={download}
                    >
                        <Download size={15} />
                        <span>{t('analytics.exportBtn', { defaultValue: 'Xuất Excel' })}</span>
                    </button>
                </div>
            }
        >
            {data &&
                (data.total ? (
                    <>
                        {/* 4-Column KPI Row */}
                        <div className="op-kpi-grid">
                            {kpis.map((kpi) => {
                                const Icon = kpi.icon;
                                return (
                                    <article className="ops-panel op-kpi-card" key={kpi.key}>
                                        <div className="op-kpi-icon">
                                            <Icon size={20} strokeWidth={1.9} />
                                        </div>
                                        <div className="op-kpi-copy">
                                            <span className="op-kpi-label">{kpi.label}</span>
                                            <strong className="op-kpi-value ops-tabular">
                                                {kpi.value}
                                            </strong>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>

                        {/* Daily Trend Bar Chart */}
                        <section className="ops-panel op-chart-panel">
                            <div className="op-chart-head">
                                <div>
                                    <h2>{titles.trend}</h2>
                                    <p>
                                        {t('analytics.trendSubtitle', {
                                            defaultValue:
                                                'Chỉ hiển thị ngày có mẫu. Phần đỏ đậm là số mẫu đã hoàn tất trong nhóm.',
                                        })}
                                    </p>
                                </div>
                                <span className="op-chart-hint">
                                    <MousePointerClick size={13} />
                                    <span>
                                        {t('analytics.clickHint', {
                                            defaultValue:
                                                'Nhấn vào cột để lọc danh sách chi tiết bên dưới',
                                        })}
                                    </span>
                                </span>
                            </div>
                            <div className="ops-hscroll">
                                <div
                                    className="ops-trend"
                                    style={{ minWidth: Math.max(data.trend.length * 52, 320) }}
                                >
                                    {data.trend.map((row) => {
                                        const isSelected =
                                            point?.dimension === 'trend' &&
                                            point?.label === row.label;
                                        return (
                                            <button
                                                key={row.label}
                                                type="button"
                                                className={isSelected ? 'is-selected' : ''}
                                                onClick={() =>
                                                    selectPoint({ ...row, dimension: 'trend' })
                                                }
                                                title={`${row.label} · ${t('analytics.completedOf', {
                                                    done: row.completed,
                                                    total: row.amount,
                                                    defaultValue: 'Hoàn tất {{done}}/{{total}}',
                                                })}`}
                                            >
                                                <span className="ops-trend-val ops-tabular">
                                                    {row.amount}
                                                </span>
                                                <i
                                                    style={{
                                                        height: Math.max(
                                                            4,
                                                            (132 * row.amount) / maxTrendAmount
                                                        ),
                                                    }}
                                                >
                                                    <b
                                                        style={{
                                                            height:
                                                                (100 * row.completed) /
                                                                    row.amount +
                                                                '%',
                                                        }}
                                                    />
                                                </i>
                                                <small className="ops-tabular">
                                                    {row.label.slice(5).split('-').reverse().join('/')}
                                                </small>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </section>

                        {/* 3 Ranking Charts */}
                        <div className="ops-charts">
                            {['defects', 'models', 'owners'].map((key) => {
                                const list = data[key] || [];
                                const maxVal = list[0]?.amount || 1;
                                return (
                                    <section className={`ops-panel op-rank-card op-rank-${key}`} key={key}>
                                        <div className="op-rank-head">
                                            <h2>{titles[key]}</h2>
                                            <small>
                                                {t('analytics.top10', {
                                                    defaultValue: '10 nhóm nhiều mẫu nhất',
                                                })}
                                            </small>
                                        </div>
                                        <div className="op-rank-list">
                                            {list.map((row) => {
                                                const isSelected =
                                                    point?.dimension === key &&
                                                    point?.label === row.label;
                                                return (
                                                    <button
                                                        key={row.label}
                                                        type="button"
                                                        className={`ops-bar ${isSelected ? 'is-selected' : ''}`}
                                                        onClick={() =>
                                                            selectPoint({ ...row, dimension: key })
                                                        }
                                                    >
                                                        <span title={row.label}>{row.label}</span>
                                                        <strong className="ops-tabular">
                                                            {format(row.amount)}
                                                        </strong>
                                                        <i>
                                                            <b
                                                                style={{
                                                                    width:
                                                                        (100 * row.amount) / maxVal +
                                                                        '%',
                                                                }}
                                                            />
                                                        </i>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </section>
                                );
                            })}
                        </div>

                        {/* Inline Drill-down Detail List */}
                        <div ref={drilldownRef}>
                            {point && (
                                <DrilldownPanel
                                    key={`${point.dimension}-${point.label}-${group}-${days}`}
                                    point={point}
                                    filters={{ days, group }}
                                    dimensionTitle={titles[point.dimension] || point.dimension}
                                    onClear={() => setPoint(null)}
                                    t={t}
                                />
                            )}
                        </div>

                        <p className="op-footnote">
                            {t('analytics.footnote', {
                                defaultValue:
                                    'Mẫu hoàn tất khi đã trả hoặc có trạng thái kết thúc. Thời gian trung bình chỉ tính mẫu có ngày trả hợp lệ.',
                            })}
                        </p>
                    </>
                ) : (
                    <div className="ops-panel op-empty-card">
                        <Empty
                            description={t('analytics.emptyRange', {
                                defaultValue: 'Không có mẫu trong khoảng thời gian này',
                            })}
                        />
                    </div>
                ))}
        </OperationsPage>
    );
}

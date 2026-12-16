import { RefreshCw } from 'lucide-react';
import { Alert, Skeleton } from 'antd';
import { useTranslation } from 'react-i18next';
import '../../styles/Operations.css';

export default function OperationsPage({
    title,
    description,
    headerExtra,
    subbar,
    children,
    toolbar,
    query,
}) {
    const { t } = useTranslation();

    return (
        <section className="ops-page">
            <header className="ops-heading">
                <div className="ops-heading-main">
                    <h1>{title}</h1>
                    {description && <p>{description}</p>}
                    {headerExtra}
                </div>
                <div className="ops-actions">
                    {toolbar}
                    {query && (
                        <button
                            className="ops-button ops-refresh-btn"
                            type="button"
                            disabled={query.isFetching}
                            onClick={() => query.refetch()}
                        >
                            <RefreshCw
                                size={15}
                                className={query.isFetching ? 'ops-spin' : ''}
                            />
                            <span>{t('workspace.refresh', { defaultValue: 'Làm mới' })}</span>
                        </button>
                    )}
                </div>
            </header>
            {subbar}
            {query?.isError ? (
                <Alert
                    showIcon
                    type="error"
                    title={
                        query.error.response?.data?.message ||
                        t('workspace.loadError', {
                            defaultValue: 'Chưa tải được dữ liệu. Vui lòng thử lại.',
                        })
                    }
                />
            ) : query?.isLoading ? (
                <div className="ops-panel">
                    <Skeleton active paragraph={{ rows: 8 }} />
                </div>
            ) : (
                children
            )}
        </section>
    );
}

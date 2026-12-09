/**
 * PageContainer, PageHeaderCard, PageContentCard — bộ layout dùng chung
 * đồng bộ theo chuẩn trang Kho Dữ Liệu (max-w-7xl căn giữa, thẳng hàng Navbar,
 * thẻ trắng bo góc rounded-2xl, viền mảnh, đổ bóng nhẹ).
 */

const ACCENT_STYLES = {
    emerald: {
        border: 'border-emerald-200',
        badge: 'bg-emerald-100 text-emerald-600',
    },
    blue: {
        border: 'border-blue-200',
        badge: 'bg-blue-100 text-blue-600',
    },
    rose: {
        border: 'border-rose-200',
        badge: 'bg-rose-100 text-rose-600',
    },
    amber: {
        border: 'border-amber-200',
        badge: 'bg-amber-100 text-amber-600',
    },
    indigo: {
        border: 'border-indigo-200',
        badge: 'bg-indigo-100 text-indigo-600',
    },
    slate: {
        border: 'border-slate-200',
        badge: 'bg-slate-100 text-slate-600',
    },
};

export function PageContainer({ children, className = '' }) {
    return (
        <div className={`mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 space-y-5 ${className}`.trim()}>
            {children}
        </div>
    );
}

export function PageHeaderCard({
    icon,
    title,
    subtitle,
    actions,
    filters,
    accent = 'emerald',
    className = '',
}) {
    const theme = ACCENT_STYLES[accent] || ACCENT_STYLES.emerald;

    return (
        <div className={`rounded-2xl border ${theme.border} bg-white p-5 sm:p-6 shadow-sm ${className}`.trim()}>
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                    {icon && (
                        <span
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl ${theme.badge}`}
                        >
                            {icon}
                        </span>
                    )}
                    <div className="min-w-0">
                        <h2 className="m-0 text-xl font-bold leading-tight text-slate-800">
                            {title}
                        </h2>
                        {subtitle && (
                            <p className="mt-1 mb-0 text-sm text-slate-500">
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                {actions && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {actions}
                    </div>
                )}
            </div>

            {filters && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    {filters}
                </div>
            )}
        </div>
    );
}

export function PageContentCard({ children, padded = false, className = '' }) {
    return (
        <div
            className={`rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden ${padded ? 'p-4 sm:p-5' : ''} ${className}`.trim()}
        >
            {children}
        </div>
    );
}

export default PageContainer;

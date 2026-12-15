import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Tạo mảng số trang gọn có dấu '...' khi tổng số trang lớn (> 7).
 */
function buildPageNumbers(current, total) {
    if (total <= 7) {
        return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);

    if (start > 2) pages.push('ellipsis-start');
    for (let p = start; p <= end; p += 1) pages.push(p);
    if (end < total - 1) pages.push('ellipsis-end');
    pages.push(total);
    return pages;
}

/**
 * HomeCompactPagination — Thanh phân trang gọn chuẩn Enterprise cho các card trên Trang chủ.
 */
export default function HomeCompactPagination({
    page,
    pageSize,
    total,
    onPageChange,
    summaryLabel,
}) {
    if (!total || total <= 0) return null;

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize + 1;
    const end = Math.min(safePage * pageSize, total);
    const pageList = buildPageNumbers(safePage, totalPages);

    return (
        <div className="home-pagination-bar">
            <span className="home-pagination-summary home-ops-tabular">
                {summaryLabel ? summaryLabel({ start, end, total }) : `${start}–${end} / ${total}`}
            </span>

            {totalPages > 1 && (
                <nav className="home-pagination-controls" aria-label="Pagination">
                    <button
                        type="button"
                        onClick={() => onPageChange(safePage - 1)}
                        disabled={safePage <= 1}
                        className="home-pagination-btn caret-transparent select-none cursor-pointer"
                        aria-label="Previous page"
                    >
                        <ChevronLeft size={14} />
                    </button>

                    {pageList.map((entry) =>
                        typeof entry === 'string' ? (
                            <span key={entry} className="home-pagination-ellipsis select-none">
                                …
                            </span>
                        ) : (
                            <button
                                key={entry}
                                type="button"
                                onClick={() => onPageChange(entry)}
                                aria-current={entry === safePage ? 'page' : undefined}
                                className={`home-pagination-btn home-ops-tabular caret-transparent select-none cursor-pointer ${
                                    entry === safePage ? 'is-active' : ''
                                }`}
                            >
                                {entry}
                            </button>
                        ),
                    )}

                    <button
                        type="button"
                        onClick={() => onPageChange(safePage + 1)}
                        disabled={safePage >= totalPages}
                        className="home-pagination-btn caret-transparent select-none cursor-pointer"
                        aria-label="Next page"
                    >
                        <ChevronRight size={14} />
                    </button>
                </nav>
            )}
        </div>
    );
}

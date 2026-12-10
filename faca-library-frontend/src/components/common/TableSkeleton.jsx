/**
 * TableSkeleton — Khung tải dữ liệu mượt mà dùng chung thay cho chữ "Đang tải..." thô.
 */
export default function TableSkeleton({ rows = 6, cols = 5, compact = false }) {
    const colWidths = ['w-28', 'w-44', 'w-32', 'w-24', 'w-36', 'w-20'];

    return (
        <div
            role="status"
            aria-label="Đang tải dữ liệu"
            className="w-full animate-pulse overflow-hidden rounded-xl border border-slate-200 bg-white"
        >
            {/* Header row */}
            <div className="flex items-center gap-4 border-b border-slate-200 bg-slate-50 px-4 py-3">
                {Array.from({ length: cols }).map((_, cIdx) => (
                    <div
                        key={`h-${cIdx}`}
                        className={`h-3.5 rounded bg-slate-200 ${cIdx === 1 ? 'flex-1' : colWidths[cIdx % colWidths.length]}`}
                    />
                ))}
            </div>

            {/* Data rows */}
            <div className="divide-y divide-slate-100">
                {Array.from({ length: rows }).map((_, rIdx) => (
                    <div
                        key={`r-${rIdx}`}
                        className={`flex items-center gap-4 px-4 ${compact ? 'py-2.5' : 'py-3.5'}`}
                    >
                        {Array.from({ length: cols }).map((_, cIdx) => (
                            <div
                                key={`c-${rIdx}-${cIdx}`}
                                className={`h-3 rounded bg-slate-200/80 ${
                                    cIdx === 1 ? 'flex-1' : colWidths[(cIdx + rIdx) % colWidths.length]
                                }`}
                            />
                        ))}
                    </div>
                ))}
            </div>
        </div>
    );
}

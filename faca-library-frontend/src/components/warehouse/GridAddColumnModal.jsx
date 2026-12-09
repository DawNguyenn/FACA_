import { Columns3 } from 'lucide-react';

const DATA_TYPES = [
    '',
    'NVARCHAR(50)',
    'NVARCHAR(100)',
    'NVARCHAR(255)',
    'NVARCHAR(500)',
    'NVARCHAR(1000)',
    'NVARCHAR(MAX)',
    'INT',
    'BIGINT',
    'FLOAT',
    'DECIMAL(18,2)',
    'DATE',
    'DATETIME',
    'BIT',
];

export default function GridAddColumnModal({
    open,
    sourceInfo,
    newColumn,
    onChange,
    onClose,
    onSubmit,
}) {
    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={onClose}
        >
            <div
                className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="mb-2 flex items-center gap-2">
                    <Columns3 className="h-5 w-5 text-emerald-600" />
                    <h3 className="text-base font-bold text-slate-800">Thêm cột mới</h3>
                </div>
                <p className="mb-4 text-xs text-slate-500">
                    Cột sẽ hiện ngay trên bảng nhập liệu. Khi bấm <b>Lưu dữ liệu</b>, backend tự
                    <code className="mx-1 rounded bg-slate-100 px-1">ALTER TABLE</code>
                    thêm cột vào{' '}
                    <code className="rounded bg-slate-100 px-1">
                        {sourceInfo?.table || 'bảng staging'}
                    </code>
                    .
                </p>
                <div className="space-y-3">
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Tên cột trong SQL *
                        </label>
                        <input
                            type="text"
                            value={newColumn.name}
                            onChange={(e) =>
                                onChange((c) => ({
                                    ...c,
                                    name: e.target.value.replace(/[^A-Za-z0-9_]/g, ''),
                                }))
                            }
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') onSubmit();
                            }}
                            placeholder="VD: Ghi_Chu_QC"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Tiêu đề hiển thị (tùy chọn)
                        </label>
                        <input
                            type="text"
                            value={newColumn.label}
                            onChange={(e) => onChange((c) => ({ ...c, label: e.target.value }))}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') onSubmit();
                            }}
                            placeholder="VD: Ghi chú QC"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Kiểu dữ liệu trong SQL
                        </label>
                        <select
                            value={newColumn.dataType}
                            onChange={(e) => onChange((c) => ({ ...c, dataType: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                        >
                            {DATA_TYPES.map((t) => (
                                <option key={t || 'default'} value={t}>
                                    {t || 'Mặc định (NVARCHAR(255))'}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
                <div className="mt-5 flex justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
                    >
                        Hủy
                    </button>
                    <button
                        type="button"
                        onClick={onSubmit}
                        className="rounded-lg bg-[#217346] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#1a5c38]"
                    >
                        Thêm cột
                    </button>
                </div>
            </div>
        </div>
    );
}

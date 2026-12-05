import { Loader2, Package, Plus } from 'lucide-react';
import {
    LEFTOVER_FALLBACK_TEMPLATES_MAP,
    isLeftoverSource,
    normalizeLeftoverKey,
} from './leftoverConfig';

/**
 * LeftoverNewModal — modal tạo SHEET LEFTOVER MỚI (tái sử dụng logic NewSheetModal).
 * Key luôn chuẩn hoá tiền tố "leftover_" nên bảng SQL mới sinh ra là dbo.Leftover_*,
 * khớp quy ước backend (dropdown Quản lý Leftover tự nhận diện).
 */
export default function LeftoverNewModal({
    open,
    templates = {},
    value,
    onChange,
    onClose,
    onSubmit,
    saving,
}) {
    if (!open) return null;

    // Chỉ cho clone từ template Leftover hoặc bảng trống.
    // NewSheetModal backend còn lộ template kho/lab nên Leftover lọc riêng ở đây.
    const leftoverTemplates = Object.fromEntries(
        Object.entries(templates || {}).filter(
            ([k]) => k === 'leftover' || k === 'blank' || isLeftoverSource(k),
        ),
    );
    const effectiveTemplates = Object.keys(leftoverTemplates).length
        ? leftoverTemplates
        : LEFTOVER_FALLBACK_TEMPLATES_MAP;

    const handleKeyChange = (raw) => {
        onChange((s) => ({ ...s, key: normalizeLeftoverKey(raw) }));
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={() => !saving && onClose()}
        >
            <div
                className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="mb-4 flex items-center gap-2">
                    <Plus className="h-5 w-5 text-emerald-600" />
                    <h3 className="text-base font-bold text-slate-800">Tạo sheet Leftover mới</h3>
                </div>
                <p className="mb-4 text-xs text-slate-500">
                    Tự tạo bảng <code className="rounded bg-slate-100 px-1">dbo.Leftover_*</code> + đăng ký vào danh mục.
                    Xong là nhập liệu + lưu ngay, không cần sửa code.
                </p>
                <div className="space-y-3">
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Key (tự thêm tiền tố leftover_) *
                        </label>
                        <input
                            type="text"
                            value={value.key}
                            onChange={(e) => handleKeyChange(e.target.value)}
                            placeholder="VD: leftover_crl_y27"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                        />
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                            <Package className="h-3 w-3" /> Bảng SQL sinh ra: dbo.
                            {String(value.key || 'leftover_...').toUpperCase()}
                        </p>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Tên hiển thị *
                        </label>
                        <input
                            type="text"
                            value={value.label}
                            onChange={(e) => onChange((s) => ({ ...s, label: e.target.value }))}
                            placeholder="VD: Leftover CRL Y27"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Clone cấu trúc từ
                        </label>
                        <select
                            value={value.templateKey}
                            onChange={(e) => onChange((s) => ({ ...s, templateKey: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                        >
                            {Object.entries(effectiveTemplates).map(([k, t]) => (
                                <option key={k} value={k}>
                                    {k} — {t.description} ({t.columnCount} cột)
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
                <div className="mt-5 flex justify-end gap-2">
                    <button
                        onClick={onClose}
                        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
                    >
                        Hủy
                    </button>
                    <button
                        onClick={onSubmit}
                        disabled={saving}
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                        Tạo sheet
                    </button>
                </div>
            </div>
        </div>
    );
}
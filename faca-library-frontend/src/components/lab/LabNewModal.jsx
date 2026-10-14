import { FlaskConical, Loader2, Plus } from 'lucide-react';
import { LAB_FALLBACK_TEMPLATES_MAP, isLabSource, normalizeLabKey } from './labConfig';

/**
 * LabNewModal — modal tạo SHEET LAB MỚI (tái sử dụng logic NewSheetModal của Warehouse).
 * Key luôn chuẩn hoá tiền tố "lab_" nên bảng SQL mới sinh ra là dbo.Lab_*,
 * khớp quy ước backend (de + dropdown Quản lý Lab tự nhận diện).
 */
export default function LabNewModal({ open, templates = {}, value, onChange, onClose, onSubmit, saving }) {
    if (!open) return null;

    // Chỉ cho clone từ template Lab (18 cột chuẩn) hoặc bảng trống.
    // NewSheetModal backend còn lộ template kho (npi/tray/cap...) nên Lab lọc riêng ở đây.
    const labTemplates = Object.fromEntries(
        Object.entries(templates || {}).filter(([k]) => k === 'lab' || k === 'blank' || isLabSource(k)),
    );
    const effectiveTemplates = Object.keys(labTemplates).length ? labTemplates : LAB_FALLBACK_TEMPLATES_MAP;

    const handleKeyChange = (raw) => {
        onChange((s) => ({ ...s, key: normalizeLabKey(raw) }));
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => !saving && onClose()}>
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="mb-4 flex items-center gap-2">
                    <Plus className="h-5 w-5 text-rose-600" />
                    <h3 className="text-base font-bold text-slate-800">Tạo sheet Lab mới</h3>
                </div>
                <p className="mb-4 text-xs text-slate-500">
                    Tự tạo bảng <code className="rounded bg-slate-100 px-1">dbo.Lab_*</code> + đăng ký vào danh mục.
                    Xong là nhập liệu + lưu ngay, không cần sửa code.
                </p>
                <div className="space-y-3">
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Key (tự thêm tiền tố lab_) *</label>
                        <input
                            type="text"
                            value={value.key}
                            onChange={(e) => handleKeyChange(e.target.value)}
                            placeholder="VD: lab_crl_y27"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                        />
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                            <FlaskConical className="h-3 w-3" /> Bảng SQL sinh ra: dbo.{String(value.key || 'lab_...').toUpperCase()}
                        </p>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Tên hiển thị *</label>
                        <input
                            type="text"
                            value={value.label}
                            onChange={(e) => onChange((s) => ({ ...s, label: e.target.value }))}
                            placeholder="VD: CRL Y27"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Clone cấu trúc từ</label>
                        <select
                            value={value.templateKey}
                            onChange={(e) => onChange((s) => ({ ...s, templateKey: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                        >
                            {Object.entries(effectiveTemplates).map(([k, t]) => (
                                <option key={k} value={k}>{k} — {t.description} ({t.columnCount} cột)</option>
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
                        className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                    >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                        Tạo sheet
                    </button>
                </div>
            </div>
        </div>
    );
}

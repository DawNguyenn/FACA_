import { AlertTriangle, Loader2, Save } from 'lucide-react';

export default function GridConfirmSaveModal({
    open,
    saving,
    sourceInfo,
    rowCount,
    pendingNewCols,
    onClose,
    onConfirm,
}) {
    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={() => !saving && onClose()}
        >
            <div
                className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="mb-3 flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-amber-500" />
                    <h3 className="text-base font-bold text-slate-800">
                        Ghi đè toàn bộ dữ liệu sheet?
                    </h3>
                </div>
                <p className="text-sm text-slate-600">
                    Chế độ <b>Thay thế toàn bộ</b> sẽ xoá hết dữ liệu hiện có trong{' '}
                    <code className="rounded bg-slate-100 px-1">
                        {sourceInfo?.table || 'bảng staging'}
                    </code>{' '}
                    rồi ghi lại <b>{rowCount}</b> dòng đang có trên bảng nhập liệu
                    {pendingNewCols.length > 0 ? (
                        <>
                            {' '}
                            (kèm tạo {pendingNewCols.length} cột mới trong SQL:{' '}
                            <code className="rounded bg-slate-100 px-1">
                                {pendingNewCols.join(', ')}
                            </code>
                            )
                        </>
                    ) : null}
                    .
                </p>
                <p className="mt-2 text-xs text-slate-500">
                    Muốn giữ dữ liệu cũ? Chọn “Cập nhật thay đổi” hoặc “Chỉ thêm mới” trong ô chế độ.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                        Huỷ
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={saving}
                        className="flex items-center gap-1.5 rounded-lg bg-[#217346] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#1a5c38] disabled:opacity-50"
                    >
                        {saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <Save className="h-4 w-4" />
                        )}
                        {saving ? 'Đang lưu...' : 'Đồng ý, lưu'}
                    </button>
                </div>
            </div>
        </div>
    );
}

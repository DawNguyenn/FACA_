import CodeCamera from './CodeCamera';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Alert, Button, Drawer, Empty, Input, Pagination, Spin, Timeline } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { getInventoryTransactions } from '../../services/inventoryService';
import { getCurrentUser } from '../../services/authUtils';

export default function TraceDrawer({ lot, onClose }) {
    const initial = String(lot.LotId || lot.LotCode || '');
    const [input, setInput] = useState(initial);
    const [trace, setTrace] = useState(initial);
    const [lotRecordId, setLotRecordId] = useState(lot.LotRecordId ?? lot.InventoryLotID);
    const [page, setPage] = useState(1);
    const user = getCurrentUser();
    const history = useQuery({
        queryKey: ['trace', user?.id ?? user?.user_id ?? user?.userId ?? user?.username, user?.role_id, lotRecordId, trace, page],
        queryFn: ({ signal }) => getInventoryTransactions({
            lotRecordId, trace: lotRecordId ? undefined : trace, page, limit: 15, signal,
        }),
        enabled: Boolean(lotRecordId || trace),
        gcTime: 0,
        staleTime: 0,
    });
    const rows = history.data?.data ?? [];
    const total = history.data?.pagination?.totalItems ?? 0;
    function lookup(value) {
        const code = value.trim();
        if (!code) return;
        if (!lotRecordId && trace === code && page === 1) history.refetch();
        setInput(code);
        setPage(1);
        setLotRecordId(undefined);
        setTrace(code);
    }
    return (
        <Drawer title="Truy vết vật tư" open onClose={onClose} size={520}>
            <form onSubmit={event => { event.preventDefault(); lookup(input); }} className="flex gap-2">
                <Input autoFocus allowClear maxLength={160} value={input}
                    onFocus={e => e.target.select()} onChange={e => setInput(e.target.value)}
                    aria-label="Mã truy vết" placeholder="Barcode, VCM ID, mã lô hoặc số phiếu" />
                <Button type="primary" htmlType="submit" disabled={!input.trim()}>Tra cứu</Button>
            </form>
            <CodeCamera onCode={lookup} />
            <p className="my-3 text-slate-500">Quét bằng máy đọc mã hoặc nhập mã chính xác rồi nhấn Enter.</p>
            {(trace || lotRecordId) && <h3 className="mb-5 break-all font-semibold">
                {lotRecordId ? 'Lô #' + lotRecordId + ' · ' : ''}{trace}
            </h3>}
            {history.isLoading ? <Spin /> : history.isError ?
                <Alert type="error" title="Không tải được lịch sử" action={<Button onClick={() => history.refetch()}>Thử lại</Button>} /> :
                rows.length ? <>
                    <Timeline items={rows.map(row => ({
                        key: row.id,
                        content: <div className="break-words">
                            <strong>{row.transactionType} · {row.refNo}</strong>
                            <div>{row.transactionDate && new Date(row.transactionDate).toLocaleString('vi-VN')}</div>
                            <div>{[row.LotId, row.barcode, row.vcmId, row.modelName].filter(Boolean).join(' · ')}</div>
                            <div>SL {row.transactionType?.startsWith('LAB_') ? row.confirmedQty : row.quantity} · {row.CreatedByName || row.requesterName || '—'}</div>
                            {row.analysisStatus && <div>Phân tích · {row.analysisStatus}</div>}
                            {(row.barcode || row.vcmId) && <div><Link className="text-sky-800 underline"
                                to={'/samples?code=' + encodeURIComponent(row.barcode || row.vcmId)}>Xem hồ sơ mẫu FA</Link></div>}
                            {row.NpiRequestID && <Link className="text-sky-800 underline"
                                to={'/warehouse/stocktake?id=' + row.NpiRequestID}>Lịch sử duyệt NPI</Link>}
                            {row.note && <p>{row.note}</p>}
                        </div>,
                    }))} />
                    <Pagination current={page} pageSize={15} total={total} hideOnSinglePage showSizeChanger={false} onChange={setPage} />
                </> : trace || lotRecordId ? <Empty description="Không có giao dịch phù hợp trong phạm vi được xem" /> : null}
        </Drawer>
    );
}

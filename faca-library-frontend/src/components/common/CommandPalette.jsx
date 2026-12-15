import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Boxes,
    ClipboardList,
    CornerDownLeft,
    HelpCircle,
    Loader2,
    Presentation,
    Search,
    User,
    X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import apiClient from '../../services/apiClient';
import { searchSlides } from '../../services/slideService';
import { fetchNpiRequests } from '../../services/npiRequestService';
import { fetchInventoryTransactions } from '../../services/labService';
import { getUsers } from '../../services/userService';

import { OPEN_COMMAND_PALETTE_EVENT } from '../../utils/commandPalette';

const TABS = [
    { key: 'all', label: 'Tất cả' },
    { key: 'slides', label: 'Slide / FACA' },
    { key: 'inventory', label: 'Kho linh kiện' },
    { key: 'requests', label: 'Phiếu NPI / Lab' },
    { key: 'users', label: 'Nhân sự' },
];

const QUICK_LINKS = [
    { id: 'ql-slide', group: 'slides', title: 'Tra cứu lỗi nhanh', subtitle: 'Tra cứu báo cáo FACA & bài học kinh nghiệm', to: '/search' },
    { id: 'ql-wh', group: 'inventory', title: 'Kho dữ liệu & Tồn kho linh kiện', subtitle: 'Tra cứu tồn kho, Lot ID, Part No', to: '/warehouse/inventory-lots' },
    { id: 'ql-npi', group: 'requests', title: 'Lịch sử phiếu cấp phát NPI', subtitle: 'Theo dõi trạng thái PM & Warehouse duyệt', to: '/warehouse/stocktake' },
    { id: 'ql-tx', group: 'requests', title: 'Lịch sử xuất nhập mẫu Lab', subtitle: 'Theo dõi tiến độ nhặt mẫu Lab', to: '/warehouse/transactions' },
    { id: 'ql-help', group: 'help', title: 'Mở Tài liệu hướng dẫn sử dụng (/help)', subtitle: 'Tra cứu quy trình cấp liệu NPI, nhặt mẫu Lab, Slide FACA & FAQ', to: '/help' },
];

const GROUP_META = {
    slides: { label: 'Slide / FACA', Icon: Presentation, badgeCls: 'bg-rose-50 text-[#C8102E]' },
    inventory: { label: 'Kho linh kiện', Icon: Boxes, badgeCls: 'bg-emerald-50 text-emerald-700' },
    requests: { label: 'Phiếu NPI / Lab', Icon: ClipboardList, badgeCls: 'bg-sky-50 text-sky-700' },
    users: { label: 'Nhân sự', Icon: User, badgeCls: 'bg-indigo-50 text-indigo-700' },
    help: { label: 'Trợ giúp', Icon: HelpCircle, badgeCls: 'bg-[#FDECEC] text-[#C8102E]' },
};

export default function CommandPalette() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const inputRef = useRef(null);

    const [open, setVisible] = useState(false);
    const [query, setQuery] = useState('');
    const setOpen = (value) => {
        setVisible(value);
        setActiveIdx(0);
        setQuery('');
        setActiveTab('all');
        setGroups({ slides: [], inventory: [], requests: [], users: [] });
        setLoading(false);
    };
    const [activeTab, setActiveTab] = useState('all');
    const [activeIdx, setActiveIdx] = useState(0);
    const [loading, setLoading] = useState(false);
    const [groups, setGroups] = useState({
        slides: [],
        inventory: [],
        requests: [],
        users: [],
    });

    // Mở nhanh bằng Ctrl + K / Cmd + K hoặc click badge trên Header
    useEffect(() => {
        if (!user) return undefined;
        const onKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setOpen((prev) => !prev);
            } else if (e.key === 'Escape') {
                setOpen(false);
            }
        };
        const onCustomOpen = () => setOpen(true);

        window.addEventListener('keydown', onKeyDown);
        window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
        };
    }, [user]);

    useEffect(() => {
        if (!open) return;
        const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
        return () => window.clearTimeout(timer);
    }, [open]);

    // Debounce 300ms tra cứu song song 4 nhóm (tuân thủ phân quyền & Row-Level Security từ Backend)
    useEffect(() => {
        if (!open || !user) return undefined;
        const kw = query.trim();
        if (!kw) return undefined;

        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            setLoading(true);
            try {
                const kwLower = kw.toLowerCase();
                const [slidesRes, invRes, npiRes, txRes, usersRes] = await Promise.allSettled([
                    searchSlides({ keyword: kw, page: 1, pageSize: 6 }, { signal: controller.signal }),
                    apiClient.get('/warehouse/inventory-lots', {
                        params: { keyword: kw, page: 1, pageSize: 6 },
                        signal: controller.signal,
                    }),
                    fetchNpiRequests({ keyword: kw, page: 1, pageSize: 5 }, { signal: controller.signal }),
                    fetchInventoryTransactions({ keyword: kw, page: 1, limit: 5 }, { signal: controller.signal }),
                    getUsers({ search: kw }),
                ]);

                const slides =
                    slidesRes.status === 'fulfilled'
                        ? (slidesRes.value?.data?.data || []).slice(0, 6).map((s, idx) => ({
                              id: `slide-${s.indexId || s.fileId || idx}`,
                              group: 'slides',
                              title: s.fileName || 'Báo cáo Slide',
                              subtitle: `Slide ${s.slideIndex || 1}${s.snippet ? ` · ${String(s.snippet).slice(0, 80)}` : ''}`,
                              to: `/search?q=${encodeURIComponent(kw)}`,
                          }))
                        : [];

                const invList =
                    invRes.status === 'fulfilled'
                        ? invRes.value?.data?.data || invRes.value?.data?.rows || []
                        : [];
                const inventory = invList.slice(0, 6).map((lot, idx) => ({
                    id: `inv-${lot.LotRecordId || lot.LotId || idx}`,
                    group: 'inventory',
                    title: `${lot.Material || lot.MaterialName || lot.PartNo || 'Linh kiện'}${lot.LotId || lot.Lot_ID ? ` · ${lot.LotId || lot.Lot_ID}` : ''}`,
                    subtitle: `Tồn kho: ${lot.QtyTonKho ?? lot.StockQty ?? 0}${lot.ProjectName ? ` · ${lot.ProjectName}` : ''}`,
                    to: '/warehouse/inventory-lots',
                }));

                const npiList =
                    npiRes.status === 'fulfilled' && Array.isArray(npiRes.value?.data?.data)
                        ? npiRes.value.data.data
                              .filter((r) =>
                                  [r.DocNo, r.RequesterName, r.Status, r.Remark]
                                      .some((v) => String(v || '').toLowerCase().includes(kwLower)),
                              )
                              .slice(0, 5)
                              .map((r) => ({
                                  id: `npi-${r.RequestID}`,
                                  group: 'requests',
                                  title: `Phiếu NPI ${r.DocNo}`,
                                  subtitle: `${r.RequesterName || ''} · Trạng thái: ${r.Status}`,
                                  to: `/warehouse/stocktake?id=${r.RequestID}`,
                              }))
                        : [];

                const txList =
                    txRes.status === 'fulfilled' && Array.isArray(txRes.value?.data?.data)
                        ? txRes.value.data.data.slice(0, 4).map((t, idx) => ({
                              id: `tx-${t.TransactionID || idx}`,
                              group: 'requests',
                              title: `Phiếu Lab ${t.ReferenceNo || `#${t.TransactionID}`}`,
                              subtitle: `${t.ModelName || t.Model || ''} · ${t.Barcode || t.VCM_ID || t.TransactionType || ''}`,
                              to: '/warehouse/transactions',
                          }))
                        : [];

                const users =
                    usersRes.status === 'fulfilled' && Array.isArray(usersRes.value)
                        ? usersRes.value
                              .filter((u) =>
                                  [u.full_name, u.employee_code, u.email, u.department]
                                      .some((v) => String(v || '').toLowerCase().includes(kwLower)),
                              )
                              .slice(0, 6)
                              .map((u) => ({
                                  id: `user-${u.user_id}`,
                                  group: 'users',
                                  title: u.full_name || u.email,
                                  subtitle: [u.employee_code, u.department, u.role_name].filter(Boolean).join(' · '),
                                  to: `/users/${u.user_id}`,
                              }))
                        : [];

                if (controller.signal.aborted) return;
                setGroups({
                    slides,
                    inventory,
                    requests: [...npiList, ...txList],
                    users,
                });
                setActiveIdx(0);
            } catch {
                // Bỏ qua nếu bị abort
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }, 300);

        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [open, query, user]);

    const visibleItems = useMemo(() => {
        if (!query.trim()) {
            return activeTab === 'all'
                ? QUICK_LINKS
                : QUICK_LINKS.filter((item) => item.group === activeTab);
        }
        if (activeTab === 'all') {
            return [...groups.slides, ...groups.inventory, ...groups.requests, ...groups.users];
        }
        return groups[activeTab] || [];
    }, [activeTab, groups, query]);

    const tabCounts = useMemo(
        () => ({
            all: groups.slides.length + groups.inventory.length + groups.requests.length + groups.users.length,
            slides: groups.slides.length,
            inventory: groups.inventory.length,
            requests: groups.requests.length,
            users: groups.users.length,
        }),
        [groups],
    );

    const handleSelect = useCallback(
        (item) => {
            if (!item?.to) return;
            setOpen(false);
            navigate(item.to);
        },
        [navigate],
    );

    const handleInputKeyDown = (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (visibleItems.length > 0) setActiveIdx((i) => (i + 1) % visibleItems.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (visibleItems.length > 0) setActiveIdx((i) => (i - 1 + visibleItems.length) % visibleItems.length);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const target = visibleItems[activeIdx];
            if (target) handleSelect(target);
        }
    };

    if (!user || !open) return null;

    return (
        <div
            className="fixed inset-0 z-[2000] flex items-start justify-center bg-slate-950/55 px-4 pt-[10vh] backdrop-blur-xs"
            onClick={() => setOpen(false)}
        >
            <div
                className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Ô nhập tìm kiếm toàn cục */}
                <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
                    <Search className="h-5 w-5 shrink-0 text-[#C8102E]" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setGroups({ slides: [], inventory: [], requests: [], users: [] });
                            setLoading(Boolean(e.target.value.trim()));
                        }}
                        onKeyDown={handleInputKeyDown}
                        placeholder="Tìm nhanh Slide FACA, mã linh kiện, phiếu NPI/Lab hoặc nhân sự..."
                        className="w-full flex-1 border-0 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
                    />
                    {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" />}
                    <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                        title="Đóng (Esc)"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Tabs lọc 4 nhóm */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-slate-50/80 px-4 py-2">
                    {TABS.map((t) => {
                        const isActive = activeTab === t.key;
                        const count = query.trim() ? tabCounts[t.key] : 0;
                        return (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => {
                                    setActiveTab(t.key);
                                    setActiveIdx(0);
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                                    isActive
                                        ? 'bg-[#C8102E] text-white'
                                        : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                                }`}
                            >
                                <span>{t.label}</span>
                                {query.trim() && (
                                    <span
                                        className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                                            isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                                        }`}
                                    >
                                        {count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* Danh sách kết quả */}
                <div className="max-h-[52vh] overflow-y-auto p-2">
                    {!query.trim() && (
                        <div className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                            Lối tắt nhanh
                        </div>
                    )}

                    {visibleItems.length === 0 ? (
                        <div className="py-10 text-center text-sm text-slate-400">
                            {loading ? 'Đang tìm kiếm trên toàn hệ thống...' : 'Không tìm thấy kết quả phù hợp.'}
                        </div>
                    ) : (
                        visibleItems.map((item, idx) => {
                            const meta = GROUP_META[item.group] || GROUP_META.slides;
                            const Icon = meta.Icon;
                            const selected = idx === activeIdx;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onMouseEnter={() => setActiveIdx(idx)}
                                    onClick={() => handleSelect(item)}
                                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                                        selected ? 'bg-[#FDECEC]/80' : 'hover:bg-slate-50'
                                    }`}
                                >
                                    <span
                                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${meta.badgeCls}`}
                                    >
                                        <Icon className="h-4 w-4" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-sm font-semibold text-slate-800">
                                            {item.title}
                                        </div>
                                        {item.subtitle && (
                                            <div className="truncate text-xs text-slate-500">{item.subtitle}</div>
                                        )}
                                    </div>
                                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                        {meta.label}
                                    </span>
                                    {selected && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#C8102E]" />}
                                </button>
                            );
                        })
                    )}
                </div>

                {/* Footer hướng dẫn phím tắt */}
                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-400">
                    <div className="flex items-center gap-3">
                        <span>↑↓ Di chuyển</span>
                        <span>Enter Mở mục</span>
                        <span>Esc Đóng</span>
                    </div>
                    <span className="font-medium text-slate-500">FACTS Global Search</span>
                </div>
            </div>
        </div>
    );
}

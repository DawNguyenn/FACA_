import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    AlertCircle,
    Bell,
    BookOpen,
    CheckCircle2,
    ClipboardList,
    FileSpreadsheet,
    HelpCircle,
    Info,
    Presentation,
    Printer,
    Search,
    ShieldCheck,
    UserCog,
    X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ROLE_ID } from '../services/authUtils';

const ROLE_PILLS = [
    { key: 'all', label: 'Tất cả' },
    { key: 'engineer', label: 'Engineer / User' },
    { key: 'pm', label: 'PM' },
    { key: 'warehouse', label: 'Warehouse Staff' },
    { key: 'admin', label: 'Admin', adminOnly: true },
];

function StepList({ steps }) {
    return (
        <ol className="m-0 list-none space-y-3 p-0">
            {steps.map((step, idx) => (
                <li key={idx} className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FDECEC] text-xs font-extrabold text-[#C8102E]">
                        {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1 text-sm leading-6 text-slate-700">
                        <strong className="font-semibold text-[#1A1D20]">{step.title}: </strong>
                        <span>{step.desc}</span>
                    </div>
                </li>
            ))}
        </ol>
    );
}

function Callout({ variant = 'info', title, children }) {
    const styles =
        variant === 'brand'
            ? 'border-[#C8102E]/25 bg-[#FDECEC] text-[#7F1D1D]'
            : 'border-sky-200 bg-sky-50 text-sky-900';
    const Icon = variant === 'brand' ? AlertCircle : Info;
    return (
        <div className={`mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-5 ${styles}`}>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
                {title && <div className="mb-0.5 font-bold">{title}</div>}
                <div>{children}</div>
            </div>
        </div>
    );
}

export default function HelpCenterPage() {
    const { user, isAdmin, canApproveMaterialRequest, canEditWarehouse } = useAuth();

    const defaultRoleFilter = useMemo(() => {
        const rid = Number(user?.role_id || 0);
        if (isAdmin || rid === ROLE_ID.ADMIN) return 'all';
        if (rid === ROLE_ID.PM || canApproveMaterialRequest) return 'pm';
        if (rid === ROLE_ID.WAREHOUSE || canEditWarehouse) return 'warehouse';
        return 'engineer';
    }, [user?.role_id, isAdmin, canApproveMaterialRequest, canEditWarehouse]);

    const [roleFilter, setRoleFilter] = useState(defaultRoleFilter);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeSectionId, setActiveSectionId] = useState('gioi-thieu-phan-quyen');

    const chapters = useMemo(
        () => [
            {
                id: 'gioi-thieu-phan-quyen',
                number: 1,
                title: 'Giới thiệu & Phân quyền Vai trò',
                icon: ShieldCheck,
                roles: ['all', 'engineer', 'pm', 'warehouse', 'admin'],
                keywords: 'gioi thieu phan quyen role admin pm warehouse engineer user qa bao mat',
                render: () => (
                    <div className="space-y-4">
                        <p className="text-sm leading-6 text-slate-600">
                            <strong>FACTS</strong> (FACA Library &amp; Inventory Management System) tập trung hóa
                            toàn bộ báo cáo phân tích lỗi PowerPoint (FACA), dữ liệu kho linh kiện NPI, mẫu thử Lab,
                            hàng dư Leftover và quy trình phê duyệt điện tử trong một nền tảng duy nhất.
                        </p>

                        <div className="overflow-x-auto rounded-xl border border-[#E5E7EB]">
                            <table className="w-full border-collapse text-left text-xs">
                                <thead className="bg-slate-50 text-slate-600">
                                    <tr>
                                        <th className="border-b border-[#E5E7EB] px-3.5 py-2.5 font-bold">Vai trò</th>
                                        <th className="border-b border-[#E5E7EB] px-3.5 py-2.5 font-bold">Phạm vi quyền hạn chính</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 text-slate-700">
                                    <tr>
                                        <td className="px-3.5 py-2.5 font-bold text-[#C8102E]">Admin</td>
                                        <td className="px-3.5 py-2.5">Toàn quyền quản trị người dùng, phê duyệt cấp quyền, quản lý Hero Banner, quét chỉ mục Slide, khôi phục Audit Log và xử lý mọi phân hệ.</td>
                                    </tr>
                                    <tr>
                                        <td className="px-3.5 py-2.5 font-bold text-indigo-700">PM (Leader / Part Leader)</td>
                                        <td className="px-3.5 py-2.5">Phê duyệt hoặc từ chối phiếu yêu cầu cấp nguyên vật liệu NPI, theo dõi toàn bộ lịch sử phiếu cấp liệu và giao dịch.</td>
                                    </tr>
                                    <tr>
                                        <td className="px-3.5 py-2.5 font-bold text-emerald-700">WareHouse (Kho &amp; Lab)</td>
                                        <td className="px-3.5 py-2.5">Chỉnh sửa tồn kho, dữ liệu Lab/Leftover, xác nhận xuất kho NPI, duyệt &amp; bàn giao phiếu nhặt mẫu Lab.</td>
                                    </tr>
                                    <tr>
                                        <td className="px-3.5 py-2.5 font-bold text-slate-700">Engineer / QA / User</td>
                                        <td className="px-3.5 py-2.5">Tra cứu FACA/Slide, xem tồn kho/Lab/Leftover, tạo phiếu cấp liệu NPI &amp; nhặt mẫu Lab, theo dõi lịch sử phiếu của <strong>chính bản thân</strong>.</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <Callout variant="brand" title="Nguyên tắc bảo mật dữ liệu (Row-Level Security)">
                            Tại các trang <code>/warehouse/stocktake</code> và <code>/warehouse/transactions</code>, tài khoản Engineer/User chỉ nhìn thấy các phiếu do chính mình tạo để đảm bảo bảo mật thông tin giữa các nhân sự.
                        </Callout>
                    </div>
                ),
            },
            {
                id: 'dieu-huong-tim-kiem-thong-bao',
                number: 2,
                title: 'Thanh điều hướng, Tìm kiếm Ctrl + K & Thông báo thời gian thực',
                icon: Bell,
                roles: ['all', 'engineer', 'pm', 'warehouse', 'admin'],
                keywords: 'ctrl+k ctrl k tim kiem toan cuc chuong thong bao sse xoa da doc header',
                render: () => (
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-xl border border-[#E5E7EB] bg-slate-50/70 p-4">
                                <div className="mb-1.5 flex items-center justify-between">
                                    <span className="text-xs font-bold text-[#1A1D20]">Tìm kiếm toàn cục (Command Palette)</span>
                                    <kbd className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold text-[#C8102E] shadow-2xs">
                                        Ctrl + K
                                    </kbd>
                                </div>
                                <p className="text-xs leading-5 text-slate-600">
                                    Nhấn <strong>Ctrl + K</strong> (hoặc <strong>Cmd + K</strong> trên macOS) tại bất kỳ trang nào để tìm đồng thời <em>Slide/FACA</em>, <em>Kho linh kiện</em>, <em>Phiếu NPI/Lab</em> và <em>Nhân sự</em>. Dùng phím mũi tên <code>↑↓</code> và <code>Enter</code> để mở nhanh.
                                </p>
                            </div>

                            <div className="rounded-xl border border-[#E5E7EB] bg-slate-50/70 p-4">
                                <div className="mb-1.5 flex items-center justify-between">
                                    <span className="text-xs font-bold text-[#1A1D20]">Chuông thông báo thời gian thực (SSE)</span>
                                    <span className="rounded-full bg-[#C8102E] px-2 py-0.5 text-[10px] font-bold text-white">Real-time</span>
                                </div>
                                <p className="text-xs leading-5 text-slate-600">
                                    Nhận thông báo tức thì (&lt; 1 giây) khi PM duyệt/từ chối, Kho xuất vật tư, cảnh báo tồn kho tối thiểu hoặc phiếu chờ duyệt quá 24h. Click vào thông báo sẽ điều hướng thẳng tới đúng phiếu.
                                </p>
                            </div>
                        </div>

                        <Callout variant="info" title="Quản lý thông báo gọn gàng">
                            Bạn có thể bấm <strong>"Đánh dấu tất cả đã đọc"</strong>, rê chuột vào từng dòng đã đọc để xóa lẻ hoặc bấm <strong>"Xóa đã đọc"</strong> để dọn hàng loạt. Hệ thống luôn giữ lại các thông báo chưa đọc để tránh bỏ sót việc duyệt phiếu.
                        </Callout>
                    </div>
                ),
            },
            {
                id: 'tra-cuu-faca-slide',
                number: 3,
                title: 'Tra cứu Thư viện FACA & Tìm kiếm nội dung Slide',
                icon: Presentation,
                roles: ['all', 'engineer', 'pm', 'warehouse', 'admin'],
                keywords: 'faca slide powerpoint pptx tim kiem noi dung sharepoint pdf xem truoc',
                render: () => (
                    <div className="space-y-4">
                        <StepList
                            steps={[
                                {
                                    title: 'Mở trang Tìm kiếm nội dung Slide',
                                    desc: 'Vào menu Quản lý Lỗi → Tìm kiếm nội dung Slide (hoặc nhấn Ctrl + K).',
                                },
                                {
                                    title: 'Nhập từ khóa kỹ thuật',
                                    desc: 'Gõ mã lỗi, tên Model, triệu chứng (VD: FPN, MIPI, VCM, DARK SHADE) rồi bấm Tìm kiếm. Hệ thống tìm đồng thời nội dung từng trang Slide và tên file báo cáo.',
                                },
                                {
                                    title: 'Xem trước nhanh không cần tải file nặng',
                                    desc: 'Click vào kết quả bên trái để xem ảnh nén sắc nét của đúng trang Slide (hỗ trợ chuyển trang Trước/Sau và phóng to toàn màn hình) ngay cả với file PowerPoint nặng trên 2GB.',
                                },
                                {
                                    title: 'Mở ứng dụng gốc khi cần',
                                    desc: 'Dùng nút "Mở bằng PowerPoint" hoặc "Mở trên SharePoint" trên thanh công cụ trình xem nếu cần xem video nhúng hoặc tải bản PDF thủ công.',
                                },
                            ]}
                        />
                    </div>
                ),
            },
            {
                id: 'quy-trinh-npi-va-lab',
                number: 4,
                title: 'Quy trình Yêu cầu cấp phát NPI & Nhặt mẫu Lab',
                icon: ClipboardList,
                roles: ['all', 'engineer', 'pm', 'warehouse', 'admin'],
                keywords: 'npi cap phat vat tu pm duyet warehouse xuat kho lab nhat mau picking',
                render: () => (
                    <div className="space-y-5">
                        <div>
                            <h4 className="mb-2.5 text-sm font-bold text-[#1A1D20]">
                                A. Luồng Phiếu cấp phát vật tư - Kho NPI (4 bước)
                            </h4>
                            <StepList
                                steps={[
                                    {
                                        title: 'Bước 1 — Tạo phiếu (Engineer / User)',
                                        desc: 'Vào Kho & Vật tư → Yêu cầu cấp liệu NPI. Chọn Model, Model-Config (MBOM), LG Part No, nhập số lượng (tự động tính tổng Quantity khi có từ 2 dòng), chọn R&D PM phụ trách và bấm "Gửi xin xác nhận PM". Nếu cần bản cứng ký tay trực tiếp, bấm nút "Xuất Excel (Ký tay)" mà không cần chọn PM.',
                                    },
                                    {
                                        title: 'Bước 2 — Phê duyệt (R&D PM)',
                                        desc: 'PM nhận thông báo chuông → vào "Duyệt phiếu NPI" (/npi/pm-confirm), kiểm tra Model & danh sách vật tư, ký tên xác nhận (hoặc nhập lý do từ chối).',
                                    },
                                    {
                                        title: 'Bước 3 — Xác nhận xuất kho (Warehouse Staff)',
                                        desc: 'Sau khi PM duyệt, Kho nhận thông báo → vào "Xuất kho NPI" (/npi/warehouse-confirm), đối chiếu Lot ID, kết quả IQC và ký xác nhận xuất kho. Tồn kho trên Core DB tự động trừ chính xác.',
                                    },
                                    {
                                        title: 'Bước 4 — Theo dõi & Đối chiếu',
                                        desc: 'Người tạo nhận thông báo hoàn tất, click vào chuông để mở thẳng chi tiết phiếu tại "Lịch sử cấp liệu" (/warehouse/stocktake) kèm đầy đủ Timeline chữ ký PM & Kho.',
                                    },
                                ]}
                            />
                        </div>

                        <div className="border-t border-slate-100 pt-4">
                            <h4 className="mb-2.5 text-sm font-bold text-[#1A1D20]">
                                B. Luồng Yêu cầu nhặt mẫu Lab
                            </h4>
                            <StepList
                                steps={[
                                    {
                                        title: 'Gửi phiếu nhặt mẫu',
                                        desc: 'Tạo yêu cầu tại mục Yêu cầu nhặt mẫu Lab. Phiếu ở trạng thái PENDING (chưa tự đẩy lên Lab-View).',
                                    },
                                    {
                                        title: 'Kho kiểm duyệt & bàn giao',
                                        desc: 'Warehouse Staff kiểm tra tại "Quản lý nhặt hàng Lab" (/lab-picking-manager), xác nhận số lượng nhặt thực tế và bàn giao. Chỉ sau khi Kho xác nhận, mẫu mới được đồng bộ sang Lab-View.',
                                    },
                                ]}
                            />
                        </div>
                    </div>
                ),
            },
            {
                id: 'xuat-excel-va-lich-su',
                number: 5,
                title: 'Xuất báo cáo Excel nhanh & Lịch sử cá nhân',
                icon: FileSpreadsheet,
                roles: ['all', 'engineer', 'pm', 'warehouse', 'admin'],
                keywords: 'xuat excel bao cao xlsx loc du lieu lich su ca nhan stocktake transactions',
                render: () => (
                    <div className="space-y-4">
                        <p className="text-sm leading-6 text-slate-600">
                            Nút <strong className="text-emerald-700">Xuất Excel</strong> màu xanh lá có mặt trên thanh công cụ của 5 màn hình:
                            <strong> Kho linh kiện</strong> (<code>/warehouse</code>), <strong>Dữ liệu Lab</strong> (<code>/lab-view</code>),
                            <strong> Dữ liệu Leftover</strong> (<code>/leftover-view</code>), <strong>Lịch sử phiếu NPI</strong> (<code>/warehouse/stocktake</code>) và
                            <strong> Lịch sử xuất nhập Lab</strong> (<code>/warehouse/transactions</code>).
                        </p>
                        <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm text-slate-600">
                            <li>File xuất ra giữ đúng kết quả theo bộ lọc &amp; từ khóa đang tìm kiếm trên màn hình.</li>
                            <li>Định dạng <code>.xlsx</code> chuẩn: cố định dòng tiêu đề đầu tiên (Freeze Header), tự động căn độ rộng cột, tên file gắn sẵn ngày xuất.</li>
                            <li>Với vai trò Engineer / User, file xuất từ trang Lịch sử chỉ chứa dữ liệu phiếu thuộc chính tài khoản của bạn.</li>
                        </ul>
                    </div>
                ),
            },
            {
                id: 'ho-so-va-xin-quyen',
                number: 6,
                title: 'Quản lý Hồ sơ cá nhân & Xin cấp/đổi quyền',
                icon: UserCog,
                roles: ['all', 'engineer', 'pm', 'warehouse', 'admin'],
                keywords: 'ho so ca nhan profile anh bia cover cropper xin cap quyen doi quyen',
                render: () => (
                    <div className="space-y-4">
                        <StepList
                            steps={[
                                {
                                    title: 'Cập nhật hồ sơ & Ảnh bìa sắc nét',
                                    desc: 'Vào Trang cá nhân (/profile) → bấm "Chỉnh sửa hồ sơ". Khi đổi ảnh bìa, bạn có thể chọn mẫu màu hoặc bấm "Upload ảnh bìa" để mở trình căn chỉnh khung hình 3:1 (kéo thả, phóng to 100%–250%) và lưu đồng bộ lên máy chủ.',
                                },
                                {
                                    title: 'Gửi yêu cầu xin cấp / đổi quyền',
                                    desc: 'Chọn mục "Xin cấp / đổi quyền" (/role-request), chọn vai trò mong muốn (PM, WareHouse...) kèm lý do công việc rồi bấm Gửi. Toàn bộ Admin sẽ nhận được thông báo ngay lập tức.',
                                },
                                {
                                    title: 'Nhận kết quả phê duyệt',
                                    desc: 'Khi Admin duyệt hoặc từ chối, chuông thông báo sẽ báo ngay. Click vào thông báo để quay về /profile kiểm tra vai trò mới đã được cập nhật.',
                                },
                            ]}
                        />
                    </div>
                ),
            },
            {
                id: 'huong-dan-admin',
                number: 7,
                title: 'Hướng dẫn dành cho Quản trị viên (Admin)',
                icon: ShieldCheck,
                adminOnly: true,
                roles: ['all', 'admin'],
                keywords: 'admin quan tri banner cropper 16:6 quet chi muc reindex audit log khoi phuc user',
                render: () => (
                    <div className="space-y-4">
                        <StepList
                            steps={[
                                {
                                    title: 'Quản lý Hero Banner Trang chủ (/admin/banners)',
                                    desc: 'Tùy chỉnh nội dung, thứ tự slide và upload ảnh nền. Trình cắt ảnh tỷ lệ 16:6 có lưới 1/3 và chế độ xem trước lớp phủ chữ. Bấm "Lưu thay đổi" để lưu vào FACA_DB — mọi người dùng sẽ tự động thấy banner mới mà không cần F5.',
                                },
                                {
                                    title: 'Quét lại chỉ mục Slide (/search)',
                                    desc: 'Bấm "Quét lại chỉ mục" để chạy tiến trình nền bất đồng bộ (202 Accepted) mà không treo trình duyệt; hệ thống tự thông báo qua Toast khi quét xong.',
                                },
                                {
                                    title: 'Phê duyệt yêu cầu cấp quyền & Quản lý User',
                                    desc: 'Xử lý nhanh các yêu cầu tại /admin/role-requests và khóa/mở tài khoản tại /admin/users.',
                                },
                                {
                                    title: 'Kiểm soát & Khôi phục dữ liệu (/warehouse/audit)',
                                    desc: 'Tra cứu toàn bộ lịch sử chỉnh sửa/xóa lẻ và xóa hàng loạt dữ liệu Kho/Lab, hỗ trợ khôi phục lại bảng Core chỉ với 1 click.',
                                },
                            ]}
                        />
                    </div>
                ),
            },
            {
                id: 'cau-hoi-thuong-gap',
                number: 8,
                title: 'Câu hỏi thường gặp (FAQ)',
                icon: HelpCircle,
                roles: ['all', 'engineer', 'pm', 'warehouse', 'admin'],
                keywords: 'faq cau hoi thuong gap loi khong thay phieu excel ky tay f5 banner',
                render: () => (
                    <div className="space-y-3">
                        {[
                            {
                                q: 'Tại sao khi vào Lịch sử cấp liệu (/warehouse/stocktake) tôi chỉ thấy phiếu của mình?',
                                a: 'Hệ thống áp dụng bảo mật dữ liệu theo chính chủ (Row-Level Security): vai trò Engineer / User chỉ xem được phiếu của bản thân. Chỉ PM, Warehouse Staff và Admin mới xem được toàn bộ danh sách.',
                            },
                            {
                                q: 'Tôi cần in phiếu cấp phát NPI để ký tay trực tiếp thì làm thế nào?',
                                a: 'Tại form Tạo phiếu cấp phát NPI, nhập các dòng vật tư rồi bấm nút "Xuất Excel (Ký tay)". Bạn không bắt buộc chọn PM trên hệ thống; file Excel xuất ra chuẩn khổ A4 ngang kèm logo LG Innotek và ô ký tên sẵn.',
                            },
                            {
                                q: 'Thông báo chuông có tự cập nhật khi PM hoặc Kho duyệt phiếu không?',
                                a: 'Có. Hệ thống sử dụng kết nối Server-Sent Events (SSE) đẩy thông báo thời gian thực (< 1 giây) lên chuông mà không cần tải lại trang.',
                            },
                            {
                                q: 'Vì sao tôi không thấy nút xóa trên một số dòng thông báo?',
                                a: 'Để tránh bỏ sót phiếu cần xử lý, hệ thống chỉ cho phép xóa các thông báo đã đọc (IsRead = 1). Sau khi mở xem hoặc đánh dấu đã đọc, bạn có thể xóa lẻ từng dòng hoặc bấm "Xóa đã đọc".',
                            },
                        ].map((faq, idx) => (
                            <div key={idx} className="rounded-xl border border-[#E5E7EB] bg-slate-50/60 p-4">
                                <div className="flex items-start gap-2 text-sm font-bold text-[#1A1D20]">
                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#C8102E]" />
                                    <span>{faq.q}</span>
                                </div>
                                <p className="mt-1.5 pl-6 text-xs leading-5 text-slate-600">{faq.a}</p>
                            </div>
                        ))}
                    </div>
                ),
            },
        ],
        [],
    );

    const visibleChapters = useMemo(() => {
        const kw = searchQuery.trim().toLowerCase();
        return chapters.filter((ch) => {
            if (ch.adminOnly && !isAdmin) return false;
            if (roleFilter !== 'all' && !ch.roles.includes(roleFilter)) return false;
            if (!kw) return true;
            return (
                ch.title.toLowerCase().includes(kw) ||
                ch.keywords.toLowerCase().includes(kw)
            );
        });
    }, [chapters, isAdmin, roleFilter, searchQuery]);

    // Scroll Spy: tự động highlight chương đang đọc trên Sidebar Mục lục
    useEffect(() => {
        if (visibleChapters.length === 0) return undefined;
        const ids = visibleChapters.map((c) => c.id);
        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((e) => e.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (visible.length > 0) {
                    setActiveSectionId(visible[0].target.id);
                }
            },
            { rootMargin: '-90px 0px -65% 0px', threshold: 0.05 },
        );

        ids.forEach((id) => {
            const el = document.getElementById(id);
            if (el) observer.observe(el);
        });

        return () => observer.disconnect();
    }, [visibleChapters]);

    const scrollToChapter = (id) => {
        setActiveSectionId(id);
        const el = document.getElementById(id);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    const availableRolePills = ROLE_PILLS.filter((p) => !p.adminOnly || isAdmin);

    return (
        <div className="min-h-screen bg-[#F5F6F8] py-6">
            <div className="mx-auto w-full max-w-[1320px] px-6">
                {/* Hero Header gọn nhẹ */}
                <section className="mb-6 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xs sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-start gap-3">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FDECEC] text-[#C8102E]">
                                <BookOpen className="h-5 w-5" />
                            </span>
                            <div>
                                <h1 className="m-0 text-xl font-extrabold text-[#1A1D20] sm:text-2xl">
                                    Hướng dẫn sử dụng hệ thống FACTS
                                </h1>
                                <p className="mt-1 mb-0 text-sm text-slate-500">
                                    Trung tâm trợ giúp &amp; quy trình vận hành chuẩn cho Kỹ sư, PM, Kho/Lab và Quản trị viên.
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="help-no-print inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#C8102E] hover:bg-[#FDECEC] hover:text-[#C8102E]"
                        >
                            <Printer className="h-4 w-4" />
                            <span>In / Lưu PDF</span>
                        </button>
                    </div>

                    {/* Ô tìm kiếm trong tài liệu + Thẻ chọn nhanh theo vai trò */}
                    <div className="help-no-print mt-4 space-y-3 border-t border-slate-100 pt-4">
                        <div className="relative flex items-center">
                            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Tìm kiếm hướng dẫn (VD: cấp liệu, nhặt mẫu lab, xuất excel, xin quyền, Ctrl+K)..."
                                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] py-2.5 pl-10 pr-9 text-sm text-slate-800 outline-none transition focus:border-[#C8102E] focus:bg-white focus:ring-2 focus:ring-[#C8102E]/15"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                                    aria-label="Xóa từ khóa"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-400">Lọc theo vai trò:</span>
                            {availableRolePills.map((pill) => {
                                const active = roleFilter === pill.key;
                                return (
                                    <button
                                        key={pill.key}
                                        type="button"
                                        onClick={() => setRoleFilter(pill.key)}
                                        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                                            active
                                                ? 'bg-[#C8102E] text-white shadow-2xs'
                                                : 'border border-[#E5E7EB] bg-white text-slate-600 hover:border-[#C8102E]/40 hover:bg-[#FDECEC]/60 hover:text-[#C8102E]'
                                        }`}
                                    >
                                        {pill.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </section>

                {/* Thân trang 2 cột: Sidebar Mục lục + Nội dung chi tiết */}
                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                    {/* Cột trái: Mục lục bám dính (Scroll Spy) */}
                    <aside className="help-sidebar-toc lg:sticky lg:top-24 lg:col-span-3">
                        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-2xs">
                            <div className="mb-2.5 px-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                                Mục lục ({visibleChapters.length})
                            </div>
                            <nav className="space-y-1">
                                {visibleChapters.map((ch) => {
                                    const active = activeSectionId === ch.id;
                                    return (
                                        <button
                                            key={ch.id}
                                            type="button"
                                            onClick={() => scrollToChapter(ch.id)}
                                            className={`flex w-full items-start gap-2 rounded-lg border-l-2 px-2.5 py-2 text-left text-xs font-semibold transition ${
                                                active
                                                    ? 'border-[#C8102E] bg-[#FDECEC] text-[#C8102E]'
                                                    : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-[#1A1D20]'
                                            }`}
                                        >
                                            <span className="shrink-0 opacity-75">{ch.number}.</span>
                                            <span className="leading-snug">{ch.title}</span>
                                        </button>
                                    );
                                })}
                            </nav>

                            <div className="mt-4 border-t border-slate-100 pt-3">
                                <Link
                                    to="/role-request"
                                    className="block rounded-lg bg-slate-50 px-3 py-2 text-center text-xs font-semibold text-slate-700 transition hover:bg-[#FDECEC] hover:text-[#C8102E]"
                                    style={{ textDecoration: 'none' }}
                                >
                                    Cần nâng quyền? Gửi yêu cầu →
                                </Link>
                            </div>
                        </div>
                    </aside>

                    {/* Cột phải: Nội dung các chương */}
                    <div className="space-y-5 lg:col-span-9">
                        {visibleChapters.length === 0 ? (
                            <div className="rounded-xl border border-[#E5E7EB] bg-white px-6 py-12 text-center">
                                <HelpCircle className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                                <p className="text-sm font-semibold text-slate-600">
                                    Không tìm thấy mục hướng dẫn khớp với "{searchQuery}".
                                </p>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchQuery('');
                                        setRoleFilter('all');
                                    }}
                                    className="mt-3 rounded-lg bg-[#C8102E] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#A60D26]"
                                >
                                    Xem tất cả hướng dẫn
                                </button>
                            </div>
                        ) : (
                            visibleChapters.map((ch) => {
                                const Icon = ch.icon;
                                return (
                                    <article
                                        key={ch.id}
                                        id={ch.id}
                                        className="scroll-mt-24 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-2xs"
                                    >
                                        <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
                                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FDECEC] text-[#C8102E]">
                                                <Icon className="h-4 w-4" />
                                            </span>
                                            <h2 className="m-0 text-base font-bold text-[#1A1D20] sm:text-lg">
                                                {ch.number}. {ch.title}
                                            </h2>
                                        </div>
                                        {ch.render()}
                                    </article>
                                );
                            })
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

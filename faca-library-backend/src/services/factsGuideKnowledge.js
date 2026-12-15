// ============================================================================
// services/factsGuideKnowledge.js
// Tài liệu tri thức gọn (<1.200 tokens) + Bộ câu trả lời tức thì (0ms, 0 token)
// cho 4 câu hỏi gợi ý mặc định ở cả 3 ngôn ngữ (vi, en, ko).
// ============================================================================

const FACTS_GUIDE_KNOWLEDGE = `
FACTS — FACA Library & Inventory Management System (LG Innotek Vietnam Hải Phòng).

PHÂN QUYỀN (RBAC):
- Admin: Toàn quyền quản trị (người dùng, cấp quyền, banner, thông báo nội bộ, nhật ký chỉnh sửa/khôi phục kho).
- PM: Duyệt/từ chối phiếu cấp phát Kho NPI.
- WareHouse: Sửa dữ liệu Kho/Lab/LeftOver, xuất kho NPI, xác nhận/bàn giao nhặt mẫu Lab & LeftOver, nhập/trả mẫu.
- Engineer / QA / User: Xem báo cáo FACA & Kho/Lab/LeftOver, tạo phiếu NPI, tạo yêu cầu nhặt mẫu Lab/LeftOver, xem lịch sử phiếu của chính mình, xuất Excel. Đổi vai trò tại [Xin cấp quyền](/request-role).

ROUTES CHÍNH XÁC:
1. Chung: [Trang chủ](/) (Thông báo nội bộ, Hoạt động gần đây, Cảnh báo, Lối tắt), [Trang cá nhân](/profile), [Trung tâm Trợ giúp](/help), phím tắt Ctrl+K tìm toàn cục, Chuông thông báo trên Header.
2. Quản lý Lỗi: [Báo cáo FACA](/issues/reports) (thư viện PowerPoint); [Tra cứu lỗi nhanh](/search) (tìm từ khóa trong nội dung slide, danh mục lỗi nhanh, xem trước ảnh slide trực tiếp, tải PDF thủ công).
3. Kho & MBOM: [Quản lý Kho](/warehouse) (bộ lọc kiểu Excel trên tiêu đề cột, nút Chi tiết, nút Xuất Excel theo bộ lọc); [Chỉnh sửa dữ liệu kho](/warehouse/edit) (Admin/WareHouse); [Tồn kho (Inventory Lots)](/warehouse/inventory-lots); [Quản lý MBOM](/mbom-management) (4 tab: Thông tin chung, Combination IBOM LGIT Part No, Material Combination, Process).
4. Quy trình Kho NPI (3 bước):
   - Bước 1: Tạo phiếu tại [Yêu cầu cấp liệu NPI](/warehouse/material-issuance) -> bấm **Gửi xin xác nhận PM** (\`PENDING_PM\`) hoặc **Xuất Excel (Ký tay)** không cần chọn PM.
   - Bước 2: PM duyệt/từ chối tại [Duyệt phiếu NPI (PM)](/npi/pm-confirm) -> \`PENDING_WAREHOUSE\` hoặc \`REJECTED\`.
   - Bước 3: Kho xác nhận xuất tại [Xuất kho NPI](/npi/warehouse-confirm) -> \`COMPLETED\` hoặc \`REJECTED\`.
   - Theo dõi lịch sử: [Lịch sử cấp liệu NPI](/warehouse/stocktake) (User thường chỉ thấy phiếu của mình).
5. Lab & LeftOver (6 chức năng đối xứng):
   - Xem & lọc Excel/Xuất Excel: [Quản lý Lab](/lab-view) | [Quản lý LeftOver](/leftover-view).
   - Chỉnh sửa (Admin/WareHouse): [Chỉnh sửa dữ liệu Lab](/lab-management) | [Sửa dữ liệu LeftOver](/leftover-management).
   - Tạo yêu cầu nhặt mẫu (\`PENDING\`): [Yêu cầu nhặt mẫu Lab](/warehouse/picking-request) | [Yêu cầu nhặt LeftOver](/leftover/picking-request).
   - Kho xác nhận (\`IN_PROGRESS\`) & bàn giao (\`DELIVERED\` -> đồng bộ lên bảng): [Quản lý nhặt hàng Lab](/lab-picking-manager) | [Nhặt hàng LeftOver](/leftover-picking-manager).
   - Nhập/Trả mẫu (Admin/WareHouse): [Nhập Lab](/warehouse/inbound) | [Nhập LeftOver](/leftover/inbound).
   - Lịch sử xuất nhập: [Lịch sử xuất nhập Lab](/warehouse/transactions) | [Lịch sử LeftOver](/leftover/transactions).
6. Quản trị (Admin): [Quản lý người dùng](/admin/users), [Yêu cầu cấp quyền](/admin/role-requests), [Quản lý Banner](/admin/banners), [Thông báo nội bộ](/admin/announcements), [Nhật ký chỉnh sửa kho](/warehouse/audit) (khôi phục cả xóa hàng loạt).
`;

function buildSystemInstruction(lang = 'vi') {
  const langMap = { vi: 'Tiếng Việt', en: 'English', ko: '한국어' };
  const uiLang = langMap[String(lang || 'vi').toLowerCase()] || 'Tiếng Việt';

  return `Bạn là Trợ lý hướng dẫn sử dụng chính thức của hệ thống FACTS (LG Innotek Việt Nam Hải Phòng).
QUY TẮC:
1. Trả lời đúng ngôn ngữ câu hỏi (ưu tiên ${uiLang} nếu mơ hồ), ngắn gọn, đánh số từng bước.
2. Luôn gắn link Markdown nội bộ đúng route trong tài liệu, VD: [Quản lý Kho](/warehouse), [Tra cứu lỗi nhanh](/search). Không tự bịa route.
3. AN TOÀN: Đang ở Giai đoạn 1 (chỉ hướng dẫn sử dụng, KHÔNG truy vấn SQL Server). Tuyệt đối không bịa tồn kho, trạng thái phiếu hay thông tin nhân viên. Nếu hỏi số liệu thực tế, lịch sự báo chưa tra trực tiếp DB và hướng dẫn vào đúng trang kèm link nội bộ.
4. Từ chối lịch sự câu hỏi ngoài hệ thống FACTS.

TRI THỨC FACTS:
${FACTS_GUIDE_KNOWLEDGE}`;
}

function normalizeQuestionKey(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, ' ')
    .trim();
}

const PRESET_ENTRIES = [
  {
    keys: [
      'quy trinh tao va duyet phieu cap phat kho npi',
      'how to create and approve an npi material request',
      'npi 자재 불출 요청서 생성 및 승인 절차는',
    ],
    answers: {
      vi: `Quy trình cấp phát vật tư **Kho NPI** gồm 3 bước:

1. **Tạo phiếu yêu cầu** tại [Yêu cầu cấp liệu NPI](/warehouse/material-issuance): Chọn Model, MBOM, vật tư, Lot ID, số lượng và **R&D PM Confirm**, sau đó bấm **Gửi xin xác nhận PM** (trạng thái \`PENDING_PM\`). *(Có thể bấm **Xuất Excel (Ký tay)** nếu chỉ cần bản in ký tay).*
2. **PM phê duyệt** tại [Duyệt phiếu NPI (PM)](/npi/pm-confirm): PM kiểm tra chi tiết và bấm **Duyệt** (chuyển \`PENDING_WAREHOUSE\`) hoặc **Từ chối** (\`REJECTED\`).
3. **Kho xác nhận xuất** tại [Xuất kho NPI](/npi/warehouse-confirm): Nhân viên Kho xuất vật tư và xác nhận hoàn tất (\`COMPLETED\`).

Bạn có thể theo dõi toàn bộ tiến độ phiếu tại [Lịch sử cấp liệu NPI](/warehouse/stocktake).`,
      en: `The **NPI Warehouse** material issuance workflow has 3 steps:

1. **Create a request** at [NPI Material Request](/warehouse/material-issuance): Select Model, MBOM, part, Lot ID, quantity, and **R&D PM Confirm**, then click **Submit for PM Approval** (\`PENDING_PM\`). *(Or use **Export Excel** for manual hard-copy signing).*
2. **PM Approval** at [NPI PM Approval](/npi/pm-confirm): PM reviews items and clicks **Approve** (\`PENDING_WAREHOUSE\`) or **Reject** (\`REJECTED\`).
3. **Warehouse Confirmation** at [NPI Warehouse Confirm](/npi/warehouse-confirm): Warehouse Staff confirms issuance (\`COMPLETED\`).

Track all your request statuses at [NPI Request History](/warehouse/stocktake).`,
      ko: `**NPI 창고** 자재 불출 프로세스는 3단계로 진행됩니다:

1. **요청서 작성** — [NPI 자재 요청](/warehouse/material-issuance)에서 Model, MBOM, 자재, Lot ID, 수량 및 담당 PM을 선택한 뒤 **PM 승인 요청**(\`PENDING_PM\`)을 클릭합니다.
2. **PM 승인** — [NPI PM 승인](/npi/pm-confirm)에서 PM이 검토 후 **승인**(\`PENDING_WAREHOUSE\`) 또는 **반려**(\`REJECTED\`)합니다.
3. **창고 출고 확정** — [NPI 창고 출고](/npi/warehouse-confirm)에서 창고 담당자가 출고 완료(\`COMPLETED\`) 처리합니다.

진행 이력은 [NPI 요청 이력](/warehouse/stocktake)에서 확인할 수 있습니다.`,
    },
  },
  {
    keys: [
      'cach loc du lieu kieu excel va xuat file o kho lab',
      'how to use excel style filters and export in warehouse lab',
      '창고 lab에서 엑셀 스타일 필터 및 엑셀 내보내기 방법은',
    ],
    answers: {
      vi: `Cách lọc dữ liệu kiểu Excel và xuất file tại [Quản lý Kho](/warehouse), [Quản lý Lab](/lab-view) hoặc [Quản lý LeftOver](/leftover-view):

1. **Chọn sheet dữ liệu** cần xem ở thanh nguồn phía trên.
2. **Lọc kiểu Excel**: Bấm vào **biểu tượng phễu** ở tiêu đề cột bất kỳ để tick chọn nhiều giá trị, kết hợp thêm ô tìm kiếm nhanh nếu cần.
3. **Xem chi tiết dòng**: Bấm nút **Chi tiết** trên dòng để mở toàn bộ thông tin.
4. **Xuất Excel**: Bấm nút **Xuất Excel** trên thanh công cụ — file \`.xlsx\` tải về sẽ khớp đúng tập dữ liệu đang lọc.`,
      en: `To filter and export Excel data in [Warehouse](/warehouse), [Lab View](/lab-view), or [LeftOver View](/leftover-view):

1. **Select a source sheet** from the top selector.
2. **Excel-style filtering**: Click the **filter funnel icon** on any column header to select multiple values, optionally combined with the search box.
3. **Row details**: Click **Details** on a row to inspect all fields.
4. **Export Excel**: Click **Export Excel** on the toolbar to download an \`.xlsx\` file matching your active filters.`,
      ko: `[창고 관리](/warehouse), [Lab 관리](/lab-view) 또는 [LeftOver 관리](/leftover-view)에서 필터 및 엑셀 내보내기 방법:

1. 상단에서 조회할 **시트(Sheet)**를 선택합니다.
2. **엑셀 스타일 필터**: 각 열 헤더의 **필터 아이콘**을 클릭해 여러 값을 선택하고 검색창과 함께 사용할 수 있습니다.
3. **상세 보기**: 행의 **상세** 버튼을 눌러 전체 정보를 확인합니다.
4. **엑셀 내보내기**: 상단 툴바의 **Xuất Excel** 버튼을 누르면 현재 필터 조건 그대로 \`.xlsx\` 파일이 다운로드됩니다.`,
    },
  },
  {
    keys: [
      'lam sao tra cuu nhanh tu khoa loi trong slide faca',
      'how to quickly search error keywords in faca slides',
      'faca 슬라이드에서 불량 키워드를 빠르게 검색하는 방법은',
    ],
    answers: {
      vi: `Để tra cứu nhanh từ khóa lỗi trong tài liệu PowerPoint FACA:

1. Mở trang [Tra cứu lỗi nhanh](/search) *(hoặc bấm phím tắt \`Ctrl + K\` ở bất kỳ đâu)*.
2. Nhập từ khóa lỗi cần tìm vào ô tìm kiếm (hoặc chọn nhanh danh mục lỗi gợi ý) rồi bấm **Tìm kiếm**.
3. Click vào từng kết quả ở cột trái để **xem trước ảnh slide trực tiếp** ở khung bên phải (hỗ trợ chuyển trang trước/sau và nút tải PDF thủ công khi cần).

Bạn cũng có thể xem toàn bộ thư viện báo cáo tại [Báo cáo FACA](/issues/reports).`,
      en: `To quickly search error keywords inside FACA PowerPoint slides:

1. Open [Quick Slide Search](/search) *(or press \`Ctrl + K\` anywhere)*.
2. Enter your error keyword (or pick a quick error category) and click **Search**.
3. Click any match on the left to **preview the slide image directly** on the right (with next/previous controls and optional manual PDF download).

You can also browse the full library at [FACA Reports](/issues/reports).`,
      ko: `FACA PowerPoint 슬라이드에서 불량 키워드를 빠르게 검색하는 방법:

1. [빠른 슬라이드 검색](/search) 페이지를 엽니다 *(또는 어디서나 \`Ctrl + K\` 단축키 사용)*.
2. 검색창에 불량 키워드를 입력하거나 빠른 오류 카테고리를 선택한 뒤 **검색**을 누릅니다.
3. 왼쪽 검색 결과를 클릭하면 오른쪽에서 **슬라이드 이미지를 즉시 미리보기** 할 수 있으며 필요 시 PDF 다운로드도 가능합니다.

전체 보고서 목록은 [FACA 보고서](/issues/reports)에서 확인하세요.`,
    },
  },
  {
    keys: [
      'cach theo doi tien do nhat mau picking',
      'how to track sample picking request progress',
      '샘플 피킹 picking 진행 상태는 어떻게 확인하나요',
    ],
    answers: {
      vi: `Để theo dõi tiến độ yêu cầu nhặt mẫu (Picking) cho **Lab** hoặc **LeftOver**:

1. **Tạo yêu cầu mới** (trạng thái \`PENDING\`):
   - Lab: [Yêu cầu nhặt mẫu Lab](/warehouse/picking-request)
   - LeftOver: [Yêu cầu nhặt LeftOver](/leftover/picking-request)
2. **Theo dõi lịch sử & trạng thái** (\`PENDING\` → \`IN_PROGRESS\` → \`DELIVERED\` → \`COMPLETED\`):
   - Lab: [Lịch sử xuất nhập Lab](/warehouse/transactions)
   - LeftOver: [Lịch sử LeftOver](/leftover/transactions)
3. **Nhận thông báo tự động**: Theo dõi biểu tượng **Chuông thông báo** trên Header khi Kho xác nhận hoặc bàn giao mẫu.

*(Nhân viên Kho / Admin xử lý duyệt & bàn giao tại [Quản lý nhặt hàng Lab](/lab-picking-manager) và [Nhặt hàng LeftOver](/leftover-picking-manager)).*`,
      en: `To track **Lab** or **LeftOver** sample Picking progress:

1. **Submit a Picking request** (\`PENDING\`):
   - Lab: [Lab Picking Request](/warehouse/picking-request)
   - LeftOver: [LeftOver Picking Request](/leftover/picking-request)
2. **Track status & history** (\`PENDING\` → \`IN_PROGRESS\` → \`DELIVERED\` → \`COMPLETED\`):
   - Lab: [Lab Transactions](/warehouse/transactions)
   - LeftOver: [LeftOver Transactions](/leftover/transactions)
3. **Notifications**: Check the **Notification Bell** in the Header for real-time Warehouse confirmation updates.

*(Warehouse Staff / Admin confirm & deliver requests at [Lab Picking Manager](/lab-picking-manager) and [LeftOver Picking Manager](/leftover-picking-manager)).*`,
      ko: `**Lab** 또는 **LeftOver** 샘플 피킹(Picking) 진행 상태 확인 방법:

1. **피킹 요청 등록** (\`PENDING\`):
   - Lab: [Lab 피킹 요청](/warehouse/picking-request)
   - LeftOver: [LeftOver 피킹 요청](/leftover/picking-request)
2. **상태 및 이력 조회** (\`PENDING\` → \`IN_PROGRESS\` → \`DELIVERED\` → \`COMPLETED\`):
   - Lab: [Lab 입출고 이력](/warehouse/transactions)
   - LeftOver: [LeftOver 이력](/leftover/transactions)
3. **실시간 알림**: 창고 확인 및 인계 시 상단 **알림 종 아이콘**으로 즉시 안내됩니다.

*(창고 담당자/관리자는 [Lab 피킹 관리](/lab-picking-manager) 및 [LeftOver 피킹 관리](/leftover-picking-manager)에서 승인/인계 처리합니다).*`,
    },
  },
];

const PRESET_LOOKUP = new Map();
for (const entry of PRESET_ENTRIES) {
  for (const k of entry.keys) {
    PRESET_LOOKUP.set(normalizeQuestionKey(k), entry.answers);
  }
}

function matchPresetAnswer(message, lang = 'vi') {
  const key = normalizeQuestionKey(message);
  if (!key) return null;
  const answers = PRESET_LOOKUP.get(key);
  if (!answers) return null;
  const safeLang = ['vi', 'en', 'ko'].includes(String(lang || '').toLowerCase())
    ? String(lang).toLowerCase()
    : 'vi';
  return answers[safeLang] || answers.vi;
}

module.exports = {
  FACTS_GUIDE_KNOWLEDGE,
  buildSystemInstruction,
  normalizeQuestionKey,
  matchPresetAnswer,
};

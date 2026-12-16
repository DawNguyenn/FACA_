# BÁO CÁO DỌN DẸP & TÁI CẤU TRÚC MÃ NGUỒN (REFACTOR REPORT)

**Dự án:** FACA Library / FACTS (`d:\faca-library`)  
**Phạm vi:** Toàn bộ Workspace — Backend (`faca-library-backend`) & Frontend (`faca-library-frontend`)  
**Nguyên tắc bảo toàn:** Giữ nguyên 100% nghiệp vụ, API contract, cấu trúc database, file `.env`, migration SQL và bộ test thực tế.

---

## 1. Tổng quan đã thực hiện

- **Phạm vi quét:** Toàn bộ cây mã nguồn, tài nguyên tĩnh, stylesheet, script và test ở cả Backend (`faca-library-backend/`) và Frontend (`faca-library-frontend/`), cùng thư mục gốc `d:\faca-library`.
- **Dọn dẹp (Bước 1):**
  - Đã xóa **22 file rác/không còn tham chiếu** (4 component/hook chết, 3 file CSS thừa, 12 static asset trùng hoặc mẫu mặc định Vite, 3 script test nháp copy-paste), cùng 2 thư mục rỗng/rác (`faca-library-frontend/scripts/` và `Microsoft/` ở root).
  - Đã gỡ **5 `console.log` debug thừa** trong `assistantController.js` và `assistantService.js` (giữ nguyên toàn bộ `console.error` / `console.warn`).
  - Đã xóa khối CSS `.ops-nav` chết (49 dòng) trong `src/styles/Operations.css`.
- **Tái cấu trúc (Bước 2):**
  - **Backend:** Chuẩn hóa tên `masterData.service.js` → `masterDataService.js`; tách logic xuất Excel khỏi `exportRoutes.js` sang `exportController.js`; gom logo `LG_Innotek_logo.png` về `src/assets/images/` (đồng bộ cho cả `mailer.js` và `npiExcelExportService.js`).
  - **Frontend:** Đổi tên `src/components/Audit/` → `src/components/audit/` (2 bước an toàn cho Windows); chuyển layout shell `OperationsPage.jsx` vào `src/components/layout/`; gom nhóm 24 trang trong `src/pages/` (bao gồm 5 trang route độc lập chuyển từ `src/components/warehouse/`) vào các thư mục nghiệp vụ (`warehouse/`, `npi/`, `lab/`, `leftover/`, `operations/`, `profile/`, `admin/`, `auth/`) và tự động cập nhật **141 đường dẫn `import`** trên **27 file**.
- **Tinh giản comment (Bước 3):** Cắt bỏ **107+ dòng** comment banner trang trí (`// ====`, `// ----`) và comment diễn giải hiển nhiên trong `server.js`, `App.jsx`, `stagingDataController.js`, `mbomController.js`, `importService.js`, `bulkSaveService.js`, `useAdminUserTable.js`, `authUtils.js`; giữ nguyên 100% directive linter (`eslint-disable*`), comment giải thích lý do kỹ thuật và ghi chú mapping cột Excel/DB.
- **Kiểm tra toàn vẹn (Bước 4):**
  - Frontend: `npm run lint` (**0 lỗi**), `npm run build` (**thành công trong 4.22s**, 5.194 modules), kiểm tra `dist/index.html` xác nhận favicon `<link rel="icon" type="image/png" href="/assets/lg-Dw7t6Paw.png" />` tồn tại hợp lệ.
  - Backend: `npm test` (**17/17 unit tests PASS**), `node --check src/server.js` (**OK**), kiểm tra `require()` trực tiếp 10 module trọng yếu (`exportRoutes`, `exportController`, `masterDataService`, `mailer`, `npiExcelExportService`, `assistantController`, `assistantService`, `roleRequestController`, `warehouseDataController`, `eltSyncService`) và sự tồn tại của 2 ảnh logo trong `src/assets/images/` (**100% PASS**).

---

## 2. Danh sách file đã xóa

### 2.1. Frontend (`faca-library-frontend/`)
| Đường dẫn | Lý do loại bỏ |
|---|---|
| `src/components/common/StatusBadge.jsx` | Component chết, 0 tham chiếu (`AdminAnnouncementsPage.jsx` dùng hàm nội bộ riêng). |
| `src/components/layout/OperationsNav.jsx` | Component legacy không còn được import ở bất kỳ đâu. |
| `src/components/warehouse/AddColumnModal.jsx` | Đã được thay thế bởi `GridAddColumnModal.jsx`, 0 tham chiếu. |
| `src/components/warehouse/RecordDetailModal.jsx` | Đã được thay thế bởi `RecordDetailDrawer.jsx`, 0 tham chiếu. |
| `src/hooks/useMasterData.js` | Custom hook không còn nơi nào import. |
| `src/styles/App.css` | Stylesheet mặc định của Vite template, không được import. |
| `src/styles/Profile.css` | Stylesheet cũ không còn được import. |
| `src/styles/Register.css` | Stylesheet cũ không còn được import (trang Register dùng `Auth.css`). |
| `src/assets/hero.png` | Tài nguyên mẫu Vite mặc định, 0 tham chiếu. |
| `src/assets/react.svg` | Tài nguyên mẫu Vite mặc định, 0 tham chiếu. |
| `src/assets/vite.svg` | Tài nguyên mẫu Vite mặc định, 0 tham chiếu. |
| `src/assets/images/LG-Innotek.png` | Logo cũ không còn được sử dụng. |
| `src/assets/images/lg.svg` | Logo cũ không còn được sử dụng. |
| `src/assets/images/LG_Innotek_logo.webp` | Logo cũ không còn được sử dụng. |
| `public/favicon.svg` | Favicon mẫu mặc định không dùng (`index.html` dùng `src/assets/images/lg.png`). |
| `public/icons.svg` | Icon sprite mẫu mặc định không dùng. |
| `scripts/test-column-sort-filter-fix.js` | Script test nháp cho 1 bug cũ (tự copy-paste hàm, không import từ `src/`). |
| `scripts/test-edit-grid-filter.js` | Script test nháp copy-paste logic lọc/sort, không gắn với test runner. |
| `scripts/test-lab-grid-perf-sort.js` | Script benchmark/test nháp copy-paste, không import từ `src/`. |
| `scripts/` *(thư mục)* | Rỗng sau khi xóa 3 file test nháp ở trên. |

### 2.2. Backend (`faca-library-backend/`) & Root
| Đường dẫn | Lý do loại bỏ |
|---|---|
| `src/assets/images/LG_Innotek_logo_transparent.png` | Ảnh không còn tham chiếu ở bất kỳ file nào. |
| `src/assets/images/LG_Innotek_logo.webp` | Ảnh không còn tham chiếu (chỉ xuất hiện trong comment). |
| `src/assets/lg.png` | Trùng lặp với `src/assets/images/lg.png` mà `mailer.js` đang sử dụng. |
| `Microsoft/` *(ở root `d:\faca-library\`)* | Thư mục cache `PowerShell/ModuleAnalysisCache` phát sinh ngoài ý muốn trên Windows. |

---

## 3. Sơ đồ kiến trúc thư mục mới

### 3.1. Backend (`faca-library-backend/`)
```text
faca-library-backend/
├── docs/                       # Tài liệu thiết kế CSDL & View
├── scripts/                    # Script kiểm thử tích hợp (check*.js), import MBOM, schema tham khảo
├── sql/                        # Migration SQL & quy trình ELT (sql/elt/)
├── test/                       # Bộ unit test chính thức (node --test, 17/17 pass)
└── src/
    ├── server.js               # Entry point Express, middleware, mount routes, schema init & cron
    ├── config/                 # Cấu hình kết nối SQL Server & bootstrap schema lõi (db.js)
    ├── routes/                 # Định nghĩa endpoint REST API (chỉ định tuyến, không chứa logic nặng)
    ├── controllers/            # Xử lý request/response (đã bổ sung exportController.js)
    ├── services/               # Nghiệp vụ lõi, đồng bộ ELT/Lab/Warehouse, AI assistant, masterDataService.js
    ├── middlewares/            # Xác thực JWT, phân quyền RBAC, rate limiter
    ├── utils/                  # Formatter, DB helpers, mailer, pagination, roles
    ├── sql/                    # Schema khởi tạo MBOM đọc trực tiếp lúc startup
    ├── assets/images/          # Tài nguyên ảnh chuẩn dùng cho email & xuất Excel (lg.png, LG_Innotek_logo.png)
    └── uploads/                # Tệp người dùng tải lên (avatar, banner, cover)
```

### 3.2. Frontend (`faca-library-frontend/`)
```text
faca-library-frontend/
├── index.html                  # HTML gốc (trỏ favicon tới src/assets/images/lg.png)
├── vite.config.js              # Cấu hình Vite, manualChunks & proxy /api
└── src/
    ├── main.jsx                # Entry point React, QueryClientProvider, i18n, DOM translator
    ├── App.jsx                 # Khai báo Router, lazy pages & route guards
    ├── context/                # Global React Context (AuthContext)
    ├── hooks/                  # Custom hooks nghiệp vụ (admin, audit, lab, leftover, warehouse, operations...)
    ├── services/               # Axios apiClient & các domain API services, authUtils, translator
    ├── i18n/                   # Từ điển đa ngôn ngữ (vi.js, en.js, ko.js)
    ├── utils/                  # Tiện ích thuần (formatters, exportToExcel, filterHelpers, vnDateTime...)
    ├── styles/                 # CSS theo module/layout (index.css, Operations.css, Home.css, Pages.css...)
    ├── assets/images/          # Logo dùng chung (lg.png)
    ├── components/
    │   ├── admin/              # Thành phần quản trị user & crop banner
    │   ├── audit/              # Bảng & modal lịch sử audit (đã chuẩn hóa lowercase)
    │   ├── common/             # UI tái sử dụng toàn app (DataTable, CommandPalette, ErrorBoundary, Toast...)
    │   ├── home/               # Thành phần trang chủ (HeroSlider, QuickActions, Announcements...)
    │   ├── lab/                # Cấu hình & toolbar module Lab
    │   ├── layout/             # Khung bố cục (Header, Footer, NotificationBell, OperationsPage)
    │   ├── leftover/           # Cấu hình & toolbar module Leftover
    │   ├── npi/                # Cấu hình & thanh tổng hợp số lượng NPI
    │   ├── profile/            # Giao diện hồ sơ người dùng (EnterpriseProfileView)
    │   ├── slides/             # Trình xem PDF/Slide (PdfViewer)
    │   └── warehouse/          # DataGrid, bộ lọc cột, drawer chi tiết & các modal kho
    └── pages/
        ├── Home.jsx, ErrorReportsPage.jsx, SlideSearchPage.jsx, HelpCenterPage.jsx, NotFoundPage.jsx
        ├── admin/              # Quản trị hệ thống (Dashboard, RoleRequests, Banners, Announcements)
        ├── auth/               # Đăng nhập, Đăng ký, Quên/Đặt lại mật khẩu
        ├── warehouse/          # Xem/Sửa kho, Lots, ImportLots, MBOM, AuditLog, Transactions, Phiếu kho
        ├── npi/                # Duyệt phiếu NPI (PM, Warehouse) & Lịch sử cấp liệu NPI
        ├── lab/                # Xem/Quản lý dữ liệu Lab & Điều phối nhặt mẫu Lab
        ├── leftover/           # Xem/Quản lý dữ liệu Leftover Y26-Y27
        ├── operations/         # MyWorkspace, Analytics, SampleProfile
        └── profile/            # Profile, UserProfilePage, RoleRequestPage
```

*(Lưu ý Git trên Windows: Do môi trường sandbox khóa ghi `.git/index.lock`, các thao tác đổi tên/di chuyển đã được thực hiện trực tiếp trên hệ thống tệp — bao gồm đổi tên 2 bước `Audit` → `audit_tmp` → `audit` để cập nhật đúng chữ thường trên NTFS. Khi commit, bạn chỉ cần chạy `git add -A` và kiểm tra `git status`.)*

---

## 4. Tóm tắt tối ưu comment & đường dẫn

- **Đồng bộ đường dẫn & đặt tên:**
  - Sửa bug ngầm về đường dẫn logo ở Backend: `mailer.js` trước đây tìm `src/assets/images/LG_Innotek_logo.png` nhưng file lại nằm ở `src/assets/LG_Innotek_logo.png`. Sau khi gom về `src/assets/images/` và cập nhật `npiExcelExportService.js`, cả email OTP lẫn file Excel NPI đều dùng chung một nguồn ảnh hợp lệ.
  - Chuẩn hóa `masterData.service.js` → `masterDataService.js` và `components/Audit/` → `components/audit/`.
  - Tách hoàn toàn handler xuất Excel từ `exportRoutes.js` sang `exportController.js`.
  - Cập nhật đồng bộ 141 đường dẫn `import` trên 27 file Frontend sau khi phân nhóm `src/pages/` và chuyển `OperationsPage.jsx` về `src/components/layout/`.
- **Tinh giản comment & log:**
  - Lược bỏ các dòng banner phân cách ASCII dài (`// ========`, `// --------`) ở `server.js`, `stagingDataController.js`, `mbomController.js`, `importService.js`, `bulkSaveService.js`, `useAdminUserTable.js` và 36 comment JSX lặp lại hiển nhiên trong `App.jsx`.
  - Giữ lại đầy đủ các comment có giá trị kỹ thuật cao (mapping cột Excel `A..H`, `I..Q`, `V..AD` trong `mbomController.js`; bảng ánh xạ RBAC và lưu ý chữ hoa `'WareHouse'` trong `authUtils.js`; lý do giữ `AuthenticatedAssistant` mounted trên SPA trong `App.jsx`; giới hạn 25.000 dòng xuất Excel trong `exportController.js`).
  - Xóa 5 `console.log` debug ở `assistantController.js` & `assistantService.js`, giữ nguyên `console.error` / `console.warn`.

---

## 5. Đánh giá hiện trạng & Đề xuất nâng cấp

### 5.1. Hiệu năng (Performance)

| Mức độ | Hạng mục & Vị trí thực tế | Đánh giá & Đề xuất cải thiện |
|---|---|---|
| **Cao** | **Preload thừa chunk lớn trên trang đầu** — `faca-library-frontend/vite.config.js` (`manualChunks`) & `dist/index.html` | `vendor-antd` (**1.19 MB / 377 kB gzip**) và `vendor-pdf` (**431 kB / 129 kB gzip**) đang bị `<link rel="modulepreload">` ngay khi tải trang đầu dù phần lớn trang không dùng PDF viewer hoặc toàn bộ AntD. **Đề xuất:** Kiểm tra nguồn import tĩnh kéo `antd`/`pdfjs-dist` vào entry chunk (`index.js` 316 kB), chuyển `PdfViewer` sang dynamic import hoàn toàn và chỉ import icon/component AntD thực sự cần. |
| **Trung bình** | **DOM Translator chạy `MutationObserver` toàn cục** — `src/main.jsx:20` (`startDomTranslation()`) & `src/services/domTranslator.js` | Theo dõi toàn bộ DOM tree có thể gây overhead render khi bảng lớn (`WarehouseDataGrid.jsx`, `LabPickingManager.jsx`) cập nhật hàng trăm ô. **Đề xuất:** Tạm dừng observer hoặc gắn `data-no-translate` cho vùng lưới dữ liệu số/mã vật tư và bảng lớn. |
| **Trung bình** | **Giới hạn payload 64MB áp dụng toàn cục** — `faca-library-backend/src/server.js:58-59` | `express.json({ limit: '64mb' })` áp cho mọi endpoint API, tăng nguy cơ tốn RAM khi có request lớn bất thường. **Đề xuất:** Hạ mặc định toàn cục xuống `2mb`–`5mb`, chỉ nâng lên `64mb` riêng cho các route bulk-save / export Excel. |
| **Thấp** | **Stylesheet dung lượng lớn** — `src/styles/Operations.css` (3.244 dòng), `Home.css` (2.123 dòng), `Pages.css` (1.310 dòng) | Tổng CSS biên dịch ~226 kB chưa tối ưu tái sử dụng. **Đề xuất:** Tách CSS theo từng trang lazy hoặc di chuyển dần sang utility class của Tailwind CSS v4. |

### 5.2. Giao diện & Trải nghiệm (UI/UX)

| Mức độ | Hạng mục & Vị trí thực tế | Đánh giá & Đề xuất cải thiện |
|---|---|---|
| **Cao** | **Pha trộn 3 hệ thống styling** — Tailwind CSS v4 + Ant Design v6 + CSS thủ công (`Operations.css`, `Pages.css`, `Auth.css`) + inline style (`App.jsx:61-68`) | Dễ gây lệch token màu sắc, khoảng cách, z-index giữa modal tự viết (`ModalShell.jsx`) và modal/popover của AntD. **Đề xuất:** Chuẩn hóa Design Tokens chung (CSS variables + Tailwind theme) và thống nhất một bộ component Modal/Drawer/EmptyState duy nhất. |
| **Trung bình** | **Trang giao diện quá lớn (God Pages)** — `SlideSearchPage.jsx` (1.356 dòng), `LabPickingManager.jsx` (1.150 dòng), `NpiWarehouseConfirmPage.jsx` (999 dòng), `NpiRequestHistoryPage.jsx` (965 dòng), `InventoryTransactionsPage.jsx` (963 dòng) | Gộp filter, bảng, nhiều modal và logic gọi API trong 1 file khiến trải nghiệm loading/error/empty state thiếu đồng nhất. **Đề xuất:** Tách thành các sub-component (`*FilterBar`, `*Table`, `*ActionModal`) và dùng chung component `EmptyState` / `ErrorState`. |
| **Thấp** | **Chuỗi hiển thị cứng tiếng Việt xen lẫn i18n** — `App.jsx:54` (`"Đang tải trang..."`), thông báo lỗi trả về từ Backend (`server.js`, `exportController.js`) | Frontend đã có đầy đủ `i18n/vi.js`, `en.js`, `ko.js` nhưng một số fallback text và thông báo lỗi API vẫn cứng tiếng Việt. **Đề xuất:** Trả mã lỗi (`errorCode`) từ Backend và map qua `t()` ở Frontend. |

### 5.3. Dữ liệu & Database (Data)

| Mức độ | Hạng mục & Vị trí thực tế | Đánh giá & Đề xuất cải thiện |
|---|---|---|
| **Cao** | **Chạy DDL `ensure*Schema()` mỗi lần khởi động server** — `faca-library-backend/src/server.js:162-188` | Khởi động chạy đồng thời 9 hàm kiểm tra/tạo bảng và `ALTER TABLE` trực tiếp trên DB production, dễ gây lock table hoặc sai lệch schema nếu chạy nhiều instance. **Đề xuất:** Chuyển sang công cụ migration có phiên bản (versioned migrations table) chạy tách biệt trong bước deploy, không chạy DDL lúc boot app. |
| **Trung bình** | **Truy vấn SQL động phức tạp tập trung trong controller lớn** — `stagingDataController.js` (2.012 dòng), `pickingRequestController.js` (1.642 dòng), `npiRequestController.js` (1.150 dòng) | Khó kiểm soát execution plan, dễ phát sinh table scan hoặc N+1 khi lọc đa cột trên bảng staging lớn. **Đề xuất:** Tách tầng Repository/Query Builder riêng, rà soát execution plan và bổ sung covering index cho các cột hay lọc/sort (`Status`, `CreatedAt`, `ModuleType`). |
| **Trung bình** | **Quản lý cache phía Client chưa đồng nhất** — `src/main.jsx` (TanStack Query) vs các hook fetch thủ công (`useWarehouseRows.js`, `useStagingSources.js`, `SlideSearchPage.jsx`) | Một phần app dùng React Query (có cache 30s, deduplicate request), phần còn lại dùng `useState` + `useEffect` thủ công nên dễ gọi lại API thừa khi chuyển tab. **Đề xuất:** Chuyển dần các hook đọc dữ liệu sang `useQuery` và đồng bộ `invalidateQueries` sau các thao tác ghi. |

### 5.4. Kiến trúc & Bảo mật (Architecture & Security)

| Mức độ | Hạng mục & Vị trí thực tế | Đánh giá & Đề xuất cải thiện |
|---|---|---|
| **Cao** | **Fallback `JWT_SECRET` cứng trong mã nguồn** — `faca-library-backend/src/middlewares/authMiddleware.js:3-6` | Nếu thiếu biến môi trường `JWT_SECRET`, server vẫn khởi động với secret mặc định `'super_secret_key_faca_library'`. **Đề xuất:** Fail-fast (throw error / `process.exit(1)`) ngay lúc boot nếu thiếu `JWT_SECRET` ở môi trường `production`. |
| **Cao** | **CORS mở toàn bộ origin (`*`)** — `faca-library-backend/src/server.js:46` | `app.use(cors())` cho phép mọi domain gọi API. **Đề xuất:** Cấu hình whitelist `origin` qua biến môi trường `CORS_ORIGINS`. |
| **Cao** | **Truyền JWT qua query string `?token=...`** — `faca-library-backend/src/middlewares/authMiddleware.js:52-60` | Token trên URL dễ bị lộ qua lịch sử trình duyệt, log reverse proxy và header `Referer`. **Đề xuất:** Thay thế bằng signed URL ngắn hạn (hết hạn sau 1–5 phút, giới hạn đúng `fileId`) hoặc `HttpOnly; SameSite=Lax` cookie cho endpoint tải ảnh/PDF. |
| **Trung bình** | **Thiếu rate limit cho `/login`, `/register` & lộ thông tin ở `/api/test-db`** — `src/routes/authRoutes.js`, `src/server.js:115-133` | Hiện chỉ giới hạn tần suất cho `/forgot-password` và `/reset-password`; endpoint `/api/test-db` không cần auth và trả về `@@VERSION` của SQL Server. **Đề xuất:** Bổ sung rate limiter cho `/login` và `/register`; tắt hoặc yêu cầu quyền Admin cho `/api/test-db` trên production. |
| **Trung bình** | **Controller phình to & thiếu lớp validation đầu vào tập trung** — `stagingDataController.js`, `pickingRequestController.js`, `npiRequestController.js` | Nhiều controller dài >1.000 dòng, tự kiểm tra `req.body` thủ công rải rác. **Đề xuất:** Tách lớp Service nghiệp vụ riêng và áp dụng schema validation tập trung (`zod` hoặc `joi`) dưới dạng Express middleware trước khi vào controller. |

# BÁO CÁO KIỂM THỬ CHỨC NĂNG, BẢO MẬT & HIỆU NĂNG (QA, SECURITY & PERFORMANCE REPORT)

**Dự án:** FACA Library / FACTS (`d:\faca-library`)  
**Môi trường kiểm thử:**
- **Frontend:** `http://localhost:5173` (Vite Dev Server — Chrome Headless CDP, cache disabled)
- **Backend:** `http://localhost:5000` (Node.js / Express + SQL Server)
- **Tài khoản kiểm thử:** Admin (`admin@gmail.com`) & User thường (`test1@lginnotek.com`)
- **Nguyên tắc an toàn:** 100% kiểm thử chỉ đọc / không làm thay đổi dữ liệu thật trong CSDL, không sửa mã nguồn dự án, không để lại script tạm trong workspace.

---

## TÓM TẮT ĐIỀU HÀNH (EXECUTIVE SUMMARY)

| Hạng mục | Kết quả tổng quan | Điểm nổi bật / Cảnh báo chính |
|---|---|---|
| **1. Chức năng (Functional & UI)** | **ĐẠT (PASS)** | 8/8 trang chính hiển thị ổn định, **0 `console.error`**, **0 uncaught exception**, **0 lỗi API 4xx/5xx**, **0 ảnh hỏng**. Đăng nhập đúng/sai và xác thực JWT hoạt động đúng. |
| **2. Bảo mật (Security Audit)** | **CẦN KHẮC PHỤC (3 Cao, 5 TB)** | Phát hiện 2 API nội bộ thiếu xác thực (`GET /api/inventory/list`, `GET /api/test-db`), `POST /api/upload` chấp nhận scheme `javascript:`, thiếu toàn bộ HTTP Security Headers, `JWT_SECRET` có fallback cứng, CORS `*`, truyền JWT qua `?token=`, và **1 Critical + 9 High** lỗ hổng thư viện ở Backend (`npm audit`). |
| **3. Hiệu năng (Performance)** | **KHÁ (2 API cần tối ưu)** | 16/18 API Backend phản hồi **Tốt (< 200ms)**; 1 API **Chậm (> 500ms)** là `GET /api/mbom/items` (**599.8 ms**) do correlated subquery N+1; 1 API **Trung bình** là `GET /api/warehouse/inventory-lots` (**474.8 ms**) do pivot view + `OPTION (RECOMPILE)`. Frontend tải nhanh trên local (144–229 ms) nhưng tải nhiều request (63–98 req) và nặng chunk `vendor-antd` (1.19 MB prod / 28.8 MB dev). |

---

## PHẦN 1: KIỂM THỬ CHỨC NĂNG (FUNCTIONAL TESTING)

### 1.1. Kiểm thử API cốt lõi (Auth, Read, Filter, Search, Export)

| Nhóm kiểm thử | Kịch bản | HTTP Status | Kết quả |
|---|---|---|---|
| **Đăng nhập sai mật khẩu** | `POST /api/auth/login` (`admin@gmail.com` / sai mật khẩu) | `401` | **PASS** — Trả JSON `{ message: "Email hoặc mật khẩu không chính xác." }`, không lộ stack trace. |
| **Đăng nhập Admin** | `POST /api/auth/login` (`admin@gmail.com`) | `200` | **PASS** — Trả JWT token hợp lệ, `role: Admin`. |
| **Đăng nhập User thường** | `POST /api/auth/login` (`test1@lginnotek.com`) | `200` | **PASS** — Trả JWT token hợp lệ, `role: User`, `user_id: 3`. |
| **Xác thực phiên (`/api/auth/me`)** | Token hợp lệ / Token giả mạo / Không gửi token | `200` / `401` / `401` | **PASS** — Chặn đúng mọi token không hợp lệ hoặc thiếu token. |
| **Đọc & Phân trang dữ liệu** | Dashboard, Banners, Announcements, Notifications, Warehouse Sources, Inventory Lots, Transactions, Audit Logs, NPI Requests, Picking Requests, MBOM, Reports, Operations Analytics, Admin Users | `200` | **PASS** — Toàn bộ trả cấu trúc JSON chuẩn `{ success: true, ... }`. |
| **Tìm kiếm Slide** | `GET /api/slides/search?keyword=camera&page=1&limit=20` | `200` | **PASS** — Trả kết quả tìm kiếm hợp lệ (18.33 KB). |
| **Xuất file Excel** | `POST /api/export/excel` (50 dòng dữ liệu mẫu) | `200` | **PASS** — Trả binary `.xlsx` hợp lệ (7.67 KB), đúng header `Content-Disposition`. |
| **Xử lý JSON lỗi cú pháp** | `POST /api/auth/login` với body `{bad json` | `400` | **PASS** — Trả JSON sạch, không lộ stack trace. |

### 1.2. Kiểm thử Giao diện & Luồng chính (UI & E2E Smoke Test — Headless Chrome)

Đã đăng nhập bằng tài khoản Admin và mở trực tiếp 8 route cốt lõi (kiểm tra render, Console, Network và thẻ `<img>`):

| STT | Route | Render OK | `console.error` / Exception | Request 4xx/5xx | Ảnh hỏng (`naturalWidth=0`) | Kết luận |
|---|---|---|---|---|---|---|
| 1 | `/` (Home) | Có | 0 | 0 | 0 | **PASS** |
| 2 | `/warehouse` (Warehouse Viewer) | Có | 0 | 0 | 0 | **PASS** |
| 3 | `/warehouse/inventory-lots` | Có | 0 | 0 | 0 | **PASS** |
| 4 | `/warehouse/transactions` | Có | 0 | 0 | 0 | **PASS** |
| 5 | `/warehouse/audit` | Có | 0 | 0 | 0 | **PASS** |
| 6 | `/mbom-management` | Có | 0 | 0 | 0 | **PASS** |
| 7 | `/search` (Slide Search) | Có | 0 | 0 | 0 | **PASS** |
| 8 | `/admin` (Admin Dashboard) | Có | 0 | 0 | 0 | **PASS** |

---

## PHẦN 2: KIỂM THỬ BẢO MẬT (SECURITY AUDIT)

### 2.1. Xác thực & Phân quyền (Auth, RBAC & IDOR)

- **Kiểm tra truy cập không có token (Unauthenticated Access):**
  - **Đạt (chặn 401):** `/api/users`, `/api/admin/users`, `/api/dashboard/summary`, `/api/warehouse/sources`, `/api/npi-requests`, `/api/operations/analytics`, `/api/reports`, `/api/slides/search`, `/api/announcements`.
  - **Lỗ hổng [CAO] — `GET /api/inventory/list` không có `authMiddleware`:**
    - Vị trí: `faca-library-backend/src/routes/inventoryListRoutes.js:11`.
    - Thực nghiệm: Gọi `GET /api/inventory/list?page=1&limit=5` **không gửi token** vẫn trả **HTTP 200 (1.63 KB dữ liệu tồn kho thật)**.
  - **Lỗ hổng [TRUNG BÌNH] — `GET /api/test-db` công khai lộ phiên bản SQL Server:**
    - Vị trí: `faca-library-backend/src/server.js:115-133`.
    - Thực nghiệm: Gọi không cần token trả **HTTP 200**, lộ `@@VERSION` (phiên bản SQL Server, bản vá, OS host).
  - *(Lưu ý: `GET /api/banners` trả 200 không cần token — chấp nhận được nếu banner trang chủ là công khai, nhưng nên cân nhắc gắn `authMiddleware` nếu toàn hệ thống là nội bộ.)*
- **Kiểm tra leo thang đặc quyền (Privilege Escalation — RBAC):**
  - Dùng token User thường (`test1@lginnotek.com`, `role_id = 6`) gọi 6 endpoint quản trị / vận hành:
    - `GET /api/admin/users` → **403 Forbidden** (PASS)
    - `GET /api/role-requests/all` → **403 Forbidden** (PASS)
    - `GET /api/operations/analytics` → **403 Forbidden** (PASS)
    - `GET /api/inventory/workbook/template` → **403 Forbidden** (PASS)
    - `POST /api/announcements` → **403 Forbidden** (PASS)
    - `DELETE /api/users/999999` → **403 Forbidden** (PASS)
  - **Đánh giá:** Cơ chế `requireAdmin` / `requireRoles` / `requireWarehouseLab` hoạt động tốt.
- **Kiểm tra IDOR / Lộ thông tin hồ sơ người dùng (`GET /api/users` & `GET /api/users/:id`):**
  - Thực nghiệm: User thường (`user_id = 3`) gọi `GET /api/users` nhận được danh sách 6 tài khoản và gọi `GET /api/users/12` trả **HTTP 200** với đầy đủ các trường `email`, `employee_code`, `department`, `role_id`, `status`, `created_at`, `last_login_at`.
  - **Đánh giá [THẤP / CẦN RÀ SOÁT]:** Nếu tính năng "Tìm kiếm Người dùng nội bộ" trên Header yêu cầu xem hồ sơ đồng nghiệp thì `full_name`, `department`, `avatar_url` là hợp lệ; tuy nhiên không nên trả `last_login_at`, `status` hoặc toàn bộ danh sách khi không có từ khóa tìm kiếm cho vai trò User thường.
- **Cấu hình JWT [CAO]:**
  - `faca-library-backend/src/middlewares/authMiddleware.js:3`: `JWT_SECRET` có giá trị fallback cứng `'super_secret_key_faca_library'` nếu thiếu biến môi trường.
  - `faca-library-backend/src/middlewares/authMiddleware.js:52`: `queryOrHeaderAuth` chấp nhận JWT qua query string `?token=...` (nguy cơ lộ token vào browser history, log proxy và `Referer` header).

### 2.2. Tiêm mã, Validation đầu vào & Upload/Download

- **SQL Injection (Tĩnh & Động):**
  - Đã quét toàn bộ câu truy vấn `.query(...)` trong `faca-library-backend/src/`. Các giá trị dữ liệu đầu vào đều sử dụng **parameterized query** (`request.input(...)`). Các phần ghép tên bảng/cột động trong `stagingDataController.js` (`columnName`, `dataType`, `source.table`) đều đi qua regex định danh `IDENT_RE` và whitelist `ALLOWED_TYPES` / bảng nguồn đăng ký.
  - Thực nghiệm động gửi ký tự đặc biệt `' " < > % _` vào `/api/slides/search` và `/api/warehouse/inventory-lots`: không phát sinh lỗi SQL hay lộ thông tin CSDL.
- **XSS (Frontend & Backend):**
  - Quét tĩnh toàn bộ `faca-library-frontend/src/`: **0 chỗ** sử dụng `dangerouslySetInnerHTML`, `.innerHTML`, `document.write`, `eval` hay `new Function`. React tự escape dữ liệu hiển thị.
  - **Lỗ hổng [TRUNG BÌNH] — Validation URL ở `POST /api/upload`:**
    - Vị trí: `faca-library-backend/src/controllers/uploadController.js:14-18`.
    - Thực nghiệm: Gửi `{ "url": "javascript:void(0)" }` trả **HTTP 200** và chấp nhận lưu URL. Do chỉ gọi `new URL(trimmedUrl)` mà không kiểm tra `protocol` phải là `http:` hoặc `https:`, nếu URL này được gắn vào `<a href>` sẽ tạo nguy cơ Stored XSS.
- **Upload / Download & Path Traversal:**
  - `userRoutes.js` & `bannerRoutes.js`: Multer kiểm tra MIME whitelist và giới hạn dung lượng (`10MB`), tên file sinh ngẫu nhiên (không dùng trực tiếp `originalname`).
  - `slideController.js`: `streamSlideFile` & `streamSlidePdf` tra cứu `fileId` đối chiếu trong CSDL (`findLibraryFile`) và kiểm tra đuôi `/\.pptx$/i`, chống được Path Traversal tùy ý.

### 2.3. HTTP Security Headers, CORS, Rate Limiting & Error Leakage

| Tiêu chí | Hiện trạng đo được từ `http://localhost:5000` | Đánh giá |
|---|---|---|
| `X-Powered-By` | `Express` *(chưa ẩn)* | **CHƯA ĐẠT** — Lộ framework backend. |
| `Content-Security-Policy` | *(Thiếu)* | **CHƯA ĐẠT** |
| `X-Content-Type-Options` | *(Thiếu)* | **CHƯA ĐẠT** (nên đặt `nosniff`) |
| `X-Frame-Options` | *(Thiếu)* | **CHƯA ĐẠT** (nên đặt `SAMEORIGIN`/`DENY`) |
| `Strict-Transport-Security` | *(Thiếu)* | **CHƯA ĐẠT** (bật khi chạy HTTPS/reverse proxy) |
| `Access-Control-Allow-Origin` | `*` *(mở toàn bộ origin)* | **CHƯA ĐẠT [CAO]** (`server.js:46`) |
| Rate Limiting `/api/auth/login` | Không có header `X-RateLimit-*` | **CHƯA ĐẠT [TRUNG BÌNH]** — Chỉ có rate limit cho `forgot-password` & `reset-password`, chưa có cho `login` & `register`. |
| Lộ Stack Trace / SQL Error | Không lộ (Global Error Handler trả JSON sạch) | **ĐẠT** |

### 2.4. Lỗ hổng phụ thuộc (`npm audit --omit=dev`)

- **Backend (`faca-library-backend`):** Tổng **19 lỗ hổng** (**1 Critical**, **9 High**, **9 Moderate**):
  - **[CRITICAL]** `proxy-addr` (`GHSA-jqcg-44mw-7w3h` — IP spoofing via IPv4-mapped IPv6 trust subnet; `fixAvailable: true`).
  - **[HIGH]** `body-parser` (`GHSA-27r3-jxmh-p828` — DoS via compressed request trailing bytes; `fixAvailable: true`).
  - **[HIGH]** `multer` (`GHSA-3pph-fpjx-jg34`, `GHSA-q7qp-rjg7-q26m` — DoS via orphaned disk writes / pending async fileFilter; `fixAvailable: true`).
  - **[HIGH]** `tedious` (`GHSA-2mw9-3rwf-qwcg` — Infinite Loop DoS; `fixAvailable: true`).
  - **[HIGH]** `xlsx` (`GHSA-4r6h-8v6p-xvw6` Prototype Pollution & `GHSA-5pgg-2g8v-p4x9` ReDoS; `fixAvailable: false` — thư viện SheetJS trên npm đã ngừng vá, khuyến nghị thay thế toàn bộ bằng `exceljs` vốn đã cài sẵn).
  - **[HIGH]** `exceljs` → `unzipper` (`GHSA-2756-j7rr-9464` Zip Slip), `@azure/identity` / `@azure/msal-node`, `brace-expansion`.
- **Frontend (`faca-library-frontend`):** Tổng **3 lỗ hổng** (**0 Critical**, **2 High**, **1 Moderate**):
  - **[HIGH]** `react-router` (`GHSA-2rq8-3rm6-2w8f`, `GHSA-qhgm-jj2j-75wj`; `fixAvailable: true`).
  - **[HIGH]** `follow-redirects` (`GHSA-q3jh-wrc6-jgq8`, `GHSA-8r9p-f939-6h3c`; `fixAvailable: true`).
  - **[MODERATE]** `react-router-dom` (qua `react-router`; `fixAvailable: true`).

---

## PHẦN 3: ĐO TỐC ĐỘ PHẢN HỒI (PERFORMANCE BENCHMARK)

### Bảng 1 — Tốc độ phản hồi API Backend *(lặp 5 lần / endpoint, có xác thực JWT Admin)*

*(Ngưỡng đánh giá: **Tốt** < 200ms, **Trung bình** 200–500ms, **Chậm** > 500ms)*

| STT | Method & Endpoint | Mô tả nghiệp vụ | HTTP Status | Min (ms) | Avg (ms) | P95 / Max (ms) | Payload (KB) | Đánh giá |
|---:|---|---|---:|---:|---:|---:|---:|---|
| 1 | `GET /api/auth/me` | Xác thực phiên hiện tại (JWT) | 200 | 1.9 | 2.7 | 3.7 / 3.7 | 0.48 | Tốt |
| 2 | `GET /api/mbom/models` | Danh sách Model MBOM | 200 | 2.2 | 3.6 | 7.1 / 7.1 | 0.08 | Tốt |
| 3 | `GET /api/notifications?limit=20` | Danh sách thông báo cá nhân | 200 | 3.4 | 3.8 | 4.2 / 4.2 | 8.57 | Tốt |
| 4 | `GET /api/banners` | Danh sách Hero Banner trang chủ | 200 | 3.2 | 3.9 | 4.3 / 4.3 | 4.38 | Tốt |
| 5 | `GET /api/admin/users?page=1&limit=20` | Quản lý danh sách người dùng (Admin) | 200 | 4.4 | 4.8 | 5.4 / 5.4 | 2.19 | Tốt |
| 6 | `GET /api/announcements` | Danh sách Thông báo nội bộ | 200 | 3.2 | 5.5 | 12.9 / 12.9 | 2.75 | Tốt |
| 7 | `GET /api/reports?category=All&page=1&pageSize=15` | Danh sách báo cáo lỗi PowerPoint | 200 | 3.3 | 5.5 | 11.1 / 11.1 | 11.27 | Tốt |
| 8 | `GET /api/npi-requests?page=1&pageSize=20` | Danh sách phiếu cấp liệu NPI | 200 | 5.9 | 10.0 | 25.2 / 25.2 | 13.05 | Tốt |
| 9 | `POST /api/export/excel` | Xuất file Excel (.xlsx) mẫu 50 dòng | 200 | 7.8 | 12.8 | 23.7 / 23.7 | 7.67 | Tốt |
| 10 | `GET /api/warehouse/picking-requests?page=1&limit=20` | Danh sách phiếu nhặt mẫu Lab | 200 | 3.2 | 17.0 | 61.3 / 61.3 | 0.14 | Tốt |
| 11 | `GET /api/dashboard/summary` | Tổng hợp KPI Dashboard trang chủ | 200 | 12.4 | 17.9 | 38.2 / 38.2 | 0.04 | Tốt |
| 12 | `GET /api/dashboard/stats` | Thống kê hệ thống Dashboard | 200 | 17.4 | 21.1 | 33.0 / 33.0 | 0.14 | Tốt |
| 13 | `GET /api/warehouse/audit-logs?page=1&limit=20` | Nhật ký chỉnh sửa dữ liệu kho (Audit) | 200 | 12.1 | 26.0 | 73.6 / 73.6 | 62.12 | Tốt |
| 14 | `GET /api/warehouse/inventory-transactions?page=1&limit=20` | Lịch sử giao dịch kho (phân trang) | 200 | 15.3 | 27.2 | 71.5 / 71.5 | 20.52 | Tốt |
| 15 | `GET /api/operations/analytics?days=30&group=all` | Phân tích vận hành 30 ngày | 200 | 15.7 | 31.6 | 84.8 / 84.8 | 0.33 | Tốt |
| 16 | `GET /api/slides/search?keyword=camera&page=1&limit=20` | Tìm kiếm nội dung slide PowerPoint | 200 | 25.7 | 33.4 | 52.2 / 52.2 | 18.33 | Tốt |
| 17 | `GET /api/warehouse/sources` | Danh sách nguồn dữ liệu Kho/Staging | 200 | 63.3 | 100.2 | 186.2 / 186.2 | 6.77 | Tốt *(cận ngưỡng)* |
| 18 | `GET /api/warehouse/inventory-lots?page=1&pageSize=20` | Danh sách lô tồn kho (phân trang) | 200 | 464.4 | 474.8 | 492.8 / 492.8 | 35.19 | **Trung bình** |
| 19 | `GET /api/mbom/items?page=1&limit=20` | Danh sách vật tư MBOM kèm gợi ý Lot | 200 | 573.2 | 599.8 | 614.2 / 614.2 | 18.75 | **Chậm** |

### Bảng 2 — Tốc độ tải trang Frontend *(lặp 5 lần / route trên `http://localhost:5173`, tắt cache trình duyệt)*

*(Lưu ý: Đo trên Vite Dev Server phục vụ module ESM chưa nén nên tổng dung lượng KB ở dev cao hơn production bundle; phần đánh giá phản ánh cả thời gian tải lẫn số lượng request/dung lượng tài nguyên.)*

| STT | Route | TTFB (ms) | DOM Ready (ms) | Full Load (ms) | Số lượng Request | Tổng dung lượng tải (KB) | Đánh giá |
|---:|---|---:|---:|---:|---:|---:|---|
| 1 | `/search` | 2 | 143 | 144 | 63 | 14,035.1 | Tốt (nhưng chunk PDF/AntD lớn) |
| 2 | `/warehouse/audit` | 2 | 145 | 146 | 75 | 11,409.3 | Tốt |
| 3 | `/admin` | 2 | 156 | 157 | 73 | 11,379.0 | Tốt |
| 4 | `/mbom-management` | 2 | 157 | 158 | 70 | 28,655.0 | **Trung bình** (tải nặng AntD + API chậm 600ms) |
| 5 | `/warehouse/inventory-lots` | 3 | 169 | 170 | 81 | 22,429.3 | **Trung bình** (tải nặng AntD + API 475ms) |
| 6 | `/warehouse/transactions` | 2 | 171 | 172 | 75 | 28,803.7 | **Trung bình** (tải nặng AntD 28.8 MB dev) |
| 7 | `/warehouse` | 3 | 183 | 184 | 98 | 11,751.0 | **Trung bình** (98 requests) |
| 8 | `/` (Home) | 2 | 227 | 229 | 91 | 11,573.6 | **Trung bình** (nhiều API & asset khởi tạo) |

---

## PHẦN 4: PHÂN TÍCH NGUYÊN NHÂN & PHƯƠNG ÁN TỐI ƯU

### 4.1. Truy vết nguyên nhân gốc rễ (Root Cause Analysis)

1. **`GET /api/mbom/items` chậm (~600 ms):**
   - **File/Hàm:** `faca-library-backend/src/controllers/mbomController.js` (`listItems`, dòng 208–224).
   - **Nguyên nhân:** Với mỗi dòng trong `TOP 100` của `dbo.MbomItems`, SQL thực thi một **correlated subquery** quét `dbo.InventoryLots` `LEFT JOIN dbo.Materials` kèm điều kiện `OR` không tận dụng được index (`m.MaterialName LIKE i.MaterialDescription OR i.MaterialDescription LIKE m.MaterialName`) và `ORDER BY il.StockQty DESC`. Điều này tạo ra tới 100 lượt quét bảng lồng nhau (N+1 trong SQL) cho mỗi request.
2. **`GET /api/warehouse/inventory-lots` mức Trung bình (~475 ms):**
   - **File/Hàm:** `faca-library-backend/src/controllers/warehouseDataController.js` (`getInventoryLotsPaginated`, dòng 228–250).
   - **Nguyên nhân:**
     - `countSql` luôn `LEFT JOIN` 4 bảng (`Projects`, `Builds`, `Materials`, `Vendors` với điều kiện `COALESCE(lot.VendorId, m.VendorId) = ven.VendorId` không SARGable) kèm `OPTION (RECOMPILE)` ngay cả khi người dùng không nhập bộ lọc nào.
     - `dataSql` truy vấn `SELECT v.*` từ view `dbo.vw_Web_Inventory_WithOutbounds` (chứa window function / pivot xuất kho) trên toàn bộ tập dữ liệu trước khi phân trang `OFFSET ... FETCH NEXT 20`, dẫn đến chi phí tính toán và payload (35.19 KB cho 20 dòng) đều cao.
3. **Bundle Frontend nặng & preload thừa trên các trang chính:**
   - **File:** `faca-library-frontend/vite.config.js` (`manualChunks`) và `dist/index.html`.
   - **Nguyên nhân:** `vendor-antd` (**1.19 MB / 377 kB gzip** ở production; kéo tổng dung lượng dev lên **28.8 MB** tại `/warehouse/transactions` và `/mbom-management`) cùng `vendor-pdf` (**431 kB / 129 kB gzip**) bị `<link rel="modulepreload">` ngay từ `index.html`, khiến người dùng phải tải sẵn cả 2 chunk rất lớn ngay cả trên các trang không dùng PDF hoặc Ant Design.
4. **Lỗ hổng bảo mật cấu hình & xác thực:**
   - Thiếu `authMiddleware` ở `inventoryListRoutes.js:11` và công khai `/api/test-db` ở `server.js:115`.
   - Chưa cài đặt `helmet` nên thiếu toàn bộ HTTP Security Headers và lộ `X-Powered-By: Express`; `cors()` mở `*`; `authRoutes.js` thiếu rate limiter cho `/login` & `/register`; `uploadController.js:15` thiếu kiểm tra protocol `http:/https:`; `authMiddleware.js:3` có fallback `JWT_SECRET` cứng và chấp nhận `?token=` trên URL.

### 4.2. Bảng đề xuất phương án tối ưu

| Hạng mục | Vấn đề cụ thể (File/API) | Giải pháp kỹ thuật đề xuất | Mức độ ưu tiên | Tác động kỳ vọng |
|---|---|---|---|---|
| **Bảo mật (Auth)** | `GET /api/inventory/list` không có xác thực (`src/routes/inventoryListRoutes.js:11`) | Thêm `authMiddleware` (và `requireRoles` nếu cần) vào route `/list`; tắt hoặc gắn `requireAdmin` cho `GET /api/test-db` (`src/server.js:115`). | **Cao** | Đóng hoàn toàn lỗ hổng rò rỉ dữ liệu tồn kho và thông tin SQL Server. |
| **Bảo mật (Config)** | `JWT_SECRET` fallback cứng (`authMiddleware.js:3`), CORS `*` (`server.js:46`), thiếu Security Headers | Bắt buộc fail-fast nếu thiếu `JWT_SECRET` trên production; giới hạn CORS qua `process.env.CORS_ORIGINS`; cài `helmet()` và `app.disable('x-powered-by')`. | **Cao** | Loại bỏ nguy cơ giả mạo JWT, clickjacking, MIME sniffing và lạm dụng cross-origin. |
| **Bảo mật (Deps)** | `npm audit`: 1 Critical (`proxy-addr`), 9 High BE (`multer`, `body-parser`, `tedious`, `xlsx`), 2 High FE (`react-router`, `follow-redirects`) | Chạy `npm audit fix` cho các gói có bản vá an toàn; thay thế thư viện `xlsx` (SheetJS không còn bản vá trên npm) bằng `exceljs` đang có sẵn trong `package.json`. | **Cao** | Giảm về 0 lỗ hổng Critical và loại bỏ phần lớn lỗ hổng High/DoS. |
| **Hiệu năng (SQL)** | `GET /api/mbom/items` chậm **599.8 ms** (`mbomController.js:208-224`) | Loại bỏ correlated subquery `LIKE` 2 chiều; tách truy vấn: lấy trước 20–100 `MbomItems` có phân trang (`OFFSET/FETCH`), sau đó query 1 lần `InventoryLots` theo danh sách `ConfigName` (`IN (...)`) hoặc dùng `OUTER APPLY` có index trên `(Config, StockQty)`. | **Cao** | Giảm thời gian phản hồi từ ~600ms xuống **< 40ms** (nhanh hơn ~15 lần). |
| **Hiệu năng (SQL)** | `GET /api/warehouse/inventory-lots` mất **474.8 ms** (`warehouseDataController.js:228-250`) | Khi không có filter, đếm trực tiếp `SELECT COUNT(1) FROM dbo.InventoryLots` (bỏ 4 `LEFT JOIN` và `OPTION (RECOMPILE)`); phân trang `LotRecordId` trên bảng gốc trước rồi mới `JOIN` sang view pivot để lấy đúng 20 dòng, đồng thời chọn cột cần thiết thay vì `SELECT v.*`. | **Cao** | Giảm thời gian phản hồi từ ~475ms xuống **< 80ms** và giảm ~40% dung lượng payload. |
| **Bảo mật (Validation)** | `POST /api/upload` chấp nhận `javascript:` URL (`uploadController.js:14-18`) & `/login` thiếu rate limit (`authRoutes.js`) | Kiểm tra `['http:', 'https:'].includes(parsed.protocol)` trong `uploadController.js`; gắn `rateLimiter` (vd: 10 lần/15 phút theo IP+email) cho `/api/auth/login` và `/api/auth/register`. | **Trung bình** | Chặn Stored XSS qua URL ảnh và chống brute-force mật khẩu. |
| **Bảo mật (Token)** | Truyền JWT qua query string `?token=` (`authMiddleware.js:52`) | Chuyển các endpoint xem ảnh/PDF slide sang signed URL ngắn hạn (TTL 2–5 phút, ký theo `fileId`) hoặc cookie `HttpOnly; SameSite=Lax`. | **Trung bình** | Ngăn rò rỉ JWT qua log truy cập, lịch sử trình duyệt và `Referer`. |
| **Hiệu năng (FE)** | `vendor-antd` (1.19 MB) & `vendor-pdf` (431 kB) bị preload ở `index.html` (`vite.config.js`) | Chỉ dynamic-import `PdfViewer` khi mở trang xem slide; rà soát các import kéo `antd` vào entry chunk; cấu hình `modulePreload: { resolveDependencies }` trong `vite.config.js` để không preload chunk nặng của trang con. | **Trung bình** | Giảm ~1.5 MB tải ban đầu trên trình duyệt (production), cải thiện FCP/LCP rõ rệt. |
| **Bảo mật (Privacy)** | `GET /api/users/:id` trả `last_login_at`, `status` cho mọi User thường (`userController.js`) | Phân tách DTO trả về theo vai trò: Admin nhận đầy đủ thông tin quản trị, User thường chỉ nhận trường hồ sơ công khai (`user_id`, `full_name`, `department`, `avatar_url`, `role_name`). | **Thấp** | Giảm thiểu lộ siêu dữ liệu tài khoản nội bộ theo nguyên tắc tối thiểu đặc quyền. |


---

## PHẦN 5: KẾT QUẢ SAU KHẮC PHỤC ĐỢT 1 (BẢNG SO SÁNH TRƯỚC & SAU)

Đợt 1 đã hoàn tất triển khai **7 bản vá bảo mật Backend**, **tối ưu 2 câu truy vấn SQL chậm** và **loại bỏ preload thừa của `vendor-antd` & `vendor-pdf` trên Frontend** (chưa chạy `npm audit fix` và chưa thay `xlsx` — để sang Đợt 2).

### 5.1. So sánh kết quả Bảo mật (Trước & Sau Đợt 1)

| Hạng mục bảo mật | Trước Đợt 1 | Sau Đợt 1 | Xác minh thực tế trên Local Server |
|---|---|---|---|
| `GET /api/inventory/list` không token | `200 OK` (lộ dữ liệu kho) | **`401 Unauthorized`** | **PASS** (có Bearer token trả `200 OK`) |
| `GET /api/test-db` không token | `200 OK` (lộ `@@VERSION`) | **`401 Unauthorized`** (chỉ mở non-prod + Admin, bỏ `@@VERSION`) | **PASS** (Admin gọi trả `200`, `hasSqlVersion: false`) |
| `JWT_SECRET` fallback cứng (`authMiddleware.js`, `authController.js`) | Có chuỗi fallback mặc định | **Đã xóa — fail-fast** khi thiếu `JWT_SECRET` | **PASS** (`npm test` 17/17 PASS) |
| HTTP Security Headers (`helmet` + `x-powered-by`) | `X-Powered-By: Express`, thiếu toàn bộ security headers | **`X-Powered-By` đã ẩn**, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Cross-Origin-Resource-Policy: cross-origin` | **PASS** (không chặn ảnh banner/slide/PDF) |
| Cấu hình CORS (`server.js`) | `Access-Control-Allow-Origin: *` | **Whitelist theo `CORS_ORIGINS`** (mặc định `localhost:5173, localhost:4173`) | **PASS** (`localhost:5173` → `200`, `evil.example.com` → `403`) |
| Rate Limiting `/api/auth/login` & `/register` | Không giới hạn | **15 request / 15 phút / IP** | **PASS** (`X-RateLimit-Limit: 15`) |
| Validation URL ở `POST /api/upload` | Chấp nhận `javascript:void(0)` (`200`) | **Chỉ chấp nhận `http:` / `https:`** | **PASS** (`javascript:void(0)` → `400`, `https://...` → `200`) |
| DTO hồ sơ `GET /api/users` & `GET /api/users/:id` (User thường) | Trả cả `status`, `is_active`, `created_at`, `last_login_at` | **Tách `formatPublicUser`**, ẩn toàn bộ trường quản trị nhạy cảm | **PASS** (User thường không thấy `status`/`last_login_at`/`created_at`) |

### 5.2. So sánh hiệu năng 2 API SQL chậm (lặp 5 lần / API)

| API Endpoint | Trước — Min / Avg / P95 (ms) | Sau — Min / Avg / P95 (ms) | Cải thiện (Avg) | Đối chiếu dữ liệu Snapshot |
|---|---|---|---|---|
| `GET /api/mbom/items?page=1&limit=20` | 573.2 / **599.8** / 614.2 *(Chậm)* | 36.9 / **44.1** / 58.8 *(Tốt)* | **Nhanh hơn 13.6 lần (-92.6%)** | **Khớp 100%** (100 dòng, mọi `SuggestedLotId` trùng khớp tuyệt đối) |
| `GET /api/warehouse/inventory-lots?page=1&pageSize=20` | 464.4 / **474.8** / 492.8 *(Trung bình)* | 167.0 / **203.0** / 298.8 *(Cận Tốt)* | **Nhanh hơn 2.3 lần (-57.2%)** | **Khớp 100%** (`totalItems: 3231`, 5 dòng đầu khớp từng trường) |

### 5.3. Tối ưu Preload Frontend & Benchmark bản Production (`vite preview --port 4173`, lặp 5 lần / route)

- Kiểm tra `faca-library-frontend/dist/index.html`: đã loại bỏ hoàn toàn `<link rel="modulepreload">` của `vendor-antd` (**1.19 MB**) và `vendor-pdf` (**431 kB**), chỉ còn preload `rolldown-runtime` và `vendor-react`.
- Kiểm thử Headless Chrome trên 8 route cốt lõi sau khi bật `helmet` & CORS whitelist: **8/8 trang render OK**, **0 `console.error`**, **0 lỗi 4xx/5xx**, **0 ảnh hỏng**.

| STT | Route | TTFB (ms) | DOM Ready (ms) | Full Load (ms) | Số lượng Request | Tổng dung lượng tải (KB) | Đánh giá (Production) |
|---:|---|---:|---:|---:|---:|---:|---|
| 1 | `/` (Home) | 1 | 85 | **86** | 44 | 656.7 | **Tốt** |
| 2 | `/warehouse` | 2 | 99 | **99** | 46 | 669.3 | **Tốt** |
| 3 | `/mbom-management` | 2 | 99 | **99** | 18 | 633.3 | **Tốt** |
| 4 | `/search` | 2 | 99 | **100** | 23 | 646.2 | **Tốt** |
| 5 | `/admin` | 1 | 108 | **109** | 24 | 641.1 | **Tốt** |
| 6 | `/warehouse/audit` | 1 | 138 | **138** | 29 | 645.1 | **Tốt** |
| 7 | `/warehouse/inventory-lots` | 1 | 166 | **167** | 31 | 654.3 | **Tốt** |
| 8 | `/warehouse/transactions` | 1 | 194 | **195** | 26 | 648.4 | **Tốt** |

### 5.4. Trạng thái kiểm thử tự động & build sau Đợt 1
- **Backend `npm test`:** **17/17 PASS** (1.38s).
- **Frontend `npm run lint` & `npm run build`:** **0 lỗi ESLint**, build thành công trong **1.83s**.


---

## PHẦN 6: KẾT QUẢ SAU KHẮC PHỤC ĐỢT 2 (NPM AUDIT, EXCELJS & SCOPED TOKEN)

Đợt 2 đã hoàn tất **gỡ bỏ hoàn toàn `xlsx` (SheetJS) chuyển sang `exceljs`**, **chạy `npm audit fix` an toàn (không `--force`) ở cả Backend & Frontend**, và **thay thế full-access JWT trong `?token=` bằng Short-lived Scoped Token (5 phút)**.

### 6.1. Thay thế hoàn toàn `xlsx` bằng `exceljs` (Backend)
- **Phạm vi:** Quét toàn bộ `faca-library-backend/` xác định duy nhất `src/controllers/mbomController.js` còn `require('xlsx')` (các module `exportController`, `importService`, `lotWorkbook`, `npiExcelExportService` vốn đã dùng `exceljs`).
- **Triển khai:**
  - Chuyển `importMbom` trong `src/controllers/mbomController.js` sang `ExcelJS.Workbook().xlsx.readFile(...)` kèm bộ chuẩn hóa ô `extractExcelCellValue` & `worksheetToMatrix` (xử lý đầy đủ `richText`, `formula.result`, `hyperlink`, `Date` → `YYYY-MM-DD`, bỏ qua dòng trống và bảo toàn đúng chỉ số cột 0-based cho `PART_NO_COLS` `I..Q` & `DESC_COLS` `V..AD`).
  - Gỡ bỏ `xlsx` khỏi `faca-library-backend/package.json` và `package-lock.json` (`npm uninstall xlsx`, xóa 8 gói phụ thuộc).
- **Xác minh:** `POST /api/export/excel` (`200`, 6.76 KB), `GET /api/inventory/workbook/template` (`200`, 6.67 KB), và bộ `npm test` (gồm 6 test round-trip Excel của `lotWorkbook.test.js`) đạt **17/17 PASS**.

### 6.2. So sánh lỗ hổng phụ thuộc (`npm audit --omit=dev`) Trước & Sau Đợt 2

| Thành phần | Mức độ | Trước Đợt 2 | Sau Đợt 2 | Ghi chú / Trạng thái |
|---|---|---:|---:|---|
| **Backend** (`faca-library-backend`) | **Critical** | 1 | **0** | Đã vá `proxy-addr` (`GHSA-jqcg-44mw-7w3h`). |
| **Backend** (`faca-library-backend`) | **High** | 9 | **2** | Đã vá/gỡ 7 gói High (`body-parser`, `multer`, `tedious`, `@azure/identity`, `@azure/msal-node`, `brace-expansion`, `xlsx`). Còn 2 cảnh báo High bậc 2 thuộc `exceljs → unzipper` (`GHSA-2756-j7rr-9464`). |
| **Backend** (`faca-library-backend`) | **Moderate** | 9 | **6** | Còn lại nằm hoàn toàn trong cây phụ thuộc bậc 2 của `exceljs` (`archiver`, `archiver-utils`, `glob`, `rimraf`, `uuid`, `zip-stream`). |
| **Backend — Tổng (prod)** | **Total** | **19** | **8** | **Giảm 58% tổng lỗ hổng, 0 Critical.** Không chạy `--force` vì npm sẽ hạ cấp phá vỡ API (`exceljs@4.4.0 → 1.7.0`). |
| **Frontend** (`faca-library-frontend`) | **Critical** | 0 | **0** | Sạch. |
| **Frontend** (`faca-library-frontend`) | **High** | 2 | **0** | Đã vá `react-router` và `follow-redirects`. |
| **Frontend** (`faca-library-frontend`) | **Moderate** | 1 | **0** | Đã vá `react-router-dom`. |
| **Frontend — Tổng (prod)** | **Total** | **3** | **0** | **100% sạch lỗ hổng ở Frontend.** |

### 6.3. Thu hẹp rủi ro truyền JWT qua `?token=` (Short-lived Scoped Token)
- **Backend:**
  - `src/middlewares/authMiddleware.js`:
    - `authMiddleware` (áp cho toàn bộ REST API) **chặn hoàn toàn** token có trường `purpose` (`401`).
    - Bổ sung `signScopedToken({ userId, purpose, fileId })` ký HS256 thời hạn **5 phút** (`purpose`: `'media'` hoặc `'sse'`, không kèm `role_id`/`email`) và `scopedQueryOrHeaderAuth(expectedPurpose, { checkFileId })` chỉ chấp nhận scoped token đúng `purpose` (từ chối full-access JWT trên query string và đối chiếu `fileId` nếu có).
  - `src/routes/authRoutes.js`: thêm `POST /api/auth/scoped-token` (yêu cầu Bearer JWT) để cấp token ngắn hạn cho Frontend.
  - `src/routes/notificationRoutes.js` (`/stream`) dùng `scopedQueryOrHeaderAuth('sse')`; `src/routes/slideRoutes.js` (`/image`, `/file`, `/pdf`) dùng `scopedQueryOrHeaderAuth('media', { checkFileId: true })`.
- **Frontend:**
  - `src/services/authService.js`: thêm `requestScopedToken(purpose, fileId)` có cache RAM 4 phút.
  - Cập nhật `src/components/layout/NotificationBell.jsx` (SSE) và `src/pages/SlideSearchPage.jsx` (Slide/PDF) dùng scoped token thay vì `localStorage.getItem('token')`.

### 6.4. Kết quả kiểm thử hồi quy & xác minh thực tế Đợt 2

| Kịch bản kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|
| Dùng scoped `media` token gọi REST API `GET /api/admin/users` | Chặn `401` | **`401 Unauthorized`** | **PASS** |
| Dùng scoped `sse` token gọi `GET /api/slides/pdf` | Chặn `401` | **`401 Unauthorized`** | **PASS** |
| Truyền full-access JWT qua `?token=` vào `GET /api/notifications/stream` | Chặn `401` | **`401 Unauthorized`** | **PASS** |
| Dùng `media` token gắn `fileId=fileA.pptx` gọi `fileId=fileB.pptx` | Chặn `403` | **`403 Forbidden`** | **PASS** |
| Kết nối SSE với scoped `sse` token hợp lệ | `200 text/event-stream` | **`200 text/event-stream; charset=utf-8`** | **PASS** |
| Headless Chrome trên `/` (SSE) & `/search` (Slide/PDF) | 0 lỗi console, 0 lỗi 4xx/5xx, 0 ảnh hỏng | **0 console error, 0 failed req, 0 broken img** | **PASS** |
| Backend `npm test` | 17/17 PASS | **17/17 PASS** (1.49s) | **PASS** |
| Frontend `npm run lint` & `npm run build` | 0 lỗi, build OK | **0 lỗi ESLint, build thành công (1.56s)** | **PASS** |

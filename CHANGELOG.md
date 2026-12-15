# FACTS · Nhật ký thay đổi

**Ngày 14/12/2026** · Mốc Git `58ab925` · Bản làm việc chưa commit

Đợt này tạo **28 file** (kể cả tài liệu này), chỉnh sửa **28 file** và bỏ theo dõi **19 file** trong Git. Phạm vi gồm Phase 1–5, năm hạng mục ưu tiên triển khai sau đó và script chạy dự án. Phase 6 không thuộc đợt này.

## Chạy dự án

Từ thư mục gốc, mở Git Bash và chạy một lệnh sau.

```bash
bash dev.sh
```

Cần có Node.js, npm, cấu hình môi trường và kết nối SQL Server cho backend. Khi mở dự án trên máy mới, dùng hai file `.env.example` làm mẫu để tạo `.env` tương ứng. Nhấn **Ctrl+C** để dừng.

## Những thay đổi người dùng có thể thấy

| Màn hình | Cách sử dụng |
|---|---|
| Trang chủ · `/` | Tab “Của tôi” chỉ lấy phiếu của tài khoản hiện tại. Nhấn cảnh báo tồn thấp để xem mọi lô có số lượng từ 0 đến 10. NPI quá 48 giờ được đánh dấu. |
| Việc của tôi · `/work` | Xem phiếu NPI, phiếu nhặt mẫu và hồ sơ FA theo quyền. Các cột tự phân nhóm theo hạn và trách nhiệm. Nhiệm vụ FA khớp theo mã nhân viên hoặc họ tên duy nhất trong số tài khoản đang hoạt động. |
| Phân tích FA · `/analytics` | Admin, PM, Kho và QA có thể lọc Lab hoặc LeftOver theo 7, 30, 90 hoặc 365 ngày. Chọn cột hoặc thanh trên biểu đồ để mở chi tiết. Xuất số liệu tổng hợp ra Excel. |
| Hồ sơ mẫu · `/samples` | Nhập Barcode hoặc VCM ID để xem từng hồ sơ, nguyên nhân, biện pháp, các mốc bàn giao và phiếu liên quan. Mã lô hoặc số phiếu dùng để tra giao dịch. Liên kết FACA mở tìm kiếm theo mã. |
| Tồn kho · `/warehouse/inventory-lots` | Nhấn mã lô hoặc nút “Truy vết vật tư”. Camera chỉ hiện khi trình duyệt hỗ trợ BarcodeDetector và quyền truy cập camera. |
| Nhập Excel · `/warehouse/import-lots` | Admin và Kho tải mẫu, xem trước, sửa hoặc loại dòng, kiểm tra lại và xác nhận nhập. |
| Nhặt mẫu và lịch sử giao dịch | Chọn, ghim, đổi độ rộng cột hoặc bật chế độ thu gọn. Tùy chọn được lưu trên trình duyệt theo tài khoản. |

### Quy tắc nhập kho bằng Excel

- Chỉ tạo lô mới. Chấp nhận một trang dữ liệu trong tệp `.xlsx` tối đa 5 MB, 10.000 dòng và 40 MB sau giải nén.
- Năm cột bắt buộc gồm `LotID`, `ProjectCode`, `MaterialID`, `Quantity` và `ReceivedDate`. Số lượng là số nguyên dương. Ngày dạng `YYYY-MM-DD` hoặc ngày Excel. Giữ mã có số 0 đầu ở dạng văn bản.
- Ba cột tùy chọn gồm `Location`, `BuildCode` và `ItemCategory`. Nhóm mặc định là `NVL`. Các nhóm khác gồm `SMT`, `TRAY` và `SPARE_PART`.
- Backend kiểm tra lại toàn bộ lô khi xác nhận. Nếu còn lỗi hoặc trùng mã, cả đợt sẽ không được ghi. Khi thành công, dùng mã `XLS-…` để tra giao dịch.
- Luồng này dùng `InventoryLots` và `InventoryTransactions`. Luồng import cũ vẫn phụ thuộc vào bảng `FileImportHistory` đang thiếu trên SQL Server cục bộ. Không thay đổi schema.

## Danh sách file theo phạm vi triển khai

Đường dẫn hiển thị trong bảng BE tính từ `faca-library-backend/`, bảng FE tạo mới tính từ `faca-library-frontend/`, bảng FE chỉnh sửa tính từ `faca-library-frontend/src/`. Nhấn tên file để mở mã nguồn.

### Tạo mới ở thư mục gốc

| File | Nội dung |
|---|---|
| [`dev.sh`](dev.sh) | Chạy FE và BE cùng lúc. Tự chạy `npm ci` cho dự án thiếu `node_modules`, dừng cả hai khi một tiến trình thoát hoặc khi nhấn Ctrl+C. |
| [`CHANGELOG.md`](CHANGELOG.md) | Ghi lại phạm vi thay đổi, cách kiểm tra và các giới hạn còn lại. |

### Tạo mới ở backend

| File | Nội dung |
|---|---|
| [`.env.example`](faca-library-backend/.env.example) | Liệt kê tên biến môi trường, để trống giá trị. |
| [`src/services/inventoryPolicy.js`](faca-library-backend/src/services/inventoryPolicy.js) | Dùng chung điều kiện tồn thấp từ 0 đến 10, tính cả hai đầu. |
| [`src/services/npiList.js`](faca-library-backend/src/services/npiList.js) | Lọc theo quyền, tìm kiếm, phân trang và tính số phiếu quá hạn 48 giờ. |
| [`src/services/pickingPolicy.js`](faca-library-backend/src/services/pickingPolicy.js) | Kiểm tra chuyển trạng thái, số lượng từng dòng, tổng xác nhận và dòng trùng. |
| [`src/services/operations.js`](faca-library-backend/src/services/operations.js)<br>[`src/routes/operationsRoutes.js`](faca-library-backend/src/routes/operationsRoutes.js) | Truy vấn SQL và cung cấp API cho công việc, phân tích FA và hồ sơ mẫu. |
| [`src/services/lotWorkbook.js`](faca-library-backend/src/services/lotWorkbook.js)<br>[`src/routes/lotWorkbookRoutes.js`](faca-library-backend/src/routes/lotWorkbookRoutes.js) | Tạo mẫu Excel, đọc tệp, kiểm tra dữ liệu và ghi lô mới cùng giao dịch nhập. |
| [`test/operations.test.js`](faca-library-backend/test/operations.test.js)<br>[`test/warehouse.test.js`](faca-library-backend/test/warehouse.test.js)<br>[`test/lotWorkbook.test.js`](faca-library-backend/test/lotWorkbook.test.js) | Kiểm thử quy tắc nghiệp vụ, xử lý lỗi kho và định dạng Excel. |
| [`scripts/checkOperations.js`](faca-library-backend/scripts/checkOperations.js)<br>[`scripts/checkNewFeatures.js`](faca-library-backend/scripts/checkNewFeatures.js) | Kiểm tra dữ liệu SQL và thử nhập lô trên bảng tạm. |

### Tạo mới ở frontend

| File | Nội dung |
|---|---|
| [`.env.example`](faca-library-frontend/.env.example) | Mẫu cấu hình FE không chứa giá trị thật. |
| [`src/components/layout/OperationsNav.jsx`](faca-library-frontend/src/components/layout/OperationsNav.jsx)<br>[`src/components/common/OperationsPage.jsx`](faca-library-frontend/src/components/common/OperationsPage.jsx)<br>[`src/styles/Operations.css`](faca-library-frontend/src/styles/Operations.css) | Thanh điều hướng theo quyền, khung trang, trạng thái tải và bố cục responsive. |
| [`src/hooks/useOperations.js`](faca-library-frontend/src/hooks/useOperations.js) | Tải và lưu đệm theo người dùng, vai trò, API và bộ lọc bằng React Query. |
| [`src/pages/MyWorkspace.jsx`](faca-library-frontend/src/pages/MyWorkspace.jsx) | Bảng công việc theo thời hạn, tìm kiếm, lọc và mở phiếu liên quan. |
| [`src/pages/Analytics.jsx`](faca-library-frontend/src/pages/Analytics.jsx) | KPI, biểu đồ, danh sách chi tiết và xuất Excel. |
| [`src/pages/SampleProfile.jsx`](faca-library-frontend/src/pages/SampleProfile.jsx) | Hồ sơ FA, lịch sử phiếu nhặt mẫu và giao dịch khớp mã. |
| [`src/pages/ImportLots.jsx`](faca-library-frontend/src/pages/ImportLots.jsx) | Tải mẫu, xem trước, sửa hoặc loại dòng, tải lỗi và xác nhận nhập. |
| [`src/components/common/DataTable.jsx`](faca-library-frontend/src/components/common/DataTable.jsx) | Lưu cột hiển thị, mật độ, độ rộng và cột ghim theo người dùng. |
| [`src/components/warehouse/TraceDrawer.jsx`](faca-library-frontend/src/components/warehouse/TraceDrawer.jsx)<br>[`src/components/warehouse/CodeCamera.jsx`](faca-library-frontend/src/components/warehouse/CodeCamera.jsx) | Tra cứu từ màn hình tồn kho bằng mã nhập tay, máy quét hoặc camera tương thích. |
| [`src/utils/commandPalette.js`](faca-library-frontend/src/utils/commandPalette.js) | Tách sự kiện mở tìm kiếm toàn hệ thống khỏi component React. |

### Chỉnh sửa ở thư mục gốc

| File | Nội dung |
|---|---|
| [`.gitignore`](.gitignore) | Bỏ qua `.env`, các biến thể và cache PDF. Cho phép theo dõi `.env.example`. |

### Chỉnh sửa ở backend

| File | Nội dung |
|---|---|
| [`package.json`](faca-library-backend/package.json) | Bổ sung lệnh `npm test` dùng Node test runner. |
| [`src/server.js`](faca-library-backend/src/server.js) | Đăng ký hai nhóm API `/api/operations` và `/api/inventory/workbook`. |
| [`src/controllers/dashboardController.js`](faca-library-backend/src/controllers/dashboardController.js)<br>[`src/routes/dashboardRoutes.js`](faca-library-backend/src/routes/dashboardRoutes.js) | Đếm lô tồn thấp trên toàn bộ dữ liệu qua `GET /api/dashboard/summary`. |
| [`src/controllers/warehouseDataController.js`](faca-library-backend/src/controllers/warehouseDataController.js) | Lọc `lowStock=1` và tính tổng theo cùng điều kiện với dashboard. |
| [`src/controllers/errorController.js`](faca-library-backend/src/controllers/errorController.js) | Hỗ trợ phân trang báo cáo FACA trên trang chủ và đếm báo cáo cập nhật trong 7 ngày. |
| [`src/controllers/inboundController.js`](faca-library-backend/src/controllers/inboundController.js) | Khóa dữ liệu lô trong giao dịch khi tìm lô để cộng tồn. |
| [`src/controllers/npiRequestController.js`](faca-library-backend/src/controllers/npiRequestController.js) | Kiểm tra PM được giao, chặn duyệt lặp, kiểm tra kết quả trừ kho và hoàn tác khi không đủ tồn. Không tự đổi lô nếu đã chỉ định mã. |
| [`src/controllers/pickingRequestController.js`](faca-library-backend/src/controllers/pickingRequestController.js) | Khóa phiếu khi cập nhật, giữ số lượng xác nhận bằng 0 khi bàn giao, tránh ghi lại giao dịch lúc hoàn tất. Thêm truy vết chính xác và liên kết lịch sử NPI. |

### Chỉnh sửa ở frontend

| File | Nội dung |
|---|---|
| [`App.jsx`](faca-library-frontend/src/App.jsx) | Gắn thanh điều hướng và bốn trang mới vào router. |
| [`pages/Home.jsx`](faca-library-frontend/src/pages/Home.jsx)<br>[`hooks/useHomeOperationalData.js`](faca-library-frontend/src/hooks/useHomeOperationalData.js)<br>[`components/home/HomeOperationsSection.jsx`](faca-library-frontend/src/components/home/HomeOperationsSection.jsx) | Chuyển sang React Query, dùng hàng đợi NPI theo tài khoản, phân trang phía BE, hiển thị SLA và liên kết cảnh báo tồn thấp. |
| [`pages/InventoryLotsPage.jsx`](faca-library-frontend/src/pages/InventoryLotsPage.jsx)<br>[`services/inventoryService.js`](faca-library-frontend/src/services/inventoryService.js) | Mở truy vết theo lô, lọc tồn thấp, nhớ bộ lọc trong phiên và truyền mã truy vết cho API. |
| [`pages/LabPickingManager.jsx`](faca-library-frontend/src/pages/LabPickingManager.jsx)<br>[`components/warehouse/InventoryTransactionsPage.jsx`](faca-library-frontend/src/components/warehouse/InventoryTransactionsPage.jsx) | Áp dụng bảng dùng chung cho Lab và LeftOver. Trang nhặt mẫu nhận từ khóa từ bảng công việc. |
| [`pages/NpiPmConfirmPage.jsx`](faca-library-frontend/src/pages/NpiPmConfirmPage.jsx)<br>[`pages/NpiWarehouseConfirmPage.jsx`](faca-library-frontend/src/pages/NpiWarehouseConfirmPage.jsx) | Nhận tham số `q` để lọc đúng số phiếu khi mở từ Việc của tôi. |
| [`components/common/CommandPalette.jsx`](faca-library-frontend/src/components/common/CommandPalette.jsx)<br>[`components/layout/HeaderUserSearch.jsx`](faca-library-frontend/src/components/layout/HeaderUserSearch.jsx) | Giới hạn kết quả tìm NPI phía BE, bỏ qua phản hồi cũ và dùng tiện ích mở tìm kiếm chung. |
| [`components/admin/BannerImageCropModal.jsx`](faca-library-frontend/src/components/admin/BannerImageCropModal.jsx)<br>[`pages/admin/AdminBannerManagement.jsx`](faca-library-frontend/src/pages/admin/AdminBannerManagement.jsx)<br>[`components/home/HeroSlider.jsx`](faca-library-frontend/src/components/home/HeroSlider.jsx)<br>[`components/layout/NotificationBell.jsx`](faca-library-frontend/src/components/layout/NotificationBell.jsx)<br>[`components/warehouse/MaterialIssuanceForm.jsx`](faca-library-frontend/src/components/warehouse/MaterialIssuanceForm.jsx)<br>[`utils/formatters.js`](faca-library-frontend/src/utils/formatters.js) | Điều chỉnh khởi tạo và dọn dẹp React Effect, phụ thuộc hook và biểu thức chính quy để xử lý lỗi lint. |

## Cấu hình và trạng thái Git

- Hai file `faca-library-backend/.env`, `faca-library-frontend/.env` và 17 PDF trong `faca-library-backend/tmp/pdf-cache/` đã được đưa vào vùng chờ commit để bỏ theo dõi. Hai file môi trường vẫn còn trên máy. Thao tác này không xóa dữ liệu trong lịch sử Git.
- Kho mã đã có thay đổi trước khi triển khai, gồm thông báo nội bộ, Assistant, slide, giao diện, bản dịch và các file khác. Danh sách trên chỉ ghi phần đã thực hiện trong đợt này. Một số file như `HomeOperationsSection.jsx` và `useHomeOperationalData.js` đã có sẵn nhưng chưa được Git theo dõi nên được xếp vào nhóm chỉnh sửa.
- Chưa commit, push hay triển khai lên production. Để xem riêng file đang chờ commit, dùng `git diff --cached --name-status`. Để xem cả file mới, dùng `git status --short`.

## Kiểm tra đã thực hiện

| Hạng mục | Kết quả và giới hạn |
|---|---|
| Backend | 17/17 test đạt. Bao gồm chuyển trạng thái, số lượng, phân trang, hoàn tác kho và đọc Excel. |
| SQL Server | Kiểm tra API đọc, tổng tồn thấp, phân tích, danh sách chi tiết và hồ sơ mẫu. Thử ghi lô và giao dịch trên bảng tạm. Chưa thử ghi đồng thời trên kho thật. |
| Frontend | Lint và build đạt. Vite còn cảnh báo gói Ant Design lớn hơn 500 kB. |
| Chrome | Dùng API giả để kiểm tra giao diện, gồm 5 màn hình ở kích thước 414 × 852. Chưa thử camera vật lý. |
| Script Bash | Thử trên Git Bash bằng hai tiến trình giả. Khi một tiến trình kết thúc, tiến trình còn lại cũng dừng. |

Chạy lại từ thư mục gốc bằng Git Bash. Hai script trong thư mục `scripts/` cần kết nối SQL Server đã cấu hình.

```bash
(cd faca-library-backend && npm test)
(cd faca-library-backend && node scripts/checkOperations.js && node scripts/checkNewFeatures.js)
(cd faca-library-frontend && npm run lint && npm run build)
```

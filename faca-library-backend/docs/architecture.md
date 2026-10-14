# FACA_DB — Phân hệ & Workflow vận hành

Tài liệu mô tả kiến trúc cơ sở dữ liệu FACA_DB, các phân hệ chính, cách các backend/controllers tương tác, và quy trình vận hành cho AI Agent.

---

## Nội dung

1. [Phân hệ 1: Kho & Vật liệu NPI](#phân-hệ-1-kho-vật-lượng-npi--tổng-hợp-warehouse)
2. [Phân hệ 2: Lab](#phân-hệ-2-lab)
3. [Phân hệ 3: Module nền tảng cốt lõi](#phân-hệ-3-các-module-nền-tảng-cốt-lõi-core--management)
4. [Workflow vận hành cho AI Agent](#workflow-vận-hành-cho-ai-agent)

---

## Phân hệ 1: Kho & Vật liệu NPI / Tổng hợp (Warehouse)

### Sơ đồ bảng

| Bảng | Mô tả |
|---|---|
| `Staging_SBN27` | Dữ liệu dự án SBN27 |
| `Staging_CLO27` | Dữ liệu dự án CLO27 |
| `Staging_SC_A_27` | Dữ liệu dự án SC-A 27 |
| `Staging_PDX27` | Dữ liệu dự án PDX27 |
| `Staging_PSM27` | Dữ liệu dự án PSM27 |
| `Staging_ATW` | Dữ liệu dự án ATW |
| `Staging_RENO27` | Dữ liệu dự án RENO27 |
| `Staging_CHS` | Dữ liệu dự án CHS |
| `Staging_NVL_Tray` | NVL - TRAY |
| `Staging_NVL_Cap` | NVL - CAP |
| `Staging_NVL_SMT27` | NVL - SMT |
| `Staging_NVL_HTCC_SMT` | NVL - HTCC-SMT |
| `Staging_SparePart` | Linh kiện thay thế (spare parts) |
| `Staging_TongTon` | Tổng tồn kho |

Mỗi bảng có cột `StagingID` (BIGINT IDENTITY) + cột dữ liệu nghiệp vụ đầu vào.

### Đặc điểm

- Xử lý việc nạp dữ liệu từ các file CSV/Excel xuất kho.
- Quản lý tồn kho, linh kiện thay thế, vật liệu chuyên biệt.
- **Không mang tiền tố `lab_`** → Frontend lọc bỏ để tránh lẫn lộn.

### Frontend

- Page: `/warehouse`, `/warehouse/edit`, `/warehouse/inventory-lots`.
- Dropdown `SourcePicker` hiển thị các nguồn không phải `lab_`.

---

## Phân hệ 2: Lab

### Sơ đồ bảng

| Bảng | SourceKey |
|---|---|
| `Lab_CHS_Y26` | `lab_chs_y26` |
| `Lab_RENO_Y26` | `lab_reno_y26` |
| `Lab_BOS_Y26` | `lab_bos_y26` |
| `Lab_ATW_Y26` | `lab_atw_y26` |
| `Lab_PDX_Y26` | `lab_pdx_y26` |
| `Lab_SBN_Y27` | `lab_sbn_y27` |
| `Lab_PDX_Y27` | `lab_pdx_y27` |
| `Lab_CHS_Y_Y27` | `lab_chs_y_y27` |
| `Lab_SC_A_Y27` | `lab_sc_a_y27` |
| `Lab_CLO_Y27` | `lab_clo_y27` |
| `Lab_PSM_Y27` | `lab_psm_y27` |
| `Lab_RENO_Y27` | `lab_reno_y27` |
| `Lab_PDX_Extra` | `lab_pdx_extra` |

### Cấu trúc chuẩn (18 cột)

```
StagingID (BIGINT IDENTITY, PK)
STT
Sample_Type
Model
Barcode
VCM_ID
Config
Process_Stage
Failure_Type
Error_No
Received_Date
Receiver
Analysis_Status
DRI_FA
Delivery_Date
Time_Hour
Current_Symptom
Return_Date
Note
```

### Backend

- 13 bảng dùng chung cơ chế `Staging_Sources` + `resolveSource` trong `stagingDataController.js`.
- Không cần API riêng cho Lab.

### Frontend

- Page: `/lab-management`
- Dropdown `SourcePicker` chỉ hiển thị các nguồn bắt đầu bằng `lab_`.

---

## Phân hệ 3: Module nền tảng cốt lõi

### Quản lý người dùng & phân quyền

| Bảng | Mô tả |
|---|---|
| `users` | Người dùng hệ thống |
| `roles` | Vai trò (Admin, Staff, Engineer, Warehouse, QA, User) |
| `role_requests` | Yêu cầu cấp quyền |

### Quản lý dự án & build

| Bảng | Mô tả |
|---|---|
| `projects` | Dự án |
| `builds` | Build |

### Quản lý sự cố & xử lý lỗi (FACA)

| Bảng | Mô tả |
|---|---|
| `issue_categories` | Danh mục lỗi |
| `issues` | Sự cố |
| `issue_audit_logs` | Lịch sử thao tác trên sự cố |

### Nhập liệu & bảng tạm

| Bảng | Mô tả |
|---|---|
| `file_import_histories` | Lịch sử import file |
| `staging_inventory_imports` | Bảng tạm nhập liệu |

---

## Workflow vận hành cho AI Agent

Khi cần thực thi hoặc bảo trì cơ sở dữ liệu FACA_DB, hãy tuân thủ thứ tự:

### Bước 1 — Khởi tạo Core Schema & Warehouse

- Chạy migration tạo bảng phân quyền (`users`, `roles`, `role_requests`).
- Chạy migration tạo bảng dự án, build, FACA (issues, categories).
- Chạy **`sql/FACA_Warehouse_Setup.sql`** (file master 5 bước, idempotent):
  - Bước 1: guard tạo registry `dbo.Staging_Sources` + `dbo.Staging_CustomColumns`.
  - Bước 2: tạo 14 bảng staging Warehouse (`Staging_*`, có `StagingID IDENTITY`).
  - Bước 3: đăng ký nguồn vào `Staging_Sources` bằng `MERGE`.
  - Bước 4: `TRUNCATE` + `BULK INSERT` từ `D:\exports\*.csv` (cursor-driven temp-table).
  - Bước 5: `SELECT COUNT(*) UNION ALL` kiểm tra số dòng.

### Bước 2 — Khởi tạo Lab Schema

- Chạy **`sql/FACA_Lab_Master_Setup.sql`** (file master 5 bước, idempotent):
  - Bước 1: guard tạo registry `Staging_Sources` + `Staging_CustomColumns`.
  - Bước 2: tạo 13 bảng `dbo.Lab_*` bằng CURSOR (18 cột chuẩn + `StagingID`, idempotent, không DROP).
  - Bước 3: đăng ký 13 nhóm vào `dbo.Staging_Sources` bằng `MERGE` (SourceKey tiền tố `lab_`).
  - Bước 4: `TRUNCATE` + `BULK INSERT` từ `D:\lab\*.csv` (cursor-driven temp-table, `FIRSTROW=2`).
  - Bước 5: `SELECT COUNT(*) UNION ALL` kiểm tra số dòng.
- Kiểm tra số dòng đăng ký: `SELECT COUNT(*) FROM dbo.Staging_Sources WHERE SourceKey LIKE 'lab[_]%'` (kỳ vọng = 13).

### Bước 3 — Nạp dữ liệu hàng loạt (Bulk Insert)

- Nạp dữ liệu **đã tích hợp sẵn trong Bước 4** của 2 file master (không cần script split riêng):
  - Warehouse: `D:\exports\*.csv` → `sql/FACA_Warehouse_Setup.sql`.
  - Lab: `D:\lab\*.csv` → `sql/FACA_Lab_Master_Setup.sql`.
- Mỗi file master đã `TRUNCATE` rồi `BULK INSERT` qua bảng tạm `#tmpbulk` / `#tmpbulk_lab` và in kết quả `COUNT(*) UNION ALL` ở Bước 5 để đối chiếu số dòng.


### Bước 4 — Kiểm tra kết quả

- Kiểm tra `dbo.Staging_Sources` đã chứa đủ 13 nhóm Lab chưa.
- Thử gọi API `GET /warehouse/:source` (ví dụ: `lab_chs_y26`) để xác nhận controller hoạt động.
- Kiểm tra giao diện Frontend: `/lab-management` và `/warehouse` không lẫn lộn nguồn.

---

## Tóm tắt

| Phân hệ | SourceKey | Số bảng | Trang Frontend |
|---|---|---|---|
| Warehouse | Không `lab_` | 14 | `/warehouse` |
| Lab | `lab_` | 13 | `/lab-management` |
| Core | — | 8+ | `/admin`, `/issues`... |

Backend sử dụng chung `stagingDataController.js` + `resolveSource` → không cần viết lại API riêng cho Lab.
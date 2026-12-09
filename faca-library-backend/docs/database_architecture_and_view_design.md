# TÀI LIỆU PHÂN TÍCH KIẾN TRÚC DỮ LIỆU & THIẾT KẾ DATABASE CORE (NPI / LAB / WMS)

**Mục tiêu tài liệu:** Phân tích toàn diện cấu trúc dữ liệu hiện tại từ nguồn Excel/Staging sang hệ thống cơ sở dữ liệu quan hệ chuẩn hóa (Core DB), đề xuất sơ đồ thực thể kết hợp (ERD), và cung cấp giải pháp truy vấn thông qua các `SQL VIEW` để loại bỏ hoàn toàn sự phụ thuộc của tầng Web UI vào các bảng Staging.

---

## PHẦN 1: PHÂN TÍCH CHUYÊN SÂU HIỆN TRẠNG DỮ LIỆU

Hệ thống phục vụ quản lý vòng đời sản phẩm mới (NPI - New Product Introduction) trong sản xuất điện tử, bao gồm 3 phân hệ nghiệp vụ cốt lõi: **Quản lý Phân tích lỗi (Lab/FA)**, **Quản lý Hàng dư/Mẫu tồn (LeftOver)**, và **Quản lý Kho Vật tư & Linh kiện (Warehouse/Inventory)**.

### 1.1. Phân tích Tầng Dữ liệu Thô (Staging Layer - Nguồn Excel)

Hiện tại, dữ liệu được import trực tiếp từ các file Excel đa sheet vào các bảng `Staging_*` với toàn bộ kiểu dữ liệu là `nvarchar` để tránh lỗi định dạng lúc nạp dữ liệu.

| Nhóm nghiệp vụ | Danh sách bảng Staging tiêu biểu | Đặc điểm cấu trúc & Vấn đề kỹ thuật |
| :--- | :--- | :--- |
| **1. Lab / FA** | `Lab_ATW_Y26`, `Lab_BOS_Y26`, `Lab_CHS_Y26`, `Lab_CHS_Y_Y27`, `Lab_CLO_Y27`, `Lab_PDX_Extra`, `Lab_PDX_Y26`, `Lab_PDX_Y27`, `Lab_PSM_Y27`, `Lab_RENO_Y26`, `Lab_RENO_Y27`, `Lab_SBN_Y27`, `Lab_SC_A_Y27` | - **Phân mảnh bảng (Table Fragmentation):** Mỗi Dự án (Model) + Năm tạo thành 1 bảng vật lý riêng biệt.<br>- Gồm 18 cột nghiệp vụ theo dõi mẫu lỗi từ lúc nhận (`Received_Date`), phân tích (`DRI_FA`, `Process_Stage`, `Failure_Type`) đến lúc trả (`Return_Date`). |
| **2. LeftOver** | `LeftOver_ATW_Y26`, `LeftOver_ATW_Y27`, `LeftOver_BOS_Y26`, `LeftOver_CHS_Y26`, `LeftOver_CHS_Y27`, `LeftOver_CLO_Y27`, `LeftOver_PDX_Y26`, `LeftOver_PDX_Y27`, `LeftOver_PSM_Y27`, `LeftOver_RENO_Y26`, `LeftOver_RENO_Y27`, `LeftOver_SBN_Y27`, `LeftOver_SC_A_Y27` | - Cấu trúc tương đồng 85% với nhóm Lab nhưng rút gọn còn 13 cột (không có `VCM_ID`, `Process_Stage`, `Error_No`, `Receiver`, `Analysis_Status`).<br>- Dùng cột `Failure_Status` (Tình trạng lỗi) thay cho `Current_Symptom` & `Analysis_Status`. |
| **3. Kho tiêu chuẩn** | Các sheet: `ATW`, `CHS`, `CLO27`, `PDX27`, `PSM27`, `RENO27`, `SBN27`, `SC_A_27`, `TongTon`, `HTCC_SMT` | - Quản lý nhập/xuất/tồn theo từng Lô (`Lot_ID`) và lần đóng gói (`STT_pack`, `Pack_Qty`).<br>- Lưu ý: Ở sheet `HTCC_SMT`, cột `RnD` mang ý nghĩa tương đương cột `DRI` ở các sheet khác. |
| **4. Kho xuất nhiều đợt** | `Staging_NVL_Cap`, `Staging_NVL_SMT27`, `Staging_NVL_Tray` | - **Vi phạm chuẩn 1NF nghiêm trọng:** Thiết kế theo dạng bảng ngang Excel, lặp lại 7 đến 8 cụm cột xuất hàng: `Xuat_1_Date`, `Xuat_1_DRI`, `Xuat_1_Qty` ... đến `Xuat_8_Qty`.<br>- `Cap` có thêm cột `Location`; `SMT27` có thêm cột `NO_ID`. |
| **5. Kho Spare Part** | `Staging_SparePart` | - Quản lý vật tư tiêu hao/phụ tùng theo chứng từ mua hàng (`Invoice`, `BL`, `Po_No`, `Part_No`, `Fabrication_Name`, `UOM`). |

**Hệ lụy nếu Web tiếp tục đọc trực tiếp từ Staging:**
1. **Hiệu năng kém:** Phải dùng `UNION ALL` động qua bảng metadata (`Staging_Sources`, `Staging_SheetMeta`) trên hàng chục bảng rời rạc, không tận dụng được Index.
2. **Sai lệch số liệu tồn kho:** Số lượng tồn (`Qty_Ton_Kho`, `Tong_Qty_Ton`) là con số tĩnh nhập tay từ Excel, không tự động cập nhật khi có giao dịch xuất/nhập phát sinh trên Web.
3. **Giới hạn mở rộng:** Với các sheet `Cap`, `Tray`, `SMT27`, nếu một lô hàng xuất quá 8 lần thì cấu trúc bảng hiện tại không thể lưu trữ thêm.

---

### 1.2. Đánh giá Kiến trúc Tầng Core (Relational Database)

Hệ thống Core hiện tại đã được quy hoạch thành **5 phân hệ chức năng** rất rõ ràng:

1. **Master Data (Danh mục chuẩn):**
   * `dbo.Projects` (Dự án/Model) & `dbo.Builds` (Giai đoạn build như EVT, DVT, PVT...).
   * `dbo.Venders` (Nhà cung cấp) & `dbo.Materials` (Danh mục vật tư/linh kiện).
   * `dbo.MbomConfigs`, `dbo.MbomItems`, `dbo.MbomProcesses` (Định mức vật tư & công đoạn sản xuất).
2. **Core Inventory & WMS (Quản lý Kho lõi):**
   * `dbo.InventoryLots`: Bảng trung tâm lưu trữ tồn kho thực tế theo từng Lô (`Lot_ID`), gắn với `ProjectId`, `BuildId`, `MaterialID`, `VendorId`.
   * `dbo.InventoryTransactions`: Sổ cái ghi nhận mọi biến động tăng/giảm kho (Nhập, Xuất, Điều chuyển, Hủy).
   * `dbo.InboundOrders` / `InboundOrderLines` & `dbo.OutboundOrders` / `OutboundOrderLines`: Quản lý chứng từ phiếu nhập/xuất kho.
   * `dbo.Stocktakes` / `StocktakeLines`: Quản lý kiểm kê kho định kỳ.
3. **NPI & Picking Workflow (Luồng yêu cầu & cấp phát):**
   * `dbo.NPI_MaterialRequests`, `NPI_MaterialRequestLines`, `NPI_MaterialRequestLogs`: Quy trình xin cấp phát vật tư NPI có phê duyệt đa cấp và lưu vết chữ ký điện tử (`PmSignature`, `WarehouseSignature`).
   * `dbo.PickingRequests`, `PickingRequestLines`: Phiếu soạn hàng xuất cho bộ phận Lab/FA phân tích (`AnalysisIssueId`).
4. **Quality & Failure Analysis (Quản lý Lab & LeftOver):**
   * `dbo.issue_categories`: Phân loại nguồn dữ liệu (`LAB` vs `LEFTOVER`).
   * `dbo.Issues`: Bảng hợp nhất toàn bộ dữ liệu của 26 bảng staging `Lab_*` và `LeftOver_*`.
   * `dbo.issue_audit_logs`: Lịch sử thay đổi trạng thái phân tích lỗi.
5. **System, Audit & Document Sync (Hệ thống & Báo cáo):**
   * `dbo.Users`, `dbo.roles`, `dbo.role_requests`, `dbo.password_resets`: Quản trị người dùng & phân quyền RBAC.
   * `dbo.data_audit_logs`: Lưu vết thay đổi dữ liệu toàn hệ thống dưới dạng JSON (`changes_json`).
   * `dbo.SyncFolders`, `dbo.SyncFolderMappings`, `dbo.PresentationReports`, `dbo.SlideIndexes`: Đồng bộ và tìm kiếm nội dung file báo cáo PowerPoint trên SharePoint.

---

### 1.3. Các Lỗ hổng Thiết kế (Schema Gaps) Cần Bổ Sung Ngay

Để đảm bảo 100% dữ liệu từ Excel khi chuyển vào Core **không bị mất mát thông tin** và Web có thể hiển thị đầy đủ mà không cần gọi lại bảng Staging, cần bổ sung các cột còn thiếu sau đây:

#### A. Bổ sung cho `dbo.InventoryLots` (Hứng đủ thuộc tính của mọi sheet Kho)
Hiện tại `InventoryLots` thiếu các trường đặc thù từ `Cap`, `SMT27`, `Spare_Part` và các sheet kho thường:
* `Location nvarchar(100) NULL`: Vị trí lưu kho (từ sheet `Cap`).
* `IQA_Result nvarchar(50) NULL`: Kết quả kiểm tra chất lượng đầu vào OK/NG (từ `SMT27`, `Cap`, `Tray`).
* `PackNo nvarchar(50) NULL` & `PackQty decimal(18,2) NULL` & `PackCount int NULL`: Quản lý số thứ tự pack, số lượng mỗi pack, tổng số pack (từ các sheet kho thường & `TongTon`).
* `PartNo nvarchar(100) NULL`, `FabricationName nvarchar(255) NULL`, `UOM nvarchar(30) NULL`, `PONo nvarchar(100) NULL`: Phục vụ riêng cho dữ liệu `Spare_Part`.
* `DRI nvarchar(100) NULL`, `Receiver nvarchar(150) NULL`, `EmployeeCode nvarchar(50) NULL`: Người phụ trách/nhận hàng ban đầu.
* `SpecialNote nvarchar(500) NULL` & `Note nvarchar(MAX) NULL`: Ghi chú đặc biệt và ghi chú thường.

#### B. Bổ sung cho `dbo.InventoryTransactions` (Chuẩn hóa lịch sử xuất 8 đợt)
* `LotRecordId bigint NULL`: Khóa ngoại trỏ trực tiếp về `dbo.InventoryLots(LotRecordId)` để biết giao dịch xuất/nhập thuộc lô nào.
* `ProjectId int NULL`, `BuildId int NULL`, `MaterialID int NULL`: Giúp truy vấn nhanh lịch sử xuất theo dự án/vật tư mà không bắt buộc phải có `Barcode` (vì vật tư thô trong kho nhập theo lô, không quản lý theo từng barcode đơn lẻ như mẫu Lab).
* **Sửa kiểu dữ liệu:** Đổi `DRI` và `EmployeeID` từ `int` sang `nvarchar(100)` (hoặc thêm cột `DRI_Name nvarchar(100)`) vì dữ liệu thực tế từ Excel lưu tên nhân sự/mã nhân viên dạng chuỗi ký tự.

#### C. Sửa lỗi định nghĩa cột ở bảng khác
* **`dbo.StocktakeLines`:** Cột `VarianceQty` đang thiếu kiểu dữ liệu. Cần định nghĩa là Computed Column: `VarianceQty AS (ActualQty - ExpectedQty) PERSISTED`.
* **`dbo.Issues`:** Bổ sung cột `BuildId int NULL` (bên cạnh `BuildCode`) để đồng bộ khóa ngoại với bảng `dbo.Builds`.

---

## PHẦN 2: THIẾT KẾ DATABASE DIAGRAM (ERD)

Với quy mô ~35 bảng, để sơ đồ trực quan và dễ bảo trì, kiến trúc ERD được chia thành **4 phân vùng (Sub-Diagrams)** liên kết với nhau qua cụm **Master Data**.

### 2.1. Sơ đồ Tổng quan Mối quan hệ Thực thể (Mermaid ERD)

```mermaid
erDiagram
    %% ================= MASTER DATA =================
    Projects ||--o{ Builds : "has"
    Venders ||--o{ Materials : "supplies"
    Projects ||--o{ InventoryLots : "owns"
    Builds ||--o{ InventoryLots : "belongs_to"
    Materials ||--o{ InventoryLots : "categorizes"
    Venders ||--o{ InventoryLots : "from_vendor"
    
    MbomConfigs ||--o{ MbomItems : "contains"
    MbomConfigs ||--o{ MbomProcesses : "defines"

    %% ================= INVENTORY & WMS =================
    InventoryLots ||--o{ InventoryTransactions : "records_movements"
    InboundOrders ||--o{ InboundOrderLines : "has_lines"
    OutboundOrders ||--o{ OutboundOrderLines : "has_lines"
    Stocktakes ||--o{ StocktakeLines : "audits"

    %% ================= LAB & LEFTOVER =================
    Projects ||--o{ Issues : "tracks_issues"
    issue_categories ||--o{ Issues : "classifies"
    Issues ||--o{ issue_audit_logs : "logs_changes"

    %% ================= NPI & PICKING =================
    NPI_MaterialRequests ||--o{ NPI_MaterialRequestLines : "requests"
    NPI_MaterialRequests ||--o{ NPI_MaterialRequestLogs : "approvals"
    PickingRequests ||--o{ PickingRequestLines : "picks"
    Issues ||--o{ PickingRequests : "linked_to_lab"

    %% ================= USERS & SECURITY =================
    roles ||--o{ Users : "assigned_to"
    Users ||--o{ NPI_MaterialRequests : "creates_approves"
    Users ||--o{ PickingRequests : "handles"
```

### 2.2. Quy tắc Thiết lập Khóa ngoại (Foreign Keys) Chi tiết

| Bảng Con (Child Table) | Cột Khóa ngoại (FK) | Bảng Cha (Parent Table) | Cột Khóa chính (PK) | Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- | :--- |
| `Builds` | `ProjectId` | `Projects` | `ProjectId` | Một dự án có nhiều giai đoạn Build (EVT, DVT, PVT...). |
| `Materials` | `VendorId` | `Venders` | `VendorId` | Vật tư thuộc về nhà cung cấp mặc định. |
| `InventoryLots` | `ProjectId`, `BuildId`, `MaterialID`, `VendorId` | `Projects`, `Builds`, `Materials`, `Venders` | Tương ứng | Định danh duy nhất nguồn gốc của một lô vật tư trong kho. |
| `InventoryTransactions` | `LotRecordId` | `InventoryLots` | `LotRecordId` | **Trọng tâm:** Thay thế 8 cụm cột xuất hàng ngang; mỗi lần xuất/nhập là 1 bản ghi giao dịch. |
| `Issues` | `ProjectId`, `category_id` | `Projects`, `issue_categories` | `ProjectId`, `category_id` | Hợp nhất dữ liệu Lab (`category_id=1`) và LeftOver (`category_id=2`) theo từng dự án. |
| `PickingRequests` | `AnalysisIssueId` | `Issues` | `issue_id` | Liên kết phiếu xuất kho mẫu thử nghiệm với hồ sơ phân tích lỗi tại Lab. |
| `NPI_MaterialRequestLines` | `RequestID`, `MaterialID`, `MbomId` | `NPI_MaterialRequests`, `Materials`, `MbomConfigs` | Tương ứng | Chi tiết vật tư yêu cầu cấp phát theo định mức MBOM. |

---

## PHẦN 3: GIẢI PHÁP SQL VIEW CHO WEB (LOẠI BỎ BẢNG STAGING)

### 3.1. Nguyên lý Vận hành Mới (Decoupling Staging)

```
[File Excel] ──(Import)──► [Staging Tables] ──(Stored Proc ETL)──► [Core Tables] ──(SQL Views)──► [Web UI / API]
```
* **Tầng Web UI & Backend API:** Tuyệt đối **không** truy vấn trực tiếp vào các bảng `Staging_*`. Toàn bộ màn hình danh sách, bộ lọc, xuất báo cáo đều đọc thông qua các **Core Views**.
* **Tầng Staging:** Chỉ đóng vai trò là vùng đệm (Buffer) khi người dùng upload file Excel mới; ngay sau khi validate và đẩy dữ liệu vào Core thành công, dữ liệu Staging có thể được dọn dẹp hoặc lưu trữ riêng.

---

### 3.2. Script Cập nhật Bổ sung Cột cho Bảng Core

Chạy script này trước khi tạo View và migrate dữ liệu:

```sql
-- 1. Bổ sung cột còn thiếu vào bảng InventoryLots
ALTER TABLE dbo.InventoryLots ADD
    Location        NVARCHAR(100) NULL,
    IQA_Result      NVARCHAR(50)  NULL,
    PackNo          NVARCHAR(50)  NULL,
    PackQty         DECIMAL(18,2) NULL,
    PackCount       INT           NULL,
    PartNo          NVARCHAR(100) NULL,
    FabricationName NVARCHAR(255) NULL,
    UOM             NVARCHAR(30)  NULL,
    PONo            NVARCHAR(100) NULL,
    DRI             NVARCHAR(100) NULL,
    Receiver        NVARCHAR(150) NULL,
    EmployeeCode    NVARCHAR(50)  NULL,
    SpecialNote     NVARCHAR(500) NULL,
    Note            NVARCHAR(MAX) NULL,
    ItemCategory    VARCHAR(30)   NULL; -- Phân loại: 'NVL', 'CAP', 'TRAY', 'SMT', 'SPARE_PART'
GO

-- 2. Bổ sung liên kết LotRecordId và sửa kiểu dữ liệu cho InventoryTransactions
ALTER TABLE dbo.InventoryTransactions ADD
    LotRecordId     BIGINT        NULL,
    ProjectId       INT           NULL,
    BuildId         INT           NULL,
    MaterialID      INT           NULL,
    DRI_Name        NVARCHAR(100) NULL,
    EmployeeCode    NVARCHAR(50)  NULL;
GO

ALTER TABLE dbo.InventoryTransactions
ADD CONSTRAINT FK_InventoryTransactions_Lots 
FOREIGN KEY (LotRecordId) REFERENCES dbo.InventoryLots(LotRecordId);
GO
```

---

### 3.3. Thiết kế 4 SQL Views Chuẩn hóa cho Web UI

#### View 1: Màn hình Quản lý Lab & LeftOver (`dbo.vw_Web_Issues_Unified`)
* **Mục đích:** Thay thế hoàn toàn 26 bảng `Lab_*` và `LeftOver_*`.
* **Cách dùng trên Web:**
  * Màn hình **Lab FA**: `SELECT * FROM dbo.vw_Web_Issues_Unified WHERE DataGroup = 'LAB'`
  * Màn hình **LeftOver**: `SELECT * FROM dbo.vw_Web_Issues_Unified WHERE DataGroup = 'LEFTOVER'`

```sql
CREATE OR ALTER VIEW dbo.vw_Web_Issues_Unified AS
SELECT 
    i.issue_id                          AS IssueId,
    ic.category_name                    AS DataGroup,       -- 'LAB' hoặc 'LEFTOVER'
    i.ProjectId,
    p.ProjectCode,
    p.ProjectName,
    COALESCE(i.Model, p.ProjectCode)    AS Model,
    i.BuildCode,
    i.Sample_Type                       AS SampleType,
    i.Barcode,
    i.VCM_ID                            AS VcmId,
    i.Config,
    i.Process_Stage                     AS ProcessStage,
    i.Failure_Type                      AS FailureType,
    i.Error_No                          AS ErrorNo,
    i.Received_Date                     AS ReceivedDate,
    i.Receiver,
    i.Analysis_Status                   AS AnalysisStatus,
    i.status                            AS FailureStatus,   -- Dùng cho cột Tình trạng lỗi bên LeftOver
    i.DRI_FA                            AS DriFa,
    i.Delivery_Date                     AS DeliveryDate,
    i.Time_Hour                         AS TimeHour,
    COALESCE(i.Current_Symptom, i.symptom) AS CurrentSymptom,
    i.root_cause                        AS RootCause,
    i.solution                          AS Solution,
    i.Return_Date                       AS ReturnDate,
    i.note                              AS Note,
    i.CreatedAt,
    i.updated_at                        AS UpdatedAt
FROM dbo.Issues i
LEFT JOIN dbo.Projects p ON i.ProjectId = p.ProjectId
LEFT JOIN dbo.issue_categories ic ON i.category_id = ic.category_id;
GO
```

---

#### View 2: Màn hình Kho Tổng hợp & Tồn kho Động (`dbo.vw_Web_Inventory_Master`)
* **Mục đích:** Thay thế toàn bộ các sheet kho (`ATW`, `CHS`, `CLO27`, `PDX27`, `HTCC_SMT`, `TongTon`, `Spare_Part`...).
* **Điểm mạnh:** Tự động tổng hợp số lượng đã xuất từ bảng `InventoryTransactions` để tính tồn kho thực tế theo thời gian thực.

```sql
CREATE OR ALTER VIEW dbo.vw_Web_Inventory_Master AS
WITH OutboundSummary AS (
    SELECT 
        LotRecordId,
        SUM(Quantity)        AS TotalIssuedQty,
        MAX(TransactionDate) AS LastOutputDate
    FROM dbo.InventoryTransactions
    WHERE TransactionType = 'OUTBOUND' AND LotRecordId IS NOT NULL
    GROUP BY LotRecordId
)
SELECT 
    lot.LotRecordId,
    lot.ItemCategory,                                   -- 'NVL', 'CAP', 'TRAY', 'SMT', 'SPARE_PART'
    lot.ProjectId,
    p.ProjectCode                                       AS Model,
    lot.BuildId,
    b.BuildCode                                         AS Build,
    lot.ReceivedDate,
    lot.MaterialID,
    COALESCE(m.MaterialName, lot.PartNo)                AS Material,
    lot.PartNo,
    lot.FabricationName,
    lot.VendorId,
    v.VendorName                                        AS Vendor,
    m.Description,
    COALESCE(lot.Config, m.Config)                      AS Config,
    lot.UOM,
    lot.Lot_ID                                          AS LotId,
    lot.PONo,
    lot.BillNo                                          AS Bill,
    lot.InvoiceNo                                       AS IV,
    lot.Location,
    lot.IQA_Result                                      AS IQAResult,
    lot.PackNo                                          AS STTPack,
    lot.PackQty,
    lot.PackCount                                       AS DemSoLuongPack,
    -- Số liệu định lượng (Tính động)
    ISNULL(lot.ShipmentQty, 0)                          AS ShipmentQty,
    ISNULL(obs.TotalIssuedQty, 0)                       AS QtyXuatHang,
    ISNULL(lot.IQAScrapQty, 0)                          AS IQAScrap,
    (ISNULL(lot.ShipmentQty, 0) 
     - ISNULL(obs.TotalIssuedQty, 0) 
     - ISNULL(lot.IQAScrapQty, 0))                      AS QtyTonKho,
    -- Tổng tồn theo cả đơn (Bill/IV) hoặc theo Model + Material
    SUM(ISNULL(lot.ShipmentQty, 0) - ISNULL(obs.TotalIssuedQty, 0) - ISNULL(lot.IQAScrapQty, 0)) 
        OVER (PARTITION BY lot.ProjectId, lot.MaterialID, lot.BillNo) AS TongQtyTonCaDon,
    obs.LastOutputDate                                  AS OutputDate,
    lot.DRI,
    lot.Receiver,
    lot.EmployeeCode                                    AS MaNhanVien,
    lot.SpecialNote,
    lot.Note                                            AS GhiChu,
    lot.CreatedAt                                       AS ChangeDate
FROM dbo.InventoryLots lot
LEFT JOIN dbo.Projects p ON lot.ProjectId = p.ProjectId
LEFT JOIN dbo.Builds b ON lot.BuildId = b.BuildId
LEFT JOIN dbo.Materials m ON lot.MaterialID = m.MaterialID
LEFT JOIN dbo.Venders v ON lot.VendorId = v.VendorId
LEFT JOIN OutboundSummary obs ON lot.LotRecordId = obs.LotRecordId;
GO
```

---

#### View 3: Màn hình Kho Xuất Nhiều Đợt (`dbo.vw_Web_Inventory_WithOutbounds`)
* **Mục đích:** Phục vụ riêng cho giao diện các bảng `Cap`, `Tray`, `SMT27` vốn hiển thị 8 cụm cột `Xuat_1` $\rightarrow$ `Xuat_8` theo chiều ngang trên Web.
* **Kỹ thuật:** Sử dụng `ROW_NUMBER()` kết hợp `Conditional Aggregation` để xoay dọc dữ liệu giao dịch thành 8 cụm cột ngang động.

```sql
CREATE OR ALTER VIEW dbo.vw_Web_Inventory_WithOutbounds AS
WITH RankedOutbounds AS (
    SELECT 
        LotRecordId,
        CAST(TransactionDate AS DATE) AS OutDate,
        COALESCE(DRI_Name, CAST(DRI AS NVARCHAR(100))) AS OutDRI,
        Quantity AS OutQty,
        ROW_NUMBER() OVER (
            PARTITION BY LotRecordId 
            ORDER BY TransactionDate ASC, TransactionID ASC
        ) AS ExportSeq
    FROM dbo.InventoryTransactions
    WHERE TransactionType = 'OUTBOUND' AND LotRecordId IS NOT NULL
),
PivotedOutbounds AS (
    SELECT 
        LotRecordId,
        MAX(CASE WHEN ExportSeq = 1 THEN OutDate END) AS Xuat_1_Date,
        MAX(CASE WHEN ExportSeq = 1 THEN OutDRI  END) AS Xuat_1_DRI,
        MAX(CASE WHEN ExportSeq = 1 THEN OutQty  END) AS Xuat_1_Qty,

        MAX(CASE WHEN ExportSeq = 2 THEN OutDate END) AS Xuat_2_Date,
        MAX(CASE WHEN ExportSeq = 2 THEN OutDRI  END) AS Xuat_2_DRI,
        MAX(CASE WHEN ExportSeq = 2 THEN OutQty  END) AS Xuat_2_Qty,

        MAX(CASE WHEN ExportSeq = 3 THEN OutDate END) AS Xuat_3_Date,
        MAX(CASE WHEN ExportSeq = 3 THEN OutDRI  END) AS Xuat_3_DRI,
        MAX(CASE WHEN ExportSeq = 3 THEN OutQty  END) AS Xuat_3_Qty,

        MAX(CASE WHEN ExportSeq = 4 THEN OutDate END) AS Xuat_4_Date,
        MAX(CASE WHEN ExportSeq = 4 THEN OutDRI  END) AS Xuat_4_DRI,
        MAX(CASE WHEN ExportSeq = 4 THEN OutQty  END) AS Xuat_4_Qty,

        MAX(CASE WHEN ExportSeq = 5 THEN OutDate END) AS Xuat_5_Date,
        MAX(CASE WHEN ExportSeq = 5 THEN OutDRI  END) AS Xuat_5_DRI,
        MAX(CASE WHEN ExportSeq = 5 THEN OutQty  END) AS Xuat_5_Qty,

        MAX(CASE WHEN ExportSeq = 6 THEN OutDate END) AS Xuat_6_Date,
        MAX(CASE WHEN ExportSeq = 6 THEN OutDRI  END) AS Xuat_6_DRI,
        MAX(CASE WHEN ExportSeq = 6 THEN OutQty  END) AS Xuat_6_Qty,

        MAX(CASE WHEN ExportSeq = 7 THEN OutDate END) AS Xuat_7_Date,
        MAX(CASE WHEN ExportSeq = 7 THEN OutDRI  END) AS Xuat_7_DRI,
        MAX(CASE WHEN ExportSeq = 7 THEN OutQty  END) AS Xuat_7_Qty,

        MAX(CASE WHEN ExportSeq = 8 THEN OutDate END) AS Xuat_8_Date,
        MAX(CASE WHEN ExportSeq = 8 THEN OutDRI  END) AS Xuat_8_DRI,
        MAX(CASE WHEN ExportSeq = 8 THEN OutQty  END) AS Xuat_8_Qty
    FROM RankedOutbounds
    WHERE ExportSeq <= 8
    GROUP BY LotRecordId
)
SELECT 
    m.*,
    p.Xuat_1_Date, p.Xuat_1_DRI, p.Xuat_1_Qty,
    p.Xuat_2_Date, p.Xuat_2_DRI, p.Xuat_2_Qty,
    p.Xuat_3_Date, p.Xuat_3_DRI, p.Xuat_3_Qty,
    p.Xuat_4_Date, p.Xuat_4_DRI, p.Xuat_4_Qty,
    p.Xuat_5_Date, p.Xuat_5_DRI, p.Xuat_5_Qty,
    p.Xuat_6_Date, p.Xuat_6_DRI, p.Xuat_6_Qty,
    p.Xuat_7_Date, p.Xuat_7_DRI, p.Xuat_7_Qty,
    p.Xuat_8_Date, p.Xuat_8_DRI, p.Xuat_8_Qty
FROM dbo.vw_Web_Inventory_Master m
LEFT JOIN PivotedOutbounds p ON m.LotRecordId = p.LotRecordId;
GO
```

---

#### View 4: Màn hình Lịch sử Giao dịch Chi tiết (`dbo.vw_Web_TransactionHistory`)
* **Mục đích:** Dùng cho popup/drawer "Chi tiết lịch sử xuất nhập" khi người dùng click vào 1 dòng vật tư trên Web (hỗ trợ hiển thị không giới hạn số lần xuất, khắc phục điểm yếu chỉ có 8 cột của Excel).

```sql
CREATE OR ALTER VIEW dbo.vw_Web_TransactionHistory AS
SELECT 
    t.TransactionID,
    t.LotRecordId,
    t.TransactionType,
    t.ReferenceNo,
    p.ProjectCode                                       AS Model,
    b.BuildCode                                         AS Build,
    m.MaterialName                                      AS Material,
    lot.Lot_ID                                          AS LotId,
    t.Barcode,
    t.VCM_ID                                            AS VcmId,
    t.Quantity,
    t.ConfirmedQty,
    COALESCE(t.DRI_Name, CAST(t.DRI AS NVARCHAR(100)))  AS DRI,
    t.RequesterName,
    t.ReceiverName,
    COALESCE(t.EmployeeCode, CAST(t.EmployeeID AS NVARCHAR(50))) AS EmployeeCode,
    t.TransactionDate,
    t.Note,
    u.full_name                                         AS CreatedByName,
    t.CreatedAt
FROM dbo.InventoryTransactions t
LEFT JOIN dbo.InventoryLots lot ON t.LotRecordId = lot.LotRecordId
LEFT JOIN dbo.Projects p ON COALESCE(t.ProjectId, lot.ProjectId) = p.ProjectId
LEFT JOIN dbo.Builds b ON COALESCE(t.BuildId, lot.BuildId) = b.BuildId
LEFT JOIN dbo.Materials m ON COALESCE(t.MaterialID, lot.MaterialID) = m.MaterialID
LEFT JOIN dbo.Users u ON t.CreatedBy = u.user_id;
GO
```

---

## PHẦN 4: LỘ TRÌNH CHUYỂN ĐỔI DỮ LIỆU (ETL & CUTOVER PLAN)

Để chuyển đổi an toàn từ kiến trúc cũ sang kiến trúc mới không gián đoạn vận hành:

1. **Bước 1 - Chuẩn hóa Master Data:**
   * Tạo Stored Procedure quét toàn bộ tên `Model`, `Build`, `Material`, `Vendor` duy nhất (`DISTINCT`) từ các bảng `Staging_*` và `INSERT` vào 4 bảng gốc (`Projects`, `Builds`, `Materials`, `Venders`) nếu chưa tồn tại.
2. **Bước 2 - Đổ dữ liệu Lab & LeftOver vào `dbo.Issues`:**
   * Đảm bảo bảng `dbo.issue_categories` có 2 dòng chuẩn: `(1, 'LAB', 'Dữ liệu phân tích lỗi Lab')` và `(2, 'LEFTOVER', 'Dữ liệu hàng dư/mẫu tồn')`.
   * Dùng `TRY_CAST` / `TRY_CONVERT` khi chuyển các cột ngày tháng (`Received_Date`, `Delivery_Date`, `Return_Date`) từ `nvarchar` sang `date` để tránh lỗi dừng tiến trình nếu file Excel có ô nhập sai định dạng text.
3. **Bước 3 - Đổ dữ liệu Kho & `UNPIVOT` 8 cụm cột xuất hàng:**
   * Đưa thông tin lô hàng vào `dbo.InventoryLots` và lấy `LotRecordId` vừa sinh ra.
   * Sử dụng toán tử `CROSS APPLY (VALUES ...)` để tách 8 cụm cột `(Xuat_1_Date, Xuat_1_DRI, Xuat_1_Qty)` ... `(Xuat_8_Date, Xuat_8_DRI, Xuat_8_Qty)` thành các dòng giao dịch chuẩn trong `dbo.InventoryTransactions` với `TransactionType = 'OUTBOUND'`.
4. **Bước 4 - Đánh Index tối ưu hiệu năng cho View:**
   * Tạo Non-Clustered Index trên các cột thường xuyên lọc ở Web:
     * `IX_Issues_Category_Project` trên `dbo.Issues(category_id, ProjectId)` INCLUDE `(Barcode, Analysis_Status, Received_Date)`.
     * `IX_InventoryLots_Project_Material` trên `dbo.InventoryLots(ProjectId, MaterialID, ItemCategory)`.
     * `IX_InventoryTransactions_LotRecordId` trên `dbo.InventoryTransactions(LotRecordId, TransactionType)` INCLUDE `(Quantity, TransactionDate)`.
5. **Bước 5 - Chuyển đổi API Web:**
   * Cấu hình Backend API trỏ trực tiếp vào 4 `VIEW` ở Phần 3 thay vì query động qua `Staging_Sources`.
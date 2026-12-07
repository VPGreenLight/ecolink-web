# 11 · Khu Quản trị I — theo dõi & đối soát

Bốn trang "nhìn số liệu và tiền" của admin. Chín trang cấu hình ở chương `11b`.

| Trang | File | Dòng | Việc chính |
| --- | --- | --- | --- |
| Dashboard | `pages/admin/Home.tsx` | 1189 | KPI, biểu đồ, sức khoẻ AI |
| Báo cáo | `pages/admin/Reports.tsx` | 816 | xuất báo cáo CSV/XLSX đã ẩn danh |
| Đối soát | `pages/admin/Reconciliation.tsx` | 974 | sổ cái dòng tiền, bất thường |
| Biểu phí | `pages/admin/Fees.tsx` | 811 | cấu hình phí giao dịch |

> ⚠️ Bản 10/2026 dạy các trang này đọc từ `data/ops.ts`. Giờ chúng gọi
> `governanceApi.ts` / `servicePackageApi.ts`; `ops.ts` chỉ còn là số dự phòng lúc tải.

---

# 1. `admin/Home.tsx` (1189) — dashboard

```tsx
import { fetchAiDatasetDashboard } from "@/lib/aiCurationApi"
import { getAdminAnalyticsCharts, getAdminKpiSummary } from "@/lib/governanceApi"
```

Hai nguồn số liệu độc lập nạp song song:

- `getAdminKpiSummary()` — các ô KPI (người dùng, đơn, doanh thu, khiếu nại).
- `getAdminAnalyticsCharts()` — chuỗi dữ liệu cho biểu đồ (`admin/ui.tsx` `ColumnChart`).
- `fetchAiDatasetDashboard()` — sức khoẻ dataset AI (số ảnh chờ duyệt, độ phủ nhãn).

## 1.1 `initApiState` + `hasLiveBackendAuth`

```tsx
const [kpi, setKpi] = useState(() => initApiState(EMPTY_KPI, SEED_KPI))
```

Trên trình duyệt thật: bắt đầu rỗng, nạp số thật → không nháy số giả. Khi SSR test:
dùng `SEED_KPI` để test thấy nội dung (chương `12`). `hasLiveBackendAuth()` quyết
định có gọi API không (khách/chưa đăng nhập thật thì dùng dữ liệu mẫu).

## 1.2 Mỗi con số dẫn tới việc cần làm

Giống `staff/Home`: KPI "hồ sơ chờ duyệt" bấm vào mở `/staff/applications`; "khiếu
nại mới" mở `/staff/complaints`. Admin điều hướng thẳng vào hàng đợi xử lý của staff
(vì `StaffWorkspaceShell` cho admin vào — chương `02`).

---

# 2. `admin/Reports.tsx` (816) — xuất báo cáo

## 2.1 Ẩn danh PII trước khi xuất

```tsx
import { maskEmailClient, maskPhoneClient } from "@/lib/governanceApi"
```

`maskEmailClient` / `maskPhoneClient` che email/số điện thoại trong báo cáo
(`a***@gmail.com`, `091***678`). Lý do: báo cáo tải về có thể bị chia sẻ ngoài hệ
thống; PII không nên đi kèm. Backend cũng ẩn, nhưng lớp này đảm bảo không lộ.

## 2.2 Tải file qua Blob

```ts
exportAdminReportBlob(...)   // trả Blob CSV/XLSX
```

Trang gọi, nhận `Blob`, tạo `URL.createObjectURL`, gắn vào `<a download>` rồi click
để tải. Pattern tải file không qua server trung gian — nhớ `URL.revokeObjectURL` sau
khi tải xong.

## 2.3 Bộ lọc

Báo cáo có lọc khoảng thời gian + loại; backend lọc và trả file, không tải toàn bộ
rồi lọc ở client.

---

# 3. `admin/Reconciliation.tsx` (974) — sổ cái đối soát

## 3.1 Sổ cái dòng tiền

`getAdminReconciliationLedger(query)` (trong `servicePackageApi.ts`) trả sổ cái:
mỗi giao dịch thành công sinh nhiều dòng (pay-in từ vựa, phí nền tảng, payout về
người dân) — cùng mô hình `data/cashflow.ts` (chương `05`) nhưng dữ liệu thật.

## 3.2 Phát hiện bất thường

Trang tìm giao dịch thiếu dòng hoặc lệch số (ví dụ có pay-in mà không có phí), rồi
admin **giải quyết** từng bất thường (`resolveReconciliationAnomaly`). Đây là chức
năng kiểm toán: khi một khoản tiền không khớp, phải có chỗ ghi nhận và xử lý.

`exportReconciliationReportBlob` xuất báo cáo đối soát để lưu/lưu trữ.

---

# 4. `admin/Fees.tsx` (811) — biểu phí

Cấu hình phí nền tảng (tỉ lệ % mỗi giao dịch, phí cố định…). Phí này dùng ở
`data/waste.ts` `FEE_RATE`/`settle()` (tính tạm tính) và ở backend (tính thật khi lập
biên nhận). Sửa phí ảnh hưởng mọi giao dịch **mới** — dữ liệu cũ giữ phí tại thời
điểm phát sinh.

⚠️ Không có "undo": đổi phí là có hiệu lực ngay cho giao dịch sau. Kiểm tra kỹ; log
audit ghi lại ai đổi gì (chương `11b` `Permissions`).

---

# 5. Ba điều đáng học

1. **Ẩn danh trước khi xuất** (`maskEmailClient`/`maskPhoneClient`) — PII đi ra khỏi
   hệ thống phải được che.
2. **KPI dẫn tới hành động**, admin nhảy thẳng vào hàng đợi staff.
3. **Số dẫn xuất tính từ sổ cái**, không nhập tay (nguyên tắc từ `ops.ts`, giữ khi có
   backend).

## Tự kiểm tra

1. Báo cáo có hiện email/số điện thoại thật không? → Không; che bằng
   `maskEmailClient`/`maskPhoneClient`.
2. Tải báo cáo dùng cơ chế gì? → Blob + `URL.createObjectURL` + `<a download>`; nhớ
   thu hồi URL.
3. Đổi biểu phí ảnh hưởng giao dịch cũ không? → Không; chỉ áp dụng giao dịch mới.
4. Sổ cái đối soát tìm gì? → Giao dịch thiếu dòng hoặc lệch số; admin giải quyết từng
   bất thường.

**Tiếp:** [11b · Khu Quản trị II](11b-khu-quan-tri-2.md).

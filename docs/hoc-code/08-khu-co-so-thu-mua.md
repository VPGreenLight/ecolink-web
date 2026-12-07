# 08 · Khu Cơ sở thu mua (recycler)

Bảy trang, khung `AdminShell role="recycler"` (không navbar công khai — chương `02`):

| Trang | File | Dòng | Việc chính |
| --- | --- | --- | --- |
| Tổng quan | `pages/recycler/Home.tsx` | 893 | số liệu, đơn chờ, trạng thái gói |
| Yêu cầu bàn giao | `pages/recycler/Requests.tsx` | 884 | nhận/từ chối, gia hạn đơn |
| Danh mục & giá | `pages/recycler/Catalog.tsx` | 535 | bảng giá thu mua từng loại |
| Biên nhận | `pages/recycler/Receipt.tsx` | 885 | lập biên nhận sau khi cân |
| Hồ sơ kho bãi | `pages/recycler/Facility.tsx` | 742 | thông tin cơ sở, ảnh, vị trí |
| Đánh giá | `pages/recycler/Reviews.tsx` | 354 | đánh giá từ người dùng |
| Gói dịch vụ | `pages/recycler/Packages.tsx` | 618 | mua gói Pro, thanh toán VietQR |

> ⚠️ Bản 10/2026 dạy "khu recycler 4 file, không có API". Giờ có 7 file, tất cả
> gọi API; thêm gói dịch vụ + thanh toán là chức năng hoàn toàn mới.

---

# 1. Gói dịch vụ — điểm mới quan trọng nhất

Ba bậc (khai báo ở backend, frontend chỉ đọc):

```
BASIC     0đ            hồ sơ cơ bản, hiện trên bản đồ
PREMIUM   59.000đ/30d   ưu tiên hiển thị, thêm ảnh
PRO       1.000.000đ/365d  tích xanh, ghim nổi bật, KYB đầy đủ
```

## 1.1 `useEntitlements` — một hook cho cả app

```ts
// servicePackageApi.ts
export function useEntitlements(): UserEntitlementSummaryDto
```

Đọc gói hiện tại từ một store trong module (giống `session.ts`), nên `Navbar`,
`Profile`, `recycler/Home`, `Packages` đều thấy cùng trạng thái. Khi admin đổi gói
hoặc thanh toán xong, `setLocalEntitlements(...)` cập nhật và mọi nơi vẽ lại.

## 1.2 Mua gói + thanh toán VietQR

```
/recycler/packages
   │ chọn gói → createServicePaymentOrder({ packageCode })
   ▼
backend tạo đơn PayIn + trả mã VietQR
   │
   ▼
VietQrCheckoutModal mở (components/VietQrCheckoutModal.tsx, 332 dòng)
   ├─ hiện QR + đồng hồ 15 phút
   ├─ polling getServiceOrderStatus mỗi 3 giây
   └─ simulateVietQrTransfer (demo) hoặc chờ ngân hàng xác nhận
   │
   ▼
đơn Paid → setLocalEntitlements → gói có hiệu lực
```

`VietQrCheckoutModal` là ví dụ về **workflow thanh toán**:

- **Đồng hồ đếm ngược 15 phút**: mã QR hết hạn, quá giờ phải tạo đơn mới.
- **Polling 3 giây**: frontend hỏi trạng thái đơn định kỳ (không có webhook tới
  trình duyệt). Dừng khi Paid/Cancelled/Expired.
- **Nút sao chép** STK/nội dung chuyển khoản để người dùng dán vào app ngân hàng.
- **Nút huỷ** (`cancelPendingServiceOrder`) và **giả lập demo** (`simulateVietQrTransfer`)
  — nhánh demo chỉ để trình diễn khi chưa nối cổng thật.

🔍 Vì sao polling chứ không WebSocket? Vì ngân hàng xác nhận ở phía server; trình
duyệt không nhận được sự kiện đó. Polling 3 giây đủ nhanh và đơn giản hơn mở hub.

---

# 2. `Home.tsx` (893) — tổng quan vựa

```tsx
import { useEntitlements } from "@/lib/servicePackageApi"
import { getSession, hasLiveBackendAuth } from "@/lib/session"
```

Hiện: số đơn chờ nhận, doanh thu, trạng thái gói (có nhắc nâng cấp nếu gần hết hạn),
lối tắt tới các trang. `hasLiveBackendAuth()` quyết định nạp số thật hay hiện dữ
liệu mẫu (chạy offline).

---

# 3. `Requests.tsx` (884) — hàng đợi bàn giao

Vựa thấy danh sách yêu cầu cần nhận, có thể **nhận**, **từ chối** (kèm lý do),
hoặc xem chi tiết. Sau khi nhận, trạng thái đơn đổi sang `accepted` và chuyển sang
khâu cân → lập biên nhận (`Receipt`).

```tsx
import { ApiError } from "@/lib/api"
```

Mọi thao tác ném `ApiError` khi backend từ chối (ví dụ đơn đã bị người khác nhận)
→ trang bắt và hiện thông báo, không crash.

---

# 4. `Receipt.tsx` (885) — lập biên nhận

Sau khi cân thực tế, vựa nhập khối lượng từng loại, hệ thống tính tiền theo bảng
giá hiện hành, trừ phí nền tảng, tạo biên nhận. Biên nhận này là **hóa đơn** hai
bên đối chiếu; người dân xác nhận ở `/user/receipt` (chương `07`).

`data/waste.ts` có `estimate()`/`settle()` (chương `05`) dùng để tính tạm tính; khi
có backend, tiền thật theo bảng giá backend.

---

# 5. `Catalog.tsx` (535) — bảng giá thu mua

Vựa tự đặt giá thu từng loại rác của mình (khác `data/waste.ts` — giá mặc định
toàn hệ thống). Giá này hiển thị trên `/map` cho người dân chọn vựa theo giá.

⚠️ Sửa giá ở đây ảnh hưởng giá người dân thấy — không phải dữ liệu trang trí. Kiểm
tra kỹ trước khi lưu; backend nên xác nhận lại.

---

# 6. `Facility.tsx` (742) — hồ sơ kho bãi

Thông tin cơ sở: tên, địa chỉ, giờ mở, ảnh kho bãi, vị trí trên bản đồ. Dùng
`LocationPinPickerMap` để ghim vị trí (chương `06c`). Staff thẩm định hồ sơ này khi
duyệt KYB (chương `09`). Ảnh dùng `components/FacilityPhotoCard.tsx` (258 dòng).

---

# 7. `Reviews.tsx` (354) — đánh giá từ người dùng

Liệt kê đánh giá người dân chấm cho vựa. Vựa đọc để cải thiện, có thể **báo cáo**
đánh giá xấu là sai sự thật (`reportReview`) — staff xem xét (`reviewComplaintApi`).

```tsx
import { fetchRecyclerStatus } from "@/lib/recyclerWorkflowApi"
```

`fetchRecyclerStatus` cho biết trạng thái hồ sơ (đã duyệt/chưa) — nhiều chức năng
chỉ mở sau khi KYB duyệt.

---

## 8. `recyclerWorkflowApi.ts` — file lớn nhất repo (2402 dòng)

Đây là **xương sống luồng 4 vai trò**: user đăng ký → staff duyệt KYB → vựa bật/tắt
→ user đặt lịch → vựa nhận → biên nhận. Nó gom nhiều endpoint của `/api/v1/recyclers/*`
và `/api/v1/trade/orders/*`. Đọc file này theo nhóm hàm: (1) đăng ký/duyệt hồ sơ,
(2) bật/tắt vựa, (3) đơn bàn giao, (4) biên nhận, (5) bảng giá.

Không nên đọc từ đầu tới cuối; dùng "go to definition" khi đọc một trang recycler
để xem hàm cụ thể.

## Tự kiểm tra

1. Ba bậc gói là gì, bao nhiêu? → BASIC 0đ, PREMIUM 59k/30d, PRO 1tr/365d.
2. Thanh toán đơn gói theo dõi bằng gì? → `VietQrCheckoutModal` polling
   `getServiceOrderStatus` mỗi 3 giây, đồng hồ 15 phút.
3. Giá ở `recycler/Catalog` khác `data/waste.ts` thế nào? → Catalog là giá vựa tự
   đặt (hiển thị cho người dân); `data/waste.ts` là giá mặc định toàn hệ thống.
4. `fetchRecyclerStatus` để làm gì? → Biết hồ sơ đã KYB duyệt chưa; nhiều chức năng
   chỉ mở sau duyệt.
5. File API lớn nhất repo là gì, đọc thế nào? → `recyclerWorkflowApi.ts` (2402 dòng);
   đọc theo nhóm chức năng, không đọc tuần tự.

**Tiếp:** [09 · Khu Nhân viên](09-khu-nhan-vien.md).

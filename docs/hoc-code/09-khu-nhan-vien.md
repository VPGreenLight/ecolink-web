# 09 · Khu Nhân viên (staff)

Chín trang trong khung `AdminShell role="staff"`:

| Trang | File | Dòng | Việc chính | Quyền cần |
| --- | --- | --- | --- | --- |
| Tổng quan | `pages/staff/Home.tsx` | 588 | việc đang chờ xử lý | — (luôn mở) |
| Duyệt AI sai | `pages/staff/AiReview.tsx` | 987 | duyệt ảnh AI nhận diện sai | `REVIEW_AI` |
| Bộ dữ liệu | `pages/staff/Dataset.tsx` | 432 | gán nhãn, đóng gói dataset | `CURATE_DATASET` |
| Thẩm định vựa | `pages/staff/Applications.tsx` | 557 | duyệt hồ sơ KYB | `VERIFY_RECYCLER` |
| Khiếu nại | `pages/staff/Complaints.tsx` | 874 | xử lý khiếu nại giao dịch | `HANDLE_COMPLAINT` |
| Tài khoản | `pages/staff/Accounts.tsx` | 663 | danh sách user/vựa | `MANAGE_ACCOUNTS` |
| Blog | `pages/staff/BlogEditor.tsx` | 814 | soạn/sửa bài | `MANAGE_BLOG` |
| Eco Facts | `pages/staff/EcoFacts.tsx` | 409 | quản lý Eco Fact | `MANAGE_INVENTORY` |
| Quà tặng | `pages/staff/Gifts.tsx` | 1339 | quà, voucher, tồn kho | `MANAGE_INVENTORY` |

> ⚠️ Bản 10/2026 dạy 10 trang staff, không có phân quyền theo `permissions`. Giờ
> **mỗi trang gắn một quyền**; staff thiếu quyền thì mục menu ẩn **và** vào thẳng
> URL cũng bị chặn. Đây là thay đổi kiến trúc quan trọng nhất của khu này.

---

# 1. Phân quyền theo `permissions` (trong `components/admin/Shell.tsx`)

## 1.1 Bảng route → quyền

```ts
const STAFF_ROUTE_PERMISSIONS: Record<string, readonly string[]> = {
  "/staff/ai-review":   ["REVIEW_AI", "ai.review"],
  "/staff/dataset":     ["CURATE_DATASET", "ai.dataset"],
  "/staff/applications":["VERIFY_RECYCLER", "partner.verify"],
  "/staff/complaints":  ["HANDLE_COMPLAINT", "complaint.handle"],
  "/staff/accounts":    ["MANAGE_ACCOUNTS", "account.manage"],
  "/staff/blog":        ["MANAGE_BLOG", "blog.write"],
  "/staff/ecofacts":    ["MANAGE_INVENTORY", "gift.manage"],
  "/staff/gifts":       ["MANAGE_INVENTORY", "gift.manage"],
}
```

Mỗi route có **mảng quyền**: có **một** quyền trong mảng là đủ. Vì sao hai mã cho
mỗi route (`"REVIEW_AI"` và `"ai.review"`)? Vì backend có thể trả quyền theo hai
kiểu đặt tên (hằng UPPER_SNAKE hoặc dot.case). Hàm so sánh chuẩn hoá cả hai:

```ts
function hasStaffRouteAccess(path: string, permissions?: readonly string[]): boolean {
  const required = STAFF_ROUTE_PERMISSIONS[path.replace(/\/+$/, "") || "/"]
  if (!required) return true                     // route không khai báo quyền → ai cũng vào
  if (!permissions || permissions.length === 0) return false
  const granted = new Set(permissions.map((p) => p.trim().toUpperCase()))
  return required.some((req) => granted.has(req.toUpperCase()))
}
```

## 1.2 Nạp quyền khi chưa có

```tsx
useEffect(() => {
  if (role === "staff" && session?.fromBackend && !Array.isArray(session.permissions)) {
    void fetchCurrentUserProfile()
  }
}, [role, session?.fromBackend, session?.permissions])
```

Khi mới đăng nhập, backend có thể chưa gửi `permissions` trong token (để nhẹ); Shell
chủ động gọi `fetchCurrentUserProfile()` lấy đủ rồi `updateSession`. Điều kiện
`!Array.isArray(session.permissions)` để chỉ gọi **một lần** — có quyền rồi thì thôi.

## 1.3 Hai lớp chặn

- **Menu ẩn** mục không có quyền (người dùng không thấy đường vào).
- **Vào thẳng URL** bị `AdminShell` chặn (không chỉ ẩn menu — bảo mật thật).

⚠️ Nhưng đây vẫn là lớp **giao diện**: backend phải kiểm quyền lại ở mọi API. Nếu
chỉ dựa vào frontend, người biết API có thể gọi trực tiếp.

---

# 2. `Home.tsx` (588) — việc đang chờ

Dashboard staff: số ảnh AI chờ duyệt, hồ sơ vựa chờ thẩm định, khiếu nại mới, bài
blog chờ duyệt — mỗi con số là lối tắt tới trang tương ứng. `data/ops.ts` có getter
tính số dự phòng (chương `05`); khi backend sống, `governanceApi` trả số thật.

Điểm thiết kế: **mỗi con số dẫn tới việc cần làm**, không chỉ để nhìn.

---

# 3. `AiReview.tsx` (987) — duyệt ảnh AI sai

Vòng lặp cải thiện mô hình:

```
Người dùng báo AI sai (Scanner/Guidance)
   │  submitAiFeedback  →  hàng đợi
   ▼
Staff mở /staff/ai-review
   │  fetchStaffAiFeedbackQueue  →  danh sách ảnh + nhãn AI + nhãn người dùng báo
   ├─ reviewStaffAiFeedback  (duyệt: đúng / sai / cần xem lại)
   └─ ảnh đúng → vào hàng đợi dán nhãn (Dataset)
```

`aiCurationApi.ts` cung cấp các hàm: `fetchStaffAiFeedbackQueue`,
`fetchStaffAiFeedbackDetail`, `reviewStaffAiFeedback`. Trang hiện ảnh gốc + khung
AI đoán + nhãn người dùng đề xuất, staff quyết định nhãn chuẩn.

---

# 4. `Dataset.tsx` (432) — bộ dữ liệu huấn luyện

Staff gán **nhãn chuẩn (ground truth)** cho ảnh, rồi đóng gói dataset để huấn luyện
lại model:

```ts
assignGroundTruthLabel(...)      // gán nhãn một ảnh
batchAssignAiLabels(...)         // gán hàng loạt
fetchAiDatasetDashboard()        // thống kê dataset
createAiDatasetVersion(...)      // tạo phiên bản dataset
downloadDatasetVersionZip(...)   // tải .zip (định dạng YOLO/ImageFolder)
```

Chia dữ liệu **Sticky Stratified Split 70/20/10** (train/val/test) chống rò rỉ: cùng
một ảnh không được nằm ở cả train lẫn test. Đây là quyết định kỹ thuật quan trọng —
nếu lẫn, model "học thuộc" test và điểm đánh giá ảo. Việc chia do backend làm (dùng
hash `SHA-256` để ổn định), frontend chỉ tải kết quả.

---

# 5. `Applications.tsx` (557) — thẩm định KYB

Staff duyệt hồ sơ đăng ký vựa (từ `/join-recycler`, chương `06c`): xem giấy tờ, ảnh
kho bãi, vị trí; chấp nhận → vựa được bật; từ chối → kèm lý do. Liên quan
`recyclerWorkflowApi` (`/api/v1/recyclers/*`).

---

# 6. `Complaints.tsx` (874) — xử lý khiếu nại

Người dân gửi khiếu nại (chương `06b`). Staff mở, xem bằng chứng (ảnh), lịch sử đơn,
rồi **giải quyết** (`resolveStaffComplaint`) — có thể hoàn tiền, cảnh cáo vựa, hoặc
bác bỏ kèm lý do. `fetchStaffComplaintDossier` gom toàn bộ hồ sơ vụ việc về một chỗ.

---

# 7. `Accounts.tsx` (663) — quản lý tài khoản

Danh sách user + vựa, xem chi tiết, khoá/mở tài khoản. Thay đổi trạng thái tài khoản
ảnh hưởng đăng nhập thật (backend kiểm `status` ở `/auth/me` — chương `03`).

---

# 8. `BlogEditor.tsx` (814) — soạn bài

Soạn/sửa bài blog có ảnh bìa, nội dung, danh mục. Bài staff viết vẫn cần admin duyệt
trước khi hiện công khai (`/admin/blog`, chương `11b`). Hai vai trò phối hợp: staff
soạn, admin xuất bản.

---

# 9. `EcoFacts.tsx` (409) và `Gifts.tsx` (1339)

- **EcoFacts**: quản lý nội dung "Eco Fact" (mở khoá theo điểm) — tạo/sửa/bật/tắt,
  gắn với mốc điểm. Nội dung này người dùng thấy trong `EcoFactsPage` (chương `06c`).
- **Gifts**: quà/voucher — ảnh, số điểm cần, tồn kho, nhập voucher. Trang lớn nhất
  khu staff (1339 dòng) vì phải xử lý upload ảnh, nhập voucher hàng loạt, quản lý
  tồn kho. Liên quan `gamificationApi` (`createStaffGift`, `restockStaffGift`,
  `importGiftVouchers`, `uploadStaffGiftImage`).

---

## 10. Năm điều đáng học

1. **Phân quyền hai chiều:** ẩn menu + chặn URL; nhưng bảo mật thật ở backend.
2. **Mã quyền hai kiểu** (`REVIEW_AI` vs `ai.review`) — chuẩn hoá khi so sánh.
3. **Nạp quyền một lần** khi backend chưa gửi kèm token.
4. **Chia dataset chống rò rỉ** (Sticky Stratified Split) — quyết định kỹ thuật ảnh
   hưởng độ tin của model.
5. **Mỗi con số trên dashboard dẫn tới việc cần làm**, không chỉ hiển thị.

## Tự kiểm tra

1. Staff thiếu quyền `REVIEW_AI` thì sao? → Mục "Duyệt AI" ẩn ở menu **và** vào
   thẳng `/staff/ai-review` bị `AdminShell` chặn.
2. Vì sao mỗi route có hai mã quyền? → Backend có thể trả `REVIEW_AI` hoặc `ai.review`;
   có một mã là đủ.
3. `AiReview` và `Dataset` liên quan thế nào? → Ảnh staff duyệt đúng ở `AiReview`
   chuyển sang `Dataset` để gán nhãn chuẩn và đóng gói huấn luyện.
4. Sticky Stratified Split chống vấn đề gì? → Rò rỉ dữ liệu (cùng ảnh ở cả train và
   test) khiến điểm đánh giá ảo.
5. Bài staff viết có hiện ngay không? → Không; cần admin duyệt (`/admin/blog`).

**Tiếp:** [10 · Khung làm việc](10-khung-lam-viec.md).

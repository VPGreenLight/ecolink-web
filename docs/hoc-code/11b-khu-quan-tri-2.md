# 11b · Khu Quản trị II — cấu hình, nội dung, tài khoản nội bộ

Chín trang cấu hình của admin (bốn trang số liệu ở chương `11`).

| Trang | File | Dòng | Việc chính |
| --- | --- | --- | --- |
| Tài khoản staff | `pages/admin/StaffAccounts.tsx` | 958 | tạo/khoá nhân viên |
| Phân quyền | `pages/admin/Permissions.tsx` | 421 | gán quyền cho từng staff |
| Duyệt blog | `pages/admin/BlogReview.tsx` | 688 | duyệt bài staff viết |
| Danh mục rác | `pages/admin/Categories.tsx` | 537 | loại rác hệ thống |
| Chính sách | `pages/admin/Policy.tsx` | 579 | chính sách phân loại + nền tảng |
| Điểm & hạng | `pages/admin/Gamification.tsx` | 874 | cấu hình điểm, hạng cây |
| Bảng xếp hạng | `pages/admin/Leaderboard.tsx` | 771 | chu kỳ xếp hạng |
| Hồ sơ admin | `pages/admin/AccountProfile.tsx` | 380 | thông tin được cấp |
| Đổi mật khẩu | `pages/admin/AccountPassword.tsx` | 145 | đổi mật khẩu |

> ⚠️ Bản 10/2026 dạy phần lớn các trang này là form đọc/ghi `data/*.ts`. Giờ chúng
> gọi `governanceApi`, `gamificationApi`, `policyApi`, `blogApi`, `wasteScanApi` —
> thay đổi có hiệu lực thật trên backend.

---

# 1. Nhóm tài khoản & quyền — quan trọng nhất

## 1.1 `StaffAccounts.tsx` (958) — quản lý nhân viên

```tsx
import { getAdminStaffList, createAdminStaff, updateAdminStaff, lockOrUnlockStaff } from "@/lib/governanceApi"
```

Admin tạo tài khoản nhân viên (chọn quyền ban đầu), sửa, khoá/mở. Tạo staff không
giống tạo user — staff phải có bộ `permissions` hợp lệ, vì menu/route staff lọc theo
chúng (chương `09`). `getPermissionCatalog()` trả danh mục quyền để admin chọn (không
gõ tay mã quyền).

## 1.2 `Permissions.tsx` (421) — gán quyền chi tiết

```ts
getPermissionCatalog()          // danh mục quyền + mô tả
getStaffPermissions(staffId)    // quyền hiện tại của một staff
updateStaffPermissions(...)     // cập nhật
```

## 1.3 Mã quyền hai kiểu — cùng một chỗ dịch

```ts
export function toUiPerm(code: string): string       // canonical → UPPER_SNAKE hiển thị
export function toCanonicalPerm(idOrCode: string): string  // về dạng chuẩn gửi backend
```

Backend và giao diện có thể dùng hai cách đặt tên (`REVIEW_AI` vs `ai.review`, xem
`STAFF_ROUTE_PERMISSIONS` chương `09`). Hai hàm này là chỗ **duy nhất** chuyển đổi.
Mọi so sánh quyền phải đi qua đây, đừng so chuỗi thô.

## 1.4 Phân quyền nhân viên khác với đăng nhập

- `RequireRole` chặn theo **vai trò** (`staff` vs `admin`).
- `permissions` chặn theo **quyền** trong vai trò staff (một staff không thấy hết).
- Admin có toàn quyền (không lọc theo `permissions`).

Ba lớp, ba mục đích — đừng gộp.

---

# 2. `BlogReview.tsx` (688) — duyệt bài

```tsx
import { fetchAdminPendingBlogs } from "@/lib/blogApi"
```

Luồng hai vai trò: staff soạn (`staff/BlogEditor`, chương `09`) → admin duyệt
(`fetchAdminPendingBlogs`, rồi approve/reject) → bài mới hiện ở `/blog` công khai.
Admin cũng xem/sửa mọi bài (`fetchStaffBlogs`).

---

# 3. `Categories.tsx` (537) — danh mục rác hệ thống

```ts
createWasteCategory / updateWasteCategory / toggleWasteCategoryStatus   // wasteScanApi
```

Danh mục loại rác **dùng chung** cho Scanner, `/waste`, `/guidance`, bảng giá vựa.
`Category` là nguồn chân lý; `data/waste.ts` (chương `05`) chỉ là bản mặc định. Tắt
một loại (`toggleWasteCategoryStatus`) thì nó biến khỏi lựa chọn mới nhưng dữ liệu cũ
giữ nguyên.

`publishSortingRule` / `upsertSortingRule` — quy tắc phân loại đi kèm danh mục, admin
xuất bản thì `/guidance` mới hiện luật mới.

---

# 4. `Policy.tsx` (579) và `PlatformPoliciesTab`

- `Policy.tsx` — chính sách **phân loại rác** (luật xử lý từng loại).
- `admin/PlatformPoliciesTab.tsx` (chương `10`) — chính sách **nền tảng** (privacy,
  terms, quy tắc chung) mà `/terms` công khai đọc.

Hai loại chính sách khác nhau, đừng lẫn: phân loại rác là nghiệp vụ, nền tảng là pháp
lý. Cả hai qua `policyApi.ts`.

---

# 5. `Gamification.tsx` (874) và `Leaderboard.tsx` (771)

## 5.1 Gamification — điểm và hạng cây

Cấu hình điểm check-in, điểm theo kg, ngưỡng lên hạng, quà. Thay đổi ở đây ảnh hưởng
cách tính điểm người dùng. Liên quan `gamificationApi` (`fetchStaffGifts`,
`createStaffGift`… và cấu hình ở `governanceApi`).

⚠️ Đổi ngưỡng hạng khi đã có người dùng: xác định rõ là áp dụng lại toàn bộ hay chỉ
từ giờ. Backend quyết định; frontend chỉ gửi cấu hình.

## 5.2 Leaderboard — chu kỳ xếp hạng

```tsx
import { formatViDate } from "@/lib/blogApi"
```

Admin đặt chu kỳ (tuần/tháng), xem bảng xếp hạng hiện tại, chốt kỳ để trao thưởng.
`formatViDate` định dạng ngày kiểu Việt (dùng chung với blog — đừng viết lại).

---

# 6. Hai trang tài khoản admin (380 + 145)

`AccountProfile.tsx` / `AccountPassword.tsx` — như `/account/*` nhưng gọn, trong
`AdminShell`. `AccountProfile` còn hiện dữ liệu tổng quan cho admin (đếm hàng đợi AI,
hồ sơ, khiếu nại, blog chờ) — gần như một dashboard mini. Đây là lý do nó 380 dòng
chứ không phải form hồ sơ đơn giản.

---

# 7. Bốn điều đáng học

1. **Ba lớp quyền**: vai trò (`RequireRole`) → quyền staff (`permissions`) → admin toàn
   quyền.
2. **`toUiPerm`/`toCanonicalPerm`** là chỗ duy nhất dịch mã quyền — đừng so chuỗi thô.
3. **Tạo staff khác tạo user**: staff phải có bộ quyền hợp lệ.
4. **Hai loại chính sách** (phân loại rác vs nền tảng) — đừng lẫn.

## Tự kiểm tra

1. Vì sao không được so sánh chuỗi quyền trực tiếp? → Backend có thể trả `REVIEW_AI`
   hoặc `ai.review`; phải qua `toCanonicalPerm`/`toUiPerm`.
2. Admin có bị lọc theo `permissions` không? → Không; admin toàn quyền, chỉ staff lọc.
3. Bài staff viết hiện ngay trên `/blog` không? → Không; admin duyệt ở `/admin/blog`.
4. `Policy.tsx` và `PlatformPoliciesTab` khác nhau thế nào? → Phân loại rác (nghiệp vụ)
   vs nền tảng (privacy/terms cho `/terms`).

**Tiếp:** [12 · Kiểm thử & CSS](12-kiem-thu-va-css.md).

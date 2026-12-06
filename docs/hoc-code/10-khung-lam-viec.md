# 10 · Khung làm việc (portal & admin shell)

Khu sau đăng nhập có hai khung:

- `components/Portal.tsx` (507 dòng) — sidebar cho **user** (dùng `PORTAL_NAV.user`)
  và một bộ component UI dùng chung.
- `components/admin/Shell.tsx` (664 dòng) — khung cho **recycler/staff/admin**: thanh
  đầu trang 56px, sidebar sticky desktop, drawer mobile, chuông thông báo, lọc menu
  theo quyền (chương `09`).

Cùng nhóm có bộ UI `components/admin/ui.tsx` và widget: `CheckIn`, `Leaderboard`,
`VirtualTreeFab`, `admin/PlatformPoliciesTab`.

> ⚠️ Bản 10/2026 dạy `components/admin/Assistant.tsx` (trợ lý hỏi đáp nổi). **File
> đã bị xoá** 28/11. Thay vào đó là `PlatformPoliciesTab.tsx` (chính sách nền tảng)
> và chuông thông báo realtime.

---

# 1. Hai bộ component UI — trùng tên có chủ ý

`components/Portal.tsx` và `components/admin/ui.tsx` **đều export** `PageHead`,
`Stat`, `StatRow`, `Table`, `Td`, `Status`, `Empty`, `Field`… Trùng tên là **cố ý**:

- Trang công khai & khu user/recycler import từ `@/components/Portal`.
- Trang staff/admin import từ `@/components/admin/ui`.

Hai bộ có kích thước chữ/padding khác nhau: `Portal` rộng rãi (đọc trên màn lớn),
`admin/ui` gọn hơn (console nhiều dữ liệu). Cùng API component để đọc code không phải
nhớ hai cách dùng.

⚠️ Hệ quả: **sửa một bộ không đổi bộ kia.** Nếu đổi `PageHead` ở `Portal` mà không
đổi ở `admin/ui`, giao diện hai khu lệch nhau. Khi sửa UI dùng chung, phải sửa **cả
hai** (hoặc chấp nhận khác biệt có chủ ý).

`admin/ui.tsx` có thêm `ColumnChart` — biểu đồ cột cho dashboard staff/admin.

## 1.1 `PageHead` — tiêu đề trang

```tsx
<PageHead eyebrow="Tổng quan" title="..." body="..." action={<Button/>} />
```

Ba phần: nhãn nhỏ phía trên (eyebrow), tiêu đề, mô tả; `action` là nút bên phải.
Đây là khuôn tiêu đề của mọi trang sau đăng nhập — dùng lại thay vì mỗi trang tự viết
`<h1>`.

## 1.2 `Stat` / `StatRow` — số liệu

`Stat` một con số (nhãn, giá trị, đơn vị, ghi chú). `StatRow` bọc nhiều `Stat` thành
hàng. Chương `13` bàn về "khi nào được tô màu số liệu" — đại đa số `Stat` để `plain`
(chữ trên nền sáng), chỉ **một** dải số liệu tổng quan mỗi trang được `tone="brand"`.

## 1.3 `Table` / `Td` / `Status` / `Empty` / `Field` / `Skeleton`

- `Table` + `Td` — khung bảng dữ liệu (bọc `overflow-x-auto` để cuộn ngang trên mobile).
- `Status` — nhãn trạng thái (`todo`/`wait`/`ok`/`off`), một hệ màu xanh.
- `Empty` — khối "chưa có gì" thay cho danh sách rỗng (tránh trang trắng khi API trả mảng rỗng).
- `Field` — nhãn + control + gợi ý, bọc `<label>` thật (bàn phím Tab tự chuyển).
- `TableSkeleton` / `CardListSkeleton` — khung nhấp nháy trong lúc tải.

---

# 2. `Portal.tsx` (507) — sidebar khu user

```tsx
export default function Portal({ role }: { role: Role }) {
  // sidebar trái (desktop) + drawer (mobile) dựng từ PORTAL_NAV[role]
  // có ConfirmLogoutDialog khi đăng xuất
}
```

- `PORTAL_NAV[role]` (chương `05`) liệt kê menu theo nhóm. `user` không dùng sidebar
  này (mảng rỗng) — user dùng `Layout` công khai trực tiếp. `Portal` chủ yếu cho
  **recycler** khi cần khung nhẹ (nhưng current recycler dùng `AdminShell`).
- Drawer mobile: bấm nút menu mở `aside` trượt vào, `Escape` hoặc bấm nền để đóng.
- Đăng xuất mở `ConfirmLogoutDialog` (không đăng xuất ngay — hỏi lại).

## 2.1 Vì sao vẫn giữ `Portal` khi có `AdminShell`?

`Portal` là khuôn **cũ/đơn giản hơn** (sidebar + nội dung), `AdminShell` là khuôn đầy
đủ (thanh trên + sidebar + drawer + thông báo + quyền). Route hiện tại: recycler/
staff/admin dùng `AdminShell`; `Portal` còn được dùng trong vài bối cảnh và làm nơi
chứa bộ component UI `Portal`. Nếu bạn thấy hai khung na ná nhau, đó là lý do lịch sử —
không cần gộp ngay, nhưng biết để không sửa nhầm.

---

# 3. `AdminShell.tsx` (664) — khung làm việc đầy đủ

## 3.1 Ba vùng

```
┌───────────────────────────────────────────────┐
│ Topbar 56px: logo + tên vai trò + chuông + ẩn  │  ← luôn hiện
├──────────┬────────────────────────────────────┤
│ Sidebar  │  <Outlet/>  nội dung trang          │  ← desktop: sidebar sticky
│ (PORTAL_ │                                     │     mobile: drawer trượt
│  NAV)    │                                     │
└──────────┴────────────────────────────────────┘
```

## 3.2 Chuông thông báo

Shell gọi `fetchMyNotifications` + mở hub `/hubs/notifications` (chương `07b`).
Số chưa đọc cập nhật realtime; bấm chuông mở dropdown hoặc dẫn tới trang thông báo.

## 3.3 Menu lọc theo quyền (chương `09`)

`hasStaffRouteAccess(path, permissions)` quyết định mục nào hiện. Với recycler/admin
không lọc (mọi mục mở); với staff lọc theo `permissions`.

## 3.4 Đóng drawer khi đổi trang

```tsx
useEffect(() => { setOpen(false) }, [location.pathname])
```

Bấm một mục menu trên mobile → điều hướng → drawer phải tự đóng. Không có effect này,
drawer che trang vừa mở.

## 3.5 Menu tài khoản nội bộ

```ts
const ACCOUNT_ITEMS = {
  recycler: [["/", "Home"], ["/recycler/facility", ...], ["/account/profile", ...], ...],
  staff:    [["/staff/account", ...], ["/staff/account/password", ...]],
  admin:    [["/admin/account", ...], ["/admin/account/password", ...]],
}
```

Comment trong file giải thích: staff/admin **không** dùng `/account/profile` của người
dân (trang đó có điểm cây ảo, lịch thu gom…) — dùng trang riêng trong cùng khung.
Recycler thì dùng `/account/profile` được (vì cũng là tài khoản có giao dịch).

---

# 4. Widget dùng chung

## 4.1 `CheckIn.tsx` (267) — điểm danh

Component nút/ô điểm danh hằng ngày. Dùng ở `Rewards` và `Gamification` (chương `06b`,
`07`). Gọi `performDailyCheckin`, hiện chuỗi 7 ngày và phần thưởng kế tiếp.

## 4.2 `Leaderboard.tsx` (447) — bảng xếp hạng

Dùng ở `/leaderboard` công khai và dashboard. Vẽ thứ hạng, điểm, hạng cây. Dữ liệu từ
`fetchLeaderboard` (chương `06c`). Tách component để hai nơi không lặp logic.

## 4.3 `VirtualTreeFab.tsx` (384) — nút cây ảo nổi

Nút tròn nổi góc màn hình, chỉ ở 4 trang (`/`, `/scanner`, `/map`, `/rewards` — chương
`02`). Bấm mở panel cây ảo thu nhỏ, cho tưới/nâng cấp nhanh mà không rời trang. Đọc
trạng thái cây từ `virtualTree.ts` + API.

## 4.4 `admin/PlatformPoliciesTab.tsx` (546) — chính sách nền tảng

Tab quản lý chính sách nền tảng (privacy, terms, quy tắc…) cho admin. Thay chỗ của
Assistant cũ. Dùng `policyApi.ts` (`createPlatformPolicy`, `updatePlatformPolicy`,
`setPlatformPolicyStatus`, `deletePlatformPolicy`). Nội dung admin nhập ở đây chính là
nội dung `/terms` công khai đọc (chương `06c`).

---

# 5. Năm điều đáng học

1. **Trùng tên component có chủ ý** (`Portal` vs `admin/ui`) — sửa UI chung phải sửa
   cả hai.
2. **Một `PageHead` cho mọi trang sau đăng nhập** — tiêu đề nhất quán.
3. **Drawer tự đóng khi đổi trang** — chi tiết UX nhỏ, thiếu là drawer che trang.
4. **Menu lọc theo quyền** + trang tài khoản riêng cho staff/admin.
5. **Widget dùng chung** (`CheckIn`, `Leaderboard`, `VirtualTreeFab`) — cùng logic,
   nhiều nơi.

## Tự kiểm tra

1. Vì sao `Portal.tsx` và `admin/ui.tsx` cùng export `PageHead`? → Hai bộ UI cho hai
   khu có kích thước khác nhau; cùng API để đọc code không phải nhớ hai cách dùng.
2. Sửa `PageHead` ở `Portal` thì `admin/ui` có đổi theo? → Không; phải sửa cả hai nếu
   muốn nhất quán.
3. Drawer mobile tự đóng nhờ đâu? → `useEffect(() => setOpen(false), [location.pathname])`.
4. Staff/admin dùng trang tài khoản nào? → `/staff/account` hoặc `/admin/account` trong
   `AdminShell`, không dùng `/account/profile` của người dân.
5. `Assistant.tsx` còn không? → Không, xoá 28/11; `PlatformPoliciesTab` thay vào.

**Tiếp:** [11 · Khu Quản trị I](11-khu-quan-tri-1.md).

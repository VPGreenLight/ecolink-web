# 07b · Tài khoản (dùng chung 4 vai trò)

Ba trang tài khoản ai cũng vào được sau khi đăng nhập (user, recycler, staff, admin):

| Trang | File | Dòng | Việc chính |
| --- | --- | --- | --- |
| Hồ sơ | `pages/account/Profile.tsx` | 432 | thông tin cá nhân, ảnh đại diện, số liệu |
| Mật khẩu | `pages/account/Password.tsx` | 322 | đổi mật khẩu |
| Thông báo | `pages/account/Notifications.tsx` | 394 | danh sách thông báo, đánh dấu đã đọc |

> ⚠️ Bản 10/2026 dạy `account/Profile` và `account/Password` là form đơn giản đọc
> từ dữ liệu tĩnh. Giờ cả ba gọi API thật. Ngoài ra staff/admin có bản **riêng**
> trong khung làm việc (`/staff/account`, `/admin/account` — chương `09`, `10`), còn
> `/account/*` nằm trong `Layout` công khai dùng cho user/recycler.

## 1. `Profile.tsx` (432) — hồ sơ và số liệu

```tsx
import { getAccessToken, ROLE_LABEL, useSession } from "@/lib/session"
import { useEntitlements } from "@/lib/servicePackageApi"
import { initApiState, isSsrSmokeTest } from "@/lib/hydration"
import { fetchHandoverOrdersResult, fetchUserTransactions } from "@/lib/recyclerWorkflowApi"
import { fetchLeaderboard } from "@/lib/gamificationApi"
```

Trang gộp hai phần:

1. **Thông tin cá nhân** — đọc từ `useSession()` (đã có sẵn trong `localStorage`),
   cho sửa tên/email/số điện thoại qua `authApi`, upload ảnh đại diện qua
   `components/AvatarCropper.tsx` (255 dòng — cắt ảnh tròn trước khi upload).
2. **Số liệu cá nhân** — gọi song song nhiều API: đơn bàn giao, giao dịch, thứ hạng
   xếp hạng, gói dịch vụ. Hàm `Promise.all([...])` gom lại, set state một lần.

### 1.1 Vì sao có `initApiState` / `isSsrSmokeTest`

`npm run check` render trang trong Node (không `window`, không backend). Nếu trang
khởi tạo state bằng dữ liệu cần API, SSR sẽ render rỗng và test báo lỗi. Hai hàm
này cho trang **giá trị seed** khi SSR và **giá trị rỗng** trên trình duyệt thật
(tránh nháy số giả). Chi tiết chương `12`.

### 1.2 `useEntitlements` — hiện gói dịch vụ

Người dùng thấy họ đang ở gói nào (BASIC/PREMIUM/PRO), ảnh hưởng quyền lợi (ví dụ
tích xanh trên bản đồ, quà được đổi). Hook đọc từ `servicePackageApi`.

## 2. `Password.tsx` (322) — đổi mật khẩu

```tsx
import { changeCurrentUserPassword, formatAuthError } from "@/lib/authApi"
```

Form gồm: mật khẩu hiện tại, mật khẩu mới, xác nhận. Validate client (độ dài, khớp
nhau) rồi gọi `changeCurrentUserPassword`. Lỗi backend dịch qua `formatAuthError`.

Ba quyết định đáng học:

1. **Bắt nhập mật khẩu hiện tại.** Không cho đổi khi không biết mật khẩu cũ — chặn
   kẻ chiếm được máy đang mở phiên đổi mật khẩu để khoá chủ.
2. **Không echo mật khẩu.** Sau khi đổi, form xoá trắng các ô, không hiện lại.
3. **Thông báo sau đổi.** Bản cũ hứa "đổi xong mọi thiết bị khác đăng xuất" — chỉ
   đúng nếu backend thật sự thu hồi refresh token cũ. Code hiện tại gọi API đổi; việc
   thu hồi phiên là của backend. Đừng hứa điều code không làm.

## 3. `Notifications.tsx` (394) — thông báo realtime

```tsx
import { initApiLoading, initApiState, isSsrSmokeTest } from "@/lib/hydration"
import { hasLiveBackendAuth, useSession } from "@/lib/session"
```

Trang liệt kê thông báo, đánh dấu đã đọc, và **nhận thông báo mới realtime**.

### 3.1 Realtime qua `/hubs/notifications`

`notificationsApi.ts` mở hub `/hubs/notifications`. Khi có sự kiện mới (đơn được
nhận, khiếu nại được xử lý, quà giao…), backend đẩy về. `AdminShell` (chương `10`)
và `Navbar` (chương `04`) đều hiện **chuông số chưa đọc**, cập nhật qua cùng hub.

### 3.2 Đánh dấu đã đọc + điều hướng

Mỗi thông báo có `resolveNotificationTarget` (trong `notificationsApi.ts`) trả về
URL cần mở (ví dụ "đơn X được xác nhận" → `/user/receipt?order=X`). Bấm thông báo
→ đánh dấu đã đọc (`markNotificationRead`) → điều hướng tới target. Đây là mẫu
"thông báo phải dẫn tới việc cần làm", không chỉ là chữ.

### 3.3 Ba page dùng chung một component

Cùng `Notifications.tsx` phục vụ `/account/notifications`, `/staff/notifications`,
`/admin/notifications`, `/recycler/notifications` — chỉ khác khung bao ngoài. Logic
đọc/hiển thị như nhau; đích đến của từng thông báo do backend gắn, không phụ thuộc
vai trò.

## 4. Bản riêng cho staff/admin

Staff và admin có `/staff/account`, `/staff/account/password`, `/admin/account`,
`/admin/account/password` — dùng `pages/admin/AccountProfile.tsx` (380) và
`AccountPassword.tsx` (145). Chúng nằm trong `AdminShell` (không navbar công khai),
vì nhân viên làm việc trong khung riêng. Nội dung tương tự `/account/*` nhưng nhìn
gọn hơn (không có số liệu người dân như đơn/xếp hạng).

🔍 Vì sao không dùng chung một trang? Vì khung khác (`AdminShell` vs `Layout`) và
dữ liệu khác (staff không có đơn bàn giao/xếp hạng người dân). Dùng chung sẽ phải
rẽ nhánh theo vai trò bên trong — rối hơn hai trang gọn.

## 5. Bốn điều đáng học

1. **`/account/*` là dùng chung 4 vai trò**, `RequireRole` bọc `<Outlet/>` một lần
   (chương `02`).
2. **Đổi mật khẩu phải có mật khẩu cũ** — chặn chiếm máy đổi mật khẩu.
3. **Thông báo phải có đích** (`resolveNotificationTarget`) — dẫn tới việc cần làm.
4. **Không hứa điều code không làm**: kiểm tra backend có thật thu hồi phiên không
   trước khi viết "mọi thiết bị khác đăng xuất".

## Tự kiểm tra

1. `/account/profile` và `/admin/account` khác nhau thế nào? → Cùng nội dung hồ sơ,
   nhưng `/account/*` trong `Layout` công khai cho 4 vai trò; `/admin/account` trong
   `AdminShell`, gọn hơn.
2. Vì sao đổi mật khẩu bắt nhập mật khẩu cũ? → Chặn người chiếm được máy đang mở
   phiên đổi mật khẩu để khoá chủ.
3. `resolveNotificationTarget` để làm gì? → Trả URL đích của thông báo để bấm là tới
   đúng việc cần làm.
4. Chuông chưa đọc cập nhật từ đâu? → Hub `/hubs/notifications` (realtime).
5. Vì sao trang dùng `initApiState`? → SSR test render trong Node; seed giá trị để
   test thấy nội dung, trên trình duyệt bắt đầu rỗng.

**Tiếp:** [08 · Khu Cơ sở thu mua](08-khu-co-so-thu-mua.md).

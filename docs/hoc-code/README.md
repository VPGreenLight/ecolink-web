# Hiểu 100% EcoLink Web

Tài liệu này viết cho người **gần như chưa biết code**. Mỗi tài liệu giải thích
*code làm gì* và *tại sao viết như vậy*, không chỉ dịch từ khoá tiếng Anh sang tiếng Việt.
Hình vẽ dùng ASCII (hiển thị đúng ở mọi editor); từ tài liệu `13` trở đi có thêm
**hình SVG** trong thư mục `anh/` — mở bằng trình duyệt hoặc xem trước trong VS Code.

> **Cập nhật 2026-11-30.** Bản trước viết ngày 21/10, khi app còn là *demo tĩnh
> không có backend*. Từ tháng 11 app đã nối backend thật (.NET WebApi + SignalR),
> số dòng tăng gần 5 lần, nhiều trang bị xoá/thay. Toàn bộ 16 chương đã được
> viết lại theo code hiện tại. Nếu bạn đọc một câu thấy sai so với code, **code
> là đúng** — báo lại để sửa tài liệu.

## Sự thật cần biết trước

Dự án có **121 file TypeScript, ≈ 59.300 dòng code**. Không ai đọc hết trong một
buổi, và cũng không cần. Code chia thành 4 lớp:

```
LỚP KHUNG     ≈ 1.000 dòng   App.tsx, lazyPages, Layout, RequireRole, session.ts
   ↓ quyết định "vào trang nào, ai được vào, khung trang trông ra sao"

LỚP API       ≈ 10.900 dòng  src/lib/api.ts + 19 file *Api.ts
   ↓ mỗi module nghiệp vụ một file: gọi endpoint, khai báo kiểu dữ liệu trả về

LỚP DỮ LIỆU   ≈ 1.700 dòng   src/data/*.ts
   ↓ chữ, giá, danh mục tĩnh, giá trị mặc định — không phải dữ liệu thật từ DB

LỚP MÀN HÌNH  ≈ 46.000 dòng  src/pages/*, src/components/*
   ↓ mỗi file = một màn hình: bày dữ liệu ra, gọi API, bắt sự kiện
```

Ba điều khác hẳn bản cũ, cần biết trước khi đọc:

1. **Có backend.** Mọi thao tác nghiệp vụ gọi `/api/v1/*` xuống .NET WebApi.
   `src/data/*.ts` chỉ còn là danh mục tĩnh + giá trị mặc định, không phải "database".
2. **Không có mật khẩu trong trình duyệt.** JWT + refresh token giữ **trong RAM**,
   phiên bền vững nhờ **HttpOnly cookie** do backend đặt. `localStorage` chỉ lưu
   object phiên (tên, vai trò, điểm) để F5 không mất giao diện.
3. **Trang nạp theo route.** `App.tsx` không import tĩnh 55 trang nữa; mỗi trang
   là một chunk riêng trong `lazyPages.ts`, chỉ tải khi vào URL đó.

Hiểu **lớp khung** thì mọi trang còn lại chỉ là biến thể của cùng một công thức.
Vì vậy lộ trình học khung trước, màn hình sau.

## Cách học (5 lượt)

| Lượt | Việc làm | Mục tiêu |
| --- | --- | --- |
| 1. Chạy | `npm install` → `npm run dev`, mở http://localhost:5173 | Tay chạm mắt thấy app thật |
| 2. Khung | Đọc `00` → `03` | Biết một cú click đi qua những file nào |
| 3. API & dữ liệu | Đọc `05`, `05b` | Biết dữ liệu thật đến từ đâu, mock nằm ở đâu |
| 4. Trang | Đọc lần lượt `03b` → `12`, mỗi ngày 1–2 file | Đọc được bất kỳ file nào |
| 5. Tùy biến & phỏng vấn | `13` → `14` → `15` | Tự đổi app, tự tin đi làm |

Quy tắc khi đọc một file code: **đọc từ trên xuống, nhưng chỉ cần trả lời 4 câu**

1. File này *nhận vào* cái gì? (props, tham số, import)
2. Nó *giữ* trạng thái gì? (`useState`, hằng số)
3. Nó *vẽ ra* cái gì? (phần `return (...)` — thường chiếm 80% độ dài)
4. Nó *phản ứng* với cái gì? (`onClick`, `onChange`, `useEffect`, gọi API)

## Lộ trình

| # | Tài liệu | Nội dung | Trạng thái |
| --- | --- | --- | --- |
| 00 | [Bản đồ dự án](00-ban-do.md) | App là gì, stack, cây thư mục, 4 vai trò, 3 khung, luồng chạy | ✅ |
| 01 | [React trong 20 phút](01-react-co-ban.md) | Component, JSX, props, state, hook, TS, Tailwind — ví dụ từ repo này | ✅ |
| 02 | [Một trang được sinh ra thế nào](02-khoi-dong.md) | `index.html` → `main.tsx` → `App.tsx` → `lazyPages` → `Layout` — từng dòng | ✅ |
| 03 | [Đăng nhập và phân quyền](03-phien-dang-nhap.md) | `session.ts` (JWT trong RAM + cookie) + `RequireRole.tsx` | ✅ |
| 03b | [Cửa vào: đăng nhập, đăng ký, đặt lại mật khẩu](03b-cua-vao-dang-nhap.md) | `AuthForm.tsx`, `AuthLayout`, `popupAuth.ts`, `ResetPassword.tsx` | ✅ |
| 04 | [Khung công khai](04-khung-cong-khai.md) | `Navbar`, `MobileNav`, `Footer`, `Layout` | ✅ |
| 05 | [Lớp dữ liệu](05-du-lieu.md) | 12 file `src/data/*`, cái nào là danh mục thật, cái nào là dự phòng | ✅ |
| 05b | [Lớp API: nói chuyện với backend](05b-lop-api.md) | `api.ts` (ApiResponse, refresh single-flight, dò cổng) + 19 file `*Api.ts` + SignalR | ✅ |
| 06 | [Trang chủ & Scanner](06-home-scanner.md) | `Home.tsx`, `Scanner.tsx` — camera + AI đa mô hình | ✅ |
| 06b | [Góp ý & Đổi thưởng](06b-feedback-rewards.md) | `Feedback.tsx` (validate form), `Rewards.tsx` (điểm danh) | ✅ |
| 06c | [Các trang công khai còn lại](06c-trang-cong-khai.md) | `MapPage`, `Blog`, `BlogDetail`, `Guidance`, `Waste`, `Terms`, `JoinRecycler`, `Leaderboard` | ✅ |
| 07 | [Khu Người dân](07-khu-nguoi-dan.md) | `pages/user/*` + `Chat.tsx` (thương lượng thời gian thực) | ✅ |
| 07b | [Tài khoản](07b-tai-khoan-nguoi-dan.md) | `account/Profile.tsx`, `account/Password.tsx`, `account/Notifications.tsx` | ✅ |
| 08 | [Khu Cơ sở thu mua](08-khu-co-so-thu-mua.md) | `pages/recycler/*` (7 file) + gói dịch vụ VietQR | ✅ |
| 09 | [Khu Nhân viên](09-khu-nhan-vien.md) | `pages/staff/*` (9 file) + phân quyền theo `permissions` | ✅ |
| 10 | [Khung làm việc](10-khung-lam-viec.md) | `Portal`, `admin/Shell`, `admin/ui`, `PlatformPoliciesTab`, `CheckIn`, `Leaderboard` | ✅ |
| 11 | [Khu Quản trị I](11-khu-quan-tri-1.md) | `Home`, `Reports`, `Reconciliation`, `Fees` — theo dõi & đối soát | ✅ |
| 11b | [Khu Quản trị II](11b-khu-quan-tri-2.md) | 9 trang cấu hình, nội dung, tài khoản nội bộ | ✅ |
| 12 | [Kiểm thử & CSS](12-kiem-thu-va-css.md) | `check.tsx`, `check-routes.tsx`, `hydration.ts`, `index.css` | ✅ |
| 13 | [Tùy biến: sửa được gì, không sửa được gì](13-tuy-bien.md) | 5 mức tùy biến, bảng "trông sửa được mà không", quy trình sửa an toàn | ✅ |
| 14 | [Học code từ số 0](14-hoc-code-tu-so-0.md) | 16 buổi (HTML/CSS/JS/TS/React/Git…), sân chơi tự làm, lộ trình 8 tuần | ✅ |
| 15 | [Phỏng vấn & đi làm](15-phong-van.md) | Bài giới thiệu 90 giây, CV, 40 câu hỏi phỏng vấn, lộ trình 6 tháng | ✅ |
| NK | [Quy trình ghi nhật ký làm việc](../QUY_TRINH_GHI_NHAT_KY.md) | Quy định lưu lịch sử trao đổi làm minh chứng nộp giảng viên | ✅ |

> **Hình minh họa** của các tài liệu `13`–`15` nằm trong [`anh/`](anh/) (file `.svg`).

Mỗi tài liệu từ `04` trở đi theo cùng một khuôn:

- **Màn hình này để làm gì** (nghiệp vụ, 2–3 câu)
- **Sơ đồ** luồng dữ liệu / luồng bấm
- **Từng khối code**: dải dòng nào, làm gì, tại sao làm thế, nếu xoá thì hỏng gì
- **Tự kiểm tra**: câu hỏi + đáp án

## Bản đồ file (để tra nhanh)

```
ecolink-web/
├─ index.html            vỏ HTML duy nhất, chứa <div id="root">
├─ vite.config.ts        dev server: HTTPS tự sinh, proxy /api & /hubs, tắt HMR
├─ tsconfig.json         luật TypeScript (strict)
├─ .env.example          biến môi trường mẫu — copy thành .env.local
├─ docs/                 tài liệu (bạn đang ở đây)
└─ src/
   ├─ main.tsx           11 dòng — gắn React vào #root
   ├─ App.tsx            226 dòng — bảng route, chia 3 khung (công khai / làm việc / auth)
   ├─ lazyPages.ts       85 dòng — mỗi trang một chunk, nạp khi vào route
   ├─ index.css          376 dòng — Tailwind v4 @theme: màu, font, class dùng lại
   ├─ check.tsx          173 dòng — smoke test render 60 trang/component
   ├─ check-routes.tsx   164 dòng — test cây route thật theo từng vai trò
   ├─ lib/               20 file ≈ 10.900 dòng — session, api, và 19 client nghiệp vụ
   ├─ hooks/             useDebouncedValue — hoãn xử lý gõ phím
   ├─ data/              12 file ≈ 1.700 dòng — danh mục tĩnh + giá trị mặc định
   ├─ components/        26 file ≈ 7.900 dòng — khung dùng chung + widget
   └─ pages/             55 file ≈ 38.000 dòng — màn hình, chia theo vai trò
```

## Bảng tra: file nào dạy ở chương nào

| Bạn muốn hiểu | Mở chương |
| --- | --- |
| URL → trang nào, ai được vào | `02`, `03` |
| Đăng nhập, JWT, cookie, refresh token | `03` |
| Form đăng nhập, popup, Google | `03b` |
| Navbar, menu, tab bar mobile | `04` |
| Số liệu tĩnh ở đâu, mock ở đâu | `05` |
| Gọi API, xử lý lỗi, SignalR | `05b` |
| Camera + AI nhận diện rác | `06` |
| Chat thương lượng thời gian thực | `07` |
| Bản đồ Leaflet, ghim cơ sở | `06c`, `08` |
| Dashboard, biểu đồ, đối soát | `11` |
| Phân quyền nhân viên theo `permissions` | `09`, `10` |
| Tại sao `npm run check` không crash khi không có `window` | `12` |
| Đổi màu, đổi chữ, thêm trang an toàn | `13` |

## Quy ước chữ trong tài liệu

| Ký hiệu | Nghĩa |
| --- | --- |
| `monospace` | tên file, tên biến, đoạn code thật |
| **đậm** | khái niệm cần nhớ |
| ⚠️ | chỗ dễ hiểu sai, hoặc bẫy đã từng gây bug thật |
| 🔍 | "tại sao", phần giải thích quyết định thiết kế |
| Dòng 42 | số dòng đúng như mở file trong editor |

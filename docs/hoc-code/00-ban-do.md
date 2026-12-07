# 00 · Bản đồ dự án

## 1. Đây là app gì

EcoLink là một **nền tảng thu gom – phân loại – tái chế rác**, gồm giao diện web
(React, repo này) và một backend .NET WebApi nằm ở repo khác. Bốn loại người dùng
đăng nhập vào bốn khu vực khác nhau:

```
NGƯỜI DÂN (user)          chụp ảnh rác → AI đoán loại → chat với vựa → nhận tiền/điểm
CƠ SỞ THU MUA (recycler)  nhận yêu cầu bàn giao → cân → lập biên nhận → trả tiền, mua gói Pro
NHÂN VIÊN (staff)         duyệt ảnh AI sai, thẩm định hồ sơ, xử lý khiếu nại, viết blog, cấp quà
QUẢN TRỊ (admin)          dashboard, phân quyền, cấu hình điểm/phí/chính sách, đối soát dòng tiền
```

> ⚠️ **Bản 10/2026 của tài liệu này ghi app "không có backend, không có API".
> Điều đó đã sai từ 04/11/2026.** Hiện tại:
>
> - Mọi thao tác nghiệp vụ gọi `/api/v1/*` xuống .NET WebApi (dev proxy trong
>   `vite.config.ts` trỏ về `http://localhost:5000`).
> - 20 file trong `src/lib/` là lớp API — file chính `api.ts` 555 dòng, các
>   module nghiệp vụ 184–2402 dòng mỗi file.
> - `src/data/*.ts` chỉ còn **danh mục tĩnh** (loại rác, thời gian, nhãn) và
>   **giá trị mặc định khi backend chưa trả** — không phải nơi lưu dữ liệu thật.
> - Chat và thông báo chạy **thời gian thực** qua SignalR WebSocket tại `/hubs`.

Việc backend không nằm trong repo này không có nghĩa app chạy được mà không có
nó: bật app mà backend tắt, mọi trang sau đăng nhập sẽ hiện lỗi kết nối — trừ
khi bạn chỉ xem trang công khai.

## 2. Công nghệ, và vai trò của từng thứ

| Thứ | Phiên bản | Nó làm gì trong dự án này |
| --- | --- | --- |
| **Vite** | 8 | Dev server + bộ đóng gói. Có HTTPS tự sinh, proxy `/api` + `/hubs`, **tắt HMR** (xem chương `02`). |
| **React** | 19 | Thư viện dựng giao diện. `useState`, `useEffect`, `Suspense`, `lazy`. |
| **react-router-dom** | 7 | Đọc URL, chọn trang, không tải lại trang khi bấm link. |
| **TypeScript** | 5.7 | Kiểm tra kiểu. `strict: true`, `noUnusedLocals` — biến thừa là build đỏ. |
| **Tailwind CSS** | 4 | Class giao diện; toàn bộ bảng màu ở khối `@theme` trong `index.css`. |
| **@microsoft/signalr** | 10 | WebSocket cho chat và thông báo thời gian thực. |
| **leaflet** | 1.9 | Bản đồ CARTO Voyager ở `/map`, ghim cơ sở thu mua. |
| **lucide-react** | 1.70 | Bộ icon SVG (thay vì tự vẽ `<svg>` mỗi chỗ). |

Không có Redux, Zustand, Axios, react-query. **Cố ý**: trạng thái dùng chung chỉ
có phiên đăng nhập (`session.ts` dùng `useSyncExternalStore`), còn lại là state
cục bộ trong từng trang; HTTP đi qua một lớp `fetch` tự viết.

## 3. Cây thư mục và nhiệm vụ từng nhánh

```
ecolink-web/
├─ index.html          ← vỏ HTML. Cả app chỉ có MỘT file html này.
├─ vite.config.ts      ← HTTPS tự sinh (.certs/), proxy /api & /hubs, alias "@" → "src"
├─ tsconfig.json       ← luật TypeScript: strict, noUnusedLocals, paths "@/*"
├─ .env.example        ← biến môi trường mẫu (CARTO key, API base, Google client id)
├─ public/assets/      ← ảnh/video phục vụ nguyên bản tại /assets/...
└─ src/
   ├─ main.tsx         ← 11 dòng. "Gắn" React vào <div id="root">.
   ├─ App.tsx          ← 226 dòng. Toàn bộ bản đồ URL → trang, chia 3 khung.
   ├─ lazyPages.ts     ← 85 dòng. Mỗi trang một chunk; nạp khi vào route.
   ├─ index.css        ← Tailwind + bảng màu + class dùng lại (.page, .card, .display)
   ├─ check.tsx        ← smoke test render; check-routes.tsx test cây route thật
   ├─ lib/             ← 20 file. session (đăng nhập) + api (HTTP) + 18 client nghiệp vụ
   ├─ hooks/           ← useDebouncedValue: hoãn xử lý gõ phím
   ├─ data/            ← 12 file danh mục tĩnh + giá trị mặc định, KHÔNG phải DB
   ├─ components/      ← 26 file khung/widget dùng chung, KHÔNG phải màn hình
   └─ pages/           ← 55 màn hình, mỗi file = một URL
```

Con số chính xác (đo ngày 2026-11-30):

| Nhánh | Số file | Số dòng |
| --- | --- | --- |
| `src/pages/` | 55 | ≈ 38.000 |
| `src/lib/` | 20 | ≈ 10.900 |
| `src/components/` | 26 (+2 CSS) | ≈ 7.900 |
| `src/data/` | 12 | ≈ 1.700 |
| khung (`App`, `lazyPages`, `main`, `check*`, `index.css`) | 6 | ≈ 1.000 |
| **Tổng `src/`** | **121** | **≈ 59.300** |

### Vì sao `data/` tách khỏi `pages/`

Phần lớn trang dài 300–2.000 dòng. Nếu nhét cả danh mục loại rác, bảng thời gian,
câu chữ hướng dẫn vào thì không ai đọc nổi phần logic. Tách ra để:

- Sửa chữ, đổi danh mục → mở `src/data/...`, không đụng giao diện.
- Biết ngay "phần nào là bố cục, phần nào là nội dung".

Nhưng đừng nhầm: **dữ liệu nghiệp vụ thật** (đơn bàn giao, số dư điểm, danh sách
khiếu nại) **không nằm trong `data/`** — nó đến từ API và giữ trong `useState`.
`data/` chỉ chứa thứ không ai sửa trên app: loại rác, khung giờ, nhãn trạng thái.

Ví dụ thật (`src/data/waste.ts`):

```ts
export const WASTE: Waste[] = [{ id: "pet", name: "Chai nhựa PET", price: 5500, ... }]
```

Còn `data/handover.ts` là **dữ liệu dự phòng** — dùng khi backend chưa có gì để
trả, giúp trang không trắng trong lúc tải. Chương `05` phân biệt rõ hai loại này.

## 4. Bốn vai trò và ba cái khung

### 4.1 Vai trò

`src/lib/session.ts` định nghĩa đúng 4 vai trò:

```ts
export type Role = "user" | "recycler" | "staff" | "admin"
```

| Vai trò | Nhãn hiển thị | Trang chủ sau đăng nhập | Khu vực |
| --- | --- | --- | --- |
| `user` | Người dân | `/` | trang công khai `Layout`; các trang `/user/*`, `/account/*` |
| `recycler` | Cơ sở thu mua | `/recycler` | `AdminShell role="recycler"` (thanh trên + sidebar) |
| `staff` | Nhân viên | `/staff` | `AdminShell role="staff"`, menu lọc theo quyền |
| `admin` | Quản trị viên | `/admin` | `AdminShell role="admin"` |

Chưa đăng nhập = **khách**. Khách vẫn xem được trang chủ, blog, bản đồ, scanner…
Thử vào `/user/receipt` khi chưa đăng nhập: `RequireRole` đá về `/` và **mở
popup đăng nhập** (không phải chuyển sang trang `/login`).

### 4.2 Ba cái khung (layout)

Mỗi trang không tự vẽ header/footer. Nó được **bọc** trong một khung:

```
① KHUNG AUTH — /login /register
   ┌──────────────────────────────┐
   │      (không navbar/footer)    │   AuthLayout
   │    form đăng nhập / đăng ký   │
   └──────────────────────────────┘
   Nằm NGOÀI <Layout> trong App.tsx → toàn màn hình, không menu.

② KHUNG CÔNG KHAI — mọi trang khách xem + /account/* + /user/*
   ┌──────────────────────────────┐
   │ Navbar (logo, menu, avatar)   │  ← sticky, cao 70/76px
   ├──────────────────────────────┤
   │  <Outlet/>  nội dung trang    │
   ├──────────────────────────────┤
   │ Footer                        │
   │ MobileNav (tab bar dưới)      │  ← chỉ hiện trên mobile (< lg)
   │ VirtualTreeFab (nút nổi)      │  ← chỉ ở /, /scanner, /map, /rewards
   └──────────────────────────────┘

③ KHUNG LÀM VIỆC — /recycler/*, /staff/*, /admin/*
   ┌──────────┬───────────────────┐
   │ sidebar  │  nội dung trang   │  ← AdminShell, không navbar/footer công khai
   │ + topbar │                   │
   └──────────┴───────────────────┘
   Đứng NGOÀI <Layout>, tự vẽ thanh trên 56px + sidebar sticky + drawer mobile.
```

Một ngoại lệ: `/chat`. User thấy nó trong `Layout` thường; recycler thấy nó
trong `AdminShell`. `App.tsx` chọn khung bằng component `ChatWorkspaceLayout`
dựa vào vai trò phiên hiện tại.

## 5. Một cú click đi qua những file nào

Ví dụ: khách bấm menu "Nhận diện AI" → URL đổi thành `/scanner`.

```
 BẠN BẤM LINK
      │
      ▼
┌─────────────────┐
│ <Link to=...>   │  Navbar.tsx
└────────┬────────┘
         │ react-router chặn click, KHÔNG tải lại trang,
         │ gọi history.pushState("/scanner")
         ▼
┌─────────────────┐
│ BrowserRouter   │  App.tsx — lắng nghe URL
└────────┬────────┘
         ▼
┌─────────────────┐
│ <Routes>        │  so URL với bảng route, khớp "scanner"
└────────┬────────┘
         ▼
┌─────────────────┐
│ <Layout>        │  vẽ Navbar + Footer + MobileNav
│   <Outlet/>     │  ← chỗ này được thay bằng trang con
└────────┬────────┘
         ▼
┌─────────────────┐
│ <Suspense>      │  trang là `lazy()` — nếu chunk chưa tải xong,
│                 │  hiện fallback (null) vài chục ms rồi mới vẽ
└────────┬────────┘
         ▼
┌─────────────────┐
│ <Scanner/>      │  Scanner.tsx — vẽ nội dung, gọi API khi mount
└─────────────────┘
```

Nếu URL là `/admin/reports` thì chuỗi bọc là:
`<RequireRole roles={["admin"]}>` → `<AdminShell role="admin">` → `<Reports/>`.
`RequireRole` kiểm tra phiên trước; sai vai trò thì không bao giờ tới `Reports`.

## 6. Luồng dữ liệu

```
        ┌───────────────┐         ┌────────────────────┐
        │  src/data/*   │         │  Backend .NET      │
        │ danh mục tĩnh │         │  /api/v1/*  /hubs  │
        └───────┬───────┘         └─────────┬──────────┘
                │ import                    │ fetch / SignalR
                │                           ▼
                │                 ┌────────────────────┐
                │                 │  src/lib/*Api.ts   │  bọc ApiResponse<T>,
                │                 │  (api.ts + 18 file)│  refresh token khi 401
                │                 └─────────┬──────────┘
                │                           │ dữ liệu đã chuẩn hoá
                ▼                           ▼
        ┌────────────────────────────────────────┐
        │   page.tsx (component)                 │
        │   useState → render; useEffect → gọi API│
        └───────────────────┬────────────────────┘
                            │ JSX
                            ▼
        ┌────────────────────────────────────────┐
        │  DOM trình duyệt — những gì bạn thấy   │
        └────────────────────────────────────────┘
```

Bốn nguyên tắc đọc ra từ sơ đồ:

1. Trang **không gọi `fetch` trực tiếp**. Nó gọi hàm trong `lib/*Api.ts`.
2. `data/` chỉ chảy vào trang (import), không bao giờ chảy ngược lên.
3. Khi API trả về, trang `setState` → React vẽ lại. Không có biến toàn cục nào
   bị sửa từ nhiều nơi, trừ phiên đăng nhập.
4. `session.ts` là trạng thái dùng chung duy nhất — đọc kỹ ở chương `03`.

## 7. Bảng URL đầy đủ

| URL | File | Ai vào được |
| --- | --- | --- |
| `/` | `pages/Home.tsx` | tất cả |
| `/blog` `/blog/:slug` | `pages/Blog.tsx`, `BlogDetail.tsx` | tất cả |
| `/rewards` | `pages/Rewards.tsx` | tất cả |
| `/leaderboard` | `pages/Leaderboard.tsx` | tất cả |
| `/scanner` | `pages/Scanner.tsx` | tất cả |
| `/map` | `pages/MapPage.tsx` | tất cả |
| `/feedback` | `pages/Feedback.tsx` | tất cả |
| `/guidance` `/waste` | `pages/Guidance.tsx`, `Waste.tsx` | tất cả |
| `/join-recycler` | `pages/JoinRecycler.tsx` | tất cả |
| `/terms` | `pages/Terms.tsx` | tất cả |
| `/ecofacts` | `pages/EcoFactsPage.tsx` | tất cả |
| `/login` `/register` | `pages/Login.tsx`, `Register.tsx` | tất cả (khung auth) |
| `/reset-password` `/logout` | `pages/ResetPassword.tsx`, `Logout.tsx` | tất cả (ngoài khung) |
| `/account/profile` `/account/password` `/account/notifications` | `pages/account/*` | user, recycler, staff, admin |
| `/chat` | `pages/Chat.tsx` | user (khung công khai), recycler (khung làm việc) |
| `/user/receipt` `/user/payout` `/user/transactions` `/user/gamification` | `pages/user/*` | user |
| `/user/subscription` | `pages/user/Payout.tsx` (tạm dùng lại) | user |
| `/user/handover` | — | chuyển hướng sang `/chat?newHandover=1` |
| `/recycler` + 6 trang con | `pages/recycler/*` | recycler |
| `/recycler/notifications` | `pages/account/Notifications.tsx` | recycler |
| `/staff` + 9 trang con + `account/*` + `notifications` | `pages/staff/*` | staff, admin |
| `/admin` + 11 trang con + `account/*` + `notifications` | `pages/admin/*` | admin |
| còn lại | `pages/NotFound.tsx` | tất cả |

## 8. Chạy thử

```bash
npm install
cp .env.example .env.local   # điền VITE_CARTO_API_KEY nếu muốn nền bản đồ CARTO
npm run dev                  # mở https://localhost:5173 (HTTPS tự sinh)
```

⚠️ **Dev server chạy HTTPS**, không phải `http://`. `vite.config.ts` tự sinh
chứng chỉ CA cục bộ trong `.certs/` (cần OpenSSL trong Git for Windows). Lần đầu
mở trình duyệt sẽ cảnh báo chứng chỉ — bấm "Advanced → Proceed". Lý do: điện
thoại trong cùng Wi-Fi cần HTTPS mới cho phép dùng Camera/GPS. Muốn tắt:
`VITE_HTTPS=false` trong `.env.local`.

Đăng nhập thử: vào `/login`, nhập tài khoản có thật trên backend. Nếu backend
không bật, các trang công khai vẫn xem được, trang sau đăng nhập sẽ báo lỗi kết nối.

Ba lệnh kiểm tra (chạy trước khi commit):

```bash
npm run typecheck    # TypeScript có báo lỗi kiểu không
npm run check        # render 60 trang/màn hình ra HTML, xem có trang trắng/mất nội dung không
npm run check:routes # render cây route thật cho cả 4 vai trò
```

---

**Tiếp:** [01 · React trong 20 phút](01-react-co-ban.md) — nếu bạn chưa từng viết
React, đọc bài này trước khi đọc code, nếu không mọi thứ sẽ như tiếng nước ngoài.

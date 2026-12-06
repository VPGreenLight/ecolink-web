# 02 · Một trang được sinh ra thế nào

Tài liệu này giải thích **từng dòng** của các file đầu tiên theo đúng thứ tự trình
duyệt thực thi chúng. Đọc xong, bạn biết chính xác vì sao gõ
`https://localhost:5173/admin/reports` lại ra màn hình báo cáo.

```
index.html  →  main.tsx  →  App.tsx  →  lazyPages.ts  →  Layout.tsx  →  (trang cụ thể)
   vỏ           gắn React     bảng URL     chia chunk       khung          nội dung
```

> ⚠️ Bản 10/2026 của chương này mô tả `App.tsx` import tĩnh 51 trang. Từ 08/11
> app chuyển sang **lazy loading**: `App.tsx` chỉ giữ bảng route, còn việc "tải
> code của trang nào" do `lazyPages.ts` quyết định. Đó là phần mới ở PHẦN 3b.

---

# PHẦN 1 — `index.html` (17 dòng)

Đây là file duy nhất trình duyệt tải đầu tiên. **Cả app 55 trang chỉ có một file
HTML này.** Mọi thứ khác do JavaScript dựng ra.

```html
<!doctype html>
```
Khai báo "đây là HTML5". Thiếu dòng này trình duyệt rơi vào chế độ tương thích
ngược (quirks mode) và CSS hiển thị lệch.

```html
<html lang="vi">
```
`lang="vi"` nói với trình duyệt và trình đọc màn hình rằng nội dung là tiếng
Việt. Ảnh hưởng cách screen reader phát âm và cách trình duyệt gợi ý dịch. Không
phải trang trí — là accessibility.

```html
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
```
Bảng mã ký tự (thiếu → "Phân loại rác" thành "PhÃ¢n loáº¡i rÃ¡c") và khai báo
khung nhìn. Dòng viewport cực quan trọng với mobile: bảo trình duyệt "đừng phóng
to thu nhỏ, coi bề rộng thiết bị là bề rộng khung nhìn". Thiếu nó, trên điện
thoại cả trang bị thu nhỏ như xem ảnh, mọi class `lg:` `md:` vô nghĩa.

```html
<title>EcoLink — Nền tảng thu gom tuần hoàn</title>
<link rel="icon" type="image/png" href="/assets/logo1.png" />
<div id="root"></div>
<script type="module" src="/src/main.tsx"></script>
```

- `<div id="root"></div>` — **cái hộp rỗng**. Nhìn HTML bạn không thấy nội dung
  nào, vì React chưa nhét gì vào.
- `<script type="module" src="/src/main.tsx">` — nạp điểm khởi động. `type="module"`
  cho phép `import`/`export` chuẩn ES. Vite nhận request này, biên dịch TSX → JS,
  đổi `@/` thành đường dẫn thật, rồi trả về.
- `/assets/logo1.png` trỏ vào `public/assets/` — Vite phục vụ nguyên file, **không**
  qua bundler. Vì thế ảnh nặng trong `public/` không làm chậm lần tải JS đầu tiên.

---

# PHẦN 2 — `src/main.tsx` (11 dòng)

```tsx
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import App from "./App"
import "leaflet/dist/leaflet.css"
import "./index.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

| Dòng | Việc |
| --- | --- |
| 1 | `StrictMode` — component đặc biệt của React, giải thích bên dưới |
| 2 | `createRoot` — biến một phần tử DOM thành "gốc" cho React quản lý |
| 3 | `App` — component gốc |
| 4 | CSS của Leaflet — **bắt buộc** import trước bản đồ, nếu không các ô bản đồ ở `/map` vỡ bố cục |
| 5 | `"./index.css"` — import "chỉ để chạy tác dụng phụ": Tailwind đọc file này, sinh toàn bộ CSS của app |

Dòng 4 và 5 là chỗ dễ bỏ sót: xoá dòng 5, app vẫn chạy nhưng **mất sạch giao
diện** — chỉ còn chữ đen trên nền trắng. Xoá dòng 4, chỉ trang bản đồ vỡ.

Đọc phần render từ trong ra ngoài:

1. `document.getElementById("root")` — tìm `<div id="root">`. Kiểu trả về là
   `HTMLElement | null`.
2. `!` — **non-null assertion**: "tôi cam đoan nó không null". Nếu thật sự không
   có `#root`, app crash — nhưng `index.html` luôn có, nên đây là chỗ an toàn để
   dùng `!`. (Bản cũ nói đây là chỗ **duy nhất**; không còn đúng — xem chương 12.)
3. `createRoot(...)` — tạo bộ điều khiển React cho vùng DOM đó.
4. `.render(<App />)` — vẽ cây giao diện.
5. `<StrictMode>` — chỉ có tác dụng ở **dev**:
   - gọi component **2 lần** mỗi lần render để phát hiện tác dụng phụ không an toàn;
   - chạy `useEffect` hai lần (mount → unmount → mount) để kiểm tra hàm dọn dẹp.

   Đây là lý do log in hai lần khi dev. **Build production không bị.** Đừng "sửa"
   bằng cách xoá `StrictMode` — nó đang bắt bug cho bạn.

---

# PHẦN 3 — `src/App.tsx` (226 dòng)

Đây là **bản đồ của toàn bộ website**. Không có logic nghiệp vụ; chỉ có:
route → component, route → vai trò được phép.

## 3.1 Khối import (dòng 1–37)

```tsx
import { Suspense, useEffect } from "react"
import { BrowserRouter, Navigate, Outlet, Route, Routes, useNavigate } from "react-router-dom"
import AuthLayout from "@/components/AuthLayout"
import Layout from "@/components/Layout"
import AdminShell from "@/components/admin/Shell"
import RequireRole from "@/components/RequireRole"
import { ROLE_HOME, signOut, syncSessionState, useSession, type Role } from "@/lib/session"

import { PAGES } from "@/lazyPages"

const {
  Home, Blog, BlogDetail, Rewards, LeaderboardPage, Scanner, MapPage,
  Feedback, Guidance, Waste, Chat, JoinRecycler, ResetPassword, Terms, EcoFactsPage,
  Login, Register, Logout, NotFound,
  Profile, Notifications, Password,
  Receipt, Payout, Transactions, Gamification,
  RecyclerHome, RecyclerFacility, RecyclerReviews, RecyclerPackages, Requests, Catalog, RecyclerReceipt,
  StaffHome, AiReview, Dataset, Applications, Complaints, Accounts, BlogEditor,
  EcoFacts, Gifts,
  AdminHome, Reports, StaffAccounts, Permissions, BlogReview, Categories, Policy,
  GamificationConfig, LeaderboardConfig, Fees, Reconciliation, AccountProfile,
  AccountPassword,
} = PAGES
```

Ba điều đáng chú ý:

1. **Không có `import Scanner from "@/pages/Scanner"`** — không trang nào được
   import tĩnh. Tất cả lấy từ `PAGES`. Đây là thay đổi lớn so với bản cũ: nếu import
   tĩnh 55 trang, trình duyệt phải tải **toàn bộ code của project** (một chunk
   ~1.1 MB) ngay lần mở đầu tiên, dù người dùng chỉ vào trang chủ.
2. `@/` là alias trỏ về `src/` (khai báo trong `vite.config.ts` + `tsconfig.json`).
   `@/lazyPages` = `src/lazyPages.ts`.
3. `type Role` trong dòng import là cú pháp TypeScript "import chỉ kiểu" — biến
   mất sau khi biên dịch, không kéo code vào bundle.

## 3.2 Hai hàm khung: `StaffWorkspaceShell` và `ChatWorkspaceLayout`

```tsx
function StaffWorkspaceShell() {
  const session = useSession()
  return <AdminShell role={session?.role === "admin" ? "admin" : "staff"} />
}

function ChatWorkspaceLayout() {
  const session = useSession()
  if (session?.role === "recycler") {
    return <AdminShell role="recycler" />
  }
  return <Layout />
}
```

`/staff` là route mà **cả staff lẫn admin** đều vào được (admin cần xem hàng đợi
để xử lý). `AdminShell` phải vẽ menu khác nhau tuỳ người vào là admin hay staff —
đó là việc của `StaffWorkspaceShell`: đọc phiên, chọn nhãn vai trò cho Shell.

`ChatWorkspaceLayout` giải một ca khó: `/chat` là trang dùng chung cho user và
recycler, nhưng **hai vai trò cần khung khác nhau** (user thấy navbar công khai,
recycler thấy sidebar làm việc). Thay vì tách hai route, `App.tsx` chọn khung
theo vai trò ngay lúc render. Xem mục 3.6.

## 3.3 `GlobalAuthListener` — nghe popup đăng nhập

```tsx
function GlobalAuthListener() {
  const navigate = useNavigate()
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "AUTH_SUCCESS") {
        const session = syncSessionState(e.data?.session)
        const role = (e.data?.role as Role) || session?.role || "user"
        navigate(role === "user" ? "/" : ROLE_HOME[role] || "/")
      } else if (e.data?.type === "AUTH_LOGOUT") {
        signOut()
        navigate("/")
      }
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [navigate])
  return null
}
```

Đăng nhập diễn ra trong một **cửa sổ popup** (để không rời trang đang xem). Khi
popup đăng nhập xong, nó gửi `postMessage({ type: "AUTH_SUCCESS", ... })` về cửa
sổ chính. Listener này hứng tin đó, ghi phiên, rồi điều hướng về trang chủ đúng
vai trò.

- Trả về `null` — component này không vẽ gì, chỉ để chạy `useEffect`.
- `return () => removeEventListener(...)` — hàm dọn dẹp. Nếu quên, mỗi lần route
  đổi lại gắn thêm một listener, đến lúc có 20 listener thì một lần đăng nhập
  chạy 20 lần điều hướng. `StrictMode` (mount 2 lần ở dev) sẽ phát hiện lỗi này.

## 3.4 Nhóm route AUTH (khung riêng, không navbar)

```tsx
<Route path="/logout" element={<Logout />} />
<Route path="/reset-password" element={<ResetPassword />} />

<Route element={<AuthLayout />}>
  <Route path="/login" element={<Login />} />
  <Route path="/register" element={<Register />} />
</Route>
```

`/logout` và `/reset-password` nằm **ngoài mọi khung** vì chúng là trang xử lý
rồi chuyển đi, không cần menu. `/login` `/register` bọc trong `AuthLayout` — một
khung riêng toàn màn hình (không navbar/footer).

## 3.5 Nhóm route CÔNG KHAI trong `<Layout>`

```tsx
<Route element={<Layout />}>
  <Route index element={<Home />} />
  <Route path="blog" element={<Blog />} />
  <Route path="blog/:slug" element={<BlogDetail />} />
  <Route path="rewards" element={<Rewards />} />
  <Route path="leaderboard" element={<LeaderboardPage />} />
  <Route path="scanner" element={<Scanner />} />
  <Route path="map" element={<MapPage />} />
  <Route path="feedback" element={<Feedback />} />
  <Route path="guidance" element={<Guidance />} />
  <Route path="waste" element={<Waste />} />
  <Route path="join-recycler" element={<JoinRecycler />} />
  <Route path="terms" element={<Terms />} />
  <Route path="ecofacts" element={<EcoFactsPage />} />
  ...
</Route>
```

- `<Route index>` = đường dẫn gốc `/`. Chỉ được có **một** route `index` mỗi cấp.
- `path="blog/:slug"` — `:slug` là tham số động. `/blog/tai-che-nhua` khớp, và
  trang đọc được `slug = "tai-che-nhua"` qua `useParams()`.
- Các path **không có dấu `/` đầu** vì là đường dẫn con của route cha (khung
  `Layout` không có `path` nên các con nối thẳng vào `/`).

## 3.6 `/account/*` — route con lồng nhau

```tsx
<Route
  path="account"
  element={
    <RequireRole roles={["user", "recycler", "staff", "admin"]}>
      <Outlet />
    </RequireRole>
  }
>
  <Route path="profile" element={<Profile />} />
  <Route path="notifications" element={<Notifications />} />
  <Route path="password" element={<Password />} />
</Route>
```

`RequireRole` bọc `<Outlet />` — nghĩa là **một lần kiểm tra cho cả ba trang con**.
Không lặp `<RequireRole>` ở từng trang. Thêm trang account mới chỉ cần một dòng
`<Route>` bên trong.

⚠️ Route này nằm **bên trong** `<Route element={<Layout />}>`, nên `/account/*`
có navbar công khai dù người đăng nhập là admin. Admin còn có `/admin/account`
riêng (trong `AdminShell`) — xem 3.11.

## 3.7 `/chat` — một route, hai khung

```tsx
<Route
  element={
    <RequireRole roles={["user", "recycler"]}>
      <ChatWorkspaceLayout />
    </RequireRole>
  }
>
  <Route path="chat" element={<Chat />} />
</Route>
```

Route này **đứng ngoài** `<Route element={<Layout />}>` vì khung của nó do
`ChatWorkspaceLayout` tự chọn (mục 3.2). Nếu đặt nó trong `Layout`, recycler sẽ
bị bọc hai lần khung — navbar công khai lồng trong `AdminShell`.

## 3.8 Nhóm route USER (dòng 108–122)

```tsx
<Route element={<RequireRole roles={["user"]}><Outlet /></RequireRole>}>
  <Route path="user/handover" element={<Navigate to="/chat?newHandover=1" replace />} />
  <Route path="user/receipt" element={<Receipt />} />
  <Route path="user/payout" element={<Payout />} />
  <Route path="user/subscription" element={<Payout />} />
  <Route path="user/transactions" element={<Transactions />} />
  <Route path="user/gamification" element={<Gamification />} />
</Route>
```

- `<Navigate to="..." replace />` — không vẽ trang nào, chỉ **đổi URL**. `replace`
  nghĩa là thay lịch sử thay vì thêm, để bấm Back không quay lại trang chuyển hướng.
  Đây là di sản của việc chuyển chức năng "đặt lịch bàn giao" từ trang `Handover`
  cũ sang luồng chat: URL cũ vẫn hoạt động, tự mở form tạo bàn giao trong `/chat`.
- `/user/subscription` dùng **nhầm** `Payout` — xem ghi chú ở chương `07`.

## 3.9 Nhóm route RECYCLER

```tsx
<Route
  path="/recycler"
  element={
    <RequireRole roles={["recycler"]}>
      <AdminShell role="recycler" />
    </RequireRole>
  }
>
  <Route index element={<RecyclerHome />} />
  <Route path="requests" element={<Requests />} />
  ...
  <Route path="notifications" element={<Notifications />} />
</Route>
```

Dùng `path="/recycler"` (có `/`) vì route này nằm ngoài `Layout` — không có cha
để nối tương đối. Bên trong vẫn dùng đường dẫn con tương đối.

`AdminShell role="recycler"` tự vẽ thanh đầu trang + sidebar theo `PORTAL_NAV.recycler`
(`src/data/portal.ts`). Vì menu là place duy nhất liệt kê màn hình, **thêm route
mà quên thêm vào `portal.ts` thì người dùng không có đường vào** — lỗi hay gặp nhất
khi thêm trang mới.

## 3.10 Nhóm route STAFF

```tsx
<Route
  path="/staff"
  element={
    <RequireRole roles={["staff", "admin"]}>
      <StaffWorkspaceShell />
    </RequireRole>
  }
>
  <Route index element={<StaffHome />} />
  <Route path="ai-review" element={<AiReview />} />
  ...
</Route>
```

`roles={["staff", "admin"]}` — admin vào được để làm hộ hàng đợi. Nhưng menu
bên trong bị **lọc theo `permissions`** của từng nhân viên (xem chương `09`,
`10`): staff có quyền `REVIEW_AI` mới thấy mục "Duyệt AI", staff không có quyền
thì menu ẩn mục đó **và** vào thẳng URL cũng bị `AdminShell` chặn.

## 3.11 Nhóm route ADMIN

```tsx
<Route
  path="/admin"
  element={
    <RequireRole roles={["admin"]}>
      <AdminShell role="admin" />
    </RequireRole>
  }
>
  <Route index element={<AdminHome />} />
  <Route path="reports" element={<Reports />} />
  ...
</Route>
```

Cùng `AdminShell` với staff, khác `role` và khác bộ trang con.

## 3.12 404 và hàm `App`

```tsx
<Route path="*" element={<NotFound />} />
```

`*` khớp **mọi URL còn lại**. Đặt nó **trong** `Layout` để trang 404 vẫn có
navbar/footer; đặt nó **sau cùng** thì không route nào khác bị che.

```tsx
export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
```

`BrowserRouter` đọc URL thật trên thanh địa chỉ và cung cấp context cho mọi
`<Route>`. `AppRoutes` được tách riêng thành component có export để `check-routes.tsx`
render được cây route thật trong `MemoryRouter` (một router giả chạy trong Node —
xem chương `12`).

## 3.13 Toàn bộ cây route, nhìn một lần

```
                                    ┌─ /logout
                                    ├─ /reset-password
                                    ├─ <AuthLayout> ─ /login, /register
BrowserRouter ─ <Routes> ───────────┼─ <Layout> ─────┬─ /, /blog, /blog/:slug, /rewards,
                                                   │   /leaderboard, /scanner, /map,
                                                   │   /feedback, /guidance, /waste,
                                                   │   /join-recycler, /terms, /ecofacts
                                                   ├─ /account/*   (4 vai trò)
                                                   ├─ /user/*      (user)
                                                   └─ *            (404)
                                    ├─ /chat   (user, recycler — khung động)
                                    ├─ /recycler/*  (recycler, AdminShell)
                                    ├─ /staff/*     (staff+admin, AdminShell + quyền)
                                    └─ /admin/*     (admin, AdminShell)
```

---

# PHẦN 3b — `src/lazyPages.ts` (85 dòng) — chia chunk

Phần mới so với bản cũ. Mục tiêu: **chỉ tải code của trang khi cần**.

```ts
import { lazy } from "react"
import type { ComponentType } from "react"

const loaders = {
  Home: () => import("@/pages/Home"),
  Scanner: () => import("@/pages/Scanner"),
  // ... 52 dòng nữa, mỗi trang một dòng
}

export type PageName = keyof typeof loaders

export const PAGES = Object.fromEntries(
  (Object.keys(loaders) as PageName[]).map((name) => [
    name,
    lazy(loaders[name] as () => Promise<{ default: ComponentType }>),
  ]),
) as unknown as Record<PageName, ComponentType>

export function preloadPages(): Promise<unknown> {
  return Promise.all(Object.values(loaders).map((load) => load()))
}
```

Đọc từng mẩu:

- `() => import("@/pages/Home")` — **dynamic import**. Khác `import Home from ...`
  ở chỗ: câu này **không chạy ngay**; nó là một *hàm* trả về `Promise`. Vite thấy
  pattern này và tách `Home.tsx` thành một file JS riêng. Chỉ khi ai gọi hàm thì
  trình duyệt mới tải file đó.
- `lazy(...)` — bọc hàm import thành một component React. Khi render, React gọi
  hàm, chờ Promise xong rồi vẽ. Trong lúc chờ, `Suspense` hiện `fallback`.
- `Object.fromEntries(Object.keys(...).map(...))` — dựng object `PAGES` từ `loaders`
  bằng vòng lặp, khỏi gõ tay 55 dòng `Home: lazy(...)`. Đổi lại, kiểu phải "gian
  lận" một chút: `as unknown as Record<PageName, ComponentType>` nói với TS "tin
  tôi, các key của `loaders` khớp đúng `PAGES`".
- `preloadPages()` — **chỉ dùng cho test**. `check-routes.tsx` render đồng bộ
  bằng `renderToStaticMarkup`; nếu trang còn `lazy` chưa tải xong, nó chỉ render
  `fallback` (null) và test không thấy nội dung. `preloadPages()` gọi tải tất cả
  trước khi render.

🔍 **Vì sao phải làm thế?** Đo thật: trước khi lazy hóa, bundle đầu tiên ~1.1 MB
vì `App.tsx` kéo cả 55 trang + Leaflet + SignalR. Người dùng chỉ mở `/` vẫn phải
tải code của trang Admin đối soát. Sau khi tách, lần mở đầu nhẹ hơn nhiều; trang
Admin chỉ tải khi admin thật sự vào `/admin/reconciliation`.

---

# PHẦN 4 — `src/components/Layout.tsx` (36 dòng)

Khung của mọi trang công khai. Ngắn nhưng có 6 quyết định.

```tsx
import { Suspense, useEffect } from "react"
import { Outlet, useLocation } from "react-router-dom"
import { ensureActiveAuthSession } from "@/lib/api"
import Navbar from "./Navbar"
import MobileNav from "./MobileNav"
import Footer from "./Footer"
import VirtualTreeFab from "./VirtualTreeFab"

const TREE_FAB_ROUTES = new Set(["/", "/scanner", "/map", "/rewards"])
```

- `useLocation()` — đọc URL hiện tại (`pathname`, `search`, `hash`).
- `Outlet` — "cái lỗ" để trang con chui vào.
- `ensureActiveAuthSession()` — hàm trong `lib/api.ts`: nếu phiên được đánh dấu là
  "từ backend", nó đối chiếu lại với `/api/v1/auth/me`, tự làm mới token nếu hết hạn.
  Gọi ở đây vì `Layout` là chỗ mọi trang công khai đi qua, nên phiên được kiểm tra
  đều đặn mà không trang nào phải tự làm.
- `TREE_FAB_ROUTES` — chỉ 4 trang hiện nút cây ảo nổi. Để trong `Set` (không phải
  mảng) vì tra cứu `Set.has` nhanh hơn `Array.includes`, và đây là code chạy mỗi
  lần đổi route.

```tsx
export default function Layout() {
  const { pathname } = useLocation()
  const showTreeFab = TREE_FAB_ROUTES.has(pathname)
  const isChatPage = pathname === "/chat"
  const isRecyclerPortal = pathname === "/recycler" || pathname.startsWith("/recycler/")
```

Ba biến dẫn xuất, tính **mỗi lần render** thay vì `useState` — vì chúng luôn suy
ra được từ `pathname`, giữ state riêng chỉ tạo nguy cơ lệch.

```tsx
  useEffect(() => {
    window.scrollTo({ top: 0 })
    void ensureActiveAuthSession()
  }, [pathname])
```

- `window.scrollTo` — react-router **không** tự cuộn lên đầu khi đổi trang. Không
  có dòng này, đang cuộn cuối `/blog` bấm sang `/scanner` sẽ thấy mình ở giữa trang.
- `[pathname]` — chỉ chạy lại khi **đường dẫn đổi**, không phải khi query đổi.
  `/waste?q=nhua` → `/waste?q=giay` không cuộn, đúng ý (chỉ đổi bộ lọc).
- `void ensureActiveAuthSession()` — `void` nói với TS "tôi biết hàm này trả Promise
  và tôi cố ý không chờ". `useEffect` không nhận hàm async, nên phải gọi kiểu này.

```tsx
  return (
    <div className={`min-h-dvh bg-page ${isChatPage ? "pb-[68px] lg:pb-0" : "pb-20 lg:pb-0"}`}>
      <Navbar />
      <main className="pt-[70px] md:pt-[76px]">
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
      {!isChatPage && !isRecyclerPortal && <Footer />}
      {showTreeFab && <VirtualTreeFab />}
      <MobileNav />
    </div>
  )
```

- `min-h-dvh` — cao tối thiểu bằng chiều cao khung nhìn. `dvh` xử lý đúng trên
  mobile khi thanh địa chỉ ẩn/hiện; `vh` thì không.
- `pb-20` / `pb-[68px]` — chừa chỗ cho `MobileNav` đang `fixed` ở đáy (chat cần
  ít hơn vì có ô nhập riêng). Thiếu nó, tab bar che dòng cuối trang.
- `<Suspense fallback={null}>` — bọc `Outlet` vì trang là `lazy`: trong lúc tải
  chunk, hiện `null` thay vì crash. `App.tsx` cũng có một `Suspense` bọc ngoài;
  hai lớp không thừa — lớp trong chặn flash khi **chỉ** trang con thay đổi.
- `<Footer />` bị ẩn ở `/chat` và `/recycler/*` — chat cần toàn bộ chiều cao, khu
  recycler có khung riêng (dù `Layout` bao ngoài ở route `/chat` của user).
- `<VirtualTreeFab />` chỉ ở 4 trang — nút nổi cây ảo, xem chương `13`.

⚠️ Navbar, Footer, MobileNav **không** nhận prop nào. Chúng tự đọc `data/nav.ts`
và `lib/session.ts`. Đây là "component tự phục vụ" — đổi lại, muốn dùng chúng ở
nơi khác thì phải chấp nhận dữ liệu đi kèm.

---

# Tóm tắt bằng một hình

```
 BẠN GÕ /admin/reports
        │
        ▼
 index.html ── nạp ──▶ main.tsx ── render ──▶ <App/>
                                                │
                                    BrowserRouter đọc URL
                                                │
                                                ▼
                                    <Routes> khớp "/admin"
                                                │
                          ┌─────────────────────┴─────────────────────┐
                          ▼                                           ▼
                  RequireRole(admin)                          (chưa đăng nhập?)
                    phiên có role=admin? ── không ──▶ về / + mở popup login
                          │ có
                          ▼
                     <AdminShell role="admin">   ← thanh trên + sidebar
                          │
                          ▼
                     <Suspense> chờ chunk Reports.tsx tải xong
                          │
                          ▼
                     <Reports/> vẽ nội dung, useEffect gọi API
```

## Tự kiểm tra

1. Vì sao `App.tsx` không `import Scanner from "@/pages/Scanner"`? → Vì import
   tĩnh kéo code của trang vào bundle đầu; `lazyPages.ts` để mỗi trang một chunk,
   chỉ tải khi vào route.
2. `preloadPages()` để làm gì và ai gọi nó? → Tải trước mọi chunk cho test SSR
   đồng bộ; chỉ `check-routes.tsx` gọi.
3. Vì sao `/chat` nằm ngoài `<Route element={<Layout />}>`? → Vì recycler cần
   `AdminShell`, user cần `Layout`; khung động do `ChatWorkspaceLayout` chọn, không
   thể cố định trong `Layout`.
4. Bỏ `pb-20` ở `Layout` thì hỏng gì? → MobileNav đang `fixed` đáy sẽ che dòng
   cuối mọi trang trên mobile.
5. Vì sao `RequireRole` bọc `<Outlet/>` ở `/account` thay vì bọc từng trang? →
   Một lần kiểm tra cho cả nhóm route con; thêm trang account mới không phải lặp.
6. Thêm một trang mới hoàn chỉnh cần sửa những file nào? → `pages/X.tsx`,
   `lazyPages.ts` (một dòng), `App.tsx` (destructure + một `<Route>`),
   `data/portal.ts` (nếu vào được từ menu), `check.tsx` (thêm case).

**Tiếp:** [03 · Đăng nhập và phân quyền](03-phien-dang-nhap.md).

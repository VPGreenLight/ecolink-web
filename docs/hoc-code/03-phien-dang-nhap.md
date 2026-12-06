# 03 · Đăng nhập và phân quyền

Hai file nhỏ nhưng là **cửa ngõ của toàn app**:

- `src/lib/session.ts` (417 dòng) — "ai đang đăng nhập", token để đâu, đồng bộ ra sao
- `src/components/RequireRole.tsx` (32 dòng) — "người này có được vào không"

> ⚠️ Bản 10/2026 dạy `session.ts` là "112 dòng, đăng nhập giả ghi tên vào
> localStorage, không có token vì không có backend". **Tất cả đã đổi**: có backend
> thật, có JWT, có refresh token. File dài gấp ~4 lần. Chương này viết lại hoàn toàn.

---

## 1. Bài toán

Cả app có hàng chục chỗ cần biết "ai đang đăng nhập":

```
Navbar          → hiện tên + avatar, hay nút "Đăng nhập"
MobileNav       → ẩn/hiện tab
Portal          → hiện tên trong sidebar
AdminShell      → menu + lọc theo permissions
RequireRole     → cho vào hay đá ra
Profile page    → tên, email, điểm xanh
api.ts          → có Bearer token để gắn vào request không
```

Nếu mỗi nơi tự đọc `localStorage` thì mỗi lần đăng nhập phải **báo cho 6 nơi**
biết để vẽ lại, dễ quên và dễ lệch. Giải pháp: **một nguồn sự thật duy nhất** +
cơ chế "ai quan tâm thì đăng ký nghe". Đó là `session.ts`.

## 2. Ba nơi giữ trạng thái đăng nhập (hiểu sai chỗ này là hiểu sai cả file)

| Nơi giữ | Chứa gì | Sống bao lâu | Ai đọc được |
| --- | --- | --- | --- |
| **Biến RAM** (`inMemoryAccessToken`, `inMemoryRefreshToken`, `inMemoryExpiresAt`) | JWT + refresh token thật | Tới khi F5 / đóng tab | Chỉ JS của app |
| **HttpOnly cookie** (`ecolink_session_active` là cờ; cookie token do backend đặt) | Token mà backend tự quản | Tới khi cookie hết hạn | Chỉ **backend** đọc; JS **không** đọc được |
| **`localStorage`** (`ecolink:user`) | Object phiên *không bí mật*: tên, vai trò, id, email, điểm, permissions | Tới khi xoá | JS đọc được; người dùng sửa được bằng DevTools |

🔍 **Tại sao token không nằm trong `localStorage`?** Vì `localStorage` bị mọi
script trên trang đọc được — một lỗ XSS đánh cắp được token. Giữ token trong RAM +
HttpOnly cookie thì JavaScript độc hại cũng không đọc được token. Đánh đổi: F5
mất token RAM, phải dựa vào cookie để dựng lại phiên (backend trả token mới qua
`/auth/refresh-token` hoặc `/auth/me`).

Object trong `localStorage` **không phải** thứ bảo mật: nó chỉ để giao diện biết
"vẽ Navbar kiểu đã đăng nhập" mà không phải chờ backend trả lời. Vì sửa được bằng
DevTools, mọi kiểm tra quyền thật phải do **backend** làm; `RequireRole` chỉ là
lớp giao diện.

## 3. `session.ts` — đọc theo từng phần

### 3.1 Kiểu vai trò và hằng số (dòng 3–35)

```ts
export type Role = "user" | "recycler" | "staff" | "admin"

export const ROLE_LABEL: Record<Role, string> = {
  user: "Người dân", recycler: "Cơ sở thu mua", staff: "Nhân viên", admin: "Quản trị viên",
}
export const ROLE_HOME: Record<Role, string> = {
  user: "/", recycler: "/recycler", staff: "/staff", admin: "/admin",
}

const KEY = "ecolink:user"                       // khoá localStorage cho object phiên
export const SESSION_COOKIE_FLAG = "ecolink_session_active"
export const COOKIE_SESSION_SENTINEL = "__cookie_auth__"
export const COOKIE_REFRESH_SENTINEL = "__cookie_refresh__"
```

`Record<Role, string>` nghĩa là object **bắt buộc có đủ 4 khoá**. Thêm một vai
trò thứ 5 vào `Role` mà quên thêm vào `ROLE_LABEL` → TypeScript báo đỏ ngay. Đây
là lý do dùng `Record` thay vì `{ user: ..., recycler: ... }` viết suông.

Hai câu `__cookie_auth__` / `__cookie_refresh__` là **sentinel** (giá trị đánh
dấu), giải thích ở mục 3.5.

### 3.2 Bộ nhớ đệm token RAM (dòng 36–43)

```ts
let inMemoryAccessToken: string | null = null
let inMemoryRefreshToken: string | null = null
let inMemoryExpiresAt: string | null = null
let legacyPurged = false

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
```

- `let` ở **cấp module** — biến tồn tại suốt phiên trang, dùng chung cho mọi
  component. `session.ts` chỉ được import **một lần**, nên đây là "trạng thái
  toàn cục" an toàn (không có nhiều bản sao).
- `listeners` là `Set` chứ không phải mảng → đăng ký trùng bị loại.
- `emit` gọi mọi listener khi có thay đổi → React vẽ lại chỗ hiển thị phiên.

### 3.3 Đọc phiên từ `localStorage` (dòng 164–186)

```ts
function readSession(): Session | null {
  if (typeof localStorage === "undefined") return null
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<Session> | null
    if (!v || typeof v.name !== "string") return null
    const resolvedRole: Role = ROLE_LABEL[v.role as Role]
      ? (v.role as Role)
      : mapBackendRole(typeof v.role === "string" ? v.role : undefined)
    return normalizeSessionObject({ ...v, name: v.name, role: resolvedRole })
  } catch { return null }
}
```

Thứ tự kiểm tra quan trọng:

1. `typeof localStorage === "undefined"` — **guard SSR**. Node không có
   `localStorage`. Lúc `npm run check`, code render trên server; thiếu guard này
   là crash ngay. (Xem chương `12`.)
2. `JSON.parse` có thể ném lỗi nếu chuỗi bị hỏng → bọc `try`.
3. `v?.name` kiểm tra hình dạng: `JSON.parse("null")` trả `null`, truy cập `.name`
   trên `null` sẽ crash. Đây là **validate ở ranh giới tin cậy** — dữ liệu trong
   `localStorage` do người dùng sửa được, không được tin.
4. `ROLE_LABEL[v.role] ? ... : mapBackendRole(...)` — nếu `v.role` là một trong 4
   vai trò chuẩn thì dùng; nếu không, thử chuẩn hoá từ tên backend (`Citizen`,
   `Collector`...) rồi mới mặc định `user`. Nhờ vậy object phiên ghi bởi phiên bản
   cũ vẫn đọc được.

### 3.4 Cái bẫy `useSyncExternalStore` (dòng 142–150) — đọc kỹ nhất

```ts
let cached: Session | null = null
let primed = false
```

Comment trong file ghi rõ đây **đã từng là bug thật**:

> `useSyncExternalStore` so sánh kết quả `getSnapshot()` bằng `Object.is`.
> Trả về **object mới** mỗi lần gọi → `Object.is({}, {})` = `false` → React tưởng
> vừa có thay đổi → render lại → gọi `getSnapshot` → object mới → lại đổi → …
> → **"Maximum update depth exceeded"** → trang trắng.

Cách chữa: `getSession()` chỉ đọc `localStorage` **một lần**, giữ object đó trong
`cached`, mọi lần gọi sau trả về **đúng cùng một tham chiếu**:

```ts
export function getSession(): Session | null {
  if (!legacyPurged) { legacyPurged = true; purgeLegacyTokenStorage() }
  if (!primed) { cached = readSession(); primed = true }
  return cached
}
```

`primed` = "đã nạp lần đầu chưa". Không có nó thì không phân biệt được "chưa nạp"
(và `cached` là `null` tình cờ) với "đã nạp, kết quả là `null`".

Mỗi khi phiên đổi, `invalidate()` xoá đệm để lần đọc sau nạp lại:

```ts
export function invalidate() { cached = null; primed = false }
```

### 3.5 `getAccessToken` / `getRefreshToken` — trả sentinel thay vì token thật

```ts
export function getAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken
  if (hasSessionCookieFlag() || getSession()?.fromBackend) {
    return COOKIE_SESSION_SENTINEL
  }
  return null
}
```

Đây là chỗ khó nhất của file. Ba tình huống:

1. **Vừa đăng nhập trong tab này** → token thật nằm trong RAM → trả token thật.
2. **F5 trang** → RAM trống, nhưng có cookie phiên → backend mới là nơi giữ token
   thật. `getAccessToken` trả `"__cookie_auth__"` — một **dấu hiệu**, không phải
   token. `api.ts` đọc dấu hiệu này biết "đừng tự gắn `Bearer` vào", cứ gửi kèm
   cookie (`credentials: "include"`), backend sẽ tự xác thực.
3. **Chưa đăng nhập** → trả `null`.

`getRefreshToken` làm y hệt với `"__cookie_refresh__"`. Nhờ hai sentinel này,
`api.ts` biết khi nào **không** được tự gửi body `{ refreshToken }` (vì token nằm
trong cookie, không có giá trị chuỗi để gửi).

### 3.6 Đọc vai trò từ trong JWT (dòng 239–270)

```ts
export function getJwtRole(token?: string | null): Role | null {
  if (!isRealJwt(token)) return null
  const parts = token!.split(".")
  const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/")
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")
  const payload = JSON.parse(atob(padded))
  const rawRole = payload.role ?? payload["http://schemas.microsoft.com/ws/2008/06/identity/claims/role"]
  ...
}
```

JWT có 3 phần `header.payload.signature`, mỗi phần base64url. Hàm này **giải mã
payload** (phần giữa) để đọc claim `role` — **không xác minh chữ ký** (chữ ký
chỉ backend kiểm được). Mục đích: phát hiện "token trong RAM ghi vai trò cũ,
trong khi phiên ghi vai trò mới" (ví dụ admin vừa được nâng quyền). `api.ts` dùng
phát hiện này để xoay token khi gặp `403` do vai trò cũ.

Chi tiết base64url: JWT dùng `-` `_` thay cho `+` `/`, và bỏ dấu `=` đệm. Phải
đổi lại trước `atob`, và đệm `=` cho đủ bội số 4. `atob` chỉ có trong trình duyệt
→ có guard `typeof atob !== "function"`.

### 3.7 Ghi phiên: `signIn`, `updateSession`, `setAuthTokens`

```ts
export function signIn(name: string, role: Role = "user", extra?: SessionExtra) {
  if (typeof localStorage === "undefined") return
  localStorage.setItem(KEY, JSON.stringify(normalizeSessionObject({ ...(extra ?? {}), name, role })))
  invalidate()
  emit()
}
```

Quy trình 3 bước luôn lặp lại: **ghi → `invalidate()` → `emit()`**. Thiếu
`invalidate` thì `getSession` trả đệm cũ; thiếu `emit` thì React không vẽ lại.

`updateSession(patch)` gộp thêm một mẩu vào phiên hiện có — dùng khi backend trả
`currentGreenPoints` mới sau khi đổi quà:

```ts
const prevJson = JSON.stringify(normalizeSessionObject(current))
const nextJson = JSON.stringify(next)
if (prevJson === nextJson) return   // không đổi thì thôi, khỏi emit
```

So sánh chuỗi JSON trước khi ghi là một tối ưu: nếu backend trả cùng dữ liệu mỗi
lần poll, không được gây vòng render vô tận.

`setAuthTokens` lưu token vào RAM **và** bật cookie cờ:

```ts
export function setAuthTokens({ accessToken, refreshToken, expiresAt }) {
  purgeLegacyTokenStorage()
  if (accessToken) inMemoryAccessToken = accessToken
  ...
  setSessionCookieFlag(true)
}
```

`purgeLegacyTokenStorage()` xoá các khoá token cũ (`ecolink:token`, `ecolink:jwt:*`)
từ phiên bản trước — dọn rác một lần khi khởi động.

### 3.8 Đăng xuất

```ts
export function clearAuthStorage() {
  inMemoryAccessToken = null
  inMemoryRefreshToken = null
  inMemoryExpiresAt = null
  setSessionCookieFlag(false)        // xoá cờ cookie
  purgeLegacyTokenStorage()
  localStorage.removeItem(KEY)
  localStorage.removeItem("ecolink:m12_entitlements")
  window.dispatchEvent(new Event("ecolink:auth-cleared"))
  invalidate()
  emit()
}

export function signOut() {
  const prevRefresh = getRefreshToken()
  const prevAccess = getAccessToken()
  clearAuthStorage()
  if (typeof window !== "undefined" && logoutHook && (prevRefresh || prevAccess)) {
    try { logoutHook(prevRefresh, prevAccess) } catch { /* không chặn UI */ }
  }
}
```

- `ecolink:auth-cleared` là sự kiện DOM để module khác (ví dụ gói dịch vụ) biết
  mà dọn state.
- `logoutHook` được đăng ký từ `authApi.ts` qua `registerLogoutHook(...)` — gọi
  `POST /auth/logout` để **thu hồi refresh token trên server**. Bọc `try` vì mất
  mạng không được chặn người dùng thoát giao diện.

### 3.9 `useSession()` và đồng bộ giữa các tab

```ts
export function useSession() {
  return useSyncExternalStore(subscribe, getSession, getSession)
}
```

Đối số thứ 3 `getSession` là **getServerSnapshot** — dùng khi render trên server.
Truyền cùng một hàm với `getSnapshot` là **cố ý**: hai nhánh trả cùng kết quả,
tránh React báo lệch hydration.

```ts
function subscribe(onChange: () => void) {
  listeners.add(onChange)
  const onStorage = () => { invalidate(); onChange() }
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage)
  return () => { listeners.delete(onChange); window.removeEventListener("storage", onStorage) }
}
```

`storage` event bắn khi **tab khác** sửa `localStorage`. Không nghe nó, đăng nhập
ở tab A thì tab B vẫn hiện "Đăng nhập". Phải `invalidate()` **trước** `onChange()`
— nếu báo trước, React so giá trị đệm cũ với chính nó và không thấy đổi.

---

## 4. `RequireRole.tsx` — chốt chặn 32 dòng

```tsx
export default function RequireRole({ roles, children }: {
  roles: readonly Role[]
  children: React.ReactNode
}) {
  const session = useSession() ?? getSession()
  const sessionIdentity = session
    ? `${session.id ?? session.username ?? session.name}:${session.role}`
    : null

  useEffect(() => {
    if (typeof window === "undefined") return        // không chạy trên SSR
    if (!sessionIdentity) { openAuthPopup("login", false); return }
    void ensureActiveAuthSession()
  }, [sessionIdentity])

  if (!session) return <Navigate to="/" replace />
  if (!roles.includes(session.role)) return <Navigate to={ROLE_HOME[session.role]} replace />
  return <>{children}</>
}
```

Bốn quyết định:

1. **`useSession() ?? getSession()`** — `useSession` đăng ký re-render; `getSession`
   là phương án khi hook chưa có. Thực tế hiếm khi cần `??`, nhưng giữ cho chắc.
2. **`sessionIdentity`** là chuỗi `id/username:tên` — dùng làm dependency thay vì
   cả object `session`. Object đổi tham chiếu mỗi lần `emit` dù nội dung không
   đổi; chuỗi thì ổn định. `useEffect` không chạy thừa.
3. **Chưa đăng nhập** → `<Navigate to="/" replace />` **và** `openAuthPopup("login")`.
   Người dùng bị đưa về trang chủ, nhưng đồng thời thấy popup đăng nhập — không
   bị "biến mất không lời giải thích".
4. **Sai vai trò** → về `ROLE_HOME[vai trò của chính họ]`, không phải `/`. Admin
   vào `/user/receipt` sẽ về `/admin`, đúng khu của mình.

⚠️ `if (!session)` đứng **sau** `useEffect` là bắt buộc: hook phải gọi trước mọi
`return` có điều kiện (Quy tắc Hook của React). Đảo thứ tự → lỗi "Rendered more
hooks than during the previous render".

---

## 5. Luồng một lần đăng nhập

```
 Người dùng bấm "Đăng nhập"
        │
        ▼
 openAuthPopup("login")            popupAuth.ts — mở cửa sổ nhỏ
        │
        ▼ (trong popup)
 AuthForm.tsx gọi POST /api/v1/auth/login
        │  backend trả { accessToken, refreshToken, user } + Set-Cookie
        ▼
 setAuthTokens(...)   → token vào RAM, bật cookie cờ
 signIn(user.fullName, role, {...}) → object vào localStorage, emit
 postMessage({ type: "AUTH_SUCCESS", role }) → cửa sổ chính
        │
        ▼ (cửa sổ chính)
 GlobalAuthListener (App.tsx) hứng message
        │
        ▼
 syncSessionState() → getSession() mới → navigate(ROLE_HOME[role])
        │
        ▼
 RequireRole thấy có phiên → cho vào; Navbar đổi thành avatar + tên
```

## 6. Năm điều dễ hiểu sai

| Hiểu sai | Đúng |
| --- | --- |
| "Token lưu trong `localStorage`" | Token thật ở **RAM + HttpOnly cookie**. `localStorage` chỉ giữ object phiên hiển thị. |
| "`RequireRole` bảo mật app" | Nó chỉ chặn **giao diện**. Sửa `localStorage` qua DevTools là vào được UI — nhưng mọi API vẫn do backend kiểm quyền. |
| "`getAccessToken` luôn trả JWT" | Có thể trả sentinel `"__cookie_auth__"` khi token nằm trong cookie. |
| "Đăng xuất chỉ cần xoá `localStorage`" | Phải xoá RAM + cookie cờ + gọi `logoutHook` để thu hồi refresh token trên server. |
| "`useSession` trả object mới mỗi lần" | Phải trả **cùng tham chiếu** khi không đổi, nếu không React lặp vô tận (mục 3.4). |

## Tự kiểm tra

1. Vì sao token không lưu trong `localStorage`? → XSS đọc được `localStorage`;
   RAM + HttpOnly cookie thì script trang không đọc được token.
2. F5 trang thì phiên được dựng lại thế nào? → RAM trống, nhưng cookie còn; trang
   gọi `/auth/me` (hoặc `/auth/refresh-token` khi 401) để backend cấp token mới.
3. `COOKIE_SESSION_SENTINEL` để làm gì? → Đánh dấu "token ở cookie", để `api.ts`
   không gắn `Bearer` giả và không gửi body refresh token rỗng.
4. Vì sao `getSession` phải đệm kết quả? → `useSyncExternalStore` so sánh tham
   chiếu; trả object mới mỗi lần → render vô tận → trang trắng.
5. `RequireRole` khác gì `AdminShell` trong việc chặn quyền? → `RequireRole` chặn
   cả nhóm route theo **vai trò**; `AdminShell` lọc thêm theo **`permissions`** của
   từng nhân viên (chương `09`).

**Tiếp:** [03b · Cửa vào: đăng nhập, đăng ký, đặt lại mật khẩu](03b-cua-vao-dang-nhap.md).

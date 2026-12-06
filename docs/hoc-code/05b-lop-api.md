# 05b · Lớp API: nói chuyện với backend

Chương này **không có trong bản 10/2026** vì hồi đó app không có backend. Giờ đây
`src/lib/` là lớp lớn thứ hai của dự án (≈ 10.900 dòng), và mọi màn hình sau đăng
nhập đều đi qua nó. Hiểu chương này thì đọc bất kỳ trang nào cũng nhanh.

## 1. Bức tranh

```
  page.tsx (giao diện)
      │  gọi hàm có tên nghiệp vụ, ví dụ loginWithCredentials(...)
      ▼
  lib/<module>Api.ts  ── khai báo kiểu DTO + hàm cho từng endpoint
      │  gọi apiRequest("/api/v1/...", { method, body })
      ▼
  lib/api.ts  ── một chỗ duy nhất: gắn token, xử lý ApiResponse,
      │           gặp 401 thì xoay refresh token rồi thử lại
      ▼
  fetch()  →  Vite proxy /api  →  Backend .NET
```

Ba tầng, ba trách nhiệm:

| Tầng | Ở đâu | Trách nhiệm |
| --- | --- | --- |
| Nghiệp vụ | `lib/authApi.ts`, `chatApi.ts`… (18 file) | Biết endpoint nào, kiểu dữ liệu gì, map DTO backend ↔ kiểu frontend |
| Hạ tầng HTTP | `lib/api.ts` | Bearer token, bóc `ApiResponse<T>`, refresh khi 401, dò cổng, chuẩn hoá lỗi |
| Trang | `pages/*` | Chỉ `await` hàm nghiệp vụ và `setState` |

**Luật bất thành văn của repo: trang không bao giờ gọi `fetch` trực tiếp.** Muốn
`grep -rn "fetch(" src/pages` — không có kết quả nào (trừ vài chỗ upload ảnh đặc
biệt có lý do riêng). Nhờ vậy đổi cách xác thực chỉ sửa một file.

## 2. `lib/api.ts` (555 dòng) — trái tim của lớp mạng

### 2.1 Kiểu phản hồi chuẩn `ApiResponse<T>`

```ts
export interface ApiResponse<T> {
  success: boolean
  messageCode?: string | null
  message?: string | null
  data: T
  errors?: string[] | null
  timestamp?: string
}
```

Mọi endpoint backend trả về đúng hình này. `apiRequest<T>` unwrap `data` cho trang
dùng trực tiếp, còn `success`/`message`/`errors` để quyết định thành công hay ném lỗi.

Có endpoint **không** bọc (ví dụ `GET /auth/me` trả thẳng user, hoặc trả mảng).
Cuối hàm xử lý hai trường hợp: nếu object có `"success"` kiểu boolean và `"data"`
thì coi là bao chuẩn; ngược lại bọc giá trị thô vào `{ success: true, data }`.

### 2.2 `ApiError` — lỗi có cấu trúc

```ts
export class ApiError extends Error {
  readonly status: number
  readonly messageCode?: string
  readonly errors?: string[]
  readonly isNetworkError: boolean
}
```

Thay vì ném `Error("...")` mất thông tin, mọi lỗi mạng đi qua `ApiError` mang theo
HTTP status và danh sách lỗi validate. Nhờ vậy `formatAuthError`, form, hay toast
đều đọc được `err.status`, `err.errors` để hiện thông báo đúng.

`resolveApiErrorMessage` + `cleanValidationErrorItem` (đầu file) dọn chuỗi lỗi
backend: bỏ tiền tố kiểu `Email: `, thay câu tiếng Anh mặc định của ASP.NET
("The JSON value could not be converted") bằng câu tiếng Việt. Đây là chỗ duy nhất
dịch lỗi hạ tầng — các trang không phải bận tâm.

### 2.3 `fetchWithAutoHost` — dò cổng backend

```ts
const FALLBACK_HOSTS = ["", "http://localhost:5000", "http://localhost:5017"]

export async function fetchWithAutoHost(path: string, init: RequestInit): Promise<Response> {
  const mergedHeaders = new Headers(init.headers)
  if (!mergedHeaders.has("X-EcoLink-Auth-Mode")) mergedHeaders.set("X-EcoLink-Auth-Mode", "cookie")
  const requestInit = { credentials: init.credentials ?? "include", ...init, headers: mergedHeaders }

  if (resolvedHost !== null) return fetch(`${resolvedHost}${path}`, requestInit)

  for (const host of FALLBACK_HOSTS) {
    try {
      const res = await fetch(`${host}${path}`, requestInit)
      const ct = res.headers.get("content-type") ?? ""
      const isProxyDown = res.status === 502 || res.status === 504
      const isUnexpectedHtml = host === "" && ct.includes("text/html") && res.status === 404
      if (isProxyDown || isUnexpectedHtml) continue
      resolvedHost = host          // nhớ host chạy được cho các lần sau
      return res
    } catch (err) { if (err?.name === "AbortError") throw err }
  }
  throw new ApiError({ message: "Không thể kết nối tới máy chủ EcoLink Backend...", isNetworkError: true })
}
```

Khi `VITE_API_BASE_URL` trống (chạy dev qua proxy), host đầu là `""` — tức gọi
`/api/...` tương đối, đi qua Vite proxy. Nếu proxy chết hoặc trả HTML (trang 404
tĩnh), thử thẳng `localhost:5000` rồi `5017` (hai cổng Kestrel hay dùng). Host
chạy được **được nhớ** (`resolvedHost`) nên chỉ dò một lần.

- `X-EcoLink-Auth-Mode: cookie` — header nói với backend "trình duyệt này dùng
  cookie"; backend dựa vào đó chọn cách xác thực (cookie hay Bearer).
- `credentials: "include"` — bắt buộc để trình duyệt gửi/nhận cookie cross-origin.
  Thiếu nó, mọi request sau F5 mất cookie → 401.

### 2.4 `rotateRefreshTokenSingleFlight` — một lần làm mới cho nhiều request

```ts
let refreshInFlight: Promise<string | null> | null = null

export async function rotateRefreshTokenSingleFlight(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight         // đang làm mới → dùng chung
  refreshInFlight = (async () => {
    // POST /api/v1/auth/refresh-token, setAuthTokens(...), updateSession(...)
  })()
  return refreshInFlight
}
```

Kịch bản thật: mở `/chat` bắn 5 request cùng lúc, access token vừa hết hạn → cả 5
nhận 401. Nếu mỗi request tự gọi `/refresh-token`, backend nhận 5 lần làm mới, và
vì refresh token thường **dùng một lần** (rotate), 4 lần sau sẽ thất bại → đăng
xuất oan.

**Single-flight**: request đầu tạo `refreshInFlight` (một Promise); 4 request sau
thấy có Promise đang chạy thì `return refreshInFlight` — cùng chờ **một** kết quả.
Xong thì `finally { refreshInFlight = null }` để lần sau lại được tạo mới.

Đây là mẫu "dedupe async" rất đáng học, dùng lại được cho bất kỳ tác vụ nào không
được chạy song song.

### 2.5 `apiRequest<T>` — hàm trang gọi (gián tiếp)

```ts
export async function apiRequest<T>(path: string, options: RequestInit = {}, _retriedAfterRefresh = false): Promise<ApiResponse<T>> {
  // 1. Gắn Accept, Content-Type
  // 2. Gắn Authorization: Bearer nếu có token thật trong RAM
  // 3. fetchWithAutoHost(...)
  // 4. Nếu 401/403 do vai trò cũ và còn refresh token → rotateRefreshTokenSingleFlight → thử lại MỘT lần
  // 5. Đọc text, JSON.parse an toàn
  // 6. !res.ok → ném ApiError; success=false → ném ApiError; ngược lại trả { success, data }
}
```

Chi tiết quan trọng ở bước 4:

```ts
const mayHaveStaleRoleToken =
  Boolean(sessionRole) && (!token || (jwtRole !== null && jwtRole !== sessionRole))

if ((res.status === 401 || (res.status === 403 && mayHaveStaleRoleToken)) &&
    !_retriedAfterRefresh && usesActiveSessionAuth && shouldAttemptRefresh(path) && getRefreshToken()) {
  const newAccessToken = await rotateRefreshTokenSingleFlight()
  if (newAccessToken) return apiRequest<T>(path, { ...options, headers: retryHeaders }, true)
}
```

- Tham số `_retriedAfterRefresh` (gạch dưới đầu = "nội bộ") chặn **thử lại vô tận**:
  chỉ thử lại đúng một lần.
- `shouldAttemptRefresh(path)` bỏ qua các endpoint auth (`/auth/login`,
  `/auth/refresh-token`…). Nếu đăng nhập trả 401, không được đệ quy gọi refresh.
- `403` chỉ thử lại khi `mayHaveStaleRoleToken` — tức token trong RAM ghi vai trò
  khác phiên (vừa được nâng quyền). 403 vì lý do khác (không có quyền thật) thì
  không xoay token.

Bước 6: nếu `res.ok` nhưng `success: false`, vẫn ném `ApiError` — backend báo lỗi
nghiệp vụ qua HTTP 200 vẫn phải coi là lỗi.

### 2.6 `ensureActiveAuthSession` — đối chiếu phiên định kỳ

Gọi ở `Layout` mỗi lần đổi route. Nếu phiên đánh dấu `fromBackend` mà token trong
RAM đã hết hạn (đọc `exp` của JWT, mục 3.6 chương `03`) → làm mới ngay. Nếu quá
15 giây kể từ lần đối chiếu trước → gọi `GET /auth/me` để cập nhật vai trò/trạng
thái (có thể vừa bị khoá tài khoản). Cooldown 15 giây tránh gọi `/auth/me` mỗi lần
click.

## 3. Mười tám file `*Api.ts` — bản đồ module

| File | Dòng | Module / endpoint gốc |
| --- | --- | --- |
| `recyclerWorkflowApi.ts` | 2402 | Luồng 4 vai trò: đăng ký, duyệt KYB, đặt lịch, biên nhận (`/api/v1/recyclers/*`, `/orders/*`) |
| `governanceApi.ts` | 963 | Cổng Admin & Staff: báo cáo, audit log, phân quyền |
| `chatApi.ts` | 934 | Chat thương lượng: REST `/trade/orders/{id}/*` + SignalR `/hubs/negotiation-chat` |
| `authApi.ts` | 821 | Đăng nhập, đăng ký, Google, quên/đổi mật khẩu, profile |
| `servicePackageApi.ts` | 700 | 3 bậc gói (BASIC/PREMIUM/PRO), VietQR |
| `gamificationApi.ts` | 670 | Ví điểm, check-in, đổi quà, cây ảo |
| `wasteScanApi.ts` | 613 | Nhận diện rác AI + rule engine |
| `notificationsApi.ts` | 402 | Thông báo + SignalR `/hubs/notifications` |
| `aiCurationApi.ts` | 396 | Báo nhãn AI sai, duyệt dataset, xuất YOLO |
| `blogApi.ts` | 365 | Bài viết, bình luận, thưởng đọc |
| `reviewComplaintApi.ts` | 363 | Đánh giá, khiếu nại |
| `recyclerDiscoveryApi.ts` | 333 | Tìm cơ sở thu mua theo GPS |
| `geocodingApi.ts` | 257 | Tìm địa danh, làm mờ toạ độ |
| `policyApi.ts` | 184 | Chính sách phân loại |
| `session.ts` | 417 | (không phải API) phiên đăng nhập — chương `03` |
| `vietnamMapSovereignty.ts` | 216 | (không phải API) chuẩn hoá tên địa danh biển |
| `virtualTree.ts` | 192 | (không phải API) logic cây ảo cục bộ |
| `hydration.ts` | 27 | (không phải API) guard SSR |
| `popupAuth.ts` | 57 | (không phải API) mở popup — chương `03b` |

Khuôn của mỗi file:

```ts
// 1. Khai báo kiểu DTO khớp JSON backend trả về
export interface OrderDto { id: string; status: string; /* ... */ }

// 2. Hàm cho từng endpoint — mỏng, chỉ gọi apiRequest + map dữ liệu
export async function getOrder(orderId: string): Promise<OrderDto> {
  const res = await apiRequest<OrderDto>(`/api/v1/trade/orders/${orderId}`, { method: "GET" })
  return res.data
}
```

Đa số hàm dài 3–8 dòng. File dài là do **có nhiều endpoint và nhiều kiểu DTO**, không
phải logic rối. Đọc một file `*Api.ts` theo ba bước: xem khối `interface` (biết
dữ liệu hình gì) → xem danh sách hàm export (biết làm được gì) → mở hàm cụ thể khi cần.

## 4. SignalR — hai hub thời gian thực

`chatApi.ts` và `notificationsApi.ts` mở WebSocket:

```ts
const connection = new signalR.HubConnectionBuilder()
  .withUrl("/hubs/negotiation-chat", {
    accessTokenFactory: async () => (await resolveEffectiveBearerToken()) || "",
    transport: signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling,
  })
  .withAutomaticReconnect([0, 2000, 5000, 10000])
  .configureLogging(signalR.LogLevel.Warning)
  .build()

connection.on("ReceiveChatMessage", handlers.onReceiveMessage)
connection.on("ProposalCreated", handlers.onProposalCreated)
// ...
```

- `transport` gồm cả WebSocket và LongPolling — mạng công ty/chặn WS thì tự hạ
  xuống LongPolling.
- `withAutomaticReconnect([0, 2000, 5000, 10000])` — thử lại sau 0s, 2s, 5s, 10s.
- `typeof window === "undefined"` → trả `null`, không mở kết nối trên SSR (nếu
  không `npm run check` treo/crash).
- Khi proxy Vite tắt HMR, SignalR **vẫn chạy** vì `/hubs` đi qua proxy riêng.

Hub là **bổ sung** cho REST, không thay: mở trang chat gọi REST lấy lịch sử, rồi
mở hub để nhận tin mới. Gửi tin vẫn là `POST` REST; hub chỉ đẩy về cho bên kia.

## 5. `hydration.ts` — vì sao mọi file API phải "an toàn SSR"

```ts
export function isSsrSmokeTest(): boolean {
  return typeof window === "undefined"
}
export function initApiState<T>(browserEmptyValue: T, ssrSeedValue: T): T {
  return isSsrSmokeTest() ? ssrSeedValue : browserEmptyValue
}
export function initApiLoading(fetchEnabledOnBrowser = true): boolean {
  return isSsrSmokeTest() ? false : fetchEnabledOnBrowser
}
```

`npm run check` render mọi trang trong Node (không có `window`, không có backend).
Nếu một trang khởi tạo state bằng dữ liệu API, khi SSR nó sẽ trắng. Ba hàm này cho
trang **hai bộ giá trị khởi tạo**: trên trình duyệt bắt đầu rỗng (không hiện dữ
liệu giả), khi SSR dùng dữ liệu seed để test thấy nội dung.

Đây là lý do cốt lõi khiến mọi file API có dòng comment "An toàn 100% với Node.js
SSR": chúng `import` được trong môi trường Node mà không crash. Chi tiết ở chương `12`.

## 6. Một request đi hết đường — ví dụ đăng nhập

```
AuthForm.submit()
   │  loginWithCredentials(loginId, password)          lib/authApi.ts
   ▼
apiRequest<BackendAuthResponseDto>("/api/v1/auth/login", { method: "POST", body: JSON.stringify({...}) })
   │                                                  lib/api.ts
   ├─ gắn Content-Type, Accept
   ├─ fetchWithAutoHost → fetch("/api/v1/auth/login")  → Vite proxy :5000
   ├─ backend trả 200 + Set-Cookie + { success, data: { accessToken, refreshToken, user } }
   ├─ bóc data → return res
   ▼
authApi: setAuthTokens({ accessToken, refreshToken, expiresAt })   → RAM + bật cookie cờ
         signIn(user.fullName, role, { id, email, points, ... })   → localStorage + emit
         return { role }
   │
   ▼
AuthForm.finishAuthNavigation(role) → navigate hoặc postMessage
```

## Tự kiểm tra

1. Vì sao trang không được gọi `fetch` trực tiếp? → Một chỗ duy nhất xử lý token,
   401, refresh, chuẩn hoá lỗi; đổi cách xác thực chỉ sửa `api.ts`.
2. Single-flight là gì và giải bài toán nào? → Nhiều request cùng 401 chỉ gọi
   `/refresh-token` một lần, tránh rotate refresh token 5 lần → đăng xuất oan.
3. `_retriedAfterRefresh` để làm gì? → Chặn vòng thử lại vô tận: chỉ thử lại sau
   refresh đúng một lần.
4. Vì sao `fetchWithAutoHost` thử nhiều host? → Dev proxy có thể chết hoặc trả
   HTML; tự rơi về `localhost:5000`/`5017`.
5. SignalR có thay REST không? → Không. REST tải lịch sử + gửi tin; hub chỉ đẩy
   sự kiện mới về.
6. `isSsrSmokeTest` bảo vệ điều gì? → `npm run check` render trong Node không có
   `window`; API/hydration phải không crash ở đó.

**Tiếp:** [05 · Lớp dữ liệu](05-du-lieu.md) (đọc `05` trước `06` để biết dữ liệu
tĩnh thật nằm đâu, khác `05b` ra sao).

# 03b · Cửa vào: đăng nhập, đăng ký, đặt lại mật khẩu

Bốn file làm nên "cửa vào" của app:

- `src/components/AuthForm.tsx` (564 dòng) — form dùng chung cho đăng nhập và đăng ký
- `src/components/AuthLayout.tsx` (91 dòng) — khung hai cột (panel thương hiệu + form)
- `src/lib/popupAuth.ts` (57 dòng) — mở form trong cửa sổ popup
- `src/pages/ResetPassword.tsx` (391 dòng) — máy ba bước khôi phục mật khẩu

> ⚠️ Bản 10/2026 có bảng `DEMO` tài khoản thử và chuyện "mật khẩu nào cũng được".
> **Không còn.** Từ 04/11 đăng nhập gọi `POST /api/v1/auth/login` xuống backend
> thật, sai mật khẩu là lỗi. Bảng tài khoản trong file giờ chỉ để **gợi ý tài
> khoản đã seed sẵn trên backend**.

---

## 1. Ba cách vào app, một component

`AuthForm` phục vụ **ba nơi** cùng lúc, ở hai `mode`:

```
                     mode="login"              mode="register"
                      ┌──────────────┐          ┌──────────────┐
 /login  (trang)  ───▶│              │◀─── /register (trang)
 /login?popup=1   ───▶│  AuthForm    │◀─── /register?popup=1
 popup từ RequireRole▶│              │
                      └──────────────┘
```

- Vào `/login` trực tiếp → xem như trang thật trong `AuthLayout`.
- `openAuthPopup()` mở `window.open("/login?popup=1", ...)` → cùng component, nhưng
  biết mình đang ở popup nên đóng cửa sổ và `postMessage` về cửa sổ chính.
- `RequireRole` gọi `openAuthPopup("login")` khi khách cố vào route bảo vệ.

Vì dùng chung, `AuthForm` phải xử lý cả hai bối cảnh — đó là nguồn gốc của
`isPopup` và `finishAuthNavigation`.

## 2. `popupAuth.ts` — cửa sổ nhỏ (57 dòng)

### 2.1 Nhận biết mình đang ở popup

```ts
export function isAuthPopup(): boolean {
  if (typeof window === "undefined") return false
  const params = new URLSearchParams(window.location.search)
  return params.get("popup") === "1" || Boolean(window.opener)
}
```

Hai dấu hiệu: query `?popup=1` **hoặc** `window.opener` (cửa sổ mở nó). Kiểm cả
hai vì `window.opener` có thể bị trình duyệt chặn đọc trong một số cấu hình.

### 2.2 Mở popup canh giữa

```ts
export function openAuthPopup(mode = "login", fallbackRedirect = true): Window | null {
  const width = 480, height = 660
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2))
  const top  = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2))
  const url = `/${mode}?popup=1`
  const popup = window.open(url, "EcoLinkAuthPopup", `width=${width},height=${height},left=${left},top=${top},...`)
  if (!popup) {
    if (fallbackRedirect) window.location.href = url
    return null
  }
  popup.focus()
  return popup
}
```

- `"EcoLinkAuthPopup"` là **tên cửa sổ**, không phải id DOM. Mở popup lần hai với
  cùng tên sẽ **tái dùng** cửa sổ đang mở thay vì mở cái mới.
- `window.open` trả `null` khi trình duyệt chặn popup (chỉ cho mở trong "user
  gesture" — tức ngay sau cú click). Khi đó **fallback** điều hướng cả trang tới
  `/login`, để người dùng vẫn đăng nhập được.
- Canh giữa bằng `screenX/outerWidth` — thủ thuật không có API chuẩn.

### 2.3 `requireAuthenticatedAction` và `maskPhoneForGuest`

```ts
export function requireAuthenticatedAction(mode = "login"): boolean {
  if (getSession() || isSsrSmokeTest()) return true
  openAuthPopup(mode)
  return false
}
```

Các nút nghiệp vụ (đặt lịch, đăng ký vựa…) gọi hàm này trước: khách bấm → mở
popup đăng nhập và **không** chạy tiếp. `isSsrSmokeTest()` cho qua khi chạy test
SSR để trang không bị chặn render.

`maskPhoneForGuest` che số điện thoại của vựa khi hiển thị cho khách (BR-HND-08):
`0912345678` → `0912***678`. Đây là **ẩn dữ liệu cá nhân phía giao diện**; backend
cũng nên ẩn, nhưng lớp này bảo đảm không lộ trên màn hình.

## 3. `AuthForm.tsx` — từng mẩu

### 3.1 Bảng `COPY` (dòng 14–30)

```ts
const COPY = {
  login:    { title: "Đăng nhập", submit: "Đăng nhập", switchText: "Chưa có tài khoản?", switchLink: "Đăng ký miễn phí", switchTo: "register" as const },
  register: { title: "Tạo tài khoản", submit: "Tạo tài khoản", switchText: "Đã có tài khoản?", switchLink: "Đăng nhập", switchTo: "login" as const },
} as const
```

Hai chế độ chỉ khác **chữ** và **trường nhập**, logic gần như một. Gộp mọi khác
biệt về chữ vào một bảng để phần JSX đọc `copy.title`, `copy.submit`… thay vì
rải `mode === "login" ? "Đăng nhập" : "Tạo tài khoản"` khắp nơi.

### 3.2 Đăng nhập — `submit` nhánh login (dòng 120–133)

```tsx
if (mode === "login") {
  if (!loginId.trim() || !loginPassword) {
    setErr("Vui lòng nhập tên đăng nhập/email và mật khẩu.")
    return
  }
  setSubmitting(true)
  try {
    const res = await loginWithCredentials(loginId, loginPassword)
    finishAuthNavigation(res.role)
  } catch (error) {
    setErr(formatAuthError(error))
  } finally {
    setSubmitting(false)
  }
  return
}
```

- Mọi lỗi backend đi qua `formatAuthError(error)` để dịch `ApiError` thành câu
  tiếng Việt đọc được (hàm nằm trong `lib/authApi.ts`).
- `finally { setSubmitting(false) }` — dù thành công hay lỗi, phải bật lại nút,
  nếu không nút kẹt "Đang xử lý".
- `return` sau nhánh login để phần validate đăng ký bên dưới không chạy.

`loginWithCredentials` (trong `authApi.ts`) làm hai việc: gọi API, rồi
`setAuthTokens` + `signIn` để ghi phiên. `AuthForm` không tự đụng `session.ts`.

### 3.3 Đăng ký — kiểm tra ở client trước khi gửi (dòng 136–175)

```tsx
if (regFullName.trim().length < 2)            { setErr("Họ và tên cần có ít nhất 2 ký tự."); return }
if (regFullName.trim().length > 100)          { setErr("Họ và tên không được vượt quá 100 ký tự."); return }
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(regEmail.trim())) { setErr("Email chưa đúng định dạng."); return }
if (regPhone.trim().length > 0 && !/^(?:\+84|0)\d{9,10}$/.test(regPhone.replace(/[\s.\-()]/g, ""))) {
  setErr("Số điện thoại chưa đúng định dạng Việt Nam (10 chữ số)."); return
}
if (regPassword.length < 8)   { setErr("Mật khẩu cần tối thiểu 8 ký tự."); return }
if (regPassword.length > 100) { setErr("Mật khẩu không được vượt quá 100 ký tự."); return }
```

Mỗi luật **khớp với validate của backend**. Kiểm ở client chỉ để phản hồi nhanh;
backend vẫn kiểm lại (client không đáng tin). Hai chỗ phải nói cùng một luật —
nếu backend cho mật khẩu 6 ký tự mà client đòi 8, người dùng kẹt.

Regex số điện thoại: `^(?:\+84|0)\d{9,10}$` sau khi bỏ khoảng trắng, dấu chấm,
gạch, ngoặc. Nhận `+84xxxxxxxxx` và `0xxxxxxxxx`.

### 3.4 `finishAuthNavigation` — điều hướng hai chế độ (dòng 80–94)

```tsx
const finishAuthNavigation = (role: Role) => {
  dismissModal()
  if (isPopup && window.opener) {
    const session = getSession()
    window.opener.postMessage({ type: "AUTH_SUCCESS", role, session }, "*")
    window.close()
    return
  }
  navigate(role === "user" ? "/" : ROLE_HOME[role])
}
```

- **Trong popup**: gửi `postMessage` về cửa sổ chính rồi tự đóng. Cửa sổ chính
  (qua `GlobalAuthListener` ở chương `02`) mới thực sự điều hướng.
- **Trang thật**: điều hướng ngay. `role === "user"` về `/`, còn lại về khu của họ.
- `targetOrigin "*"` ở `postMessage` là chấp nhận được vì message chỉ chứa dữ liệu
  phiên công khai (tên, vai trò) — không phải token. Token đã đi qua cookie.

### 3.5 Google OAuth — hai đường (dòng 168–215)

```tsx
const handleGoogleButton = async () => {
  const chooser = await openGoogleAccountChooser()
  if (chooser.status === "unconfigured") { setShowGooglePrompt(true); return } // chưa cấu hình client id
  if (chooser.status === "cancelled") return
  const res = await authenticateWithGoogleToken(chooser.token)
  finishAuthNavigation(res.role)
}
```

Có hai đường tuỳ cấu hình `VITE_GOOGLE_CLIENT_ID`:

1. **Đã cấu hình** → mở hộp chọn tài khoản Google thật, lấy `id_token`, gửi
   `POST /api/v1/auth/google`.
2. **Chưa cấu hình** (chạy đồ án cục bộ) → `chooser.status === "unconfigured"` →
   hiện form nhập email tay (`handleGoogleDevHandshake`), gửi token giả
   `mock-<email>` xuống cùng endpoint. Backend nhận diện tiền tố `mock-` và tự
   tạo/đăng nhập tài khoản với email đó. Đây là lối tắt **chỉ để demo**, không
   dùng khi đã có Google Cloud project thật.

Đây là quyết định đáng học: *một* endpoint, *hai* cách lấy token; giao diện chọn
cách dựa vào cấu hình, không cần backend biết.

### 3.6 Bảng tài khoản seed (dòng 514)

```tsx
{SEEDED_DEMO_ACCOUNTS.map((acc) => ( ... ))}
```

`SEEDED_DEMO_ACCOUNTS` (từ `authApi.ts`) liệt kê tài khoản mẫu backend đã tạo sẵn
(admin/staff/recycler/user). Hiển thị như **gợi ý** để người chấm/người dùng thử
đăng nhập từng vai trò. Không còn là "đăng nhập ma" — bấm vào vẫn phải gửi mật
khẩu thật và backend xác thực.

## 4. `AuthLayout.tsx` — khung hai cột (91 dòng)

```tsx
<div className="min-h-dvh bg-page lg:grid lg:grid-cols-2">
  <aside className="relative hidden overflow-hidden bg-[#06120b] lg:block"> ...panel thương hiệu... </aside>
  <main className="relative flex min-h-dvh flex-col justify-center ...">
    <div className="relative mx-auto w-full max-w-[420px]">
      <Suspense fallback={null}><Outlet /></Suspense>
    </div>
  </main>
</div>
```

Ba quyết định:

1. **`hidden lg:block`** trên panel trái — popup mặc định chỉ rộng 480px, dưới
   `lg` (1024px) nên panel bị ẩn, chỉ còn form. Mở `/login` trên desktop rộng thì
   panel hiện. Một component phục vụ cả hai kích thước mà không cần prop.
2. **`max-w-[420px]`** giữ form không quá rộng trên màn lớn; form quá rộng khó đọc.
3. **`<Suspense>` bọc `<Outlet/>`** — vì `Login`/`Register` page là `lazy`.

Panel trái dùng `bg-[#06120b]` viết thẳng (một màu gần đen xanh) thay vì token —
đây là màu **duy nhất** trong app không đến từ `@theme`, vì nó chỉ để làm nền tối
cho ảnh lá cây và chữ trắng, không tham gia hệ màu thương hiệu.

## 5. `ResetPassword.tsx` — máy ba bước (391 dòng)

### 5.1 Trạng thái là một union, không phải hai boolean

```ts
type Step = "email" | "code" | "done"
const [step, setStep] = useState<Step>(() => (urlToken ? "code" : "email"))
```

Một biến `step` kiểu union thay vì `const [emailing, setEmailing] = ...` +
`const [verifying, setVerifying] = ...`. Lý do:

- Với hai boolean có **4 tổ hợp**, trong đó 2 tổ hợp vô nghĩa (vừa emailing vừa
  verifying). Union chỉ có 3 trạng thái hợp lệ — không thể ở trạng thái sai.
- Render theo `step === "code"` đọc dễ hơn `verifying && !emailing`.

### 5.2 Nạp trạng thái từ URL

```ts
useState<Step>(() => (urlToken ? "code" : "email"))
```

Người dùng bấm link trong email (`/reset-password?token=xxx`) thì vào thẳng bước
nhập mật khẩu mới. Dùng `useState(() => ...)` (lazy init) để chỉ đọc URL một lần,
không đọc lại mỗi render.

### 5.3 Ba handler gọi ba API

```ts
const handleRequestEmail = async (e) => {
  const res = await requestPasswordResetEmail(email)      // POST .../forgot-password
  setStep("code")                                         // chuyển bước
}
const handleConfirmReset = async (e) => {
  // POST .../reset-password với token + mật khẩu mới
}
const handleResend = async () => {
  const res = await requestPasswordResetEmail(email)      // gửi lại
}
```

Mọi việc mạng ở `authApi.ts`; trang chỉ chuyển bước và hiện thông báo. Đây là
khuôn chung của toàn app: **trang không gọi `fetch`**.

### 5.4 Một lời khuyên bảo mật trong chữ

Thông báo khi gửi email luôn nói kiểu *"Nếu email này có tài khoản, chúng tôi đã
gửi mã"* — không nói "đã gửi" hay "tài khoản không tồn tại". Lý do: nếu nói rõ,
kẻ tấn công dò được email nào có tài khoản (user enumeration). Backend cũng trả
cùng một kết quả cho email có và không có tài khoản.

---

## 6. Bảng phát hiện của cửa vào

| # | Điểm | Mức | Ghi chú |
| --- | --- | --- | --- |
| 1 | `postMessage(..., "*")` | thấp | Chấp nhận được vì message chỉ chứa dữ liệu phiên công khai, không có token |
| 2 | `SEEDED_DEMO_ACCOUNTS` hiện mật khẩu mẫu | thấp | Chỉ ở bản demo; bản thật nên ẩn hoặc chỉ hiện trong môi trường dev |
| 3 | `mock-<email>` cho Google | thấp | Lối tắt demo; bản thật phải có `VITE_GOOGLE_CLIENT_ID` và tắt nhánh `unconfigured` |
| 4 | Validate client trùng backend | — | Cố ý; hai chỗ phải nói cùng luật, sai lệch là bug |

## Tự kiểm tra

1. Vì sao `AuthForm` phải biết `isPopup`? → Vì cùng component chạy ở trang thật
   và trong `window.open`; popup phải `postMessage` rồi tự đóng, trang thật thì
   `navigate`.
2. `openAuthPopup` trả `null` khi nào và xử lý ra sao? → Khi trình duyệt chặn
   popup; nếu `fallbackRedirect` thì điều hướng cả trang tới `/login`.
3. Vì sao `ResetPassword` dùng union `Step` thay vì hai boolean? → Hai boolean có
   tổ hợp vô nghĩa; union chỉ cho phép 3 trạng thái hợp lệ.
4. Đăng nhập bằng Google khi chưa cấu hình `VITE_GOOGLE_CLIENT_ID` diễn ra thế
   nào? → Form nhập email tay, gửi token `mock-<email>` xuống cùng endpoint
   `/auth/google`; backend nhận tiền tố `mock-`.
5. Mật khẩu/token có được lưu trong `localStorage` không? → Không. `loginWithCredentials`
   đưa token vào RAM + cookie; `localStorage` chỉ có object phiên.

**Tiếp:** [04 · Khung công khai](04-khung-cong-khai.md).

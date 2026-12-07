# 12 · Kiểm thử & CSS

Bốn file kiểm soát chất lượng và giao diện:

| File | Dòng | Việc |
| --- | --- | --- |
| `src/check.tsx` | 173 | render lẻ 60 trang/component, fail nếu trắng hoặc mất chữ |
| `src/check-routes.tsx` | 164 | render cây route thật cho 4 vai trò + kiểm tham chiếu phiên |
| `src/lib/hydration.ts` | 27 | guard SSR (chương `05b`) |
| `src/index.css` | 376 | Tailwind v4 + `@theme` (màu, font, class dùng lại) |

> ⚠️ Bản 10/2026: `check.tsx` render 56 trang, chưa có kiểm "lazy chunk". Giờ có
> thêm bước nạp trước chunk và **kiểm tra tham chiếu phiên** — bài học từ bug trang trắng.

Repo **không có framework test** (không Jest/Vitest/Playwright). Hai script `check*`
**là** bộ test: chúng render thật ra HTML rồi soi nội dung.

---

# 1. `check.tsx` (173) — render từng trang

## 1.1 Cấu trúc

```ts
const CASES = [
  ["Navbar", Navbar, "Điểm thu mua"],
  ["Scanner", Scanner, "..."],
  // ... 60 dòng: [tên, component, chuỗi chữ PHẢI còn sau khi bóc tag]
] as const

for (const [name, Page, mustInclude] of CASES) {
  const html = renderToStaticMarkup(<MemoryRouter><Page /></MemoryRouter>)
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  if (text.length < 20) throw new Error("rendered almost nothing")
  if (!text.includes(mustInclude)) throw new Error(`missing copy: "${mustInclude}"`)
}
process.exit(failed === 0 ? 0 : 1)
```

Ba bước của mỗi case:

1. `renderToStaticMarkup` — render component ra chuỗi HTML **đồng bộ** (không cần
   trình duyệt). Đây là render phía server của React.
2. Bóc tag, gộp khoảng trắng, còn lại là **chữ người dùng thấy**.
3. Kiểm hai điều: chữ không quá ít (trang trắng) và có **một câu đặc trưng** của
   trang (`mustInclude`).

## 1.2 Vì sao cần `MemoryRouter`

Component dùng `<Link>`, `useLocation`… cần một router bao ngoài. `MemoryRouter` là
router **chạy trong bộ nhớ**, không đụng URL thật của trình duyệt (và chạy được trong
Node). Không có nó, component dùng router sẽ crash khi render lẻ.

## 1.3 Thêm trang mới → thêm một case

Khi tạo trang mới, **bắt buộc** thêm vào `CASES` dòng `["Tên", Component, "câu đặc trưng"]`.
Câu đặc trưng phải là chữ hiện **sau khi bóc tag** (không phải tên class). Đây là lý
do `check` bắt được trang trắng: nếu trang lỡ dựa vào dữ liệu chỉ có trên trình duyệt,
trên SSR nó ra rỗng và case fail.

---

# 2. `check-routes.tsx` (164) — render cây route thật

`check.tsx` render **lẻ** từng trang, nên không bắt được lỗi ở phần **ghép** route:
`RequireRole`, `AdminShell`, `Layout`, `Outlet`, phân quyền. `check-routes` render
**cả cây `AppRoutes`** với một phiên giả cho từng vai trò.

## 2.1 Phiên giả — `signIn` thay vì set `localStorage`

```ts
signIn("Tài khoản thử", role)
```

Dùng đúng `signIn` của `session.ts` (bỏ đệm + emit) thay vì nhét thẳng `localStorage` —
vì `getSnapshot` đệm kết quả (chương `03`); ghi thô sẽ khiến nó đọc đệm cũ.

## 2.2 Nạp chunk trước khi render

```ts
await preloadPages()   // tải hết chunk lazy (chương 02)
```

`renderToStaticMarkup` đồng bộ; trang `lazy` chưa tải xong chỉ ra fallback rỗng → test
thấy trắng. `preloadPages()` tải hết trước.

## 2.3 Render hai lần — mẹo microtask

```ts
render()                                             // lần 1: nuốt fallback, khởi động promise lazy
await new Promise((resolve) => setTimeout(resolve, 0)) // nhả event loop để promise resolve
const html = render()                                // lần 2: ra nội dung thật
```

React.lazy resolve ở **microtask**. Render lần 1 kích hoạt tải, chờ một tick, render
lần 2 mới có module thật.

## 2.4 Bắt "bị chặn sai vai trò"

```ts
if (text.includes("LỖI 404")) throw new Error("bị chặn sai vai trò")
```

Nếu `RequireRole` chặn nhầm, trang ra **404** (vẫn có chữ!) nên không bị bắt bởi
"text too short". Kiểm riêng dấu hiệu 404 để phát hiện sai phân quyền. Đây là chi tiết
quan trọng: một trang bị đá về home/404 vẫn "render được" — phải soi đúng nội dung.

## 2.5 `checkStableSnapshot` — bắt bug trang trắng toàn cục

```ts
const a = getSession()
const b = getSession()
if (a !== b) throw new Error("getSnapshot() trả object mới mỗi lần -> lặp vô hạn -> trang trắng")
```

Đây là **bài học từ bug thật** (chương `03` mục 3.4): đổi phiên từ chuỗi sang object
mà quên đệm khiến `useSyncExternalStore` lặp vô hạn, **trắng mọi trang khi đã đăng
nhập**. Cả `check.tsx` lẫn render route đều **lọt** bug này vì SSR chỉ render một lần
— vòng lặp chỉ xảy ra khi đọc lại nhiều lần. Test này so hai lần gọi liên tiếp, không
ghi gì ở giữa: phải trả **cùng tham chiếu**.

Đây là khuôn mẫu đáng nhớ: **một bug từng xảy ra thì viết test khẳng định nó không
tái diễn**, và test đó phải chạy trong `npm run check`, không phải chỉ ai nhớ mới chạy.

## 2.6 Chạy

```bash
npm run check        # → "all pages render"
npm run check:routes # → "all routes render"
```

Cả hai build một bundle SSR tạm (`.check/`, `.check-routes/`) rồi chạy bằng Node, đã
gitignore. Fail ở bất kỳ case nào → exit code 1 → CI/commit hook chặn.

---

# 3. `hydration.ts` (27) — nhắc lại mục đích

```ts
isSsrSmokeTest()  // typeof window === "undefined"
initApiState(browserEmpty, ssrSeed)
initApiLoading(fetchOnBrowser = true)
```

Chỉ 27 dòng nhưng là **điều kiện sống còn** của `check`/`check-routes`: chúng cho
trang hai bộ khởi tạo (rỗng trên trình duyệt, seed khi SSR) để SSR không trắng và
trình duyệt không nháy số giả. Mọi `useState` khởi tạo từ dữ liệu API nên đi qua đây.

---

# 4. `index.css` (376) — Tailwind v4 và design system

## 4.1 `@theme` — bảng màu một nguồn

```css
@theme {
  --font-sans: "Plus Jakarta Sans", ...;
  --color-ink: #0f1f15;      /* chữ chính */
  --color-body: #404b44;
  --color-muted: #606d64;
  --color-brand: #278733;    /* MỘT sắc xanh cho tiêu đề lẫn nút */
  --color-brand-deep: #006516;
  --color-surface: #fcfefd;
  --color-line: #cdded3;
  --color-warn: #c0341c;     /* chỉ lỗi / hành động phá */
}
```

Mọi màu đến từ đây; component dùng `text-brand`, `bg-surface` (Tailwind sinh class từ
token). **Không dùng mã hex trong component** (trừ vài ngoại lệ có lý do như nền tối
`auth-panel` — chương `03b`). Đổi một token → cả app đổi.

Chọn màu theo **WCAG AA**: comment trong file ghi tỉ lệ tương phản cụ thể (`brand`
trắng trên nền = 4.57:1, đạt ngưỡng chữ 14px). Đây là lý do `brand` là `#278733`
không phải `#299236` (cái sau chỉ 3.99:1, trượt AA) — đọc comment là thấy cân nhắc.

## 4.2 Class dùng lại

```css
.page { @apply mx-auto w-full max-w-[1280px] px-6; }   /* khung rộng mọi trang */
.card { @apply rounded-xl border border-line bg-surface; }
.eyebrow { ... }   /* nhãn nhỏ phía trên tiêu đề */
.display { @apply font-bold tracking-tight text-brand; }
.btn, .btn-primary, .btn-outline, .btn-ghost { ... }   /* 4 nút */
.sheen { ... }     /* vệt sáng quét — CHỈ cho giải đặc biệt */
.scan-line { ... } /* tia quét AI trên khung camera */
```

- `.page` là lý do mọi navbar/hero/section/footer thẳng hàng: cùng bề rộng tối đa.
- `.btn-primary` dùng `brand` + trắng (6.2:1), `brand-deep` chỉ cho hover — comment
  giải thích quyết định "một sắc xanh cho mọi thứ tô đậm".
- `.sheen` (vệt sáng) là **ngoại lệ được phép lấp lánh** duy nhất trong app; comment
  ghi rõ nó chỉ đánh dấu giải đặc biệt, nên chạy chậm 5s.
- `.scan-line` dùng `%` trên khung `inset: 0` để vệt quét dịch đúng một khung (đặt
  `%` trên đường 2px thì vệt đứng yên — góc dễ sai, comment ghi rõ).

## 4.3 `@layer base`

`html { min-width: 320px; background: var(--color-page); }` — chặn màn hẹp hơn 320px.
`:focus-visible { outline: 2px solid var(--color-brand); }` — viền focus thấy được khi
dùng bàn phím (accessibility bắt buộc).

---

# 5. Bốn điều đáng học

1. **Test = render thật ra HTML + soi chữ**, không cần framework.
2. **Render 2 lần + chờ tick** để `React.lazy` resolve.
3. **Kiểm 404 riêng** — trang bị chặn sai vai trò vẫn "render được".
4. **Bug từng xảy ra → test khẳng định không tái diễn** (`checkStableSnapshot`).
5. **Design system một nguồn** trong `@theme`; màu chọn theo WCAG đo được.

## Tự kiểm tra

1. Thêm trang mới phải thêm gì vào `check.tsx`? → Một dòng `CASES`
   `["Tên", Component, "câu đặc trưng xuất hiện sau khi bóc tag"]`.
2. Vì sao `check-routes` render hai lần? → `React.lazy` resolve ở microtask; render lần
   1 kích hoạt tải, chờ tick, render lần 2 có nội dung.
3. `checkStableSnapshot` bắt bug gì? → `getSnapshot()` trả object mới mỗi lần → lặp vô
   hạn → trắng trang (SSR một lần nên lọt).
4. Vì sao phải soi "LỖI 404" thay vì chỉ kiểm độ dài? → Trang bị chặn sai vai trò vẫn
   render 404 có chữ; chỉ kiểm độ dài sẽ cho qua nhầm.
5. Đổi màu thương hiệu sửa ở đâu? → `@theme` trong `index.css`, không sửa hex rải rác.

**Tiếp:** [13 · Tùy biến](13-tuy-bien.md).

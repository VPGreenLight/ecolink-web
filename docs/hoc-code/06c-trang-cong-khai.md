# 06c · Các trang công khai còn lại

> ⚠️ Bản 10/2026 dạy `Partners.tsx` (282 dòng) — **file đã bị xoá** 28/11 khi làm
> gọn khu partner (chức năng gộp vào `/map`). Chương này thay bằng các trang thực
> còn: `MapPage`, `Blog`, `BlogDetail`, `Guidance`, `Waste`, `Terms`, `JoinRecycler`,
> `Leaderboard`, `EcoFactsPage`.

| Trang | File | Dòng | Việc chính | Có API |
| --- | --- | --- | --- | --- |
| Bản đồ | `MapPage.tsx` | 2419 | Leaflet + ghim vựa + chat nhanh + lọc | ✅ |
| Blog | `Blog.tsx` | 574 | danh sách bài + thưởng đọc | ✅ |
| Chi tiết bài | `BlogDetail.tsx` | 154 | nội dung một bài | ✅ |
| Hướng dẫn | `Guidance.tsx` | 342 | phân loại theo nhóm + báo sai AI | ✅ |
| Tra cứu rác | `Waste.tsx` | 250 | tìm loại rác | ✅ |
| Điều khoản | `Terms.tsx` | 167 | chính sách (theo `?category=`) | ✅ |
| Đăng ký vựa | `JoinRecycler.tsx` | 951 | form nhiều bước + upload giấy tờ | ✅ |
| Xếp hạng | `Leaderboard.tsx` | 32 | bọc component `Leaderboard` | ✅ |
| Eco Facts | `EcoFactsPage.tsx` | 1296 | cây ảo 70 khung hình | ✅ |

Điểm chung: tất cả nằm trong `<Layout>` (có navbar/footer). Mọi trang **đều đã
nối API** — kể cả trang "nội dung" như Blog/Terms, vì nội dung do admin quản lý
trong backend.

---

# 1. `MapPage.tsx` (2419 dòng) — bản đồ tương tác

Phức tạp nhất trong nhóm công khai. Bốn khối:

## 1.1 Leaflet + CARTO Voyager

Bản đồ là `components/LeafletRecyclerMap.tsx` (406 dòng) — bọc thư viện `leaflet`.
`MapPage` chỉ điều khiển dữ liệu: ghim nào, bán kính bao nhiêu, chọn vựa nào.

```tsx
import { applyOfflineWorkflowToPartners } from "@/lib/recyclerWorkflowApi"
```

`applyOfflineWorkflowToPartners` là **dự phòng**: khi backend chưa trả danh sách
vựa, dùng dữ liệu mẫu để bản đồ không trống. Có tiền tố `Offline` để người đọc
biết đây là nhánh chạy khi offline.

## 1.2 Làm mờ vị trí (~500m) — bảo mật vị trí

Khi hiện khoảng cách "vựa cách bạn 1.2km", trang **không** dùng toạ độ GPS thật để
vẽ. `geocodingApi.ts` + luật `BR-MTH-05` làm mờ vị trí người dùng ~500m trước khi
tính khoảng cách/hiện ghim. Lý do: lộ toạ độ chính xác của người dân là rủi ro
riêng tư. Đây là **validate ở ranh giới dữ liệu** — làm ở lớp API, không ở giao diện.

## 1.3 Che số điện thoại của vựa với khách

```tsx
import { maskPhoneForGuest, openAuthPopup } from "@/lib/popupAuth"
```

Khách xem bản đồ thấy số vựa dạng `0912***678`; chỉ người đã đăng nhập mới thấy
đầy đủ (`maskPhoneForGuest`, chương `03b`). Bấm "Liên hệ" khi chưa đăng nhập →
`openAuthPopup`.

## 1.4 Lọc + chat nhanh

`MapPage` có ô tìm kiếm địa danh (gọi `geocodingApi`), lọc theo loại rác, và một
panel chat nhanh để hỏi vựa. Chat nhanh này **khởi tạo một cuộc hội thoại** rồi
chuyển sang `/chat` (nơi có `chatApi` + SignalR đầy đủ — chương `07`).

## 1.5 Một bài học layout

```
< xl (mobile/tablet)          ≥ xl (1280px)
┌──────────────────┐         ┌───────────────────┬──────────┐
│     bản đồ       │         │                   │  panel   │
├──────────────────┤         │      bản đồ       │  lọc/chat│
│   panel lọc      │         │                   │          │
└──────────────────┘         └───────────────────┴──────────┘
```

Trên mobile panel xếp dưới bản đồ; trên desktop panel sang phải. Dùng cùng một
DOM, chỉ đổi `flex-col` ↔ `xl:flex-row` — không render hai bản.

---

# 2. `Blog.tsx` (574) và `BlogDetail.tsx` (154)

## 2.1 Blog — danh sách + thưởng đọc

Danh sách bài lấy từ `blogApi.ts`. Mỗi bài có trạng thái "chưa nhận thưởng đọc".
Khi người dùng đọc đủ (cuộn tới cuối / thời gian tối thiểu), họ được cộng điểm —
`components/BlogReadingReward.tsx` (352 dòng) lo phần đo tiến độ đọc
(`computeReadProgress`). Chấm đỏ trên menu Blog (`Navbar`/`MobileNav`, chương `04`)
báo có bài chưa nhận thưởng, đọc từ `useHasUnclaimedBlogReward()`.

## 2.2 BlogDetail — một bài theo slug

```tsx
// /blog/:slug → useParams() lấy slug → fetch bài theo slug
```

Trang ngắn vì nội dung (markdown/HTML) do backend trả, trang chỉ bày ra. Đây là
lý do `BlogDetail` chỉ 154 dòng dù Blog list tới 574: list có lọc/phân trang/thưởng,
detail là "hiển thị nội dung đã có".

---

# 3. `Guidance.tsx` (342) và `Waste.tsx` (250)

## 3.1 Guidance — phân loại theo nhóm + báo AI sai

`Guidance` hướng dẫn cách phân loại theo nhóm vật liệu. Dữ liệu quy tắc lấy từ
`wasteScanApi` (`fetchSortingRules`/`fetchDetailedSortingRules`). Trang cũng cho
**báo nhãn AI sai** ngay tại đây (cùng luồng với Scanner), nên có `openAuthPopup`
cho khách chưa đăng nhập.

## 3.2 Waste — tra cứu

`Waste` là ô tìm kiếm loại rác, gọi `fetchWasteCategories`. Dùng
`initApiState`/`initApiLoading` (chương `12`) để khởi tạo đúng cho cả SSR và
trình duyệt. `isDiscoverableCategory` (từ `recyclerDiscoveryApi`) lọc những loại
được phép hiện cho khách.

---

# 4. `Terms.tsx` (167) — một trang, nhiều chính sách

`/terms?category=PRIVACY` hiện chính sách quyền riêng tư; `/terms` hiện điều khoản
chung. Nội dung lấy qua `policyApi.ts` (`fetchPublicPolicies`) — admin viết chính
sách, trang công khai đọc. Vì thế đổi điều khoản không cần sửa code.

---

# 5. `JoinRecycler.tsx` (951) — đăng ký cơ sở thu mua

## 5.1 Form nhiều bước + upload giấy tờ

Đăng ký vựa cần nhiều dữ liệu (thông tin pháp lý, giấy phép, địa chỉ, ảnh cơ sở).
Trang chia bước, mỗi bước validate trước khi sang bước sau. Upload ảnh giấy tờ
(kho bãi, đăng ký kinh doanh) rồi gửi hồ sơ cho staff thẩm định (KYB — chương `09`).

## 5.2 Chọn vị trí bằng bản đồ mini

```tsx
import { LOCATION_PRESETS } from "@/lib/recyclerDiscoveryApi"
```

`components/LocationPinPickerMap.tsx` (351 dòng) là bản đồ nhỏ cho người dùng ghim
vị trí kho bãi. `LOCATION_PRESETS` là vài địa điểm sẵn (chọn nhanh). Toạ độ ghim
thành thông tin hồ sơ gửi backend.

## 5.3 Sau khi gửi

```tsx
import { hasLiveBackendAuth, updateSession, useSession } from "@/lib/session"
```

Gửi hồ sơ xong, nếu đang đăng nhập, trang cập nhật trạng thái phiên (vai trò/trạng
thái đăng ký của vựa) qua `updateSession`, và hướng dẫn chờ thẩm định. Chi tiết
luồng duyệt ở `recyclerWorkflowApi.ts` (file lớn nhất repo, 2402 dòng).

---

# 6. `Leaderboard.tsx` (32) và `EcoFactsPage.tsx` (1296)

## 6.1 Leaderboard — chỉ bọc component

```tsx
// pages/Leaderboard.tsx: 32 dòng, bọc <Leaderboard /> từ components/
```

Page mỏng vì component `components/Leaderboard.tsx` (447 dòng) chứa toàn bộ logic
xếp hạng. Tách ra để **cùng một component** dùng ở `/leaderboard` (công khai) và
trong dashboard (`Gamification`). Đây là mẫu "page mỏng + component tái dùng".

## 6.2 EcoFactsPage — cây ảo 70 khung hình

Trang này hiển thị cây ảo sinh trưởng qua 6 giai đoạn, animation **70 khung hình
WebP** (ảnh nằm trong `public/assets/`). Logic chạy khung theo tiến trình ở
`lib/virtualTree.ts` (192 dòng) và chính trang. Khi thu hoạch, cây quay về khung
sớm. Vì có nhiều ảnh, chúng nằm ở `public/` (không qua bundler) để chỉ tải khung
cần.

⚠️ Vì 70 ảnh nặng, trang này không lazy từng khung mà nạp theo nhóm; đổi số khung
mà quên đổi bảng ánh xạ sẽ khiến animation nhảy. Đọc kỹ `virtualTree.ts` trước khi sửa.

---

# 7. Ba điều đáng học từ nhóm công khai

1. **Bảo mật ngay ở lớp dữ liệu:** làm mờ GPS ~500m, che số điện thoại cho khách —
   không phải việc của giao diện.
2. **Page mỏng + component tái dùng** (`Leaderboard`), tránh lặp logic giữa trang
   công khai và dashboard.
3. **Nội dung do backend quản** (Blog, Terms, Guidance) — sửa bằng chính sách, không
   sửa code.

## Tự kiểm tra

1. Vì sao `MapPage` làm mờ vị trí ~500m? → Bảo vệ riêng tư toạ độ người dân
   (BR-MTH-05); tính ở lớp API.
2. `Partners.tsx` còn không? → Không, đã xoá 28/11; chức năng gộp vào `/map`.
3. Vì sao `Leaderboard.tsx` chỉ 32 dòng? → Logic ở `components/Leaderboard.tsx`,
   dùng chung với dashboard.
4. Đổi điều khoản dịch vụ phải sửa gì? → Không sửa code — admin cập nhật chính sách
   qua backend, `Terms.tsx` đọc qua `policyApi`.
5. `ApplyOfflineWorkflowToPartners` để làm gì? → Dự phòng danh sách vựa khi backend
   chưa trả, để bản đồ không trống.

**Tiếp:** [07 · Khu Người dân](07-khu-nguoi-dan.md).

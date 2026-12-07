# 06b · Góp ý & Đổi thưởng

| Trang | File | Dòng | Việc chính |
| --- | --- | --- | --- |
| Góp ý & khiếu nại | `pages/Feedback.tsx` | 905 | gửi khiếu nại kèm ảnh, đánh giá giao dịch, xem lại |
| Đổi thưởng | `pages/Rewards.tsx` | 899 | ví điểm, đổi quà, điểm danh, cây ảo |

> ⚠️ Bản 10/2026: `Feedback` là form góp ý đơn giản, `Rewards` đọc điểm từ
> `data/rewards` và nút "Đổi ngay" **không có `onClick`**. **Giờ cả hai gọi API
> thật**: gửi khiếu nại có ảnh bằng chứng, đổi quà trừ điểm thật, kiểm tra tồn kho.
> Nút chết đã được nối.

---

# 1. `Feedback.tsx` (905 dòng) — ba khối, một trang

Trang gộp **ba việc** của người dân:

```
 ┌──────────────────────────────────────────────┐
 │ ① Khiếu nại đơn (đã hoàn tất)                 │  → submitComplaint
 │ ② Đánh giá vựa sau giao dịch                  │  → createHandoverReview
 │ ③ Xem lại khiếu nại + đánh giá của mình        │  → fetchMyComplaints / fetchMyReviews
 └──────────────────────────────────────────────┘
```

## 1.1 Ba nhóm trạng thái tách bạch (dòng 96–127)

```tsx
const [cat, setCat] = useState<Category>(...)
const [completedOrders, setCompletedOrders] = useState<SyncedHandoverOrder[]>([])
const [myComplaints, setMyComplaints] = useState<ComplaintSummaryDto[]>([])
const [myReviews, setMyReviews] = useState<TransactionReviewDto[]>([])
const [loadingData, setLoadingData] = useState(false)
const [loadErr, setLoadErr] = useState("")

// khối khiếu nại
const [complaintOrderId, setComplaintOrderId] = useState(initialOrderParam)
const [complaintCategory, setComplaintCategory] = useState<ComplaintCategoryCode>("ScaleDiscrepancy")
const [desc, setDesc] = useState("")
const [photos, setPhotos] = useState<PhotoPreview[]>([])
const [complaintErr, setComplaintErr] = useState("")
const [complaintOk, setComplaintOk] = useState("")
const [complaintSubmitting, setComplaintSubmitting] = useState(false)

// khối đánh giá
const [reviewOrderId, setReviewOrderId] = useState(initialOrderParam)
const [reviewStars, setReviewStars] = useState(0)
const [reviewComment, setReviewComment] = useState("")
const [reviewErr, setReviewErr] = useState("")
const [reviewOk, setReviewOk] = useState("")
```

Mỗi khối có **cặp `Err`/`Ok` riêng** và `Submitting` riêng. Không dùng một `err`
chung vì hai form độc lập: gửi khiếu nại lỗi không được làm hiện lỗi ở form đánh giá.

Tiền tố theo khối (`complaint*`, `review*`) là quy ước khi một trang có nhiều form —
đọc tên biến là biết thuộc khối nào.

## 1.2 `initialOrderParam` — deep-link từ trang khác

```tsx
const [complaintOrderId, setComplaintOrderId] = useState(initialOrderParam)
const [reviewOrderId, setReviewOrderId] = useState(initialOrderParam)
```

`initialOrderParam` đọc từ query (`?order=BH-...`). Khi người dùng bấm "Khiếu nại"
ngay trên một đơn ở trang giao dịch, URL mang theo mã đơn; trang Feedback điền sẵn
ô chọn đơn. Cùng một giá trị khởi tạo cho cả hai form vì thường chỉ có một đơn liên
quan.

## 1.3 Ảnh bằng chứng — chọn và xem trước

```tsx
const [photos, setPhotos] = useState<PhotoPreview[]>([])
```

`PhotoPreview` giữ cả `File` (để upload) lẫn URL xem trước (`URL.createObjectURL`).
Khi người dùng chọn ảnh:

1. Tạo `PhotoPreview` với `URL.createObjectURL(file)` để hiện thumbnail ngay.
2. Khi gửi: upload từng file qua `uploadComplaintEvidence` → nhận URL trên server
   → `submitComplaint` kèm danh sách URL.
3. ⚠️ Phải `URL.revokeObjectURL` khi xoá ảnh hoặc rời trang, nếu không rò bộ nhớ.

Đây là lý do tách "upload ảnh" thành API riêng rồi mới "gửi khiếu nại": ảnh nặng
upload trước (có progress), form nhẹ gửi sau với URL.

## 1.4 Validate ở ranh giới

Trước khi gửi, kiểm:

- Đã chọn đơn chưa (`complaintOrderId`).
- Mô tả tối thiểu N ký tự (`desc`).
- Có ít nhất một ảnh (tuỳ loại khiếu nại).

Backend kiểm lại toàn bộ. Client chỉ để phản hồi nhanh — nguyên tắc chung cả repo.

## 1.5 Ba API liên quan (`reviewComplaintApi.ts`)

```ts
export async function createHandoverReview(...)   // đánh giá sao + nhận xét
export async function submitComplaint(...)         // gửi khiếu nại
export async function uploadComplaintEvidence(...) // upload ảnh, trả URL
export async function fetchMyComplaints(...)       // danh sách khiếu nại của tôi
export async function fetchMyReviews(...)          // đánh giá của tôi
```

`fetchMyComplaints` / `fetchMyReviews` nạp khi `loadingData` = true; trang hiện
skeleton trong lúc tải (dùng `CardListSkeleton` từ `components/Portal.tsx`).

---

# 2. `Rewards.tsx` (899 dòng) — ví điểm và đổi quà

## 2.1 Trạng thái tách "khách" khỏi "đã đăng nhập"

```tsx
const [spend, setSpend] = useState(() => (liveRewardsUser || isGuest ? 0 : getSpendPoints()))
const [rankPoints, setRankPoints] = useState(() => (liveRewardsUser || isGuest ? 0 : RANK_POINTS))
const [spentTotal, setSpentTotal] = useState(() => (liveRewardsUser || isGuest ? 0 : REDEEMED))
const [gifts, setGifts] = useState<GiftItemDto[]>([])
const [tree, setTree] = useState<VirtualTreeDto | null>(null)
const [loading, setLoading] = useState(liveRewardsUser || isGuest)
```

Ba biến điểm (`spend`, `rankPoints`, `spentTotal`) khởi tạo khác nhau tuỳ người dùng:

- **Đã đăng nhập thật** (`liveRewardsUser`): khởi tạo 0, rồi nạp từ API — tránh
  "nháy" số giả trước khi có số thật (Flash of Mock Data).
- **Chưa đăng nhập hoặc offline** (`isGuest`): dùng giá trị mẫu từ `data/rewards`
  để trang không trống.

Đây là ví dụ dùng `initApiState`-kiểu thủ công; chương `12` giải thích kỹ hơn.

## 2.2 Nạp danh sách quà có lọc/phân trang

```tsx
const [giftSearch, setGiftSearch] = useState("")
const [giftTypeFilter, setGiftTypeFilter] = useState("")
const [giftSort, setGiftSort] = useState<"points_asc" | "points_desc" | "newest">("points_asc")
const [giftPage, setGiftPage] = useState(1)
```

Bộ lọc + sắp xếp + phân trang **đẩy xuống backend** (`fetchAvailableGifts({ search, type, sort, page })`),
không tải hết rồi lọc ở client. Lý do: danh sách quà có thể hàng trăm, tải hết
rồi lọc tốn băng thông và bộ nhớ. `PaginationBar` (component dùng chung) hiển thị
số trang.

## 2.3 Đổi quà — nút "Đổi ngay" giờ có thật

```tsx
const [redeemingId, setRedeemingId] = useState<string | null>(null)
const [addressPromptId, setAddressPromptId] = useState<string | null>(null)
const [deliveryAddress, setDeliveryAddress] = useState("")
const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null)
```

Luồng đổi quà:

```
Bấm "Đổi ngay"
    │  (quà cần địa chỉ giao?)
    ├─ có  → mở ô nhập địa chỉ (addressPromptId), chờ xác nhận
    └─ không → redeemGift(giftId)
    │
    ▼
POST /api/v1/gamification/redeem  (redeemGift)
    │  backend trừ điểm, kiểm tồn kho, trả ví mới
    ▼
cập nhật spend, redemptions, notice "Đ thành công"
```

`redeemingId` chặn bấm đúp (chỉ một quà đang xử lý). `notice` dùng chung cho lỗi
và thành công với `tone` — thay vì hai state `ok`/`err` riêng như ở Feedback, vì
đây là **phản hồi sau hành động**, không phải lỗi validate form.

## 2.4 Điểm danh (check-in)

Trang có nút điểm danh hằng ngày (component `CheckIn`). `performDailyCheckin()`
trả số điểm nhận được và trạng thái chuỗi. Sau khi điểm danh, cập nhật ví + chuỗi.
Logic chuỗi 7 ngày ở backend; `data/checkin.ts` giữ bảng thưởng mặc định.

## 2.5 Cây ảo

```tsx
const [tree, setTree] = useState<VirtualTreeDto | null>(null)
```

Cây có cấp độ, trạng thái "cần tưới", quả có thể thu hoạch. Các thao tác
`careVirtualTree` (tưới), `upgradeVirtualTree` (nâng cấp), `harvestVirtualTree`
(thu hoạch) đều gọi API và trả trạng thái cây mới. `components/VirtualTreeFab`
là nút nổi hiện cây ở 4 trang công khai (chương `02`, `04`).

## 2.6 `useEntitlements` — gói dịch vụ ảnh hưởng tới quà

Danh sách quà có thể lọc theo gói (BASIC/PREMIUM/PRO) của người dùng. `useEntitlements`
(trong `servicePackageApi.ts`) cho biết gói hiện tại, để trang chỉ hiện quà người
dùng đủ điều kiện đổi. Chi tiết gói ở chương `08`.

---

## 3. Ba điều đáng học

1. **Một trang nhiều form → tiền tố state theo khối** (`complaint*` / `review*`)
   và cặp `Err`/`Ok` riêng, không trộn.
2. **Lọc/phân trang đẩy xuống backend**, không tải hết rồi lọc ở client.
3. **Khởi tạo state điểm theo loại người dùng**: 0 rồi nạp API (đã đăng nhập) vs
   giá trị mẫu (khách/offline) — tránh nháy số giả.

## Tự kiểm tra

1. Vì sao `Feedback` có `complaintErr` và `reviewErr` riêng? → Hai form độc lập;
   lỗi form này không được hiện ở form kia.
2. Upload ảnh bằng chứng làm mấy bước? → Upload ảnh trước (`uploadComplaintEvidence`)
   nhận URL, rồi `submitComplaint` kèm URL.
3. Vì sao `spend` khởi tạo 0 khi đã đăng nhập? → Tránh nháy số giả; nạp số thật từ
   API ngay sau đó.
4. Lọc quà chạy ở đâu? → Ở backend (`fetchAvailableGifts` nhận search/type/sort/page),
   không lọc client.
5. `redeemingId` để làm gì? → Chặn bấm đúp khi đang xử lý một quà.

**Tiếp:** [06c · Các trang công khai còn lại](06c-trang-cong-khai.md).

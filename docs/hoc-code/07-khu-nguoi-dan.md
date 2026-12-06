# 07 · Khu Người dân

> ⚠️ Bản 10/2026 dạy `pages/user/Handover.tsx` (đặt lịch bàn giao bằng form riêng).
> **File đã bị xoá.** Giờ việc đặt lịch nằm trong luồng **chat với vựa**: user chat
> → vựa gửi đề xuất (giá/khối lượng/giờ) → user chấp nhận → thành đơn. Vì thế
> `/user/handover` chuyển hướng sang `/chat?newHandover=1` (chương `02`).

Khu người dân gồm **5 trang** quanh một phiên chat/dòng tiền:

| Trang | File | Dòng | Việc chính |
| --- | --- | --- | --- |
| Chat thương lượng | `pages/Chat.tsx` (dùng chung với recycler) | 2881 | chat realtime, gửi/nhận đề xuất, thành đơn |
| Biên nhận | `pages/user/Receipt.tsx` | 868 | xác nhận khối lượng thực, đánh giá |
| Nhận tiền | `pages/user/Payout.tsx` | 522 | tài khoản ngân hàng nhận tiền |
| Lịch sử | `pages/user/Transactions.tsx` | 246 | bảng dòng tiền |
| Điểm & cây | `pages/user/Gamification.tsx` | 603 | điểm, cây ảo, quà |

---

# 1. Chuỗi nghiệp vụ mới (qua chat)

```
  User chat với vựa           Vựa gửi Proposal            User chấp nhận
┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐
│ /chat            │─────▶│ ProposalCard      │─────▶│ Order tạo         │
│ mở cuộc hỏi giá  │      │ giá/kg/giờ/địa chỉ│      │ status=pending    │
└──────────────────┘      └──────────────────┘      └────────┬─────────┘
                                                              │ vựa tới cân
                                                              ▼
                                                    ┌──────────────────┐
                                                    │ /user/receipt     │  user xác nhận
                                                    │ khối lượng thực   │  → status=done
                                                    └────────┬─────────┘
                                      ┌───────────────────────┼───────────────────────┐
                                      ▼                                               ▼
                            ┌──────────────────┐                            ┌──────────────────┐
                            │ /user/transactions│ tiền về                   │ /user/gamification│ điểm + cây
                            └──────────────────┘                            └──────────────────┘
```

Đây là thay đổi lớn nhất so với bản cũ: **không còn form "đặt lịch" riêng** — mọi
thương lượng diễn ra trong chat, giống app gọi xe/ship thật.

---

# 2. `Chat.tsx` (2881 dòng) — trái tim của khu user

Dài nhất repo. Đọc theo 5 lát.

## 2.1 Hai danh sách: cuộc hội thoại và tin nhắn

```tsx
const [availableOrders, setAvailableOrders] = useState<ChatSessionItem[]>([])
const [ordersLoaded, setOrdersLoaded] = useState(false)
const [currentOrderId, setCurrentOrderId] = useState<string>(orderIdParam || "")
const [thread, setThread] = useState<OrderChatThreadDto | null>(null)
const [loading, setLoading] = useState(true)
```

- `availableOrders` — danh sách cuộc (mỗi cuộc gắn một order/hội thoại hỏi giá).
- `thread` — nội dung một cuộc đang mở (tin nhắn + đề xuất + thông tin đơn).
- `orderIdParam` từ URL (`/chat?order=...` hoặc `?newHandover=1`) để mở thẳng một cuộc.

Layout hai cột giống `/map`: trên mobile hiện danh sách **hoặc** chat (biến
`mobileView: "list" | "chat"`), trên desktop hiện cạnh nhau.

## 2.2 Realtime — SignalR

```tsx
const [connectionStatus, setConnectionStatus] = useState<...>(...)
const [partnerTyping, setPartnerTyping] = useState(false)
```

`createNegotiationChatConnection` (chương `05b`) mở `/hubs/negotiation-chat`. Khi
có tin mới, hub đẩy `ReceiveChatMessage`; trang `setThread` thêm tin. Gõ phím đẩy
`sendTypingIndicator`, bên kia nhận `partnerTyping` để hiện "đang nhập…".

⚠️ **REST + hub phối hợp**: mở cuộc gọi REST `getOrderChatThread` lấy lịch sử,
rồi hub chỉ **nhận tin mới**. Gửi tin là `sendChatMessage` (REST POST), hub không
gửi hộ.

## 2.3 Upload ảnh phế liệu lên R2

```tsx
const [uploadingImage, setUploadingImage] = useState(false)
// uploadChatAttachment(file) → trả URL trên Cloudflare R2 → gửi tin kiểu Image
```

Gửi ảnh hai bước: upload file (multipart) lấy URL, rồi gửi tin nhắn `type: "Image"`
chứa URL. `uploadingImage` chặn gửi khi ảnh còn đang tải.

## 2.4 Đề xuất (Proposal) — trái tim nghiệp vụ

```tsx
const [isProposalModalOpen, setIsProposalModalOpen] = useState(false)
const [proposalPrice, setProposalPrice] = useState(7500)
const [proposalWeight, setProposalWeight] = useState(10)
const [proposalDate, setProposalDate] = useState(...)
const [proposalSlot, setProposalSlot] = useState(...)
```

Vựa (hoặc user) mở modal đề xuất: giá/kg, khối lượng, ngày, khung giờ, địa chỉ.
Gửi qua `sendProposal` → bên kia nhận `ProposalCreated` qua hub → hiện **Proposal
Card** với nút Chấp nhận/Từ chối. Chấp nhận qua `respondToProposal`; nếu chấp
nhận đề xuất ban đầu, `acceptOrderInitialTerms` biến hội thoại thành đơn chính thức.

`ProposalStatus = "Pending" | "Accepted" | "Superseded" | "Rejected"` (chương
`05b`) — "Superseded" = đề xuất cũ bị đề xuất mới thay thế. Card phải vẽ đúng 4
trạng thái này.

## 2.5 Chặn tự chat với chính vựa của mình

```tsx
import { isOwnCollectionPartner } from "@/lib/recyclerDiscoveryApi"
const [selfChatNotice, setSelfChatNotice] = useState(isSelfPartnerParam)
```

Nếu một tài khoản vừa là user vừa có vựa, không cho chat với chính vựa mình (vô
nghĩa). Trang phát hiện và hiện thông báo thay vì mở cuộc. Đây là **luật nghiệp
vụ thật**, viết ở lớp API/trang, không chỉ ẩn nút.

## 2.6 Xử lý 401 giữa phiên chat

```tsx
import { clearSessionOnUnauthorized, rotateRefreshTokenSingleFlight } from "@/lib/api"
```

Khi hub/REST trả 401 giữa phiên (token hết hạn), trang xoay token một lần
(`rotateRefreshTokenSingleFlight`) rồi thử lại; nếu thất bại mới
`clearSessionOnUnauthorized`. Đây là lý do single-flight quan trọng — mở chat bắn
nhiều request, không được xoay token nhiều lần.

---

# 3. `Receipt.tsx` (868) — xác nhận khối lượng thực

User xác nhận khối lượng vựa cân thực tế. Khác bản cũ: dữ liệu đơn thật từ
`recyclerWorkflowApi`, không dùng `INCOMING` mẫu.

```tsx
import { initApiLoading, initApiState } from "@/lib/hydration"
import { getAccessToken, hasLiveBackendAuth } from "@/lib/session"
```

- `initApiState`/`initApiLoading`: khởi tạo an toàn SSR (chương `12`).
- Đơn chờ xác nhận lấy qua API; nếu không có đơn, trang hiện `Empty` thay vì crash
  (bài học từ bản cũ dùng `find(...)!` có thể văng trang trắng).
- Người dùng có thể **khác biệt khối lượng** (khối lượng thực khác ước tính) — đó
  là bình thường, khối lượng vựa cân là con số tính tiền.

Sau xác nhận: đơn chuyển `done`, tiền vào lịch sử, điểm được cộng. User có thể
đánh giá vựa (sao + nhận xét) → `createHandoverReview` (chương `06b`).

---

# 4. `Payout.tsx` (522) — tài khoản nhận tiền

## 4.1 Form ngân hàng

Người dùng nhập số tài khoản, tên chủ, ngân hàng. Luật số tài khoản dùng
`validAccount()` từ `data/cashflow.ts` (một nguồn, cả khu admin dùng lại — chương
`05`).

## 4.2 `/user/subscription` dùng nhầm `Payout`

⚠️ Route `/user/subscription` trỏ về `Payout` (chương `02`). Đây là **chỗ còn dở**:
trang gói dịch vụ của user chưa làm, tạm mượn `Payout`. Không phải lỗi chức năng
(các route khác đúng), nhưng nếu bạn thấy `/user/subscription` hiện form ngân hàng
thì đó là lý do. Gói dịch vụ thật nằm ở khu recycler (`/recycler/packages`, chương `08`).

---

# 5. `Transactions.tsx` (246) — bảng dòng tiền

```tsx
import { fetchUserTransactions, type TransactionHistoryDto } from "@/lib/recyclerWorkflowApi"
import { hasLiveBackendAuth } from "@/lib/session"
```

Bảng lịch sử giao dịch lấy thật từ API. Bản cũ trộn payin/fee/payout từ dữ liệu
mẫu; giờ backend trả danh sách dòng của chính người dùng. Vẫn hiện các loại dòng
để người dùng thấy tiền đi qua đâu (minh bạch phí).

---

# 6. `Gamification.tsx` (603) — điểm, cây, quà

Bản cũ: 4 con số chép tay. Giờ lấy từ `gamificationApi` (`fetchMyEcoProfile`,
`fetchPointWallet`, `fetchMyVirtualTree`). Conversion với `/rewards`: nhiều chức
năng trùng (điểm danh, cây, quà) nhưng `Gamification` là **góc nhìn cá nhân trong
sidebar user**, còn `/rewards` là trang công khai đổi quà. Component dùng chung
(`CheckIn`, `Leaderboard`, `VirtualTreeFab`) để không lặp logic.

---

## 7. Năm điều đáng học

1. **Thương lượng qua chat** thay form đặt lịch: đề xuất có trạng thái, chấp nhận
   mới thành đơn.
2. **REST + SignalR phối hợp**: REST tải lịch sử + gửi, hub đẩy tin mới.
3. **Upload ảnh hai bước**: upload lấy URL, rồi gửi tin chứa URL.
4. **Luật nghiệp vụ thật** (không tự chat vựa mình) ở lớp trang/API, không chỉ ẩn nút.
5. **Không crash khi không có đơn**: hiện `Empty`, không dùng `find(...)!`.

## Tự kiểm tra

1. `Handover.tsx` còn không? → Không; việc đặt lịch nằm trong `/chat`, `/user/handover`
   chuyển hướng sang `/chat?newHandover=1`.
2. Ảnh chat gửi thế nào? → Upload lấy URL (R2), rồi gửi tin `type: Image` chứa URL.
3. Khi token hết hạn giữa lúc chat thì sao? → `rotateRefreshTokenSingleFlight` một
   lần rồi thử lại; thất bại mới `clearSessionOnUnauthorized`.
4. `/user/subscription` hiện gì? → Tạm mượn trang `Payout` (chỗ còn dở).
5. Vì sao không dùng `find(...)!` để lấy đơn chờ xác nhận? → Nếu không có đơn thì
   crash trắng trang; hiện `Empty` an toàn hơn.

**Tiếp:** [07b · Tài khoản](07b-tai-khoan-nguoi-dan.md).

# 05 · Lớp dữ liệu — 12 file trong `src/data/`

> ⚠️ Bản 10/2026 có 13 file và gọi đây là "database" của app. Thực tế từ 04/11
> **database là backend .NET**; `src/data/` giờ chỉ còn hai loại: **danh mục
> tĩnh** (loại rác, khung giờ, nhãn) và **dữ liệu dự phòng** (dùng khi backend
> chưa trả). File `partners.ts` đã bị xoá. Chương này phân biệt rõ hai loại —
> nhầm lẫn chúng là nguồn gốc nhiều bug "sửa `data/` mà trang không đổi".

## 1. Vì sao tách riêng

Phần lớn trang dài 300–2.000 dòng. Nếu nhét cả danh mục loại rác, bảng thời gian,
câu chữ hướng dẫn vào thì không ai đọc nổi phần bố cục. Tách ra để:

```
src/data/          src/pages/
┌──────────┐       ┌──────────────────┐
│ danh mục │──────▶│ bố cục + sự kiện │
│ nhãn     │ import│ gọi API lấy số   │
│ giá mặc  │       │ thật             │
└──────────┘       └──────────────────┘
```

- Đổi giá PET hiển thị mặc định → sửa **một** dòng, mọi nơi tham chiếu đổi theo.
- Đọc một trang → biết ngay "phần nào là khung, phần nào là nội dung".

## 2. Hai loại file trong `data/` — đọc kỹ mục này

| Loại | Ví dụ | Ai sửa | Sửa thì thấy đổi ngay? |
| --- | --- | --- | --- |
| **Danh mục tĩnh** | `waste.ts` (loại rác), `handover.ts` (`TIME_SLOTS`), `portal.ts` (menu), `nav.ts` (menu công khai), `checkin.ts` (thưởng chuỗi), `scanner.ts` | Dev, khi nghiệp vụ đổi | Có — nhưng có thể backend ghi đè |
| **Dữ liệu dự phòng** | `handover.ts` (`MY_HANDOVERS`, `INCOMING`), `ops.ts` (bảng staff/admin), `cashflow.ts` (`FLOWS`), `insights.ts`, `map.ts`, `feedback.ts` | Hiếm khi | Chỉ khi backend chưa trả (chạy offline / lúc tải) |

Điểm cốt lõi: **trang sau đăng nhập ưu tiên dữ liệu API**. `data/` làm **giá trị
khởi tạo** để trang không trắng trong lúc tải, rồi bị thay bằng dữ liệu thật. Vì
thế sửa `MY_HANDOVERS` trong `data/handover.ts` có thể **không** đổi gì trên màn
hình — vì API đã trả dữ liệu thật đè lên.

Cách phân biệt trong code: trang nào viết `useState(initApiState([], MY_HANDOVERS))`
là dùng dự phòng; trang nào `useState(WASTES)` và không fetch là danh mục tĩnh.

## 3. Sơ đồ phụ thuộc

```
                    waste.ts ─────────────┐
                       │                  │
        ┌──────────────┼──────────┐       │
        ▼              ▼          ▼       ▼
   handover.ts     cashflow.ts  scanner.ts  pages/*
        │              │          │
        ▼              ▼          ▼
   chatApi.ts      ops.ts   (giá tạm tính)
        │
        ▼
   recyclerWorkflowApi.ts
```

Lưu ý chiều mũi tên: **file `lib/*Api.ts` được phép import `data/`** (dùng làm dự
phòng / map mã), nhưng `data/` **không bao giờ** import `lib/` hay `pages/`. Giữ
chiều này thì `data/` là lá, không gây vòng import.

## 4. `waste.ts` (174 dòng) — danh mục rác, trái tim miền nghiệp vụ

### 4.1 Kiểu `Waste`

```ts
export type Waste = {
  id: string            // "pet", "carton", "nhom"
  name: string          // "Chai nhựa PET"
  price: number         // đ/kg
  group: string         // nhóm hiển thị
  // ... hướng dẫn xử lý
}
```

### 4.2 `estimate()` — tính tiền tạm tính

```ts
export function estimate(lines: { wasteId: string; kg: number }[]): number {
  return lines.reduce((sum, l) => {
    const w = WASTES.find((x) => x.id === l.wasteId)
    return sum + (w?.price ?? 0) * l.kg        // ← dòng quan trọng
  }, 0)
}
```

`w?.price ?? 0`: nếu `wasteId` không khớp loại nào, `w` là `undefined`, dùng giá
0 thay vì NaN. Đây là **phòng thủ ở ranh giới**: dữ liệu người dùng gửi lên có
thể chứa id lạ (dữ liệu cũ, hoặc bị sửa). Trả 0 thì tổng vẫn là số hợp lệ; trả
NaN thì cả bảng tiền hiện `NaN đ` và không ai hiểu vì sao.

### 4.3 Giá ở đây là gì?

Đây là **giá mặc định để hiển thị/tham khảo**. Giá thật theo từng vựa do backend
quản (bảng giá của recycler), nên khi hiển thị giá bán thật, trang dùng dữ liệu
API — `data/waste.ts` chỉ dùng cho ước tính nhanh và cho danh mục.

## 5. `handover.ts` (325 dòng) — nửa danh mục, nửa dự phòng

File này trộn **ba thứ** khác loại — đọc phải tách ra:

```ts
export const TIME_SLOTS = ["07:00–09:00", "09:00–11:00", ...]   // DANH MỤC tĩnh
export type HandoverStatus = "pending" | "accepted" | ...        // KIỂU
export const MY_HANDOVERS: Handover[] = [ ... ]                  // DỰ PHÒNG
export const INCOMING: Handover[] = [ ... ]                      // DỰ PHÒNG
```

- `TIME_SLOTS` — danh mục: được cả User (chọn giờ) và Recycler (chốt giờ) dùng.
  Comment trong file nhấn mạnh: **"một danh sách, hai bên dùng — lệch danh sách là
  sinh lịch không khớp"**. Đây là nơi duy nhất định nghĩa khung giờ.
- `MY_HANDOVERS` / `INCOMING` — dự phòng cho luồng demo cũ. Code hiện tại lấy đơn
  thật qua `chatApi.ts`/`recyclerWorkflowApi.ts`; hai mảng này còn cho các màn
  hình chạy được khi backend tắt và cho `npm run check`.

### 5.1 Trạng thái là một máy trạng thái

```
pending ──accept──▶ accepted ──weigh──▶ collected ──confirm──▶ done
   │                    │
   └──cancel──▶ cancelled
```

`HandoverStatus` là union các trạng thái đó. Mọi chỗ hiển thị/hành động phải đối
chiếu với union này — nếu backend thêm trạng thái thứ 8, `data/handover.ts` phải
thêm vào union trước, nếu không TypeScript sẽ báo ở chỗ `switch` thiếu nhánh.

## 6. `rewards.ts` (215 dòng) — hai loại điểm

```ts
/** - RANK_POINTS  điểm XẾP HẠNG, tích luỹ trọn đời, KHÔNG bao giờ bị trừ.
 *  - SPEND_POINTS điểm TIÊU DÙNG, dùng để đổi quà, bị trừ khi đổi. */
```

Tách hai loại vì hai việc khác nhau, quan trọng:

- **Điểm xếp hạng** chỉ tăng — quyết định hạng/cây ảo. Không bao giờ trừ kể cả
  khi đổi quà, để hạng không tụt vì đã tiêu điểm.
- **Điểm tiêu dùng** là "ví" — trừ khi đổi quà, tăng khi check-in/nhận biên nhận.

Lẫn hai loại này là bug kinh điển: cho mua quà mà lại trừ điểm xếp hạng, người
dùng thấy hạng tụt oan.

`tierProgress()` tính hạng hiện tại, hạng kế, % tiến tới hạng sau.

## 7. `checkin.ts` (76 dòng) — điểm danh

```ts
export function dayKey(d = new Date()): string {
  // trả "YYYY-MM-DD" theo múi giờ địa phương
}
```

`dayKey` là bài học múi giờ: dùng `toISOString()` (UTC) sẽ khiến người ở Việt Nam
điểm danh lúc 6h sáng bị tính sang ngày hôm trước. Hàm tự ghép ngày theo giờ địa
phương để "hôm nay" đúng với người dùng.

Chuỗi 7 ngày: điểm danh liên tiếp thì chuỗi tiếp; bỏ một ngày thì đứt; đủ 7 ngày
thì quay về ngày 1 với thưởng lớn hơn. Logic đọc trạng thái này giờ nằm ở backend
(`gamificationApi.ts`), `data/checkin.ts` giữ bảng thưởng mặc định (`CHECKIN_REWARDS`).

## 8. `ops.ts` (412 dòng) — "database" cũ của khu nội bộ

⚠️ **Comment đầu file vẫn ghi "app chưa có backend" — đã lỗi thời.** Nhưng cách
dùng thì đúng: đây là **dữ liệu dự phòng** cho dashboard staff/admin. Khi backend
sống, trang lấy số thật qua `governanceApi.ts`; `ops.ts` chỉ dùng lúc tải hoặc
offline.

Điểm đáng học nhất trong file (vẫn đúng dù dữ liệu là dự phòng):

```ts
export const STATS = {
  data: { /* ... */ },
  get pending() { return DATA_A.filter(...).length + DATA_B.filter(...).length },
}
```

`get pending()` — getter tính **từ** các bảng khác thay vì chép tay một con số.
Chép tay thì sửa dữ liệu mà quên sửa số tổng; getter thì luôn khớp. Khi backend
trả số thật, số đó thay thế getter — nhưng nguyên tắc "số dẫn xuất phải tính, không
nhập" vẫn giữ.

## 9. `portal.ts` (79 dòng) và `nav.ts` (38 dòng) — menu

```ts
export const PORTAL_NAV: Record<Role, PortalSection[]> = {
  user: [],
  recycler: [{ title: "Vận hành", items: [{ to: "/recycler", label: "Tổng quan" }, ...] }],
  staff:   [{ title: "Dữ liệu AI", items: [...] }, ...],
  admin:   [{ title: "Tổng quan", items: [...] }, ...],
}
```

Comment trong file: **"menu là nơi duy nhất liệt kê các màn hình, thêm route mà
quên thêm ở đây thì người dùng không có đường vào"**. Đây là lỗi hay gặp nhất khi
thêm trang. `nav.ts` là bản cho menu công khai (Navbar/MobileNav). Chi tiết ở
chương `04` và `10`.

## 10. Các file còn lại

| File | Vai trò | Loại |
| --- | --- | --- |
| `scanner.ts` (84) | Bảng nhãn/kết quả mẫu cho Scanner khi chưa có kết quả AI | Dự phòng |
| `map.ts` (64) | Ghim mẫu trên bản đồ (toạ độ % trên ảnh) khi backend chưa trả | Dự phòng |
| `cashflow.ts` (105) | `validAccount()` (luật số tài khoản) + dòng `FLOWS` mẫu | Danh mục + dự phòng |
| `feedback.ts` (63) | Nhóm góp ý/khiếu nại | Danh mục |
| `insights.ts` (59) | Thuật toán "phát hiện" của dashboard (tính từ `ops.ts`) | Dự phòng |
| `portal.ts` (79), `nav.ts` (38) | Menu 4 vai trò / menu công khai | Danh mục |
| `waste.ts` (174), `handover.ts` (325), `rewards.ts` (215), `checkin.ts` (76) | Xem trên | Danh mục + dự phòng |

## 11. Ba phát hiện khi review lớp dữ liệu

| # | Vấn đề | Mức | Sửa |
| --- | --- | --- | --- |
| 1 | `ops.ts` comment còn ghi "chưa có backend" | thấp | Sửa chữ; logic dự phòng vẫn đúng |
| 2 | `handover.ts` lẫn danh mục (`TIME_SLOTS`) với dự phòng (`MY_HANDOVERS`) | trung bình | Tách file `timeSlots.ts` để người đọc khỏi nhầm |
| 3 | Nhiều trang vẫn `useState(MY_HANDOVERS)` thay vì `initApiState` | thấp | Để SSR seed đúng, đổi sang `initApiState([], MY_HANDOVERS)` khi chạm vào trang đó |

## Tự kiểm tra

1. Sửa `MY_HANDOVERS` mà màn hình không đổi — vì sao? → Trang sau đăng nhập lấy
   đơn thật từ API, `data/` chỉ là dự phòng lúc tải.
2. `estimate()` trả gì khi `wasteId` không khớp? → Giá 0 (qua `w?.price ?? 0`),
   tránh NaN làm hỏng cả bảng tiền.
3. Vì sao `TIME_SLOTS` phải ở một chỗ? → User chọn giờ và Recycler chốt giờ dùng
   chung; hai danh sách lệch → sinh lịch không khớp.
4. Hai loại điểm khác nhau ở đâu? → Xếp hạng không bao giờ trừ (giữ hạng); tiêu
   dùng là ví (trừ khi đổi quà).
5. Vì sao `dayKey` không dùng `toISOString()`? → `toISOString` theo UTC; điểm danh
   sáng sớm giờ VN sẽ bị tính sang ngày hôm trước.
6. Thêm trang mới vào menu phải sửa file nào? → `portal.ts` (khu có sidebar) hoặc
   `nav.ts` (menu công khai) — cùng lúc với `App.tsx`.

**Tiếp:** [05b · Lớp API](05b-lop-api.md) nếu bạn chưa đọc, rồi [06 · Trang chủ & Scanner](06-home-scanner.md).

# 06 · Trang chủ & Scanner

| Trang | File | Dòng | Việc chính |
| --- | --- | --- | --- |
| Trang chủ | `pages/Home.tsx` | 144 | hero (video + chữ), 3 bước, chỉ số |
| Scanner | `pages/Scanner.tsx` | 2456 | camera + tải ảnh, gọi AI đa mô hình, vẽ khung nhận diện, báo nhãn sai |

> ⚠️ Bản 10/2026 mô tả Scanner là "AI giả lập" dùng dữ liệu trong
> `data/scanner.ts`. **Giờ Scanner gọi AI thật** qua `POST /api/v1/waste-scan/classify`
> (multipart upload ảnh), hiển thị nhiều vật thể với khung bao, cho chọn từng vật,
> và cho người dùng báo nhãn sai. `data/scanner.ts` chỉ còn là nhãn/placeholder.

---

# 1. `Home.tsx` (144 dòng) — trang nhẹ nhất

Trang chủ **không gọi API**. Nó là trang hướng dẫn: hero, 3 bước, vài chỉ số
tĩnh. Đọc nhanh để thấy các mẫu layout dùng lại khắp app.

## 1.1 Bố cục hero hai cột

```tsx
<div className="grid items-center gap-10 lg:grid-cols-[0.71fr_1fr] lg:gap-12">
  <div> {/* chữ */} </div>
  {/* video ở cột phải */}
</div>
```

`lg:grid-cols-[0.71fr_1fr]` — cột chữ nhỏ hơn cột video (~41% : 59%). Tỉ lệ cố
định (không dùng `1fr 1fr`) để chữ không bị kéo rộng trên màn lớn, giữ tiêu đề
46px đọc dễ. Bản cũ ghi tỉ lệ này trong comment — đọc code là thấy.

Comment trong file nói rõ: **không đặt chữ đè lên video**, vì video chuyển động
nên không kiểm soát được độ tương phản (chữ trắng đè cảnh sáng → không đọc được).
Đây là quyết định accessibility.

## 1.2 Video nền và nút bật tiếng

```tsx
const video = useRef<HTMLVideoElement>(null)
const [muted, setMuted] = useState(true)

const toggleSound = () => {
  const v = video.current
  if (!v) return
  v.muted = !v.muted
  setMuted(v.muted)
  if (!v.muted) void v.play()
}
```

Bài học về **autoplay có tiếng**: trình duyệt chặn video tự phát khi có âm thanh.
Để video tự chạy, phải `autoplay muted`. Khi người dùng muốn bật tiếng, **chỉ gỡ
thuộc tính `muted` là không đủ** — phải gọi `play()` lại **trong thao tác click**
(user gesture). Ba dòng đó chính là để thoả luật này.

## 1.3 `STEPS` ở đầu file

```ts
const STEPS = [
  "Chụp ảnh vật rác cần phân loại",
  "Nhận vật liệu, định giá và cách xử lý",
  "Đặt lịch thu gom tại nhà trong vài phút",
] as const
```

`as const` biến mảng thành tuple có kiểu chữ cụ thể — không cần thiết cho việc
render, nhưng giữ đúng khuynh hướng của repo: hằng số dữ liệu để ngoài JSX.

---

# 2. `Scanner.tsx` (2456 dòng) — màn hình phức tạp nhất

Vì dài, đọc theo 6 lát: trạng thái → vòng đời camera → gọi AI → vẽ kết quả →
báo nhãn sai → lịch sử.

## 2.1 Trạng thái (dòng ~390–404)

```tsx
const [phase, setPhase] = useState<Phase>("idle")           // idle | scanning | done | error
const [file, setFile] = useState<File | null>(null)
const [useSample, setUseSample] = useState(false)
const [camera, setCamera] = useState(false)
const [apiOnline, setApiOnline] = useState<boolean | null>(null)
const [scanResult, setScanResult] = useState<ViewModelResult | null>(null)
const [selectedObjectIndex, setSelectedObjectIndex] = useState(0)
const [showBoxes, setShowBoxes] = useState(true)
const [myFeedbacks, setMyFeedbacks] = useState<MyAiFeedbackReportDto[]>([])
const [myScanHistory, setMyScanHistory] = useState<MyWasteScanHistoryItemDto[]>([])
const [hasSession, setHasSession] = useState(false)
const [showMyHistory, setShowMyHistory] = useState(false)
const [scanError, setScanError] = useState<{...} | null>(null)
```

Hai nguyên tắc:

- **`phase` là union một biến**, không phải 4 boolean (`isIdle`, `isScanning`…).
  Cùng lý do như `Step` ở chương `03b`: union không cho phép tổ hợp vô nghĩa.
- **`scanResult` là một object**, gồm danh sách vật thể. `selectedObjectIndex`
  chọn vật đang xem để tách trạng thái "có nhiều vật" khỏi "đang chọn vật nào".

`apiOnline` để 3 giá trị: `null` (chưa biết), `true`, `false` — lần đầu trang
chưa kiểm tra backend, sau khi thử mới biết. Đây là cách biểu diễn "chưa biết"
mà không cần thêm biến.

## 2.2 Camera — `getUserMedia` (dòng ~2038)

```tsx
if (!navigator.mediaDevices?.getUserMedia) { /* báo không hỗ trợ */ }
const stream = await navigator.mediaDevices.getUserMedia(constraints)
```

`navigator.mediaDevices?.` dùng optional chaining vì một số ngữ cảnh (http thường,
iframe, trình duyệt cũ) **không có** `getUserMedia`. Đây chính là lý do dev server
chạy HTTPS (chương `00`): camera/GPS chỉ hoạt động trên `https` hoặc `localhost`.

### Phím Enter để chụp (dòng ~2148)

```tsx
useEffect(() => {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.repeat) return
    // chụp & quét ngay
  }
  window.addEventListener("keydown", onKeyDown)
  return () => window.removeEventListener("keydown", onKeyDown)
}, [...])
```

- `e.repeat` bỏ qua khi **giữ** phím Enter (bàn phím gửi lặp liên tục) — nếu không
  sẽ chụp hàng chục lần chỉ vì giữ phím.
- Phải `removeEventListener` khi dọn dẹp, nếu không gắn thêm listener mỗi lần mount.

## 2.3 Gọi AI — `classifyWasteImage`

```ts
export async function classifyWasteImage(file: File, model = "yolo26_detect", signal?: AbortSignal) {
  const form = new FormData()
  form.append("file", file, file.name || "scan.jpg")
  form.append("model", model)
  return apiRequest<WasteScanResponseDto>("/api/v1/waste-scan/classify", {
    method: "POST",
    body: form,
    signal,
  })
}
```

Đây là chỗ **dùng `FormData`** thay vì JSON — vì gửi file. `apiRequest` đã xử lý:
khi `body` là `FormData`, **không tự đặt `Content-Type`** (để trình duyệt tự đặt
`multipart/form-data; boundary=...`). Nếu code tự đặt `Content-Type: multipart`
không kèm boundary, backend không đọc được file.

`signal` cho phép **huỷ** request (người dùng đóng trang giữa lúc quét).

Kết quả `WasteScanResponseDto` gồm nhiều vật thể (multi-object detection): mỗi vật
có nhãn, độ tin cậy, khung bao (bounding box), và có thể là "OOD" (out-of-distribution
— ảnh không phải rác hoặc không nhận ra).

## 2.4 Vẽ khung nhận diện

Trang vẽ ảnh đã chụp và **đè khung** cho từng vật (dòng ~882):

```tsx
const [url, setUrl] = useState<string | null>(null)
const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
```

Mấu chốt: toạ độ khung AI trả về theo **kích thước ảnh gốc** (`naturalSize`), còn
trên màn hình ảnh bị co lại. Phải quy đổi tỉ lệ:

```
left%  = box.x / naturalWidth  * 100
width% = box.width / naturalWidth * 100
```

Vẽ bằng phần trăm so với ảnh hiển thị, nên khung khớp dù ảnh phóng to/nhỏ. Nếu
vẽ bằng pixel tuyệt đối, khung sẽ lệch khi màn hình khác kích thước.

`selectedObjectIndex` tô sáng vật đang chọn; `showBoxes` cho bật/tắt toàn bộ khung
(người dùng xem ảnh gốc không bị che).

## 2.5 Báo nhãn sai

```tsx
const [reportedLabel, setReportedLabel] = useState("")
const [note, setNote] = useState("")
const [sending, setSending] = useState(false)
const [doneMsg, setDoneMsg] = useState("")
```

Khi người dùng thấy AI đoán sai, họ chọn nhãn đúng và gửi. Dữ liệu đi tới
`submitAiFeedback` (`wasteScanApi.ts`) → backend lưu vào hàng đợi cho staff duyệt
(chương `09`, `staff/AiReview`). Đây là vòng lặp cải thiện mô hình: người dùng
sửa → staff duyệt → dữ liệu vào dataset huấn luyện.

`myFeedbacks` + `myScanHistory` nạp khi có phiên (`hasSession`): người dùng xem
lại các báo cáo đã gửi và lịch sử quét. Khách chưa đăng nhập vẫn quét được, chỉ
không lưu lịch sử.

## 2.6 Nhánh "OOD" và ảnh mẫu

```tsx
{phase === "done" && !camera && activeResult && !activeResult.isOod && ( /* kết quả bình thường */ )}
```

`isOod` = ảnh không giống rác nào model biết. Trang hiện thông điệp khác ("thử
chụp lại, đặt vật giữa khung, đủ sáng…") thay vì gán bừa một nhãn — trung thực
với giới hạn của mô hình.

`loadSampleImageAsFile()` tải ảnh mẫu tĩnh thành `File` thật để người dùng thử mà
không cần camera. Hữu ích cho demo/máy không có webcam.

---

## 3. Ba điều đáng học từ Scanner

1. **Union cho trạng thái phức tạp.** `phase` + `apiOnline: null|boolean` thay vì
   một rổ boolean.
2. **File upload khác JSON.** `FormData` + không tự đặt `Content-Type`; toạ độ AI
   quy đổi theo tỉ lệ, không theo pixel tuyệt đối.
3. **Trung thực với giới hạn AI.** Có nhánh OOD, có nút báo sai — không giả vờ
   model luôn đúng.

## Tự kiểm tra

1. Vì sao video nền phải `muted` khi tự phát, và bật tiếng cần làm gì? → Trình
   duyệt chặn autoplay có tiếng; phải gọi `play()` lại trong thao tác click.
2. Vì sao `getUserMedia` cần HTTPS? → Trình duyệt chỉ cho camera/GPS trên `https`
   hoặc `localhost`; dev server tự sinh chứng chỉ trong `.certs/`.
3. Gửi ảnh lên AI dùng body gì? → `FormData`; để trình duyệt tự đặt boundary, không
   tự set `Content-Type`.
4. Toạ độ khung AI vẽ thế nào cho khớp ảnh co giãn? → Đổi sang phần trăm theo
   `naturalSize` của ảnh gốc.
5. Người dùng báo nhãn sai để làm gì? → Vào hàng đợi staff duyệt, góp dữ liệu huấn
   luyện lại mô hình.
6. `e.repeat` chặn điều gì ở phím Enter? → Chụp lặp liên tục khi giữ phím.

**Tiếp:** [06b · Góp ý & Đổi thưởng](06b-feedback-rewards.md).

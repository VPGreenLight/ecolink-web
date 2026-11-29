# Quy định Ghi Nhật Ký Làm Việc & Minh Chứng Mã Nguồn

> **Mục đích:** Tài liệu này quy định quy trình bắt buộc về việc ghi chép nhật ký làm việc (Work Log) và lịch sử trao đổi kỹ thuật cho mỗi phiên làm việc trên dự án EcoLink Web. Đây là **bằng chứng minh bạch gửi tới Giảng viên hướng dẫn** chứng minh toàn bộ mã nguồn được xây dựng qua quá trình tự tư duy, phân tích yêu cầu, phản biện giải pháp và lập trình từng bước, **hoàn toàn không sao chép (copy-paste)** từ bất kỳ nguồn nào.

---

## 1. Ý nghĩa học thuật & Cam kết liêm chính

Khi thực hiện đồ án, giảng viên cần thấy được **tiến trình tư duy và nỗ lực thực tế** của sinh viên thay vì chỉ nhìn vào sản phẩm cuối cùng.

1. **Minh chứng tự làm (Proof of Work):** Mọi chức năng, giao diện, bảng màu, luồng dữ liệu đều được ghi lại từ lúc còn là câu hỏi hoặc ý tưởng thô cho đến khi thành mã nguồn hoàn chỉnh.
2. **Hiểu bản chất (No Blind Copying):** Bằng chứng thể hiện rõ sinh viên hiểu từng file, từng hook (`useState`, `useEffect`), từng class CSS (`Tailwind v4`), và lý do vì sao chọn cách làm này mà không chọn cách khác.
3. **Minh bạch lỗi & sửa lỗi (Debugging Process):** Không có phần mềm nào hoàn hảo ngay từ đầu. Việc lưu lại các lần test fail, lỗi typecheck, lỗi giao diện và cách tìm nguyên nhân để sửa là bằng chứng thuyết phục nhất về năng lực lập trình thật.

---

## 2. Quy chuẩn bắt buộc cho mỗi phiên làm việc

Mỗi lần ngồi vào máy làm việc (dù là thêm tính năng mới, sửa một nút bấm, tối ưu giao diện, hay refactor code), **phải ghi lại một bản ghi vào thư mục `docs/`** (theo tên file ngày làm việc, ví dụ: `docs/2026-10-31.md`).

> **⚡ Nguyên tắc cập nhật liên tục (Real-time Continuous Logging):**
> Không gom lại cuối buổi mới viết. Sau **mỗi lượt câu hỏi / yêu cầu và phản hồi thực hiện**, nhật ký phải được cập nhật ngay lập tức: người học vừa chat gì, trợ lý đã giải quyết ra sao, file nào đã sửa và kết quả kiểm tra.

Mỗi bản ghi phải có đủ các nội dung:

| # | Mục | Nội dung cần ghi |
|---|---|---|
| 1 | **Mục tiêu phiên làm việc** | Hôm nay cần giải quyết bài toán gì? |
| 2 | **Lịch sử đối thoại chi tiết (Prompt & Response)** | **BẮT BUỘC:** Ghi lại nguyên văn người học đã chat gì và trợ lý đã phản hồi / đưa ra giải pháp gì. Khi trích dẫn, **lược bỏ tên công cụ/trợ lý AI và đường dẫn cài đặt cá nhân** (`Claude`, `OpenCode`, `Anthropic`, `C:\Users\...`) — chỉ giữ lại nội dung kỹ thuật để nhật ký không mang dấu vết công cụ. |
| 3 | **Phân tích kỹ thuật & Quyết định** | Giải pháp kỹ thuật được đưa ra là gì? Vì sao chọn giải pháp này (tối giản, dễ bảo trì, đúng chuẩn)? |
| 4 | **Chi tiết thay đổi code** | Đã sửa hoặc tạo những file nào? Từng thay đổi giải quyết vấn đề gì? |
| 5 | **Kiểm thử thực tế** | Đã chạy những lệnh kiểm tra nào (`npm run typecheck`, `npm run check`, `npm run build`)? Kết quả ra sao? |
| 6 | **Đúc kết & Tồn đọng** | Hôm nay học được gì? Còn việc gì cần hoàn thiện trong buổi sau? |

---

## 3. Khuôn mẫu (Template) mẫu cho một phiên làm việc

Khi bắt đầu một buổi làm việc mới, tạo file `docs/YYYY-MM-DD.md` (hoặc bổ sung vào file của ngày nếu cùng ngày) theo mẫu sau:

```markdown
# Nhật ký làm việc EcoLink — [YYYY-MM-DD]

## 1. Mục tiêu phiên làm việc
- [Mô tả ngắn gọn mục tiêu của buổi làm việc]

## 2. Chi tiết lịch sử đối thoại (Chat Transcript: Prompt & Response)

### Lượt trao đổi #1
- **Người học (Chat / Prompt):**
  > "[Nguyên văn nội dung người học yêu cầu hoặc câu hỏi đặt ra]"
- **Trợ lý (Phản hồi / Response):**
  > "[Nội dung phản hồi, phân tích nguyên nhân và giải pháp đề xuất]"

### Lượt trao đổi #2
- **Người học (Chat / Prompt):**
  > "[Phản hồi tiếp theo hoặc yêu cầu chỉnh sửa/bổ sung]"
- **Trợ lý (Phản hồi / Response):**
  > "[Giải pháp thực hiện và hướng dẫn cụ thể]"

## 3. Lịch sử trao đổi & Phân tích giải pháp
- **Vấn đề đặt ra:** [Chi tiết câu hỏi/yêu cầu của sinh viên]
- **Thảo luận phương án:** [Phân tích ưu/nhược điểm các cách làm]
- **Quyết định kỹ thuật:** [Chọn cách làm tối ưu, tuân thủ kiến trúc dự án]

## 4. Chi tiết thực hiện mã nguồn
| File | Thao tác | Lý do & Bản chất thay đổi |
|---|---|---|
| `src/path/to/File.tsx` | Sửa / Tạo | [Giải thích ngắn gọn tại sao sửa dòng code đó] |

## 5. Biên bản kiểm thử (Verification Log)
- Chạy lệnh kiểm tra TypeScript: `npm run typecheck` → Kết quả: PASS
- Chạy smoke test SSR: `npm run check` → Kết quả: All pages render OK
- Chạy build đóng gói: `npx vite build` → Kết quả: Build thành công không có warning/error

## 6. Vấn đề phát sinh & Cách giải quyết (nếu có)
- Lỗi gặp phải: ...
- Nguyên nhân: ...
- Cách khắc phục: ...

## 7. Việc còn lại cho phiên tiếp theo
- [ ] Việc 1
- [ ] Việc 2
```

---

## 4. Danh mục các nhật ký đã lưu

- [`docs/2026-09-28.md`](2026-09-28.md): Tái cấu trúc Navbar, thiết kế lại bảng màu theo hue sinh thái, đo đạc tương phản WCAG, sửa 56 màn hình và smoke test.
- [`docs/2026-10-31.md`](2026-10-31.md): Thiết lập quy chuẩn lưu trữ nhật ký làm việc và minh chứng quá trình phát triển mã nguồn gửi giảng viên.
- [`docs/2026-11-02.md`](2026-11-02.md): Tối ưu đăng xuất — Chuyển đổi đăng xuất sang Confirmation Dialog nội bộ, đồng bộ điều hướng về trang chủ.
- [`docs/2026-11-03.md`](2026-11-03.md): Kết nối Module AI Waste Classification & Rule Engine và Module Location-Based Recycler Discovery (`U-05`) lên Frontend.
- [`docs/2026-11-04.md`](2026-11-04.md): Mở cấu hình Host Vite (`allowedHosts`), tích hợp Cloudflare Quick Tunnel và nâng cấp AI Multi-Object Bounding Box + Khung ngắm Camera trên `/scanner`.
- [`docs/2026-11-05.md`](2026-11-05.md): Tích hợp Module Kết Nối AI & Khám Phá Cơ Sở Thu Gom từ nhánh thang (True Merge), Bản đồ tương tác CARTO Voyager, Backend Geocoding Proxy, bảo mật vị trí `~500m`, liên thông không gian 4 vai trò (`U-17`, `R-02`, `S-04`, `U-07`) và truy vấn chỉ mục PostGIS `ST_DWithin`.
- [`docs/2026-11-07.md`](2026-11-07.md): Tích hợp thư viện `@microsoft/signalr`, API Client & WebSocket Connection Manager cho Real-Time Negotiation Chatbox (`U-08` & `R-05`), Proposal Cards và liên thông 2 chiều giữa Handover và Requests.
- [`docs/2026-11-08.md`](2026-11-08.md): Khởi động dự án, cài đặt bổ sung các package còn thiếu (`leaflet`, `@microsoft/signalr`) và kiểm tra toàn diện lỗi TypeScript, SSR smoke test, route render và Vite production build.
- [`docs/2026-11-09.md`](2026-11-09.md): Nâng cấp chức năng Cây Ảo (`EcoFactsPage`) với chuỗi 70 khung hình animation WebP, điều khiển tiến trình sinh trưởng theo 6 giai đoạn, vòng lặp nở hoa 55-60 và đưa cây về frame 46 khi thu hoạch quả.
- [`docs/2026-11-11.md`](2026-11-11.md): Đẩy mã nguồn nhánh `giang` lên kho lưu trữ từ xa và hoàn thiện bảng theo dõi dự án [`docs/Project_Tracking.xlsx`](Project_Tracking.xlsx) (`WBS`, `Issues`, `Defects`, `Q&A`) theo đúng dữ liệu thực tế của EcoLink Web.
- [`docs/2026-11-12.md`](2026-11-12.md): Xóa badge `Chính xác {result.confidencePct}%` trùng lặp trong thẻ độ tin cậy AI tại `src/pages/Scanner.tsx`.
- [`docs/2026-11-15.md`](2026-11-15.md): Tích hợp trọn bộ Module Account, Staff & System Governance / Analytics (`FE-17`, `FE-18` / `M-15` — 19 REST APIs cho Cổng Admin & Staff), tổng hợp luồng Biên nhận thu gom & dự phòng Bản đồ, và kiểm toán luồng nghiệp vụ sau khi hợp nhất nhánh `giang` vào `thang`.
- [`docs/2026-11-16.md`](2026-11-16.md): Triển khai trọn bộ Module In-System Service Packages & VietQR Integration (`FE-14` / `M-12` — 15 REST APIs `STT 115–129`), chuẩn hóa 3 bậc gói (`BASIC` 0đ, `PREMIUM` 59k/30d, `PRO` 1tr/365d KYB), `SponsoredAdBanner`, `VietQrCheckoutModal`, ưu tiên bản đồ `PRO`, biểu phí Admin `A-10` và sổ cái đối soát 5 bất thường `A-11`.
- [`docs/2026-11-17.md`](2026-11-17.md): Triển khai trọn bộ Module AI Misclassification Feedback & Dataset Curation (`FE-15` / `M-13` — 10 Core REST APIs `STT 130–139` + 2 FastAPI `STT 183–184`), Sticky Stratified Split 70/20/10 chống rò rỉ SHA-256, xuất gói `.zip` YOLO/ImageFolder, hot-reload model và tích hợp `Scanner.tsx`, `staff/AiReview.tsx`, `staff/Dataset.tsx`, `staff/Home.tsx` (`ecolink-web`).
- [`docs/2026-11-18.md`](2026-11-18.md): Tinh chỉnh UX `/scanner` (ẩn bộ chọn mô hình/thanh `%`, nâng cấp `model_manager.py` Multi-Model Consensus), thiết kế lại `/map` trên nhánh `giang` (ghim đánh số, danh sách sổ cân mở rộng tại chỗ, `ShinyText` *"Đối tác Pro"*, bỏ accent xanh dương/amber), và triển khai/đấu nối trọn bộ Module Rating, Review & Complaint Resolution (`FE-10` / `M-11` — `U-10`, `U-11`, `S-05`).
- [`docs/2026-11-19.md`](2026-11-19.md): Sửa lỗi lưu đơn bàn giao PostgreSQL (`RecyclerProfiles.Id` -> `UserId`), dọn sạch dữ liệu rác `ecolink_db` + tách `appsettings.Testing.json`, nâng cấp luồng 2 chiều Chat ↔ Tạo đơn ↔ Chốt đơn (`IsInquiryDraft`, SignalR `OrderChatUpdated`), đồng bộ tích hợp trọn bộ Module Blog (`M-14` / `FE-16`) & Gamification (`M-10` / `FE-13`: `A-08` Leaderboard Cycles, DB thực tế, upload R2, `hasLiveBackendAuth()` trên FE) và kiểm thử E2E liên thông FE ↔ BE.
- [`docs/2026-11-20.md`](2026-11-20.md): Tinh chỉnh `/scanner` — gỡ khung ngắm trung tâm (center focus reticle) và nhãn "AI ưu tiên #1" trên camera, bổ sung phím Enter để chụp & quét ngay, đồng bộ caption camera và mẹo chụp lại (OOD); truy nguyên hiện tượng "reload khi chụp" bằng CDP (kết luận: do dev server Vite chết/HMR full-reload, không có đường reload trong mã); đổi CTA Navbar "Tìm người thu gom" thành nút "Đăng nhập"; bỏ giao diện trang login/register full-screen cũ (chỉ giữ form gọn dùng chung với popup) và chuyển "Đổi tài khoản" ở cổng Admin/Staff sang popup đăng nhập, đăng xuất luôn về trang Tổng quan `/`.

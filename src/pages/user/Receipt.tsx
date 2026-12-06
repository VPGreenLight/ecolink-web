import { useEffect, useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { X } from "lucide-react"
import { FormRequiredLegend, PageHead, RequiredMark, Status, Table, TableSkeleton, Td } from "@/components/Portal"
import { StarRatingBadge, StarRatingDisplay, StarRatingInput } from "@/components/StarRating"
import { INCOMING, STATUS_LABEL, TONE, calc, type Handover } from "@/data/handover"
import { VND, WASTES } from "@/data/waste"
import { ApiError } from "@/lib/api"
import { initApiLoading, initApiState } from "@/lib/hydration"
import {
  confirmHandoverReceipt,
  disputeHandoverReceipt,
  fetchHandoverOrdersResult,
  fetchUserHandoverDetail,
  fetchUserHandoverRequestsList,
  fetchUserReceipt,
  findCachedHandoverOrder,
  formatOrderDisplayCode,
  type ReceiptDto,
} from "@/lib/recyclerWorkflowApi"
import {
  createHandoverReview,
  deleteMyReview,
  fetchMyReviews,
  uploadComplaintEvidence,
  type TransactionReviewDto,
} from "@/lib/reviewComplaintApi"
import { getAccessToken, hasLiveBackendAuth } from "@/lib/session"

const REVIEW_STATUS_LABEL: Record<string, string> = {
  Visible: "Đang hiển thị",
  Reported: "Đang chờ kiểm duyệt",
  Hidden: "Đã bị ẩn do vi phạm",
  Deleted: "Đã xóa",
}

const priceOf = (id: string) => WASTES.find((w) => w.id === id)?.price ?? 0
const nameOf = (id: string) => WASTES.find((w) => w.id === id)?.name ?? id

type ReceiptCandidate = {
  id: string
  displayCode: string
  label: string
  priority: number
}

type ActualLineView = {
  wasteId: string
  wasteName?: string
  estimatedKg?: number
  kg: number
  unitPrice?: number
}

/** U-10 Xác nhận biên nhận bàn giao + U-11 Đánh giá cơ sở thu mua.
 *
 *  Gộp: U-11 chỉ mở được sau khi U-10 xong, nên tách hai trang thì người
 *  dùng phải tự nhớ quay lại. Ở đây chỉ khi xác nhận xong mới hiện phần đánh
 *  giá — đúng luật "Mở khi hoàn tất giao dịch". */
export default function Receipt() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const orderId = searchParams.get("orderId")
  const liveAuth = hasLiveBackendAuth()

  const defaultHandover = INCOMING.find((x) => x.status === "collected") || INCOMING[0]
  const [loadingOrder, setLoadingOrder] = useState<boolean>(() => initApiLoading(true))
  const [candidates, setCandidates] = useState<ReceiptCandidate[]>([])
  const [orderUnitPrice, setOrderUnitPrice] = useState<number | undefined>(undefined)
  const [h, setH] = useState<Handover | null>(() => {
    if (orderId) {
      const cached = findCachedHandoverOrder(orderId)
      if (cached) {
        return {
          id: cached.id,
          displayCode: cached.displayCode,
          recycler: cached.recycler,
          address: cached.address,
          date: cached.date,
          slot: cached.slot,
          lines: cached.lines,
          status: cached.status,
          reason: cached.reason,
        }
      }
    }
    return initApiState(null, defaultHandover)
  })

  const [actual, setActual] = useState<ActualLineView[]>(() =>
    (h?.lines ?? []).map((l) => ({ wasteId: l.wasteId, estimatedKg: l.kg, kg: l.kg })),
  )
  const [confirmed, setConfirmed] = useState(false)
  const [disputed, setDisputed] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [stars, setStars] = useState(0)
  const [note, setNote] = useState("")
  const [submittedReview, setSubmittedReview] = useState<TransactionReviewDto | null>(null)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [showDisputeForm, setShowDisputeForm] = useState(false)
  const [disputeReason, setDisputeReason] = useState("")
  const [disputeFiles, setDisputeFiles] = useState<File[]>([])
  const [receiptInfo, setReceiptInfo] = useState<ReceiptDto | null>(null)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [flashMessage, setFlashMessage] = useState<string | null>(null)
  const [confirmErr, setConfirmErr] = useState("")
  const [disputeErr, setDisputeErr] = useState("")
  const [reviewErr, setReviewErr] = useState("")

  useEffect(() => {
    if (!showConfirmModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !processing) setShowConfirmModal(false)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [showConfirmModal, processing])

  useEffect(() => {
    let active = true
    async function loadData() {
      setLoadingOrder(true)
      setConfirmed(false)
      setDisputed(false)
      setReceiptInfo(null)
      setSubmittedReview(null)
      setStars(0)
      setNote("")
      setShowDisputeForm(false)
      setDisputeReason("")
      setDisputeFiles([])
      setShowConfirmModal(false)
      setFlashMessage(null)
      setConfirmErr("")
      setDisputeErr("")
      setReviewErr("")

      try {
        const [ordersRes, handoversRes] = await Promise.all([
          fetchHandoverOrdersResult("user"),
          fetchUserHandoverRequestsList(),
        ])
        if (!active) return

        const candidateMap = new Map<string, ReceiptCandidate>()
        for (const hr of handoversRes.items) {
          const st = (hr.status || "").toLowerCase()
          const isAwaiting = st === "awaitingconfirmation" || (hr.hasReceipt && st !== "completed" && st !== "disputed")
          const isCompletedOrDisputed = st === "completed" || st === "disputed"
          if (isAwaiting || isCompletedOrDisputed) {
            const statusText = isAwaiting
              ? "Chờ xác nhận"
              : st === "disputed"
                ? "Đang khiếu nại"
                : "Hoàn tất"
            candidateMap.set(hr.id, {
              id: hr.id,
              displayCode: hr.requestCode || formatOrderDisplayCode(hr.id),
              label: `${hr.requestCode || formatOrderDisplayCode(hr.id)} · ${hr.recycler?.name || "Cơ sở thu mua"} (${statusText})`,
              priority: isAwaiting ? 0 : 1,
            })
          }
        }

        for (const o of ordersRes.orders) {
          if (o.status === "collected" || o.status === "done" || o.rawStatus?.toLowerCase() === "disputed") {
            if (!candidateMap.has(o.id)) {
              const isAwaiting = o.status === "collected"
              const statusText = isAwaiting
                ? "Chờ xác nhận"
                : o.rawStatus?.toLowerCase() === "disputed"
                  ? "Đang khiếu nại"
                  : "Hoàn tất"
              candidateMap.set(o.id, {
                id: o.id,
                displayCode: o.displayCode,
                label: `${o.displayCode} · ${o.recycler} (${statusText})`,
                priority: isAwaiting ? 0 : 1,
              })
            }
          }
        }

        const sortedCandidates = Array.from(candidateMap.values()).sort(
          (a, b) => a.priority - b.priority,
        )
        setCandidates(sortedCandidates)

        const found = orderId
          ? ordersRes.orders.find((o) => o.id === orderId || o.displayCode === orderId)
          : (sortedCandidates[0]
              ? ordersRes.orders.find((o) => o.id === sortedCandidates[0].id)
              : undefined) ||
            ordersRes.orders.find((o) => o.status === "collected" || o.status === "done")

        const targetId = found?.id || orderId || sortedCandidates[0]?.id

        if ((hasLiveBackendAuth() || Boolean(getAccessToken())) && targetId) {
          try {
            const myRevs = await fetchMyReviews(1, 50)
            if (active && myRevs.success) {
              const matched = myRevs.data.items.find(
                (rv) => rv.requestId === targetId && rv.status !== "Deleted",
              )
              if (matched) setSubmittedReview(matched)
              else setSubmittedReview(null)
            }
          } catch {
            // bỏ qua nếu chưa đăng nhập hoặc offline
          }
        }

        const [r, detail] = targetId
          ? await Promise.all([fetchUserReceipt(targetId), fetchUserHandoverDetail(targetId)])
          : [null, null]
        if (!active) return

        if (r) {
          setReceiptInfo(r)
          if (r.confirmedByUserAt || r.requestStatus === "Completed") {
            setConfirmed(true)
          }
          if (r.requestStatus === "Disputed") {
            setDisputed(true)
          }
          if (Array.isArray(r.lines) && r.lines.length > 0) {
            setActual(
              r.lines.map((l) => ({
                wasteId: l.wasteCategoryCode || l.wasteCategoryId || "plastic",
                wasteName: l.wasteCategoryName,
                estimatedKg: l.estimatedWeightKg,
                kg: l.actualWeightKg,
                unitPrice: l.unitPricePerKg,
              })),
            )
          }
        }

        if (found) {
          setOrderUnitPrice(found.agreedPricePerKg ?? found.initialPricePerKg)
          setH({
            id: found.id,
            displayCode: found.displayCode,
            recycler: detail?.recycler?.name || found.recycler,
            address: detail?.pickupAddress || found.address,
            date: found.date,
            slot: found.slot,
            lines: found.lines,
            status:
              r?.requestStatus === "Completed"
                ? "done"
                : r
                  ? "collected"
                  : found.status,
            reason: found.reason,
          })
          if (!r) {
            if (detail && detail.items.length > 0) {
              setActual(
                detail.items.map((it) => ({
                  wasteId: it.wasteCategoryCode || it.wasteCategoryId,
                  wasteName: it.wasteCategoryName,
                  estimatedKg: it.estimatedWeightKg,
                  kg: it.actualWeightKg ?? it.estimatedWeightKg,
                  unitPrice: it.agreedPricePerKg ?? undefined,
                })),
              )
            } else {
              setActual(found.lines.map((l) => ({ wasteId: l.wasteId, estimatedKg: l.kg, kg: l.kg })))
            }
          }
        } else if (!ordersRes.fromBackend && !liveAuth) {
          setH(defaultHandover)
          setActual(defaultHandover.lines.map((l) => ({ wasteId: l.wasteId, estimatedKg: l.kg, kg: l.kg })))
        } else if (r) {
          setH({
            id: r.requestId,
            displayCode: r.requestCode || formatOrderDisplayCode(r.requestId),
            recycler: r.recycler?.name || detail?.recycler?.name || "Cơ sở thu mua EcoLink",
            address: r.requester?.address || r.recycler?.address || detail?.pickupAddress || "Điểm hẹn bàn giao",
            date: r.createdAt ? new Date(r.createdAt).toLocaleDateString("vi-VN") : "Hôm nay",
            slot: "Theo biên nhận",
            lines: r.lines.map((l) => ({
              wasteId: l.wasteCategoryCode || l.wasteCategoryId || "pet",
              kg: l.estimatedWeightKg,
            })),
            status: r.requestStatus === "Completed" ? "done" : "collected",
          })
        } else {
          setH(null)
        }
      } finally {
        if (active) setLoadingOrder(false)
      }
    }
    void loadData()
    return () => {
      active = false
    }
  }, [orderId, liveAuth])

  const rowPriceOf = (line: ActualLineView, index?: number) => {
    if (typeof line.unitPrice === "number" && line.unitPrice > 0) {
      return line.unitPrice
    }
    if (receiptInfo && typeof index === "number" && receiptInfo.lines[index]?.unitPricePerKg > 0) {
      return receiptInfo.lines[index].unitPricePerKg
    }
    if (orderUnitPrice && orderUnitPrice > 0 && (!index || index === 0)) {
      return orderUnitPrice
    }
    return priceOf(line.wasteId)
  }

  const baseHandover = h ?? defaultHandover
  const totalActualGross = receiptInfo
    ? receiptInfo.totalAmountCash
    : actual.reduce((s, l, i) => s + l.kg * rowPriceOf(l, i), 0)
  const money = receiptInfo
    ? { gross: totalActualGross, fee: 0, net: totalActualGross, rate: 0 }
    : calc({ ...baseHandover, actual }, (id) => priceOf(id))
  const differs = actual.some((a, i) => a.kg !== (a.estimatedKg ?? baseHandover.lines[i]?.kg))

  const openConfirmModal = (e: React.FormEvent) => {
    e.preventDefault()
    if (!h || processing || confirmed || disputed) return
    setConfirmErr("")
    setShowConfirmModal(true)
  }

  const executeConfirmReceipt = async () => {
    if (!h || processing) return
    setConfirmErr("")
    setFlashMessage(null)
    setProcessing(true)
    try {
      const res = await confirmHandoverReceipt(h.id)
      if (res.receipt) {
        setReceiptInfo(res.receipt)
      }
      setConfirmed(true)
      setShowConfirmModal(false)
      setH((prev) => (prev ? { ...prev, status: "done" } : prev))
      setFlashMessage(
        res.syncedWithBackend
          ? `Đã xác nhận biên nhận #${res.receipt?.receiptCode || h.displayCode} thành công và hoàn tất giao dịch trên hệ thống.`
          : "Đã xác nhận khối lượng bàn giao (chế độ dự phòng ngoại tuyến).",
      )
    } catch (err) {
      setConfirmErr(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Không thể xác nhận biên nhận. Vui lòng thử lại.",
      )
    } finally {
      setProcessing(false)
    }
  }

  const handleDisputeFileChange = (pickedList: FileList | null) => {
    const picked = Array.from(pickedList ?? [])
    setDisputeErr("")
    if (picked.length > 5) {
      setDisputeErr("Chỉ được đính kèm tối đa 5 ảnh bằng chứng.")
      return
    }
    for (const file of picked) {
      const validType =
        /^image\/(jpeg|jpg|png|webp)$/i.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)
      if (!validType) {
        setDisputeErr(`Tệp "${file.name}" không phải ảnh JPG, PNG hoặc WEBP hợp lệ.`)
        return
      }
      if (file.size > 10 * 1024 * 1024) {
        setDisputeErr(`Ảnh "${file.name}" vượt quá dung lượng tối đa 10 MB.`)
        return
      }
    }
    setDisputeFiles(picked)
  }

  const handleDisputeSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!h || processing) return
    setDisputeErr("")
    setFlashMessage(null)
    const clean = disputeReason.trim()
    if (clean.length < 10) {
      setDisputeErr("Vui lòng nhập lý do khiếu nại tối thiểu 10 ký tự.")
      return
    }
    if (clean.length > 500) {
      setDisputeErr("Lý do khiếu nại biên nhận không được vượt quá 500 ký tự.")
      return
    }
    if (disputeFiles.length > 5) {
      setDisputeErr("Chỉ được đính kèm tối đa 5 ảnh bằng chứng.")
      return
    }

    setProcessing(true)
    try {
      const uploadedUrls: string[] = []
      for (const file of disputeFiles) {
        try {
          const up = await uploadComplaintEvidence(file)
          if (up.data?.fileUrl) {
            uploadedUrls.push(up.data.fileUrl)
          } else if (hasLiveBackendAuth()) {
            throw new Error(`Không tải lên được ảnh bằng chứng "${file.name}".`)
          }
        } catch (upErr) {
          if (hasLiveBackendAuth() || (upErr instanceof ApiError && !upErr.isNetworkError)) {
            throw upErr
          }
        }
      }
      const res = await disputeHandoverReceipt(h.id, clean, uploadedUrls)
      if (res.receipt) {
        setReceiptInfo(res.receipt)
      }
      setDisputed(true)
      setShowDisputeForm(false)
      setDisputeReason("")
      setDisputeFiles([])
      setFlashMessage(
        res.syncedWithBackend
          ? "Khiếu nại biên nhận và bằng chứng ảnh đã được chuyển tới hàng đợi trọng tài Staff."
          : "Khiếu nại đã được ghi nhận (chế độ dự phòng ngoại tuyến).",
      )
    } catch (err) {
      setDisputeErr(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Không thể gửi khiếu nại biên nhận.",
      )
    } finally {
      setProcessing(false)
    }
  }

  const handleSubmitReview = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!h || reviewBusy) return
    setReviewErr("")
    setFlashMessage(null)
    if (stars < 1 || stars > 5) {
      setReviewErr("Vui lòng chọn số sao đánh giá (từ 1 đến 5 sao).")
      return
    }
    const cleanComment = note.trim()
    if (cleanComment.length > 1000) {
      setReviewErr("Nội dung đánh giá không được vượt quá 1000 ký tự.")
      return
    }
    setReviewBusy(true)
    try {
      const res = await createHandoverReview(h.id, {
        ratingStars: stars,
        comment: cleanComment || undefined,
      })
      setSubmittedReview(res.data)
      setFlashMessage(
        res.message || "Cảm ơn bạn đã đánh giá! Điểm uy tín của cơ sở thu mua đã được cập nhật.",
      )
    } catch (err) {
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        setReviewErr(
          err instanceof ApiError ? err.message : "Không thể gửi đánh giá giao dịch.",
        )
      } else {
        setSubmittedReview({
          reviewId: `local-${Date.now()}`,
          requestId: h.id,
          reviewerId: "local",
          reviewerDisplayName: "Bạn",
          recyclerId: "local",
          facilityName: h.recycler,
          ratingStars: stars,
          comment: cleanComment || null,
          status: "Visible",
          reportCount: 0,
          createdAt: new Date().toISOString(),
        })
        setFlashMessage("Đã lưu đánh giá sao (chế độ dự phòng ngoại tuyến).")
      }
    } finally {
      setReviewBusy(false)
    }
  }

  const handleDeleteReview = async () => {
    if (!submittedReview || reviewBusy) return
    setReviewErr("")
    setFlashMessage(null)
    setReviewBusy(true)
    try {
      if (!submittedReview.reviewId.startsWith("local-")) {
        const res = await deleteMyReview(submittedReview.reviewId)
        setFlashMessage(res.message || "Đã xóa vĩnh viễn bài đánh giá của bạn.")
      } else {
        setFlashMessage("Đã xóa bài đánh giá cục bộ.")
      }
      setSubmittedReview(null)
      setStars(0)
      setNote("")
    } catch (err) {
      setReviewErr(err instanceof ApiError ? err.message : "Không thể xóa đánh giá.")
    } finally {
      setReviewBusy(false)
    }
  }

  return (
    <div className="page flex flex-col gap-6 py-6 lg:py-8">
      <PageHead
        eyebrow="BIÊN NHẬN"
        title="Xác nhận bàn giao rác"
        body="Đối chiếu khối lượng người thu gom cân tại chỗ với những gì bạn bỏ ra. Biên nhận được lưu trữ trên hệ thống để hai bên đối chiếu giao dịch trực tiếp minh bạch."
      />

      {candidates.length > 1 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <span className="text-sm font-semibold text-ink">
            Chọn biên nhận ({candidates.length} đơn):
          </span>
          <select
            className="input min-h-11 h-12 w-full sm:max-w-md text-base sm:text-[15px]"
            value={h?.id ?? ""}
            onChange={(e) => {
              const nextId = e.target.value
              if (nextId) navigate(`/user/receipt?orderId=${encodeURIComponent(nextId)}`)
            }}
          >
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {flashMessage && (
        <div
          role="status"
          className="rounded-xl border border-brand/30 bg-mint/15 px-4 py-3 text-sm font-medium text-brand-deep"
        >
          {flashMessage}
        </div>
      )}

      {receiptInfo?.hasDeviationWarning && (
        <div className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-ink">
          <p className="font-semibold text-warn">Cảnh báo chênh lệch khối lượng:</p>
          <p className="mt-0.5 text-body">
            {receiptInfo.deviationMessage ||
              `Khối lượng thực tế lệch ${receiptInfo.deviationPercent}% so với ước tính ban đầu.`}
          </p>
        </div>
      )}

      {loadingOrder ? (
        <TableSkeleton rows={4} />
      ) : !h ? (
        <div className="card flex flex-col items-center gap-3 px-5 py-10 text-center">
          <p className="text-base font-semibold text-ink">
            Chưa có biên nhận thu gom nào đang chờ xác nhận.
          </p>
          <p className="max-w-[52ch] text-sm leading-6 text-muted">
            Khi cơ sở thu gom đến cân thực tế và phát hành biên nhận, bạn có thể bấm vào nút
            &quot;Xác nhận biên nhận&quot; từ mục Xác nhận biên nhận trong menu tài khoản, trang Lịch sử biên nhận hoặc khung Chat.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link to="/chat?newHandover=1" className="btn-primary min-h-11 px-5 text-sm font-semibold">
              Đặt lịch bàn giao trong Chat
            </Link>
            <Link to="/user/transactions" className="btn-outline min-h-11 px-5 text-sm font-semibold">
              Xem Lịch sử biên nhận
            </Link>
          </div>
        </div>
      ) : (
      <form noValidate onSubmit={openConfirmModal} className="card flex flex-col gap-5 p-5 md:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line-soft pb-4">
          <div>
            <p className="font-bold text-ink">{h.recycler}</p>
            <p className="mt-0.5 text-sm text-muted">
              {h.displayCode || h.id} · {h.date} · {h.slot} · {h.address}
            </p>
            {receiptInfo?.receiptCode && (
              <p className="mt-1 text-sm font-semibold text-brand-deep">
                Mã biên nhận: #{receiptInfo.receiptCode}
              </p>
            )}
          </div>
          {disputed || receiptInfo?.requestStatus === "Disputed" ? (
            <Status tone="wait">Đang khiếu nại</Status>
          ) : (
            <Status tone={TONE[h.status]}>{STATUS_LABEL[h.status]}</Status>
          )}
        </div>

        <Table head={["Loại rác", "Bạn bỏ ra", "Người thu gom cân", "Thành tiền"]}>
          {actual.map((a, i) => (
            <tr key={`${a.wasteId}-${i}`}>
              <Td className="font-semibold text-ink">{a.wasteName || nameOf(a.wasteId)}</Td>
              <Td className="tabular-nums text-muted">{a.estimatedKg ?? h.lines[i]?.kg ?? 0} kg</Td>
              <Td className="tabular-nums font-semibold text-ink">
                {a.kg.toLocaleString("vi-VN")} kg
              </Td>
              <Td className="tabular-nums font-semibold text-ink">
                {VND(a.kg * rowPriceOf(a, i))}
              </Td>
            </tr>
          ))}
          <tr>
            <Td className="font-bold text-ink">Tổng</Td>
            <Td className="tabular-nums text-muted">
              {actual.reduce((s, a, i) => s + (a.estimatedKg ?? h.lines[i]?.kg ?? 0), 0)} kg
            </Td>
            <Td className="tabular-nums font-bold text-ink">
              {actual.reduce((s, a) => s + a.kg, 0)} kg
            </Td>
            <Td className="tabular-nums font-bold text-brand">
              {VND(money.gross)}
            </Td>
          </tr>
        </Table>

        {receiptInfo?.scaleProofPhotoUrls && receiptInfo.scaleProofPhotoUrls.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink">
              Ảnh bàn giao &amp; bằng chứng cân từ cơ sở thu gom ({receiptInfo.scaleProofPhotoUrls.length} ảnh)
            </span>
            <div className="flex flex-wrap gap-3">
              {receiptInfo.scaleProofPhotoUrls.map((url, idx) => (
                <a
                  key={`${url}-${idx}`}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="block size-20 overflow-hidden rounded-lg border border-line bg-surface-2"
                  title={`Xem ảnh bằng chứng cân #${idx + 1}`}
                >
                  <img
                    src={url}
                    alt={`Bằng chứng cân #${idx + 1}`}
                    className="size-full object-cover"
                  />
                </a>
              ))}
            </div>
          </div>
        )}

        {differs && !confirmed && !disputed && (
          <p className="rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm leading-6 text-body">
            Khối lượng trên biên nhận khác với ước tính ban đầu do cơ sở thu gom đã cân
            thực tế kèm ảnh bằng chứng. Thành tiền được chốt theo đúng số cân trên biên
            nhận này; nếu có sai lệch, vui lòng bấm{" "}
            <strong className="text-ink">&ldquo;Sai rồi, tôi muốn khiếu nại&rdquo;</strong>.
          </p>
        )}

        {confirmErr && (
          <p
            role="alert"
            className="rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm leading-6 font-medium text-warn"
          >
            {confirmErr}
          </p>
        )}

        <div className="flex flex-wrap gap-4 border-t border-line-soft pt-4">
          <button
            type="submit"
            disabled={confirmed || disputed || processing}
            className="btn-primary min-h-11 h-12 px-6 text-sm sm:text-[15px]"
          >
            {processing
              ? "Đang xử lý..."
              : confirmed
                ? "Đã xác nhận"
                : "Xác nhận khối lượng này"}
          </button>
          {!confirmed && !disputed && (
            <button
              type="button"
              disabled={processing}
              onClick={() => {
                setShowDisputeForm((v) => !v)
                setDisputeErr("")
              }}
              className="btn-ghost min-h-11 h-12 px-5 text-sm"
            >
              Sai rồi, tôi muốn khiếu nại
            </button>
          )}
          {disputed && (
            <span className="rounded-full bg-warn/15 px-3 py-1.5 text-xs font-semibold text-warn">
              Đơn đang được khiếu nại
            </span>
          )}
          {!confirmed && !disputed && (
            <p className="self-center text-sm leading-6 text-muted">
              Xác nhận để khóa biên nhận đối chiếu và hoàn tất giao dịch này.
            </p>
          )}
        </div>
      </form>
      )}

      {h && showDisputeForm && !confirmed && !disputed && (
        <form
          noValidate
          onSubmit={(e) => void handleDisputeSubmit(e)}
          className="card flex flex-col gap-4 border-warn/40 p-5 md:p-6"
        >
          <h2 className="text-base font-bold text-ink">
            Gửi khiếu nại sai lệch biên nhận (U-11)
          </h2>
          <FormRequiredLegend />
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
            <span>
              Lý do sai lệch khối lượng / thanh toán (10–500 ký tự)
              <RequiredMark />
            </span>
            <textarea
              className="input h-auto min-h-[104px] resize-y py-2.5 text-base sm:text-[15px] leading-6"
              rows={3}
              value={disputeReason}
              onChange={(e) => {
                setDisputeReason(e.target.value)
                setDisputeErr("")
              }}
              placeholder="Ví dụ: Đồng hồ cân tại điểm thu mua hiển thị 12.5 kg nhưng biên nhận chỉ ghi 9.0 kg."
            />
          </label>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold text-ink">
              Ảnh bằng chứng mặt cân / biên lai (tùy chọn, tối đa 5 ảnh JPG/PNG/WEBP ≤ 10 MB)
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              onChange={(e) => handleDisputeFileChange(e.target.files)}
              className="block w-full text-sm text-body file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3.5 file:py-2 file:text-sm file:font-semibold file:text-ink"
            />
            {disputeFiles.length > 0 && (
              <p className="text-sm text-brand-deep">Đã chọn {disputeFiles.length} ảnh bằng chứng.</p>
            )}
          </div>
          {disputeErr && (
            <p
              role="alert"
              className="rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm leading-6 font-medium text-warn"
            >
              {disputeErr}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={processing} className="btn-primary min-h-11 px-5 text-sm sm:text-[15px]">
              {processing ? "Đang gửi..." : "Gửi phiếu khiếu nại"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowDisputeForm(false)
                setDisputeErr("")
              }}
              className="btn-ghost min-h-11 px-4 text-sm"
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {h && confirmed && (
        <section className="card flex flex-col gap-4 p-5 md:p-6">
          <h2 className="text-base font-bold text-ink">
            Đánh giá {h.recycler}
          </h2>
          <p className="text-sm leading-6 text-muted">
            Điểm của bạn quyết định cơ sở này có được đề xuất cho khu vực của bạn không (mỗi đơn
            giữ tối đa 1 đánh giá đang hiển thị trong 14 ngày; bạn có thể xóa đánh giá cũ để gửi lại
            đánh giá mới).
          </p>

          {submittedReview ? (
            <div className="rounded-xl border border-brand/25 bg-surface-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StarRatingDisplay
                  rating={submittedReview.ratingStars}
                  size="md"
                  showValue
                  valueText={`${submittedReview.ratingStars}/5 sao`}
                />
                <span className="chip bg-white text-xs text-muted">
                  Trạng thái: {REVIEW_STATUS_LABEL[submittedReview.status] ?? submittedReview.status}
                </span>
              </div>
              {submittedReview.comment && (
                <p className="mt-2 text-sm leading-6 text-body">{submittedReview.comment}</p>
              )}
              {submittedReview.status === "Hidden" && submittedReview.moderationReason && (
                <p className="mt-2 rounded-lg bg-warn/10 px-3 py-2 text-xs font-medium text-warn">
                  Lý do ẩn đánh giá: {submittedReview.moderationReason}
                </p>
              )}
              {typeof submittedReview.updatedRecyclerAverageRating === "number" && (
                <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-muted">
                  <span>Điểm uy tín mới của cơ sở:</span>
                  <StarRatingBadge
                    rating={submittedReview.updatedRecyclerAverageRating}
                    decimals={2}
                    className="text-amber-700"
                  />
                  <span>({submittedReview.updatedRecyclerTotalReviews ?? 1} đánh giá)</span>
                </p>
              )}
              {reviewErr && (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm leading-6 font-medium text-warn"
                >
                  {reviewErr}
                </p>
              )}
              <div className="mt-3">
                {submittedReview.status === "Hidden" ? (
                  <p className="text-xs leading-5 text-muted">
                    Đánh giá đã bị quản trị viên ẩn do vi phạm tiêu chuẩn cộng đồng nên không thể tự xóa để đăng lại (BR-RVW-03).
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={reviewBusy}
                    onClick={() => void handleDeleteReview()}
                    className="btn-ghost min-h-11 px-4 text-sm text-warn"
                  >
                    {reviewBusy ? "Đang xóa..." : "Xóa đánh giá này (để gửi đánh giá mới)"}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form noValidate onSubmit={(e) => void handleSubmitReview(e)} className="flex flex-col gap-4">
              <div>
                <p className="mb-2 text-sm font-semibold text-ink">
                  Chọn mức độ hài lòng (1 – 5 sao)
                  <RequiredMark />
                </p>
                <StarRatingInput
                  value={stars}
                  onChange={(n) => {
                    setStars(n)
                    setReviewErr("")
                  }}
                  disabled={reviewBusy}
                  ariaLabel="Chấm điểm cơ sở thu mua"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">Nhận xét / góp ý (không bắt buộc)</span>
                  <span className="text-xs sm:text-sm text-muted">{note.trim().length}/1000 ký tự</span>
                </div>
                <textarea
                  className="input h-auto min-h-[104px] resize-y py-3 text-base sm:text-[15px] leading-6"
                  rows={3}
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value)
                    setReviewErr("")
                  }}
                  placeholder="Ghi lại điều gì tốt, hoặc điều gì nên sửa. Cụ thể thì cơ sở sửa được."
                />
              </div>

              {reviewErr && (
                <p
                  role="alert"
                  className="rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm leading-6 font-medium text-warn"
                >
                  {reviewErr}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="submit"
                  disabled={reviewBusy}
                  className="btn-primary min-h-11 h-12 px-6 text-sm sm:text-[15px]"
                >
                  {reviewBusy ? "Đang gửi..." : "Gửi đánh giá"}
                </button>
                {stars > 0 && (
                  <p className="text-sm leading-6 text-muted">
                    {stars === 5
                      ? "Cảm ơn bạn, đánh giá này giúp khu vực của bạn."
                      : "Cảm ơn bạn, chúng tôi sẽ xem lại điểm thấp."}
                  </p>
                )}
              </div>
            </form>
          )}
          <div className="border-t border-line-soft pt-3">
            <Link
              to={`/feedback?orderId=${encodeURIComponent(h.id)}`}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-warn hover:underline"
            >
              Phát sinh sự cố sau bàn giao? Gửi khiếu nại giao dịch (trong 7 ngày) →
            </Link>
          </div>
        </section>
      )}

      {showConfirmModal && h && !confirmed && !disputed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-receipt-modal-title"
          onClick={() => {
            if (!processing) setShowConfirmModal(false)
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-line/80 bg-surface-2/95 p-1.5 shadow-2xl"
          >
            <div className="flex flex-col gap-4 rounded-2xl border border-line-soft bg-white p-5 md:p-6">
              <div className="flex items-start justify-between gap-3 border-b border-line-soft pb-3.5">
                <div className="min-w-0">
                  <p className="eyebrow">XEM LẠI BIÊN NHẬN</p>
                  <h2 id="confirm-receipt-modal-title" className="mt-1 text-lg font-bold text-ink">
                    Xem lại &amp; Xác nhận biên nhận
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    {h.displayCode || h.id}
                    {receiptInfo?.receiptCode ? ` · Biên nhận #${receiptInfo.receiptCode}` : ""} ·{" "}
                    <b className="text-ink">{h.recycler}</b>
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {h.date} · {h.slot} · {h.address}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => setShowConfirmModal(false)}
                  aria-label="Đóng hộp thoại xác nhận biên nhận"
                  className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-muted transition-colors hover:bg-surface-3 hover:text-ink"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              {(receiptInfo?.hasDeviationWarning || differs) && (
                <div className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-ink">
                  <p className="font-semibold text-warn">Lưu ý chênh lệch khối lượng</p>
                  <p className="mt-0.5 text-body">
                    {receiptInfo?.deviationMessage ||
                      "Khối lượng cơ sở cân thực tế có chênh lệch so với ước tính ban đầu. Vui lòng kiểm tra kỹ bảng đối chiếu bên dưới trước khi bấm đồng ý."}
                  </p>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line-soft bg-surface-2 text-xs font-semibold text-muted uppercase">
                    <tr>
                      <th className="px-3.5 py-2.5">Loại rác</th>
                      <th className="px-3.5 py-2.5 text-right">Ước tính</th>
                      <th className="px-3.5 py-2.5 text-right">Thực cân</th>
                      <th className="px-3.5 py-2.5 text-right">Đơn giá</th>
                      <th className="px-3.5 py-2.5 text-right">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {actual.map((a, i) => {
                      const unitPrice = rowPriceOf(a, i)
                      return (
                        <tr key={`modal-${a.wasteId}-${i}`}>
                          <td className="px-3.5 py-2.5 font-semibold text-ink">
                            {a.wasteName || nameOf(a.wasteId)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums text-muted">
                            {a.estimatedKg ?? h.lines[i]?.kg ?? 0} kg
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-ink">
                            {a.kg.toLocaleString("vi-VN")} kg
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums text-body">
                            {VND(unitPrice)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-ink">
                            {VND(a.kg * unitPrice)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot className="border-t border-line bg-surface-2/70">
                    <tr>
                      <td className="px-3.5 py-3 font-bold text-ink">Tổng cộng</td>
                      <td className="px-3.5 py-3 text-right tabular-nums text-muted">
                        {actual.reduce((s, a, i) => s + (a.estimatedKg ?? h.lines[i]?.kg ?? 0), 0)} kg
                      </td>
                      <td className="px-3.5 py-3 text-right tabular-nums font-bold text-ink">
                        {actual.reduce((s, a) => s + a.kg, 0).toLocaleString("vi-VN")} kg
                      </td>
                      <td className="px-3.5 py-3" />
                      <td className="px-3.5 py-3 text-right tabular-nums font-bold text-brand">
                        {VND(money.gross)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {typeof receiptInfo?.points === "number" && receiptInfo.points > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-brand/25 bg-mint/15 px-4 py-2.5 text-sm">
                  <span className="font-medium text-ink">Điểm Xanh dự kiến được cộng</span>
                  <span className="font-bold tabular-nums text-brand-deep">
                    +{receiptInfo.points.toLocaleString("vi-VN")} điểm
                  </span>
                </div>
              )}

              {receiptInfo?.scaleProofPhotoUrls && receiptInfo.scaleProofPhotoUrls.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold tracking-wide text-muted uppercase">
                    Ảnh bằng chứng cân ({receiptInfo.scaleProofPhotoUrls.length} ảnh — bấm để phóng to)
                  </span>
                  <div className="flex flex-wrap gap-2.5">
                    {receiptInfo.scaleProofPhotoUrls.map((url, idx) => (
                      <a
                        key={`modal-proof-${url}-${idx}`}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="block size-16 overflow-hidden rounded-lg border border-line bg-surface-2 transition-opacity hover:opacity-85"
                        title={`Xem ảnh bằng chứng cân #${idx + 1}`}
                      >
                        <img
                          src={url}
                          alt={`Bằng chứng cân #${idx + 1}`}
                          className="size-full object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <p className="rounded-xl border border-line bg-surface-2/80 px-4 py-3 text-xs leading-5 text-body">
                Sau khi bấm <strong className="text-ink">Đồng ý &amp; Xác nhận biên nhận</strong>, biên nhận sẽ được khóa vĩnh viễn, đơn chuyển sang trạng thái hoàn tất và Điểm Xanh sẽ được cộng vào tài khoản. Nếu số cân chưa đúng, hãy đóng popup và chọn <em>Sai rồi, tôi muốn khiếu nại</em>.
              </p>

              {confirmErr && (
                <p
                  role="alert"
                  className="rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm leading-6 font-medium text-warn"
                >
                  {confirmErr}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line-soft pt-3.5">
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => setShowConfirmModal(false)}
                  className="btn-ghost min-h-11 px-4 text-sm font-semibold"
                >
                  Quay lại kiểm tra
                </button>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => void executeConfirmReceipt()}
                  className="btn-primary min-h-11 px-5 text-sm font-semibold"
                >
                  {processing ? "Đang xác nhận..." : "Đồng ý & Xác nhận biên nhận"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

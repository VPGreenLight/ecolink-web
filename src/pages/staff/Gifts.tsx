import { useEffect, useState } from "react"
import { PageHead, Field, FormRequiredLegend, Status, Table, Td } from "@/components/Portal"
import SearchFilterBar from "@/components/SearchFilterBar"
import PaginationBar, { FIXED_PAGE_SIZE } from "@/components/PaginationBar"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { GIFTS, type Gift } from "@/data/ops"
import { ApiError } from "@/lib/api"
import { initApiLoading, isSsrSmokeTest } from "@/lib/hydration"
import { hasLiveBackendAuth } from "@/lib/session"
import {
  createStaffGift,
  fetchStaffGifts,
  fetchStaffRedemptions,
  fulfillStaffRedemption,
  importGiftVouchers,
  restockStaffGift,
  setStaffGiftStatus,
  updateStaffGift,
  uploadStaffGiftImage,
  type GiftItemDto,
  type RedemptionDto,
} from "@/lib/gamificationApi"

const PRESET_REWARD_IMAGES = [
  { label: "Voucher 10%", url: "/assets/rewards/coupon10.jpg" },
  { label: "Bộ kit cây xanh", url: "/assets/rewards/kit.jpg" },
  { label: "Túi vải canvas", url: "/assets/rewards/bag.jpg" },
  { label: "Ly thủy tinh", url: "/assets/rewards/glasses.jpg" },
  { label: "Hạt giống / cây", url: "/assets/rewards/seedling.jpg" },
  { label: "Thùng phân loại / ép", url: "/assets/rewards/compactor.jpg" },
  { label: "Bộ nồi cao cấp", url: "/assets/rewards/grand-cookware.jpg" },
  { label: "Xe điện xanh", url: "/assets/rewards/grand-scooter.jpg" },
  { label: "Chuyến du lịch xanh", url: "/assets/rewards/grand-trip.jpg" },
]

/** S-10 Quản lý kho quà tặng & xử lý đơn đổi quà. */
export default function Gifts() {
  const [liveMode] = useState(() => !isSsrSmokeTest())
  const [offlineList, setOfflineList] = useState<Gift[]>(GIFTS)
  const [liveGifts, setLiveGifts] = useState<GiftItemDto[]>([])
  const [giftsTotal, setGiftsTotal] = useState(0)
  const [giftSearch, setGiftSearch] = useState("")
  const debouncedGiftSearch = useDebouncedValue(giftSearch, 300)
  const [giftTypeFilter, setGiftTypeFilter] = useState("")
  const [giftPage, setGiftPage] = useState(1)
  const giftPageSize = FIXED_PAGE_SIZE

  const [redemptions, setRedemptions] = useState<RedemptionDto[]>([])
  const [redTotal, setRedTotal] = useState(0)
  const [redSearch, setRedSearch] = useState("")
  const debouncedRedSearch = useDebouncedValue(redSearch, 300)
  const [redStatusFilter, setRedStatusFilter] = useState("")
  const [redPage, setRedPage] = useState(1)
  const redPageSize = FIXED_PAGE_SIZE

  const [loading, setLoading] = useState(() => initApiLoading(true))

  const [name, setName] = useState("")
  const [giftType, setGiftType] = useState<"Physical" | "Voucher">("Physical")
  const [cost, setCost] = useState(200)
  const [stock, setStock] = useState(20)
  const [description, setDescription] = useState("")
  const [imageUrl, setImageUrl] = useState("/assets/rewards/bag.jpg")
  const [uploadingImg, setUploadingImg] = useState(false)
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState("")
  const [formErr, setFormErr] = useState("")
  const [actionErr, setActionErr] = useState("")

  // Modal sửa đầy đủ thông tin quà (PUT /api/v1/staff/gifts/{id})
  const [editGift, setEditGift] = useState<GiftItemDto | null>(null)
  const [editName, setEditName] = useState("")
  const [editType, setEditType] = useState<"Physical" | "Voucher">("Physical")
  const [editPoints, setEditPoints] = useState(200)
  const [editDesc, setEditDesc] = useState("")
  const [editImgUrl, setEditImgUrl] = useState("")
  const [uploadingEditImg, setUploadingEditImg] = useState(false)
  const [editErr, setEditErr] = useState("")
  const [savingEdit, setSavingEdit] = useState(false)

  // Modal nhập kho / mã E-Voucher (POST /vouchers/import hoặc /restock)
  const [restockGift, setRestockGift] = useState<GiftItemDto | null>(null)
  const [restockQty, setRestockQty] = useState(10)
  const [voucherCodesText, setVoucherCodesText] = useState("")
  const [restockErr, setRestockErr] = useState("")
  const [savingRestock, setSavingRestock] = useState(false)

  // Modal xác nhận hủy đơn đổi quà & hoàn điểm
  const [cancelRedTarget, setCancelRedTarget] = useState<RedemptionDto | null>(null)
  const [cancelRedReason, setCancelRedReason] = useState("Nhân viên hủy đơn và hoàn điểm")
  const [cancelRedErr, setCancelRedErr] = useState("")
  const [savingCancelRed, setSavingCancelRed] = useState(false)

  const loadGifts = async () => {
    setLoading(true)
    try {
      const gRes = await fetchStaffGifts({
        type: giftTypeFilter || undefined,
        search: debouncedGiftSearch.trim() || undefined,
        page: giftPage,
        pageSize: giftPageSize,
      })
      if (gRes.data?.items) {
        setLiveGifts(gRes.data.items)
        setGiftsTotal(gRes.data.totalCount ?? gRes.data.items.length)
      }
    } catch {
      // Giữ trạng thái hiện tại
    } finally {
      setLoading(false)
    }
  }

  const loadRedemptions = async () => {
    try {
      const rRes = await fetchStaffRedemptions({
        status: redStatusFilter || undefined,
        search: debouncedRedSearch.trim() || undefined,
        page: redPage,
        pageSize: redPageSize,
      })
      if (rRes.data?.items) {
        setRedemptions(rRes.data.items)
        setRedTotal(rRes.data.totalCount ?? rRes.data.items.length)
      }
    } catch {
      // Giữ trạng thái hiện tại
    }
  }

  const loadAll = async () => {
    await Promise.all([loadGifts(), loadRedemptions()])
  }

  useEffect(() => {
    if (liveMode) void loadGifts()
  }, [liveMode, giftTypeFilter, debouncedGiftSearch, giftPage, giftPageSize])

  useEffect(() => {
    if (liveMode) void loadRedemptions()
  }, [liveMode, redStatusFilter, debouncedRedSearch, redPage, redPageSize])

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormErr("")
    setActionErr("")
    setFlash("")

    const cleanName = name.trim()
    const cleanDesc = description.trim()
    const cleanImg = imageUrl.trim()

    if (cleanName.length < 2 || cleanName.length > 150) {
      setFormErr("Tên quà tặng phải từ 2 đến 150 ký tự.")
      return
    }
    if (!Number.isInteger(cost) || cost < 0) {
      setFormErr("Điểm đổi quà phải là số nguyên không âm (>= 0).")
      return
    }
    if (!Number.isInteger(stock) || stock < 0) {
      setFormErr("Số lượng tồn kho phải là số nguyên không âm (>= 0).")
      return
    }

    if (!liveMode && !hasLiveBackendAuth()) {
      const id = `g-${Date.now().toString(36)}`
      setOfflineList((ls) => [
        ...ls,
        { id, name: cleanName, cost, stock, kind: "gift", active: true },
      ])
      setName("")
      setFlash(`Đã thêm ${cleanName}. Người dùng thấy nó ngay ở trang đổi thưởng.`)
      return
    }

    if (cleanDesc.length > 5000) {
      setFormErr("Mô tả quà tặng không được vượt quá 5000 ký tự.")
      return
    }
    if (!cleanImg) {
      setFormErr("Vui lòng nhập URL ảnh hoặc tải ảnh quà tặng lên.")
      return
    }

    if (busy) return
    setBusy(true)
    try {
      await createStaffGift({
        name: cleanName,
        type: giftType,
        description: cleanDesc || null,
        imageUrl: cleanImg,
        pointsRequired: cost,
        stockQuantity: stock,
      })
      setName("")
      setDescription("")
      setImageUrl("")
      setFlash("Đã thêm quà vào kho.")
      await loadAll()
    } catch (err) {
      setFormErr(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Không thể thêm quà.")
    } finally {
      setBusy(false)
    }
  }

  const updateOffline = (id: string, patch: Partial<Gift>) =>
    setOfflineList((ls) => ls.map((g) => (g.id === id ? { ...g, ...patch } : g)))

  const removeOffline = (id: string) => {
    setOfflineList((ls) => ls.filter((g) => g.id !== id))
    setFlash("Đã xoá món quà khỏi kho.")
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        eyebrow="KHO QUÀ"
        title="Quà tặng và voucher"
        body="Quản lý vật phẩm đổi thưởng, bổ sung tồn kho / lô mã E-Voucher và xác nhận bàn giao đơn đổi quà."
      />

      <form onSubmit={(e) => void add(e)} noValidate className="card flex flex-col gap-5 p-5 md:p-6">
        <FormRequiredLegend />
        <div className="grid gap-5 sm:grid-cols-[2fr_1fr_1fr]">
          <Field label="Tên quà" required>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Bộ dụng cụ thu gom gia đình"
            />
          </Field>
          <Field label="Điểm đổi" required>
            <input
              className="input tabular-nums"
              type="number"
              min={0}
              step={10}
              value={cost}
              onChange={(e) => setCost(Number(e.target.value))}
            />
          </Field>
          <Field label="Tồn kho" required>
            <input
              className="input tabular-nums"
              type="number"
              min={0}
              value={stock}
              onChange={(e) => setStock(Number(e.target.value))}
            />
          </Field>
        </div>

        {liveMode && (
          <div className="flex flex-col gap-4">
            <div className="grid gap-5 sm:grid-cols-3">
              <Field label="Loại quà" required>
                <select
                  className="input"
                  value={giftType}
                  onChange={(e) =>
                    setGiftType(e.target.value === "Voucher" ? "Voucher" : "Physical")
                  }
                >
                  <option value="Physical">Quà vật lý (Physical)</option>
                  <option value="Voucher">E-Voucher</option>
                </select>
              </Field>
              <Field label="Mô tả ngắn (tuỳ chọn)">
                <input
                  className="input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Điều kiện sử dụng / chi tiết quà"
                />
              </Field>
              <Field label="Nguồn ảnh (URL hoặc tải lên R2)" required>
                <div className="flex items-center gap-2">
                  <input
                    className="input min-w-0 flex-1"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="/assets/rewards/bag.jpg"
                  />
                  <label className="btn-outline h-10 shrink-0 cursor-pointer px-3 text-xs flex items-center">
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ""
                        if (!file) return
                        setFormErr("")
                        setFlash("")
                        const validType =
                          /^image\/(jpeg|jpg|png|webp)$/i.test(file.type) ||
                          /\.(jpe?g|png|webp)$/i.test(file.name)
                        if (!validType) {
                          setFormErr(`Tệp "${file.name}" không phải ảnh JPG, PNG hoặc WEBP hợp lệ.`)
                          return
                        }
                        if (file.size > 5 * 1024 * 1024) {
                          setFormErr(`Ảnh "${file.name}" vượt quá dung lượng tối đa 5 MB.`)
                          return
                        }
                        setUploadingImg(true)
                        try {
                          const upRes = await uploadStaffGiftImage(file)
                          if (upRes.data?.fileUrl) {
                            setImageUrl(upRes.data.fileUrl)
                            setFlash("Đã tải ảnh quà tặng lên hệ thống.")
                          }
                        } catch (err) {
                          setFormErr(err instanceof Error ? err.message : "Tải ảnh thất bại.")
                        } finally {
                          setUploadingImg(false)
                        }
                      }}
                    />
                    {uploadingImg ? "Đang tải..." : "Tải ảnh"}
                  </label>
                </div>
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line-soft bg-surface p-3">
              {imageUrl.trim() && (
                <img
                  src={imageUrl.trim()}
                  alt="Xem trước ảnh quà"
                  className="size-12 shrink-0 rounded-lg border border-line object-cover"
                />
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted mr-1">Chọn nhanh ảnh mẫu:</span>
                {PRESET_REWARD_IMAGES.map((img) => (
                  <button
                    key={img.url}
                    type="button"
                    onClick={() => setImageUrl(img.url)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      imageUrl.trim() === img.url
                        ? "border-brand bg-brand/10 text-brand-deep"
                        : "border-line bg-white text-body hover:bg-surface-2"
                    }`}
                  >
                    {img.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {formErr && (
          <p
            role="alert"
            className="rounded-xl border border-warn/35 bg-warn/10 px-4 py-2.5 text-[13px] font-medium text-warn"
          >
            {formErr}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-4 border-t border-line-soft pt-4">
          <button type="submit" disabled={busy} className="btn-primary h-11 px-6">
            {busy ? "Đang thêm..." : "Thêm vào kho"}
          </button>
          {flash && (
            <p role="status" className="text-[13px] font-semibold text-brand">
              {flash}
            </p>
          )}
        </div>
      </form>

      {actionErr && (
        <p
          role="alert"
          className="rounded-xl border border-warn/35 bg-warn/10 px-4 py-2.5 text-[13px] font-medium text-warn"
        >
          {actionErr}
        </p>
      )}

      {liveMode ? (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-bold text-ink">
              Danh mục kho quà ({giftsTotal.toLocaleString("vi-VN")})
            </h2>
            <SearchFilterBar
              label="Tìm quà trong kho"
              value={giftSearch}
              onChange={(v) => {
                setGiftSearch(v)
                setGiftPage(1)
              }}
              placeholder="Tên quà tặng hoặc voucher..."
              totalCount={giftsTotal}
              countLabel="món quà"
            >
              <select
                className="input h-9 text-xs"
                value={giftTypeFilter}
                onChange={(e) => {
                  setGiftTypeFilter(e.target.value)
                  setGiftPage(1)
                }}
                aria-label="Lọc theo loại quà"
              >
                <option value="">Tất cả loại</option>
                <option value="Physical">Quà vật lý</option>
                <option value="Voucher">E-Voucher</option>
              </select>
            </SearchFilterBar>
            {loading && liveGifts.length === 0 ? (
              <p className="text-sm text-muted">Đang tải kho quà...</p>
            ) : (
              <>
                <ul className="flex flex-col gap-3 md:hidden">
                  {liveGifts.map((g) => {
                    const active = g.status === "ACTIVE"
                    return (
                      <li key={g.id} className="card flex flex-col gap-3 p-4">
                        <div className="flex items-start gap-3">
                          {g.imageUrl ? (
                            <img
                              src={g.imageUrl}
                              alt={g.name}
                              className="size-12 shrink-0 rounded-lg border border-line object-cover"
                            />
                          ) : (
                            <span className="grid size-12 shrink-0 place-items-center rounded-lg border border-dashed border-line text-[10px] text-muted">
                              Trống
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-bold leading-snug text-ink break-words">{g.name}</p>
                              <Status tone={active ? "ok" : "off"}>
                                {active ? "Đang mở" : "Đang ẩn"}
                              </Status>
                            </div>
                            <p className="mt-0.5 text-xs text-muted">
                              {g.type === "Voucher" ? "E-Voucher" : "Quà vật lý"} · Tồn kho:{" "}
                              <strong className="tabular-nums text-ink">
                                {g.stockQuantity.toLocaleString("vi-VN")}
                              </strong>
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <label className="flex items-center gap-2 text-xs font-semibold text-ink">
                            <span>Điểm đổi:</span>
                            <input
                              className="input h-9 w-24 tabular-nums"
                              type="number"
                              min={0}
                              value={g.pointsRequired}
                              onChange={(e) => {
                                const nextPts = Number(e.target.value)
                                setLiveGifts((prev) =>
                                  prev.map((x) =>
                                    x.id === g.id ? { ...x, pointsRequired: nextPts } : x,
                                  ),
                                )
                              }}
                              aria-label={`Điểm đổi của ${g.name}`}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={async () => {
                              setActionErr("")
                              if (!Number.isInteger(g.pointsRequired) || g.pointsRequired < 0) {
                                setActionErr(`Điểm đổi của "${g.name}" phải lớn hơn hoặc bằng 0.`)
                                return
                              }
                              try {
                                await updateStaffGift(g.id, {
                                  name: g.name,
                                  type: g.type === "Voucher" ? "Voucher" : "Physical",
                                  description: g.description,
                                  imageUrl: g.imageUrl,
                                  pointsRequired: g.pointsRequired,
                                  stockQuantity: g.stockQuantity,
                                })
                                setFlash(`Đã cập nhật điểm đổi cho "${g.name}".`)
                                await loadAll()
                              } catch (err) {
                                setActionErr(err instanceof Error ? err.message : "Cập nhật thất bại.")
                              }
                            }}
                            className="text-xs font-semibold text-brand-deep hover:underline"
                          >
                            Lưu giá
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-3 border-t border-line-soft pt-2.5 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => {
                              setEditGift(g)
                              setEditName(g.name)
                              setEditType(g.type === "Voucher" ? "Voucher" : "Physical")
                              setEditPoints(g.pointsRequired)
                              setEditDesc(g.description ?? "")
                              setEditImgUrl(g.imageUrl ?? "")
                              setEditErr("")
                            }}
                            className="text-ink hover:underline"
                          >
                            Sửa chi tiết
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRestockGift(g)
                              setRestockQty(10)
                              setVoucherCodesText("")
                              setRestockErr("")
                            }}
                            className="text-brand hover:underline"
                          >
                            {g.type === "Voucher" ? "Nhập mã / kho" : "Nhập thêm kho"}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await setStaffGiftStatus(g.id, active ? "INACTIVE" : "ACTIVE")
                                setFlash(`Đã ${active ? "ẩn" : "mở"} quà "${g.name}".`)
                                await loadAll()
                              } catch (err) {
                                setActionErr(err instanceof Error ? err.message : "Đổi trạng thái thất bại.")
                              }
                            }}
                            className="text-muted hover:text-ink"
                          >
                            {active ? "Ẩn" : "Mở"}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
                <div className="hidden md:block">
                <Table head={["Ảnh", "Quà", "Loại", "Điểm đổi", "Tồn kho", "Trạng thái", "Thao tác"]}>
                  {liveGifts.map((g) => {
                    const active = g.status === "ACTIVE"
                    return (
                      <tr key={g.id}>
                        <Td>
                          {g.imageUrl ? (
                            <img
                              src={g.imageUrl}
                              alt={g.name}
                              className="size-10 rounded-lg border border-line object-cover"
                            />
                          ) : (
                            <span className="grid size-10 place-items-center rounded-lg border border-dashed border-line text-[10px] text-muted">
                              Trống
                            </span>
                          )}
                        </Td>
                        <Td className="font-semibold text-ink">{g.name}</Td>
                      <Td className="whitespace-nowrap">
                        {g.type === "Voucher" ? "E-Voucher" : "Quà vật lý"}
                      </Td>
                      <Td>
                        <input
                          className="input h-9 w-24 tabular-nums"
                          type="number"
                          min={0}
                          value={g.pointsRequired}
                          onChange={(e) => {
                            const nextPts = Number(e.target.value)
                            setLiveGifts((prev) =>
                              prev.map((x) =>
                                x.id === g.id ? { ...x, pointsRequired: nextPts } : x,
                              ),
                            )
                          }}
                          aria-label={`Điểm đổi của ${g.name}`}
                        />
                      </Td>
                      <Td className="tabular-nums font-semibold text-ink">
                        {g.stockQuantity.toLocaleString("vi-VN")}
                      </Td>
                      <Td>
                        <Status tone={active ? "ok" : "off"}>
                          {active ? "Đang mở" : "Đang ẩn"}
                        </Status>
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-2.5 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={async () => {
                              setActionErr("")
                              if (!Number.isInteger(g.pointsRequired) || g.pointsRequired < 0) {
                                setActionErr(`Điểm đổi của "${g.name}" phải lớn hơn hoặc bằng 0.`)
                                return
                              }
                              try {
                                await updateStaffGift(g.id, {
                                  name: g.name,
                                  type: g.type === "Voucher" ? "Voucher" : "Physical",
                                  description: g.description,
                                  imageUrl: g.imageUrl,
                                  pointsRequired: g.pointsRequired,
                                  stockQuantity: g.stockQuantity,
                                })
                                setFlash(`Đã cập nhật điểm đổi cho "${g.name}".`)
                                await loadAll()
                              } catch (err) {
                                setActionErr(err instanceof Error ? err.message : "Cập nhật thất bại.")
                              }
                            }}
                            className="text-brand-deep hover:underline"
                          >
                            Lưu giá
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditGift(g)
                              setEditName(g.name)
                              setEditType(g.type === "Voucher" ? "Voucher" : "Physical")
                              setEditPoints(g.pointsRequired)
                              setEditDesc(g.description ?? "")
                              setEditImgUrl(g.imageUrl ?? "")
                              setEditErr("")
                            }}
                            className="text-ink hover:underline"
                          >
                            Sửa chi tiết
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRestockGift(g)
                              setRestockQty(10)
                              setVoucherCodesText("")
                              setRestockErr("")
                            }}
                            className="text-brand hover:underline"
                          >
                            {g.type === "Voucher" ? "Nhập mã / kho" : "Nhập thêm kho"}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await setStaffGiftStatus(g.id, active ? "INACTIVE" : "ACTIVE")
                                setFlash(
                                  `Đã ${active ? "ẩn" : "mở"} quà "${g.name}".`,
                                )
                                await loadAll()
                              } catch (err) {
                                setActionErr(err instanceof Error ? err.message : "Đổi trạng thái thất bại.")
                              }
                            }}
                            className="text-muted hover:text-ink"
                          >
                            {active ? "Ẩn" : "Mở"}
                          </button>
                        </div>
                      </Td>
                    </tr>
                  )
                })}
              </Table>
              </div>
              <PaginationBar
                page={giftPage}
                pageSize={giftPageSize}
                totalCount={giftsTotal}
                onPageChange={setGiftPage}
                itemLabel="món quà"
              />
              </>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="text-base font-bold text-ink">
              Đơn đổi quà của người dùng ({redTotal.toLocaleString("vi-VN")})
            </h2>
            <SearchFilterBar
              label="Tìm đơn đổi quà"
              value={redSearch}
              onChange={(v) => {
                setRedSearch(v)
                setRedPage(1)
              }}
              placeholder="Mã đơn RDM-..., mã voucher hoặc tên người đổi..."
              totalCount={redTotal}
              countLabel="đơn đổi quà"
            >
              <select
                className="input h-9 text-xs"
                value={redStatusFilter}
                onChange={(e) => {
                  setRedStatusFilter(e.target.value)
                  setRedPage(1)
                }}
                aria-label="Lọc trạng thái đơn đổi quà"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="Pending">Chờ giao (Pending)</option>
                <option value="Redeemed">Đã cấp mã (Redeemed)</option>
                <option value="Delivered">Đã giao (Delivered)</option>
                <option value="Cancelled">Đã hủy (Cancelled)</option>
              </select>
            </SearchFilterBar>
            <ul className="flex flex-col gap-3 md:hidden">
              {redemptions.map((r) => {
                const actionable = r.status === "Pending" || r.status === "Redeemed"
                return (
                  <li key={r.id} className="card flex flex-col gap-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="font-mono text-xs text-muted">{r.redemptionCode}</span>
                        <p className="mt-0.5 font-bold text-ink break-words">{r.gift?.name}</p>
                        <p className="text-xs text-muted">{r.userName || "Thành viên"}</p>
                      </div>
                      <Status
                        tone={
                          r.status === "Delivered"
                            ? "ok"
                            : r.status === "Pending" || r.status === "Redeemed"
                              ? "wait"
                              : "off"
                        }
                      >
                        {r.status}
                      </Status>
                    </div>
                    <p className="text-xs text-body break-words">
                      {r.voucherCode || r.deliveryAddress || "—"}
                    </p>
                    {actionable && (
                      <div className="flex flex-wrap gap-3 border-t border-line-soft pt-2.5 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await fulfillStaffRedemption(r.id, { action: "Fulfill" })
                              setFlash(`Đã xác nhận bàn giao đơn ${r.redemptionCode}.`)
                              await loadAll()
                            } catch (err) {
                              setActionErr(err instanceof Error ? err.message : "Xử lý thất bại.")
                            }
                          }}
                          className="text-brand hover:underline"
                        >
                          Đã giao
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelRedTarget(r)
                            setCancelRedReason("Nhân viên hủy đơn và hoàn điểm")
                            setCancelRedErr("")
                          }}
                          className="text-warn hover:underline"
                        >
                          Hủy &amp; hoàn điểm
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            <div className="hidden md:block">
            <Table head={["Mã đơn", "Người đổi", "Quà tặng", "Giao nhận / Mã", "Trạng thái", "Xử lý"]}>
              {redemptions.map((r) => {
                const actionable = r.status === "Pending" || r.status === "Redeemed"
                return (
                  <tr key={r.id}>
                    <Td className="font-mono text-xs whitespace-nowrap">{r.redemptionCode}</Td>
                    <Td>{r.userName || "Thành viên"}</Td>
                    <Td className="font-semibold text-ink">{r.gift?.name}</Td>
                    <Td className="max-w-[220px] truncate text-xs">
                      {r.voucherCode || r.deliveryAddress || "—"}
                    </Td>
                    <Td>
                      <Status
                        tone={
                          r.status === "Delivered"
                            ? "ok"
                            : r.status === "Pending" || r.status === "Redeemed"
                              ? "wait"
                              : "off"
                        }
                      >
                        {r.status}
                      </Status>
                    </Td>
                    <Td>
                      {actionable ? (
                        <div className="flex gap-2.5 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await fulfillStaffRedemption(r.id, { action: "Fulfill" })
                                setFlash(`Đã xác nhận bàn giao đơn ${r.redemptionCode}.`)
                                await loadAll()
                              } catch (err) {
                                setActionErr(err instanceof Error ? err.message : "Xử lý thất bại.")
                              }
                            }}
                            className="text-brand hover:underline"
                          >
                            Đã giao
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCancelRedTarget(r)
                              setCancelRedReason("Nhân viên hủy đơn và hoàn điểm")
                              setCancelRedErr("")
                            }}
                            className="text-warn hover:underline"
                          >
                            Hủy &amp; hoàn điểm
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </Td>
                  </tr>
                )
              })}
            </Table>
            </div>
            <PaginationBar
              page={redPage}
              pageSize={redPageSize}
              totalCount={redTotal}
              onPageChange={setRedPage}
              itemLabel="đơn đổi quà"
            />
          </section>
        </>
      ) : (
        <>
        <ul className="flex flex-col gap-3 md:hidden">
          {offlineList.map((g) => (
            <li key={g.id} className="card flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-ink break-words">{g.name}</p>
                  <p className="text-xs text-muted">
                    {g.kind === "voucher" ? "Voucher" : "Quà vật lý"}
                  </p>
                </div>
                <Status tone={g.active ? "ok" : "off"}>
                  {g.active ? "Đang mở" : "Đang ẩn"}
                </Status>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 font-semibold text-ink">
                  <span>Điểm:</span>
                  <input
                    className="input h-9 w-24 tabular-nums"
                    type="number"
                    min={0}
                    step={500}
                    value={g.cost}
                    onChange={(e) => updateOffline(g.id, { cost: Number(e.target.value) })}
                    aria-label={`Điểm đổi của ${g.name}`}
                  />
                </label>
                {g.stock === null ? (
                  <span className="text-muted">Không giới hạn</span>
                ) : (
                  <label className="flex items-center gap-1.5 font-semibold text-ink">
                    <span>Tồn:</span>
                    <input
                      className="input h-9 w-20 tabular-nums"
                      type="number"
                      min={0}
                      value={g.stock}
                      onChange={(e) => updateOffline(g.id, { stock: Number(e.target.value) })}
                      aria-label={`Tồn kho của ${g.name}`}
                    />
                  </label>
                )}
              </div>
              <div className="flex gap-3 border-t border-line-soft pt-2.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => updateOffline(g.id, { active: !g.active })}
                  className="text-brand hover:text-brand-deep"
                >
                  {g.active ? "Ẩn" : "Hiện"}
                </button>
                <button
                  type="button"
                  onClick={() => removeOffline(g.id)}
                  className="text-warn hover:underline"
                >
                  Xoá
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden md:block">
        <Table head={["Quà", "Loại", "Điểm", "Tồn kho", "Trạng thái", ""]}>
          {offlineList.map((g) => (
            <tr key={g.id}>
              <Td className="font-semibold text-ink">{g.name}</Td>
              <Td className="whitespace-nowrap">
                {g.kind === "voucher" ? "Voucher" : "Quà vật lý"}
              </Td>
              <Td>
                <input
                  className="input h-9 w-28 tabular-nums"
                  type="number"
                  min={0}
                  step={500}
                  value={g.cost}
                  onChange={(e) => updateOffline(g.id, { cost: Number(e.target.value) })}
                  aria-label={`Điểm đổi của ${g.name}`}
                />
              </Td>
              <Td>
                {g.stock === null ? (
                  <span className="text-[13px] text-muted">Không giới hạn</span>
                ) : (
                  <input
                    className="input h-9 w-24 tabular-nums"
                    type="number"
                    min={0}
                    value={g.stock}
                    onChange={(e) => updateOffline(g.id, { stock: Number(e.target.value) })}
                    aria-label={`Tồn kho của ${g.name}`}
                  />
                )}
              </Td>
              <Td>
                <Status tone={g.active ? "ok" : "off"}>
                  {g.active ? "Đang mở" : "Đang ẩn"}
                </Status>
              </Td>
              <Td>
                <span className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => updateOffline(g.id, { active: !g.active })}
                    className="text-[13px] font-semibold text-brand hover:text-brand-deep"
                  >
                    {g.active ? "Ẩn" : "Hiện"}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeOffline(g.id)}
                    className="text-[13px] font-semibold text-warn hover:underline"
                  >
                    Xoá
                  </button>
                </span>
              </Td>
            </tr>
          ))}
        </Table>
        </div>
        </>
      )}

      {editGift && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
        >
          <form
            noValidate
            onSubmit={async (e) => {
              e.preventDefault()
              if (savingEdit) return
              setEditErr("")
              const cleanName = editName.trim()
              if (cleanName.length < 2 || cleanName.length > 150) {
                setEditErr("Tên quà tặng phải từ 2 đến 150 ký tự.")
                return
              }
              if (!Number.isInteger(editPoints) || editPoints < 0) {
                setEditErr("Điểm đổi phải là số nguyên không âm (>= 0).")
                return
              }
              if (editDesc.trim().length > 5000) {
                setEditErr("Mô tả quà tặng tối đa 5000 ký tự.")
                return
              }
              setSavingEdit(true)
              try {
                await updateStaffGift(editGift.id, {
                  name: cleanName,
                  type: editType,
                  description: editDesc.trim() || null,
                  imageUrl: editImgUrl.trim() || null,
                  pointsRequired: editPoints,
                  stockQuantity: Math.max(0, editGift.stockQuantity),
                })
                setFlash(`Đã cập nhật thông tin chi tiết cho "${cleanName}".`)
                setEditGift(null)
                await loadAll()
              } catch (err) {
                setEditErr(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Cập nhật quà tặng thất bại.")
              } finally {
                setSavingEdit(false)
              }
            }}
            className="card flex max-h-[90vh] w-full max-w-lg flex-col gap-4 overflow-y-auto bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-ink">Chỉnh sửa quà tặng · {editGift.name}</h2>
            <Field label="Tên quà tặng" required>
              <input
                className="input"
                value={editName}
                onChange={(e) => {
                  setEditName(e.target.value)
                  setEditErr("")
                }}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Loại quà" required>
                <select
                  className="input"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as "Physical" | "Voucher")}
                >
                  <option value="Physical">Quà vật lý (Physical)</option>
                  <option value="Voucher">Phiếu E-Voucher (Voucher)</option>
                </select>
              </Field>
              <Field label="Điểm đổi" required>
                <input
                  className="input tabular-nums"
                  type="number"
                  min={1}
                  value={editPoints}
                  onChange={(e) => setEditPoints(Number(e.target.value))}
                />
              </Field>
            </div>
            <Field label="Mô tả chi tiết">
              <textarea
                rows={3}
                className="input h-auto py-2"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </Field>
            <Field label="Ảnh quà tặng" hint="Hỗ trợ tải ảnh tối đa 5 MB hoặc dán URL trực tiếp.">
              <div className="flex gap-2">
                <input
                  className="input flex-1"
                  value={editImgUrl}
                  onChange={(e) => setEditImgUrl(e.target.value)}
                />
                <label className="btn-outline h-10 shrink-0 cursor-pointer px-3 text-xs">
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ""
                      if (!file) return
                      setEditErr("")
                      const validType =
                        /^image\/(jpeg|jpg|png|webp)$/i.test(file.type) ||
                        /\.(jpe?g|png|webp)$/i.test(file.name)
                      if (!validType) {
                        setEditErr(`Tệp "${file.name}" không phải ảnh JPG, PNG hoặc WEBP hợp lệ.`)
                        return
                      }
                      if (file.size > 5 * 1024 * 1024) {
                        setEditErr(`Ảnh "${file.name}" vượt quá dung lượng tối đa 5 MB.`)
                        return
                      }
                      setUploadingEditImg(true)
                      try {
                        const upRes = await uploadStaffGiftImage(file)
                        if (upRes.data?.fileUrl) setEditImgUrl(upRes.data.fileUrl)
                      } catch (err) {
                        setEditErr(err instanceof Error ? err.message : "Tải ảnh thất bại.")
                      } finally {
                        setUploadingEditImg(false)
                      }
                    }}
                  />
                  {uploadingEditImg ? "Đang tải..." : "Tải ảnh"}
                </label>
              </div>
            </Field>
            {editErr && (
              <p role="alert" className="text-[13px] font-semibold text-warn">
                {editErr}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-line-soft pt-3">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditGift(null)}
                className="btn-ghost h-10 px-4 text-xs"
              >
                Huỷ
              </button>
              <button
                type="submit"
                disabled={savingEdit || uploadingEditImg}
                className="btn-primary h-10 px-5 text-xs"
              >
                {savingEdit ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </div>
      )}

      {restockGift && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
        >
          <form
            noValidate
            onSubmit={async (e) => {
              e.preventDefault()
              if (savingRestock) return
              setRestockErr("")
              setSavingRestock(true)
              try {
                if (restockGift.type === "Voucher") {
                  const rawCodes = voucherCodesText
                    .split(/[\n,;]+/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                  if (rawCodes.some((c) => c.length > 80)) {
                    setRestockErr("Mỗi mã E-Voucher không được vượt quá 80 ký tự.")
                    setSavingRestock(false)
                    return
                  }
                  if (rawCodes.length === 0 && (!Number.isInteger(restockQty) || restockQty <= 0)) {
                    setRestockErr("Vui lòng dán danh sách mã Voucher hoặc nhập số lượng > 0.")
                    setSavingRestock(false)
                    return
                  }
                  const res = await importGiftVouchers(
                    restockGift.id,
                    rawCodes.length > 0 ? { codes: rawCodes } : { quantity: restockQty },
                  )
                  setFlash(
                    `Đã nhập thêm ${res.data?.importedCount ?? (rawCodes.length || restockQty)} mã E-Voucher cho "${restockGift.name}" (tồn mới: ${res.data?.newStockQuantity ?? "đã cập nhật"}).`,
                  )
                } else {
                  if (!Number.isInteger(restockQty) || restockQty <= 0) {
                    setRestockErr("Số lượng nhập kho phải lớn hơn 0.")
                    setSavingRestock(false)
                    return
                  }
                  await restockStaffGift(restockGift.id, restockQty)
                  setFlash(`Đã nhập thêm ${restockQty} món vào kho "${restockGift.name}".`)
                }
                setRestockGift(null)
                await loadAll()
              } catch (err) {
                setRestockErr(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Nhập kho thất bại.")
              } finally {
                setSavingRestock(false)
              }
            }}
            className="card flex w-full max-w-md flex-col gap-4 bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-ink">
              {restockGift.type === "Voucher" ? "Nhập mã E-Voucher" : "Nhập bổ sung kho"} · {restockGift.name}
            </h2>
            {restockGift.type === "Voucher" ? (
              <>
                <Field
                  label="Danh sách mã E-Voucher (tùy chọn, mỗi dòng hoặc dấu phẩy 1 mã)"
                  hint="Để trống nếu muốn nhập tự động theo số lượng bên dưới."
                >
                  <textarea
                    rows={4}
                    className="input h-auto py-2 font-mono text-xs"
                    placeholder={"ECO-VOUCHER-001\nECO-VOUCHER-002"}
                    value={voucherCodesText}
                    onChange={(e) => {
                      setVoucherCodesText(e.target.value)
                      setRestockErr("")
                    }}
                  />
                </Field>
                <Field label="Hoặc nhập số lượng mã sinh tự động">
                  <input
                    className="input tabular-nums"
                    type="number"
                    min={1}
                    max={100000}
                    value={restockQty}
                    onChange={(e) => setRestockQty(Number(e.target.value))}
                  />
                </Field>
              </>
            ) : (
              <Field label="Số lượng nhập thêm vào kho" required>
                <input
                  className="input tabular-nums"
                  type="number"
                  min={1}
                  max={100000}
                  value={restockQty}
                  onChange={(e) => setRestockQty(Number(e.target.value))}
                />
              </Field>
            )}
            {restockErr && (
              <p role="alert" className="text-[13px] font-semibold text-warn">
                {restockErr}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-line-soft pt-3">
              <button
                type="button"
                disabled={savingRestock}
                onClick={() => setRestockGift(null)}
                className="btn-ghost h-10 px-4 text-xs"
              >
                Huỷ
              </button>
              <button
                type="submit"
                disabled={savingRestock}
                className="btn-primary h-10 px-5 text-xs"
              >
                {savingRestock ? "Đang nhập..." : "Xác nhận nhập"}
              </button>
            </div>
          </form>
        </div>
      )}

      {cancelRedTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
        >
          <form
            noValidate
            onSubmit={async (e) => {
              e.preventDefault()
              if (savingCancelRed) return
              const cleanReason = cancelRedReason.trim()
              if (cleanReason.length < 3 || cleanReason.length > 500) {
                setCancelRedErr("Vui lòng nhập lý do hủy đơn đổi quà từ 3 đến 500 ký tự.")
                return
              }
              setSavingCancelRed(true)
              setCancelRedErr("")
              try {
                await fulfillStaffRedemption(cancelRedTarget.id, {
                  action: "Cancel",
                  reason: cleanReason,
                })
                setFlash(`Đã hủy và hoàn điểm cho đơn ${cancelRedTarget.redemptionCode}.`)
                setCancelRedTarget(null)
                await loadAll()
              } catch (err) {
                setCancelRedErr(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Hủy đơn đổi quà thất bại.")
              } finally {
                setSavingCancelRed(false)
              }
            }}
            className="card flex w-full max-w-md flex-col gap-4 bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-ink">
              Xác nhận hủy đơn đổi quà {cancelRedTarget.redemptionCode}
            </h2>
            <p className="text-xs leading-5 text-body">
              Hành động này sẽ hoàn lại <b>{cancelRedTarget.pointsSpent.toLocaleString("vi-VN")} điểm</b> cho{" "}
              <b>{cancelRedTarget.userName || "thành viên"}</b> và cộng trả tồn kho.
            </p>
            <Field label="Lý do hủy đơn" required>
              <textarea
                rows={3}
                className="input h-auto py-2"
                value={cancelRedReason}
                onChange={(e) => {
                  setCancelRedReason(e.target.value)
                  setCancelRedErr("")
                }}
              />
            </Field>
            {cancelRedErr && (
              <p role="alert" className="text-[13px] font-semibold text-warn">
                {cancelRedErr}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-line-soft pt-3">
              <button
                type="button"
                disabled={savingCancelRed}
                onClick={() => setCancelRedTarget(null)}
                className="btn-ghost h-10 px-4 text-xs"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={savingCancelRed}
                className="btn-primary h-10 bg-warn px-5 text-xs hover:bg-warn"
              >
                {savingCancelRed ? "Đang xử lý..." : "Xác nhận hủy & hoàn điểm"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

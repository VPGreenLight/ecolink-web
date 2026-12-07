import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { fmt } from "@/data/rewards"
import {
  claimAdReward,
  fetchAdRewardStatus,
  type AdRewardStatusDto,
} from "@/lib/gamificationApi"
import { isSsrSmokeTest } from "@/lib/hydration"
import { openAuthPopup } from "@/lib/popupAuth"
import { hasLiveBackendAuth, useSession } from "@/lib/session"

type EcoCampaign = {
  id: string
  sponsor: string
  title: string
  tagline: string
  durationSec: number
  rewardPoints: number
  badge: string
  scenes: { label: string; headline: string; detail: string }[]
}

const ECO_CAMPAIGNS: readonly EcoCampaign[] = [
  {
    id: "duytan-btb-2026",
    sponsor: "Duy Tân Recycling",
    title: "Chiến dịch Bottle-to-Bottle: 1 chai PET sạch = 1 vòng đời mới",
    tagline: "Tháo nhãn, đổ cặn nước và bóp dẹt vỏ chai nhựa trước khi giao cho vựa thu gom.",
    durationSec: 10,
    rewardPoints: 15,
    badge: "Đối tác Tái chế Nhựa",
    scenes: [
      {
        label: "Bước 1 / 3",
        headline: "Đổ hết nước thừa & bóp dẹt chai PET",
        detail: "Giảm tới 70% thể tích vận chuyển và giữ khoang nhựa luôn sạch mùi.",
      },
      {
        label: "Bước 2 / 3",
        headline: "Quét AI trên EcoLink để phân loại chuẩn mã nhựa",
        detail: "Nhựa PET (#1) và HDPE (#2) có giá thu mua cao gấp đôi nhựa tạp.",
      },
      {
        label: "Bước 3 / 3",
        headline: "Tái sinh thành hạt nhựa rPET đạt chuẩn bao bì thực phẩm",
        detail: "Mỗi kg nhựa thu hồi giúp tiết kiệm ~1.5 kg CO₂ phát thải ra môi trường.",
      },
    ],
  },
  {
    id: "pro-vn-carton-2026",
    sponsor: "Liên minh Tái chế Bao bì Việt Nam",
    title: "Thu hồi vỏ hộp giấy sữa: Tách phẳng, gấp gọn, bảo vệ rừng",
    tagline: "Hộp giấy đồ uống chứa 75% sợi giấy nguyên sinh có thể tái chế thành giấy kraft.",
    durationSec: 10,
    rewardPoints: 15,
    badge: "Chiến dịch Cộng đồng",
    scenes: [
      {
        label: "Bước 1 / 3",
        headline: "Đẩy ống hút vào trong hộp & xé mở góc hộp",
        detail: "Tráng nhanh bằng một ít nước để tránh lên men khi lưu trữ tại nhà.",
      },
      {
        label: "Bước 2 / 3",
        headline: "Ép dẹt và gom đủ 10–20 vỏ hộp mỗi tuần",
        detail: "Kết nối vựa EcoLink lân cận để được thu mua theo giá giấy hỗn hợp cao.",
      },
      {
        label: "Bước 3 / 3",
        headline: "Tạo thành tấm lợp sinh thái & bìa carton tái chế",
        detail: "Đóng góp trực tiếp vào mục tiêu kinh tế tuần hoàn tại địa phương.",
      },
    ],
  },
  {
    id: "ecogreen-metal-2026",
    sponsor: "Vựa EcoGreen Hòa Lạc",
    title: "Lon nhôm tái chế: Tiết kiệm 95% năng lượng luyện kim",
    tagline: "Nhôm là vật liệu có thể tái chế vô hạn lần mà không mất đi độ bền nguyên bản.",
    durationSec: 10,
    rewardPoints: 15,
    badge: "Vựa Đối tác Tiêu biểu",
    scenes: [
      {
        label: "Bước 1 / 3",
        headline: "Tách riêng lon nhôm và vỏ hộp sắt bằng nam châm",
        detail: "Nhôm nhẹ, không hút nam châm và có đơn giá thu mua rất cao.",
      },
      {
        label: "Bước 2 / 3",
        headline: "Quét EcoLink AI nhận diện & ước tính giá ngay tại nhà",
        detail: "Cân điện tử minh bạch kèm biên nhận QR chống gian lận.",
      },
      {
        label: "Bước 3 / 3",
        headline: "1 tấn lon nhôm tái chế = tiết kiệm 14.000 kWh điện",
        detail: "Hoàn tất bàn giao để nhận thêm Túi phân bón chăm Cây ảo EcoLink!",
      },
    ],
  },
] as const

const OFFLINE_STORAGE_KEY = "ecolink.sponsored-ads.v1"
const DAILY_AD_LIMIT = 3
const POINTS_PER_AD = 15

function todayKey(): string {
  const now = new Date(Date.now() + 7 * 3600 * 1000)
  return now.toISOString().slice(0, 10)
}

function readOfflineWatched(): number {
  if (typeof localStorage === "undefined") return 0
  try {
    const raw = localStorage.getItem(OFFLINE_STORAGE_KEY)
    if (!raw) return 0
    const parsed = JSON.parse(raw) as { date?: string; count?: number }
    if (parsed.date === todayKey() && typeof parsed.count === "number") {
      return Math.max(0, parsed.count)
    }
  } catch {
    // ignore storage errors
  }
  return 0
}

function writeOfflineWatched(count: number): void {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.setItem(
      OFFLINE_STORAGE_KEY,
      JSON.stringify({ date: todayKey(), count }),
    )
  } catch {
    // ignore storage errors
  }
}

export default function SponsoredEcoAd({
  onEarn,
  onSyncBalance,
}: {
  onEarn: (n: number) => void
  onSyncBalance?: (walletBalance: number) => void
}) {
  const session = useSession()
  const isGuest = !session && !isSsrSmokeTest()
  const useLiveApi =
    hasLiveBackendAuth() &&
    (session?.role === "user" || session?.role === "recycler")

  const [status, setStatus] = useState<AdRewardStatusDto | null>(null)
  const [offlineWatched, setOfflineWatched] = useState<number>(() => readOfflineWatched())
  const [loading, setLoading] = useState(useLiveApi)
  const [activeCampaign, setActiveCampaign] = useState<EcoCampaign | null>(null)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [claiming, setClaiming] = useState(false)
  const [bannerMsg, setBannerMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null)

  const refreshStatus = async () => {
    if (!useLiveApi) return
    setLoading(true)
    try {
      const res = await fetchAdRewardStatus()
      if (res.data) {
        setStatus(res.data)
        onSyncBalance?.(res.data.walletBalance)
      }
    } catch {
      // Keep safe state on transient failure
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!useLiveApi || isSsrSmokeTest()) return
    void refreshStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useLiveApi])

  useEffect(() => {
    if (!activeCampaign) return
    if (elapsedSec >= activeCampaign.durationSec) return
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => Math.min(activeCampaign.durationSec, prev + 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [activeCampaign, elapsedSec])

  const watchedToday = useLiveApi ? (status?.watchedToday ?? 0) : offlineWatched
  const dailyLimit = useLiveApi ? (status?.dailyLimit ?? DAILY_AD_LIMIT) : DAILY_AD_LIMIT
  const remainingViews = Math.max(0, dailyLimit - watchedToday)
  const isAdFree = useLiveApi ? Boolean(status?.isAdFree ?? session?.isAdFree) : Boolean(session?.isAdFree)
  const currentTier = useLiveApi ? (status?.currentTier ?? session?.currentTier ?? "Basic") : (session?.currentTier ?? "Basic")
  const upgradePath = session?.role === "recycler" ? "/recycler/packages" : "/user/subscription"

  const nextCampaign = useMemo(
    () => ECO_CAMPAIGNS[watchedToday % ECO_CAMPAIGNS.length],
    [watchedToday],
  )

  const openAdPlayer = () => {
    if (isGuest) {
      openAuthPopup("login")
      return
    }
    if (remainingViews <= 0 || claiming) return
    setBannerMsg(null)
    setElapsedSec(0)
    setActiveCampaign(nextCampaign)
  }

  const handleClaimReward = async () => {
    if (!activeCampaign || elapsedSec < activeCampaign.durationSec || claiming) return
    setClaiming(true)
    setBannerMsg(null)

    if (useLiveApi) {
      try {
        const res = await claimAdReward({
          campaignId: activeCampaign.id,
          campaignTitle: activeCampaign.title,
          watchedSeconds: elapsedSec,
        })
        if (res.data) {
          onSyncBalance?.(res.data.walletBalance)
          setBannerMsg({
            tone: "ok",
            text: `Hoàn tất video tài trợ! Bạn nhận được +${fmt(res.data.pointsAwarded)} Điểm Xanh (còn ${res.data.remainingViews}/${res.data.dailyLimit} lượt hôm nay).`,
          })
          setActiveCampaign(null)
          await refreshStatus()
        }
      } catch (err) {
        setBannerMsg({
          tone: "err",
          text: err instanceof Error ? err.message : "Không thể nhận thưởng video lúc này.",
        })
        setActiveCampaign(null)
      } finally {
        setClaiming(false)
      }
      return
    }

    const nextCount = Math.min(dailyLimit, offlineWatched + 1)
    setOfflineWatched(nextCount)
    writeOfflineWatched(nextCount)
    onEarn(activeCampaign.rewardPoints)
    setBannerMsg({
      tone: "ok",
      text: `Hoàn tất video tài trợ! Bạn nhận được +${fmt(activeCampaign.rewardPoints)} Điểm Xanh (còn ${Math.max(0, dailyLimit - nextCount)}/${dailyLimit} lượt hôm nay).`,
    })
    setActiveCampaign(null)
    setClaiming(false)
  }

  const progressPct = activeCampaign
    ? Math.min(100, Math.round((elapsedSec / activeCampaign.durationSec) * 100))
    : 0
  const activeSceneIdx = activeCampaign
    ? Math.min(
        activeCampaign.scenes.length - 1,
        Math.floor((elapsedSec / Math.max(1, activeCampaign.durationSec)) * activeCampaign.scenes.length),
      )
    : 0
  const finishedWatching = Boolean(activeCampaign && elapsedSec >= activeCampaign.durationSec)

  return (
    <section className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      {/* 1. Banner Đối tác Tài trợ Xanh (tự động ẩn khi có gói VIP IsAdFree) */}
      {isAdFree ? (
        <div className="flex flex-col justify-between rounded-2xl border border-brand/25 bg-brand/6 px-5 py-5 md:px-6">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-[11px] font-bold tracking-wide text-white uppercase">
              VIP Ad-Free · Gói {currentTier}
            </span>
            <h2 className="mt-3 text-base leading-6 font-bold text-ink">
              Trải nghiệm Không Quảng Cáo đang được kích hoạt
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-body">
              Tài khoản của bạn đang hưởng đặc quyền loại bỏ banner quảng cáo tài trợ theo gói thành viên.
              Bạn vẫn có thể chủ động xem video chiến dịch bên cạnh nếu muốn nhận thêm Điểm Xanh.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-brand/15 pt-3 text-xs text-brand-deep">
            <span>Trạng thái quyền lợi: Đã tắt banner hiển thị (IsAdFree = true)</span>
            <Link to={upgradePath} className="font-semibold underline underline-offset-4 hover:text-brand">
              Xem gói thành viên
            </Link>
          </div>
        </div>
      ) : (
        <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-line bg-surface-2 px-5 py-5 md:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                Quảng cáo Tài trợ Xanh · EcoPartner
              </span>
              <h2 className="mt-2.5 text-base leading-6 font-bold text-ink">
                {nextCampaign.sponsor} — {nextCampaign.badge}
              </h2>
              <p className="mt-1 text-sm leading-6 text-body">{nextCampaign.tagline}</p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-3 text-xs text-muted">
            <span>Muốn ẩn banner tài trợ trên toàn nền tảng?</span>
            <Link
              to={upgradePath}
              className="font-semibold text-brand-deep underline underline-offset-4 hover:text-brand"
            >
              Nâng cấp gói Không quảng cáo →
            </Link>
          </div>
        </div>
      )}

      {/* 2. Xem Video Chiến dịch Tái chế nhận Điểm Xanh (Rewarded Video Ad - tối đa 3 lượt/ngày) */}
      <div className="flex flex-col justify-between rounded-2xl border border-line bg-surface px-5 py-5 md:px-6">
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-base leading-6 font-bold tracking-tight text-ink">
              Xem video xanh nhận Điểm
            </h2>
            <span className="text-xs font-semibold tabular-nums text-brand-deep">
              {loading ? "Đang tải..." : `${watchedToday}/${dailyLimit} lượt hôm nay`}
            </span>
          </div>
          <p className="mt-1 text-sm leading-6 text-body">
            Xem hết video truyền thông tái chế ({nextCampaign.durationSec} giây) để nhận ngay{" "}
            <strong className="text-brand">+{fmt(POINTS_PER_AD)} điểm</strong>.
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={!isGuest && (remainingViews <= 0 || loading || claiming)}
            onClick={openAdPlayer}
            className="btn btn-primary h-10 px-4 text-sm"
          >
            {isGuest
              ? "Đăng nhập để xem video"
              : remainingViews <= 0
                ? "Đã hết lượt xem hôm nay"
                : `Xem video (+${POINTS_PER_AD} điểm)`}
          </button>
          <span className="text-xs text-muted tabular-nums">
            {useLiveApi && status
              ? `Trần phi giao dịch còn: ${fmt(status.dailyCapRemaining)} điểm`
              : `Còn ${remainingViews} lượt nhận thưởng`}
          </span>
        </div>

        {bannerMsg && (
          <p
            role="status"
            className={`mt-3 rounded-lg px-3 py-2 text-xs font-semibold ${
              bannerMsg.tone === "ok"
                ? "bg-brand/10 text-brand-deep"
                : "bg-rose-50 text-rose-800"
            }`}
          >
            {bannerMsg.text}
          </p>
        )}
      </div>

      {/* Modal phát video tài trợ 10 giây không cho tua */}
      {activeCampaign && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="eco-ad-modal-title"
          className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-line-soft px-5 py-3.5">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-brand uppercase">
                  {activeCampaign.sponsor} · Video Tài trợ Xanh
                </p>
                <h3 id="eco-ad-modal-title" className="text-sm font-bold text-ink">
                  {activeCampaign.title}
                </h3>
              </div>
              <span className="rounded-full bg-surface-2 px-3 py-1 text-xs font-bold tabular-nums text-ink">
                {finishedWatching
                  ? "Hoàn tất"
                  : `Còn ${Math.max(0, activeCampaign.durationSec - elapsedSec)}s`}
              </span>
            </div>

            {/* Khung trình chiếu chiến dịch sinh thái */}
            <div className="relative bg-gradient-to-br from-[#0f291e] via-[#14532d] to-[#166534] px-6 py-8 text-white">
              <div className="flex items-center justify-between text-xs text-emerald-200">
                <span>{activeCampaign.scenes[activeSceneIdx].label}</span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 font-semibold text-white">
                  +{activeCampaign.rewardPoints} Eco Points
                </span>
              </div>

              <h4 className="mt-4 text-xl leading-7 font-bold">
                {activeCampaign.scenes[activeSceneIdx].headline}
              </h4>
              <p className="mt-2 min-h-[48px] text-sm leading-6 text-emerald-100">
                {activeCampaign.scenes[activeSceneIdx].detail}
              </p>

              {/* Thanh tiến trình phát video */}
              <div className="mt-6">
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-[width] duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-emerald-200 tabular-nums">
                  <span>{progressPct}%</span>
                  <span>{elapsedSec}/{activeCampaign.durationSec} giây</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-4">
              <button
                type="button"
                onClick={() => setActiveCampaign(null)}
                disabled={claiming}
                className="btn-ghost h-10 px-4 text-sm"
              >
                {finishedWatching ? "Đóng" : "Thoát (không nhận điểm)"}
              </button>

              <button
                type="button"
                disabled={!finishedWatching || claiming}
                onClick={() => void handleClaimReward()}
                className="btn btn-primary h-10 px-5 text-sm"
              >
                {claiming
                  ? "Đang cộng điểm..."
                  : finishedWatching
                    ? `Nhận +${activeCampaign.rewardPoints} Điểm Xanh`
                    : `Đang phát (${Math.max(0, activeCampaign.durationSec - elapsedSec)}s)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

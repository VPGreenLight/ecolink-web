import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import {
  AlertCircle,
  Award,
  Bell,
  CalendarCheck,
  CheckCheck,
  ChevronRight,
  MessageSquare,
  Receipt,
} from "lucide-react"
import { initApiLoading, initApiState, isSsrSmokeTest } from "@/lib/hydration"
import {
  createNotificationHubConnection,
  FALLBACK_NOTIFICATIONS,
  fetchMyNotifications,
  getOfflineNotifications,
  markAllNotificationsRead,
  markAllOfflineNotificationsRead,
  markNotificationRead,
  markOfflineNotificationRead,
  NOTIFICATIONS_UPDATED_EVENT,
  resolveNotificationTarget,
  type NotificationDto,
  type NotificationUpdatedDetail,
} from "@/lib/notificationsApi"
import { hasLiveBackendAuth, useSession } from "@/lib/session"

function NotificationIcon({ type, isRead }: { type?: string; isRead: boolean }) {
  const sig = (type || "").toLowerCase()
  const cls = `size-5 shrink-0 ${isRead ? "text-muted" : "text-brand-deep"}`
  if (sig.includes("chat") || sig.includes("message") || sig.includes("proposal")) {
    return <MessageSquare className={cls} aria-hidden="true" />
  }
  if (sig.includes("handover") || sig.includes("order") || sig.includes("schedule")) {
    return <CalendarCheck className={cls} aria-hidden="true" />
  }
  if (sig.includes("receipt") || sig.includes("payout")) {
    return <Receipt className={cls} aria-hidden="true" />
  }
  if (sig.includes("gamification") || sig.includes("reward") || sig.includes("tree")) {
    return <Award className={cls} aria-hidden="true" />
  }
  if (sig.includes("complaint") || sig.includes("dispute") || sig.includes("kyb")) {
    return <AlertCircle className={`size-5 shrink-0 ${isRead ? "text-muted" : "text-amber-600"}`} aria-hidden="true" />
  }
  return <Bell className={cls} aria-hidden="true" />
}

/** Trang danh sách thông báo tập trung cho tất cả vai trò. */
export default function Notifications() {
  const { pathname } = useLocation()
  const embedded =
    pathname === "/recycler/notifications" ||
    pathname === "/staff/notifications" ||
    pathname === "/admin/notifications"
  const session = useSession()
  const live = Boolean(session) && !isSsrSmokeTest() && hasLiveBackendAuth()

  const [items, setItems] = useState<NotificationDto[]>(() =>
    initApiState([], live ? [] : FALLBACK_NOTIFICATIONS),
  )
  const [unreadCount, setUnreadCount] = useState<number>(() =>
    initApiState(0, live ? 0 : FALLBACK_NOTIFICATIONS.filter((n) => !n.isRead).length),
  )
  const [loading, setLoading] = useState<boolean>(() => initApiLoading(live))
  const [loadingMore, setLoadingMore] = useState(false)
  const [pageNumber, setPageNumber] = useState(1)
  const [hasNextPage, setHasNextPage] = useState(false)
  const [filter, setFilter] = useState<"all" | "unread">("all")
  const [busyAll, setBusyAll] = useState(false)
  const [err, setErr] = useState("")

  useEffect(() => {
    if (isSsrSmokeTest()) return
    if (!live) {
      const offline = getOfflineNotifications()
      setItems(offline)
      setUnreadCount(offline.filter((n) => !n.isRead).length)
      setHasNextPage(false)
      setLoading(false)
      const onLocalUpdated = (e: Event) => {
        const detail = (e as CustomEvent<NotificationUpdatedDetail>).detail
        if (detail?.readId) {
          setItems((prev) => {
            const next = prev.map((it) => (it.id === detail.readId ? { ...it, isRead: true } : it))
            setUnreadCount(next.filter((it) => !it.isRead).length)
            return next
          })
          return
        }
        if (typeof detail?.unreadCount === "number") {
          setUnreadCount(Math.max(0, detail.unreadCount))
          if (detail.unreadCount === 0) {
            setItems((prev) => prev.map((it) => ({ ...it, isRead: true })))
          }
        }
      }
      window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onLocalUpdated)
      return () => {
        window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onLocalUpdated)
      }
    }

    let active = true
    const loadPage = (page: number, append: boolean) => {
      if (!append) setLoading(true)
      void fetchMyNotifications({ pageNumber: page, pageSize: 20 })
        .then((res) => {
          if (!active || !res.success || !res.data) return
          const incoming = res.data.items ?? []
          setItems((prev) => (append ? [...prev, ...incoming] : incoming))
          setUnreadCount(res.data.unreadCount ?? 0)
          setPageNumber(res.data.pageNumber ?? page)
          setHasNextPage(Boolean(res.data.hasNextPage))
          setErr("")
        })
        .catch((error) => {
          if (active) {
            setErr(error instanceof Error ? error.message : "Không tải được danh sách thông báo.")
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false)
            setLoadingMore(false)
          }
        })
    }

    loadPage(1, false)

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<NotificationUpdatedDetail>).detail
      if (detail?.readId) {
        setItems((prev) => {
          const next = prev.map((it) => (it.id === detail.readId ? { ...it, isRead: true } : it))
          setUnreadCount(
            typeof detail.unreadCount === "number"
              ? Math.max(0, detail.unreadCount)
              : next.filter((it) => !it.isRead).length,
          )
          return next
        })
        return
      }
      if (typeof detail?.unreadCount === "number") {
        setUnreadCount(Math.max(0, detail.unreadCount))
        if (detail.unreadCount === 0) {
          setItems((prev) => prev.map((it) => ({ ...it, isRead: true })))
        }
        return
      }
      loadPage(1, false)
    }
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated)

    const connection = createNotificationHubConnection({
      onReceiveNotification: (incoming) => {
        if (!active) return
        setItems((prev) => [incoming, ...prev.filter((x) => x.id !== incoming.id)])
        if (!incoming.isRead) setUnreadCount((c) => c + 1)
      },
      onUnreadCountUpdated: (payload) => {
        if (active && typeof payload?.unreadCount === "number") {
          setUnreadCount(Math.max(0, payload.unreadCount))
        }
      },
    })
    if (connection) {
      connection.start().catch(() => {})
    }

    return () => {
      active = false
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated)
      if (connection) {
        connection.stop().catch(() => {})
      }
    }
  }, [live])

  const handleLoadMore = async () => {
    if (!live || loadingMore || !hasNextPage) return
    setLoadingMore(true)
    const nextPage = pageNumber + 1
    try {
      const res = await fetchMyNotifications({ pageNumber: nextPage, pageSize: 20 })
      if (res.success && res.data) {
        const nextItems = res.data.items ?? []
        setItems((prev) => {
          const seen = new Set(prev.map((x) => x.id))
          return [...prev, ...nextItems.filter((x) => !seen.has(x.id))]
        })
        setPageNumber(res.data.pageNumber ?? nextPage)
        setHasNextPage(Boolean(res.data.hasNextPage))
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Không thể tải thêm thông báo.")
    } finally {
      setLoadingMore(false)
    }
  }

  const handleMarkOne = async (note: NotificationDto) => {
    if (note.isRead) return
    setItems((prev) => prev.map((x) => (x.id === note.id ? { ...x, isRead: true } : x)))
    setUnreadCount((c) => Math.max(0, c - 1))
    if (live) {
      try {
        await markNotificationRead(note.id)
      } catch {
        // Bỏ qua lỗi nền khi đang chuyển trang
      }
    } else {
      markOfflineNotificationRead(note.id)
    }
  }

  const handleMarkAll = async () => {
    if (busyAll || unreadCount === 0) return
    if (!live) {
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })))
      setUnreadCount(0)
      markAllOfflineNotificationsRead()
      return
    }
    setBusyAll(true)
    try {
      await markAllNotificationsRead()
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })))
      setUnreadCount(0)
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Không thể đánh dấu đã đọc tất cả.")
    } finally {
      setBusyAll(false)
    }
  }

  const visibleItems = filter === "unread" ? items.filter((n) => !n.isRead) : items

  return (
    <div className={embedded ? "mx-auto flex max-w-4xl flex-col gap-6" : "page flex flex-col gap-6 py-6 lg:py-8"}>
      <header className="flex flex-col gap-3 border-b border-line-soft pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="display text-[26px] leading-8 tracking-tight text-ink sm:text-[28px] sm:leading-9">
            Thông báo
          </h1>
          <p className="mt-1 text-sm text-muted">
            {unreadCount > 0
              ? `Bạn có ${unreadCount} thông báo chưa đọc. Bấm vào từng thông báo để mở trang liên quan.`
              : "Bạn đã xem tất cả thông báo. Bấm vào từng thông báo để mở nhanh trang liên quan."}
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={busyAll}
            onClick={() => void handleMarkAll()}
            className="btn-outline inline-flex min-h-10 shrink-0 items-center gap-2 self-start px-3.5 text-sm font-semibold sm:self-auto disabled:opacity-50"
          >
            <CheckCheck className="size-4 text-brand" aria-hidden="true" />
            {busyAll ? "Đang xử lý..." : "Đọc tất cả"}
          </button>
        )}
      </header>

      <div className="flex items-center gap-2">
        {(
          [
            ["all", `Tất cả (${items.length})`],
            ["unread", `Chưa đọc (${unreadCount})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`min-h-10 rounded-full px-4 text-sm font-semibold transition-colors ${
              filter === key
                ? "bg-brand text-white"
                : "border border-line bg-white text-body hover:bg-surface-2 hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {err && (
        <p
          role="alert"
          className="rounded-xl border border-warn/30 bg-warn/5 px-4 py-3 text-sm font-medium text-warn"
        >
          {err}
        </p>
      )}

      <section aria-label="Danh sách thông báo" className="overflow-hidden rounded-2xl border border-line bg-white">
        {loading && items.length === 0 ? (
          <div className="divide-y divide-line-soft p-2" aria-busy="true" aria-live="polite">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-start gap-3.5 p-4">
                <div className="size-10 shrink-0 animate-pulse rounded-xl bg-surface-2" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-1/2 animate-pulse rounded bg-surface-3" />
                  <div className="h-3.5 w-4/5 animate-pulse rounded bg-surface-2" />
                </div>
              </div>
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Bell className="mx-auto size-8 text-muted/60" aria-hidden="true" />
            <p className="mt-3 text-base font-semibold text-ink">
              {filter === "unread" ? "Không có thông báo chưa đọc" : "Chưa có thông báo nào"}
            </p>
            <p className="mt-1 text-sm text-muted">
              {filter === "unread"
                ? "Mọi cập nhật về thu gom, biên nhận và điểm thưởng đều đã được xem."
                : "Các cập nhật về lịch thu gom, biên nhận và điểm thưởng sẽ hiển thị tại đây."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line-soft">
            {visibleItems.map((note) => {
              const target = resolveNotificationTarget(note, session?.role)
              return (
                <li key={note.id}>
                  <Link
                    to={target.to}
                    onClick={() => void handleMarkOne(note)}
                    className={`flex items-start gap-3.5 px-4 py-4 transition-colors hover:bg-surface-2 sm:px-5 ${
                      note.isRead ? "bg-white" : "bg-brand/[0.04]"
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl border ${
                        note.isRead
                          ? "border-line bg-surface-2"
                          : "border-brand/25 bg-brand/10"
                      }`}
                    >
                      <NotificationIcon type={note.notificationType} isRead={note.isRead} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-[15px] leading-snug ${note.isRead ? "font-semibold text-ink" : "font-bold text-ink"}`}>
                          {note.title || "Thông báo hệ thống"}
                        </p>
                        {!note.isRead && (
                          <span
                            className="mt-1.5 size-2.5 shrink-0 rounded-full bg-brand"
                            aria-label="Chưa đọc"
                          />
                        )}
                      </div>
                      <p className="mt-1 text-sm leading-6 text-body">{note.message}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted tabular-nums">
                          {new Date(note.createdAt).toLocaleString("vi-VN")}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-deep">
                          {target.label}
                          <ChevronRight className="size-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {hasNextPage && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="btn-outline min-h-11 px-5 text-sm font-semibold disabled:opacity-50"
          >
            {loadingMore ? "Đang tải thêm..." : "Xem thêm thông báo"}
          </button>
        </div>
      )}
    </div>
  )
}

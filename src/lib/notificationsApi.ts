import * as signalR from "@microsoft/signalr"
import {
  apiRequest,
  getResolvedApiHost,
  rotateRefreshTokenSingleFlight,
  type ApiResponse,
} from "@/lib/api"
import {
  getAccessToken,
  getRefreshToken,
  isRealJwt,
  isStoredAccessTokenExpired,
  type Role,
} from "@/lib/session"

export interface NotificationDto {
  id: string
  title: string
  message: string
  notificationType: string
  referenceType?: string | null
  referenceId?: string | null
  isRead: boolean
  readAt?: string | null
  createdAt: string
}

export interface NotificationListResponseDto {
  items: NotificationDto[]
  pageNumber: number
  pageSize: number
  totalRecords: number
  totalPages: number
  hasPreviousPage: boolean
  hasNextPage: boolean
  unreadCount: number
}

export interface MarkNotificationReadResultDto {
  notificationId: string
  isRead: boolean
  readAt?: string | null
  unreadCount: number
}

export interface MarkAllNotificationsReadResultDto {
  markedCount: number
  unreadCount: number
  readAt: string
}

export interface NotificationHubHandlers {
  onReceiveNotification?: (notification: NotificationDto) => void
  onUnreadCountUpdated?: (payload: { unreadCount: number }) => void
}

/** [STT 169] Lấy danh sách thông báo hệ thống & bộ đếm chưa đọc (GET /api/v1/notifications). */
export async function fetchMyNotifications(params?: {
  isRead?: boolean
  notificationType?: string
  pageNumber?: number
  pageSize?: number
}): Promise<ApiResponse<NotificationListResponseDto>> {
  const qs = new URLSearchParams()
  if (typeof params?.isRead === "boolean") qs.set("isRead", String(params.isRead))
  if (params?.notificationType) qs.set("notificationType", params.notificationType)
  qs.set("pageNumber", String(params?.pageNumber ?? 1))
  qs.set("pageSize", String(params?.pageSize ?? 20))

  return apiRequest<NotificationListResponseDto>(`/api/v1/notifications?${qs.toString()}`, {
    method: "GET",
  })
}

export const NOTIFICATIONS_UPDATED_EVENT = "ecolink:notifications-updated"

export interface NotificationUpdatedDetail {
  unreadCount?: number
  delta?: number
  readId?: string
}

export function emitNotificationsUpdated(detail?: NotificationUpdatedDetail) {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail }))
}

/** [STT 170] Đánh dấu một thông báo là đã đọc (PATCH /api/v1/notifications/{notificationId}/read). */
export async function markNotificationRead(
  notificationId: string,
): Promise<ApiResponse<MarkNotificationReadResultDto>> {
  const res = await apiRequest<MarkNotificationReadResultDto>(
    `/api/v1/notifications/${notificationId}/read`,
    {
      method: "PATCH",
    },
  )
  if (res.success) {
    emitNotificationsUpdated({
      readId: notificationId,
      unreadCount: typeof res.data?.unreadCount === "number" ? res.data.unreadCount : undefined,
    })
  }
  return res
}

/** [STT 171] Đánh dấu toàn bộ thông báo chưa đọc của tài khoản là đã xem (PUT /api/v1/notifications/read-all). */
export async function markAllNotificationsRead(): Promise<
  ApiResponse<MarkAllNotificationsReadResultDto>
> {
  const res = await apiRequest<MarkAllNotificationsReadResultDto>("/api/v1/notifications/read-all", {
    method: "PUT",
  })
  if (res.success) {
    emitNotificationsUpdated({ unreadCount: 0 })
  }
  return res
}

async function resolveSignalRToken(): Promise<string> {
  let token = getAccessToken()
  if (token && !isRealJwt(token) && getRefreshToken()) {
    token = await rotateRefreshTokenSingleFlight()
  } else if (token && isRealJwt(token) && isStoredAccessTokenExpired(10) && getRefreshToken()) {
    token = await rotateRefreshTokenSingleFlight()
  }
  return isRealJwt(token) ? (token as string) : ""
}

/**
 * [STT 172] Kết nối SignalR Real-Time Notification Hub (`/hubs/notifications`).
 * Trả về `null` khi chạy trên SSR Node.js.
 */
export function createNotificationHubConnection(
  handlers: NotificationHubHandlers,
): signalR.HubConnection | null {
  if (typeof window === "undefined") {
    return null
  }

  const configuredBase = (import.meta.env?.VITE_API_BASE_URL as string | undefined)
    ?.trim()
    .replace(/\/+$/, "")
  const resolvedBase = configuredBase || getResolvedApiHost()
  const hubUrl = resolvedBase ? `${resolvedBase}/hubs/notifications` : "/hubs/notifications"

  const connection = new signalR.HubConnectionBuilder()
    .withUrl(hubUrl, {
      accessTokenFactory: resolveSignalRToken,
      transport:
        signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling,
    })
    .withAutomaticReconnect([0, 2000, 5000, 10000])
    .configureLogging(signalR.LogLevel.Warning)
    .build()

  if (handlers.onReceiveNotification) {
    connection.on("ReceiveNotification", handlers.onReceiveNotification)
  }
  if (handlers.onUnreadCountUpdated) {
    connection.on("UnreadCountUpdated", handlers.onUnreadCountUpdated)
  }

  return connection
}

export interface NotificationTarget {
  to: string
  label: string
}

export const FALLBACK_NOTIFICATIONS: NotificationDto[] = [
  {
    id: "n1",
    title: "Lịch thu gom đã được xác nhận",
    message: "Cô Ba Thu Gom đã nhận yêu cầu của bạn và chốt khung giờ 10:00 - 12:00.",
    notificationType: "HANDOVER_ACCEPTED",
    referenceType: "HandoverRequest",
    referenceId: "BH-2609-0184",
    isRead: false,
    createdAt: "2026-11-29T09:34:00+07:00",
  },
  {
    id: "n2",
    title: "Biên nhận hoàn tất",
    message: "Tiền giao dịch BH-2609-0184 đã chuyển về tài khoản của bạn.",
    notificationType: "RECEIPT_ISSUED",
    referenceType: "Receipt",
    referenceId: "BH-2609-0184",
    isRead: false,
    createdAt: "2026-11-29T11:02:00+07:00",
  },
  {
    id: "n3",
    title: "Nhắc nhở điểm danh",
    message: "Bạn bỏ lỡ điểm danh hôm qua, chuỗi đã tính lại từ đầu.",
    notificationType: "GAMIFICATION",
    referenceType: "Gamification",
    referenceId: null,
    isRead: true,
    createdAt: "2026-11-28T20:00:00+07:00",
  },
]

const offlineReadIds = new Set<string>()

export function getOfflineNotifications(): NotificationDto[] {
  return FALLBACK_NOTIFICATIONS.map((n) =>
    offlineReadIds.has(n.id) ? { ...n, isRead: true } : n,
  )
}

export function markOfflineNotificationRead(id: string) {
  offlineReadIds.add(id)
  emitNotificationsUpdated({ readId: id })
}

export function markAllOfflineNotificationsRead() {
  for (const n of FALLBACK_NOTIFICATIONS) {
    offlineReadIds.add(n.id)
  }
  emitNotificationsUpdated({ unreadCount: 0 })
}

export function getNotificationsPagePath(role?: Role | null): string {
  if (role === "recycler" || role === "staff" || role === "admin") {
    return `/${role}/notifications`
  }
  return "/account/notifications"
}

/** Ánh xạ loại thông báo & reference sang đúng màn hình đích theo vai trò đang đăng nhập. */
export function resolveNotificationTarget(
  note: Pick<NotificationDto, "notificationType" | "referenceType" | "referenceId" | "title" | "message">,
  role?: Role | null,
): NotificationTarget {
  const effectiveRole: Role = role ?? "user"
  const refId = note.referenceId?.trim() || ""
  const orderQs = refId ? `?orderId=${encodeURIComponent(refId)}` : ""
  const nType = (note.notificationType || "").trim().toLowerCase()
  const rType = (note.referenceType || "").trim().toLowerCase()
  const sig = `${nType} ${rType}`
  const text = `${note.title || ""} ${note.message || ""}`.toLowerCase()

  const has = (...keys: string[]) => keys.some((k) => sig.includes(k))
  const hasText = (...keys: string[]) => keys.some((k) => text.includes(k))

  if (has("chat", "message", "proposal", "negotiat")) {
    if (effectiveRole === "user" || effectiveRole === "recycler") {
      return { to: `/chat${orderQs}`, label: "Mở trò chuyện" }
    }
  }

  if (has("complaint", "dispute", "reviewreport")) {
    if (effectiveRole === "staff" || effectiveRole === "admin") {
      return { to: "/staff/complaints", label: "Xử lý khiếu nại" }
    }
    if (effectiveRole === "recycler") {
      return {
        to: rType.includes("review") ? "/recycler/reviews" : "/recycler/requests",
        label: "Xem chi tiết",
      }
    }
    return { to: `/feedback${orderQs}`, label: "Xem khiếu nại" }
  }

  if (has("receipt", "payout", "weigh")) {
    if (effectiveRole === "recycler") {
      return { to: `/recycler/receipt${orderQs}`, label: "Xem biên nhận" }
    }
    if (effectiveRole === "admin") {
      return { to: "/admin/reconciliation", label: "Xem đối soát" }
    }
    if (effectiveRole === "staff") {
      return { to: "/staff/complaints", label: "Xem chi tiết" }
    }
    return { to: `/user/receipt${orderQs}`, label: "Xem biên nhận" }
  }

  if (has("handover", "order", "pickup", "schedule")) {
    if (effectiveRole === "recycler") {
      if (nType.includes("request") || nType.includes("new") || nType.includes("cancel")) {
        return { to: "/recycler/requests", label: "Xem yêu cầu" }
      }
      return { to: `/chat${orderQs}`, label: "Mở đơn thu gom" }
    }
    if (effectiveRole === "staff" || effectiveRole === "admin") {
      return { to: "/admin/reports", label: "Xem báo cáo" }
    }
    return { to: `/chat${orderQs}`, label: "Mở đơn & chat" }
  }

  if (has("kyb", "application", "recyclerprofile", "facility")) {
    if (effectiveRole === "staff" || effectiveRole === "admin") {
      return { to: "/staff/applications", label: "Thẩm định hồ sơ" }
    }
    if (effectiveRole === "recycler") {
      return { to: "/recycler/facility", label: "Hồ sơ kho bãi" }
    }
    return { to: "/join-recycler", label: "Xem đăng ký" }
  }

  if (has("package", "subscription", "vietqr", "payment")) {
    if (effectiveRole === "recycler") {
      return { to: "/recycler/packages", label: "Xem gói dịch vụ" }
    }
    if (effectiveRole === "admin") {
      return { to: "/admin/reconciliation", label: "Xem đối soát" }
    }
    if (effectiveRole === "user") {
      return { to: "/user/payout#citizen-packages", label: "Xem gói dịch vụ" }
    }
  }

  if (has("review", "rating")) {
    if (effectiveRole === "recycler") {
      return { to: "/recycler/reviews", label: "Xem đánh giá" }
    }
    if (effectiveRole === "user") {
      return { to: "/user/transactions", label: "Xem giao dịch" }
    }
  }

  if (has("ai", "dataset", "scan")) {
    if (effectiveRole === "staff" || effectiveRole === "admin") {
      return { to: "/staff/ai-review", label: "Duyệt ảnh AI" }
    }
    return { to: "/scanner", label: "Mở AI phân loại" }
  }

  if (has("blog", "post")) {
    if (effectiveRole === "admin") return { to: "/admin/blog", label: "Duyệt bài Blog" }
    if (effectiveRole === "staff") return { to: "/staff/blog", label: "Quản lý Blog" }
    return { to: "/blog", label: "Đọc Blog" }
  }

  if (has("gamification", "checkin", "tree", "ecofact", "gift", "reward", "voucher", "redemption")) {
    if (effectiveRole === "staff" || effectiveRole === "admin") {
      return {
        to: hasText("fact") ? "/staff/ecofacts" : "/staff/gifts",
        label: "Quản lý quà tặng",
      }
    }
    if (has("tree", "ecofact") || hasText("cây ảo", "tưới", "thu hoạch")) {
      return { to: "/ecofacts", label: "Mở Cây Ảo" }
    }
    return { to: "/rewards", label: "Xem điểm & quà" }
  }

  // Fallback theo từ khóa nội dung khi Backend trả notificationType chung
  if (hasText("khiếu nại", "tranh chấp")) {
    return {
      to: effectiveRole === "staff" || effectiveRole === "admin" ? "/staff/complaints" : "/feedback",
      label: "Xem khiếu nại",
    }
  }
  if (hasText("gói dịch vụ", "gói pro", "premium", "vietqr")) {
    return {
      to: effectiveRole === "recycler" ? "/recycler/packages" : "/user/payout#citizen-packages",
      label: "Xem gói dịch vụ",
    }
  }
  if (hasText("biên nhận", "chốt cân", "chuyển khoản")) {
    return {
      to: effectiveRole === "recycler" ? `/recycler/receipt${orderQs}` : `/user/receipt${orderQs}`,
      label: "Xem biên nhận",
    }
  }
  if (hasText("thương lượng", "tin nhắn", "đề xuất")) {
    if (effectiveRole === "user" || effectiveRole === "recycler") {
      return { to: `/chat${orderQs}`, label: "Mở trò chuyện" }
    }
  }
  if (hasText("thu gom", "bàn giao", "lịch hẹn")) {
    return {
      to: effectiveRole === "recycler" ? "/recycler/requests" : `/chat${orderQs}`,
      label: effectiveRole === "recycler" ? "Xem yêu cầu" : "Mở đơn & chat",
    }
  }
  if (hasText("điểm danh", "điểm xanh", "đổi quà", "voucher")) {
    return { to: "/rewards", label: "Xem điểm & quà" }
  }
  if (hasText("cây ảo", "eco fact")) {
    return { to: "/ecofacts", label: "Mở Cây Ảo" }
  }
  if (hasText("kyb", "đối tác", "thẩm định")) {
    return {
      to:
        effectiveRole === "staff" || effectiveRole === "admin"
          ? "/staff/applications"
          : effectiveRole === "recycler"
            ? "/recycler/facility"
            : "/join-recycler",
      label: "Xem hồ sơ",
    }
  }

  return {
    to: getNotificationsPagePath(effectiveRole),
    label: "Xem thông báo",
  }
}

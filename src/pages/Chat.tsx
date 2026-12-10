import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import type * as signalR from "@microsoft/signalr"
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ClipboardList,
  Clock,
  ImagePlus,
  Info,
  Layers,
  MapPin,
  MessageSquare,
  Package,
  Plus,
  Search,
  SendHorizontal,
  Store,
  User as UserIcon,
  X,
} from "lucide-react"
import HandoverRequestModal, { type HandoverCreatedPayload } from "@/components/HandoverRequestModal"
import { RequiredMark } from "@/components/Portal"
import { ADDRESS } from "@/data/map"
import { WASTES } from "@/data/waste"
import {
  TIME_SLOTS,
  formatCombinedAppointmentSlot,
  formatIsoDateToVi,
  getAppointmentDateBounds,
  getDefaultAppointmentDateAndSlot,
  isTimeSlotInPastForDate,
  splitCombinedAppointmentSlot,
  validateAppointmentSelection,
} from "@/data/handover"
import { clearSessionOnUnauthorized, rotateRefreshTokenSingleFlight } from "@/lib/api"
import { isOwnCollectionPartner } from "@/lib/recyclerDiscoveryApi"
import { getRefreshToken, useRole, useSession } from "@/lib/session"
import {
  acceptOrderInitialTerms,
  createNegotiationChatConnection,
  ensureInquiryOrderForPartner,
  getOrderChatThread,
  isGuid,
  joinOrderChatRoom,
  leaveOrderChatRoom,
  markMessagesAsRead,
  respondToProposal,
  sendChatMessage,
  sendProposal,
  sendTypingIndicator,
  uploadChatAttachment,
} from "@/lib/chatApi"
import type { OrderChatThreadDto } from "@/lib/chatApi"
import {
  fetchHandoverOrdersResult,
  formatOrderDisplayCode,
  type SyncedHandoverOrder,
} from "@/lib/recyclerWorkflowApi"

const DEFAULT_CHAT_PICKUP_ADDRESS =
  "Cổng phụ Khu CNC Hòa Lạc (gần ĐH FPT), Xã Tân Xã, Thạch Thất, Hà Nội"

const CHAT_WASTE_CATEGORIES = [
  { code: "plastic", label: "Nhựa tái chế (PET / HDPE)" },
  { code: "paper", label: "Giấy báo & Tài liệu" },
  { code: "cardboard", label: "Bìa carton" },
  { code: "metal", label: "Kim loại & Vỏ lon" },
  { code: "glass", label: "Thủy tinh" },
] as const

interface ChatSessionItem {
  id: string
  displayCode: string
  citizenUserId?: string
  partner: string
  partnerId?: string
  recyclerId?: string
  slot: string
  status: string
  rawStatus?: string
  isInquiryOnly?: boolean
  address?: string
  categoryCode?: string
  lines?: { wasteId: string; kg: number }[]
  weightKg?: number
  pricePerKg?: number
  lastMessagePreview?: string
  lastMessageSenderId?: string
  lastMessageSenderRole?: string
  lastMessageAt?: string
  unreadCount: number
}

interface PartnerConversationGroup {
  groupKey: string
  partnerName: string
  partnerId?: string
  recyclerId?: string
  citizenUserId?: string
  address?: string
  orders: ChatSessionItem[]
  primaryOrder: ChatSessionItem
  latestOrder: ChatSessionItem
  lastActivityAt?: string
  totalUnreadCount: number
  activeOrderCount: number
}

const CLOSED_CHAT_STATUSES = new Set([
  "cancelled",
  "canceled",
  "rejected",
  "declined",
  "broken",
  "expired",
])

const GENERIC_PARTNER_NAMES = new Set([
  "",
  "vựa thu mua ecolink",
  "cơ sở thu mua ecolink",
  "cơ sở thu mua",
  "người dân ecolink",
])

function normPartnerName(s?: string | null): string {
  return (s ?? "").trim().toLowerCase().replace(/\s+/g, " ")
}

function isGenericPartnerName(s?: string | null): boolean {
  return GENERIC_PARTNER_NAMES.has(normPartnerName(s))
}

function isOrderChatWritable(item?: { rawStatus?: string; status?: string } | null): boolean {
  if (!item) return false
  const s = (item.rawStatus || item.status || "").trim().toLowerCase()
  return !CLOSED_CHAT_STATUSES.has(s)
}

function wasteLineLabel(wasteId?: string | null): string {
  const key = (wasteId ?? "").trim().toLowerCase()
  const matched = WASTES.find((w) => w.id.toLowerCase() === key)
  if (matched) return matched.name
  return categoryLabel(wasteId)
}

function buildPartnerGroups(
  orders: ChatSessionItem[],
  isRecycler: boolean,
): PartnerConversationGroup[] {
  const groups: Array<{
    groupKey: string
    partnerName: string
    partnerId?: string
    recyclerId?: string
    citizenUserId?: string
    address?: string
    orders: ChatSessionItem[]
  }> = []

  for (const o of orders) {
    const oNameNorm = normPartnerName(o.partner)
    let matched = groups.find((g) => {
      if (isRecycler) {
        if (o.citizenUserId && g.citizenUserId) {
          return o.citizenUserId === g.citizenUserId
        }
        return !o.citizenUserId && !g.citizenUserId && normPartnerName(g.partnerName) === oNameNorm
      }
      if (o.recyclerId && (g.recyclerId === o.recyclerId || g.partnerId === o.recyclerId)) {
        return true
      }
      if (o.partnerId && (g.partnerId === o.partnerId || g.recyclerId === o.partnerId)) {
        return true
      }
      return (
        Boolean(oNameNorm) &&
        !isGenericPartnerName(o.partner) &&
        !isGenericPartnerName(g.partnerName) &&
        normPartnerName(g.partnerName) === oNameNorm
      )
    })

    if (!matched) {
      const baseKey = isRecycler
        ? o.citizenUserId || oNameNorm || o.id
        : o.recyclerId || o.partnerId || oNameNorm || o.id
      matched = {
        groupKey: baseKey,
        partnerName: o.partner,
        partnerId: o.partnerId,
        recyclerId: o.recyclerId,
        citizenUserId: o.citizenUserId,
        address: o.address,
        orders: [o],
      }
      groups.push(matched)
    } else {
      matched.orders.push(o)
      if (!matched.partnerId && o.partnerId) matched.partnerId = o.partnerId
      if (!matched.recyclerId && o.recyclerId) matched.recyclerId = o.recyclerId
      if (!matched.citizenUserId && o.citizenUserId) matched.citizenUserId = o.citizenUserId
      if (!matched.address && o.address) matched.address = o.address
      if (isGenericPartnerName(matched.partnerName) && !isGenericPartnerName(o.partner)) {
        matched.partnerName = o.partner
      }
    }
  }

  const parsedTs = (iso?: string): number => {
    if (!iso) return 0
    const t = Date.parse(iso)
    return Number.isNaN(t) ? 0 : t
  }

  return groups
    .map((g) => {
      const sortedOrders = [...g.orders].sort((a, b) => {
        const diff = parsedTs(b.lastMessageAt) - parsedTs(a.lastMessageAt)
        return diff !== 0 ? diff : 0
      })
      const primaryOrder =
        sortedOrders.find((o) => (o.unreadCount || 0) > 0) ||
        sortedOrders.find((o) => !orderStatusMeta(o).isClosed && !o.isInquiryOnly) ||
        sortedOrders.find((o) => !orderStatusMeta(o).isClosed) ||
        sortedOrders[0]
      const latestOrder = sortedOrders[0]
      const totalUnreadCount = sortedOrders.reduce((sum, o) => sum + (o.unreadCount || 0), 0)
      const activeOrderCount = sortedOrders.filter(
        (o) => !orderStatusMeta(o).isClosed && !o.isInquiryOnly,
      ).length

      return {
        ...g,
        orders: sortedOrders,
        primaryOrder,
        latestOrder,
        lastActivityAt: latestOrder.lastMessageAt,
        totalUnreadCount,
        activeOrderCount,
      }
    })
    .sort((a, b) => parsedTs(b.lastActivityAt) - parsedTs(a.lastActivityAt))
}

const AVATAR_TONES = [
  "bg-surface-2 text-brand-deep border-line",
] as const

const IGNORED_NAME_PREFIXES = new Set([
  "cơ",
  "sở",
  "phế",
  "liệu",
  "trạm",
  "vựa",
  "thu",
  "gom",
  "tái",
  "chế",
])

function categoryLabel(code?: string | null): string {
  const found = CHAT_WASTE_CATEGORIES.find(
    (c) => c.code.toLowerCase() === (code ?? "").toLowerCase(),
  )
  return found?.label ?? "Phế liệu tổng hợp"
}

function getInitials(name: string): string {
  const primaryName = name.split(/\s*(?:—|–|\s-\s)\s*/)[0] || name
  const parts = primaryName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return "EL"
  const meaningful = parts.filter((w) => !IGNORED_NAME_PREFIXES.has(w.toLowerCase()))
  const source = meaningful.length >= 2 ? meaningful : parts
  if (source.length === 1) return source[0].slice(0, 2).toUpperCase()
  return `${source[0][0]}${source[source.length - 1][0]}`.toUpperCase()
}

function avatarToneClass(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]
}

function toDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function formatShortChatTime(iso?: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const now = new Date()
  if (toDayKey(d) === toDayKey(now)) {
    return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
  }
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (toDayKey(d) === toDayKey(yesterday)) return "Hôm qua"
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`
}

function formatDayDivider(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const now = new Date()
  if (toDayKey(d) === toDayKey(now)) return "Hôm nay"
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (toDayKey(d) === toDayKey(yesterday)) return "Hôm qua"
  return d.toLocaleDateString("vi-VN")
}

function orderStatusMeta(item: {
  isInquiryOnly?: boolean
  rawStatus?: string
  status?: string
}): { label: string; badgeCls: string; dotCls: string; isClosed: boolean } {
  if (item.isInquiryOnly) {
    return {
      label: "Hỏi giá",
      badgeCls: "bg-brand/10 text-brand-deep border border-brand/20",
      dotCls: "bg-emerald-500",
      isClosed: false,
    }
  }
  const s = (item.rawStatus || item.status || "").trim().toLowerCase()
  if (s === "completed" || s === "done") {
    return {
      label: "Hoàn tất",
      badgeCls: "bg-surface-3 text-body border border-line",
      dotCls: "bg-slate-400",
      isClosed: true,
    }
  }
  if (
    s === "cancelled" ||
    s === "canceled" ||
    s === "rejected" ||
    s === "declined" ||
    s === "broken" ||
    s === "expired"
  ) {
    return {
      label: "Đã hủy",
      badgeCls: "bg-surface-2 text-muted border border-line-soft",
      dotCls: "bg-slate-300",
      isClosed: true,
    }
  }
  if (s === "disputed") {
    return {
      label: "Tranh chấp",
      badgeCls: "bg-amber-50 text-amber-800 border border-amber-200",
      dotCls: "bg-amber-500",
      isClosed: false,
    }
  }
  if (s === "awaitingconfirmation" || s === "awaiting_confirmation" || s === "collected") {
    return {
      label: "Chờ duyệt cân",
      badgeCls: "bg-sky-50 text-sky-700 border border-sky-200",
      dotCls: "bg-sky-500",
      isClosed: false,
    }
  }
  if (s === "accepted" || s === "scheduled" || s === "in_progress" || s === "inprogress") {
    return {
      label: "Đã chốt",
      badgeCls: "bg-emerald-50 text-emerald-700 border border-emerald-200",
      dotCls: "bg-emerald-500",
      isClosed: false,
    }
  }
  if (s === "negotiating") {
    return {
      label: "Thương lượng",
      badgeCls: "bg-amber-50 text-amber-800 border border-amber-200",
      dotCls: "bg-amber-500",
      isClosed: false,
    }
  }
  return {
    label: "Chờ xác nhận",
    badgeCls: "bg-amber-50 text-amber-700 border border-amber-200",
    dotCls: "bg-amber-400",
    isClosed: false,
  }
}

export default function Chat() {
  const [searchParams, setSearchParams] = useSearchParams()
  const session = useSession()
  const role = useRole() || "user"
  const orderIdParam = searchParams.get("orderId")
  const partnerIdParam = searchParams.get("partnerId")
  const partnerFromMap = searchParams.get("partnerName")
  const addressFromMap = searchParams.get("partnerAddress")
  const wasteFromParam = searchParams.get("waste") ?? ""
  const wantsNewHandover = searchParams.get("newHandover") === "1"
  const isRecycler = role === "recycler"
  const isSelfPartnerParam = isOwnCollectionPartner(partnerIdParam, session)

  // Danh sách các phiên chat / đơn bàn giao (trình bày kiểu Messenger sidebar)
  const [availableOrders, setAvailableOrders] = useState<ChatSessionItem[]>([])
  const [ordersLoaded, setOrdersLoaded] = useState(false)
  const [backendConnected, setBackendConnected] = useState(false)

  // Giao diện responsive kiểu Messenger (list vs chat trên mobile + drawer thông tin đơn)
  const [mobileView, setMobileView] = useState<"list" | "chat">(() =>
    orderIdParam || (!isRecycler && (partnerIdParam || partnerFromMap)) ? "chat" : "list",
  )
  const [selfChatNotice, setSelfChatNotice] = useState(isSelfPartnerParam)
  const [showInfoPanel, setShowInfoPanel] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [listFilter, setListFilter] = useState<"all" | "unread" | "active" | "closed">("all")

  // Modal tạo yêu cầu bàn giao tích hợp trực tiếp trong /chat (thay thế trang /user/handover)
  const [handoverModalOpen, setHandoverModalOpen] = useState(false)
  const [handoverLockPartner, setHandoverLockPartner] = useState(false)

  useEffect(() => {
    if (!isSelfPartnerParam) return
    setSelfChatNotice(true)
    if (!orderIdParam) setMobileView("list")
    setSearchParams(
      (prev) => {
        prev.delete("partnerId")
        prev.delete("partnerName")
        prev.delete("partnerAddress")
        prev.delete("newHandover")
        prev.delete("waste")
        return prev
      },
      { replace: true },
    )
  }, [isSelfPartnerParam, orderIdParam, setSearchParams])

  useEffect(() => {
    if (!wantsNewHandover || role === "recycler") return
    setHandoverLockPartner(Boolean(partnerIdParam || partnerFromMap))
    setHandoverModalOpen(true)
    setSearchParams(
      (prev) => {
        prev.delete("newHandover")
        return prev
      },
      { replace: true },
    )
  }, [wantsNewHandover, role, partnerIdParam, partnerFromMap, setSearchParams])

  // Trạng thái đơn hiện tại & đa đơn trong cùng phòng chat
  const [currentOrderId, setCurrentOrderId] = useState<string>(orderIdParam || "")

  const [thread, setThread] = useState<OrderChatThreadDto | null>(null)
  const [timelineMode, setTimelineMode] = useState<"single" | "merged">("single")
  const [groupThreadsMap, setGroupThreadsMap] = useState<Record<string, OrderChatThreadDto>>({})
  const [loadingMergedThreads, setLoadingMergedThreads] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Trạng thái kết nối SignalR
  const [connectionStatus, setConnectionStatus] = useState<
    "connected" | "reconnecting" | "disconnected"
  >("disconnected")

  // Trạng thái đối phương đang gõ phím
  const [partnerTyping, setPartnerTyping] = useState(false)
  const typingTimeoutRef = useRef<number | null>(null)
  const hubRef = useRef<signalR.HubConnection | null>(null)

  // Khung nhập tin nhắn
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [chatErr, setChatErr] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Modal đề xuất thương lượng (kiêm Lên đơn từ Chat - Chiều A)
  const [isProposalModalOpen, setIsProposalModalOpen] = useState(false)
  const [proposalPrice, setProposalPrice] = useState<number>(7500)
  const [proposalWeight, setProposalWeight] = useState<number>(10)
  const [proposalDate, setProposalDate] = useState<string>(
    () => getDefaultAppointmentDateAndSlot().dateIso,
  )
  const [proposalSlot, setProposalSlot] = useState<string>(
    () => getDefaultAppointmentDateAndSlot().slot,
  )
  const [proposalCategory, setProposalCategory] = useState<string>("plastic")
  const [proposalAddress, setProposalAddress] = useState<string>(DEFAULT_CHAT_PICKUP_ADDRESS)
  const [proposalNote, setProposalNote] = useState<string>("")
  const [proposalErr, setProposalErr] = useState<string>("")
  const [submittingProposal, setSubmittingProposal] = useState(false)
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: "proposal"; orderId: string; messageId: string; isAccepted: boolean }
    | { kind: "initial"; orderId: string }
    | null
  >(null)
  const [confirmingAction, setConfirmingAction] = useState(false)

  const appointmentBounds = getAppointmentDateBounds()

  const syncProposalScheduleFromRaw = (rawSlot?: string | null, fallbackScheduledAt?: string | null) => {
    const parsed = splitCombinedAppointmentSlot(rawSlot, fallbackScheduledAt)
    const validationErr = validateAppointmentSelection(parsed.dateIso, parsed.timeSlot)
    if (!validationErr) {
      setProposalDate(parsed.dateIso)
      setProposalSlot(parsed.timeSlot)
      return
    }
    const defaults = getDefaultAppointmentDateAndSlot()
    if (
      parsed.dateIso >= appointmentBounds.minDate &&
      parsed.dateIso <= appointmentBounds.maxDate
    ) {
      setProposalDate(parsed.dateIso)
      const firstValidOnDate =
        TIME_SLOTS.find((s) => !isTimeSlotInPastForDate(parsed.dateIso, s)) ?? defaults.slot
      setProposalSlot(firstValidOnDate)
    } else {
      setProposalDate(defaults.dateIso)
      setProposalSlot(defaults.slot)
    }
  }

  // Modal xem ảnh phóng to
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)

  const hasPartnerContext = Boolean(!isRecycler && (partnerIdParam || partnerFromMap))
  const canCompose = Boolean(currentOrderId || hasPartnerContext)

  const currentOrderIdRef = useRef(currentOrderId)
  currentOrderIdRef.current = currentOrderId
  const hasPartnerContextRef = useRef(hasPartnerContext)
  hasPartnerContextRef.current = hasPartnerContext
  const sessionIdRef = useRef(session?.id)
  sessionIdRef.current = session?.id
  const skipNextThreadLoadIdRef = useRef<string | null>(null)

  const formatOrdersForList = (orders: SyncedHandoverOrder[]): ChatSessionItem[] =>
    (orders || []).map((o) => {
      const rawId = o.id || ""
      const displayCode = o.displayCode || formatOrderDisplayCode(rawId)
      const weightSum = (o.lines || []).reduce((sum, l) => sum + (Number(l.kg) || 0), 0)
      return {
        id: rawId,
        displayCode,
        citizenUserId: o.citizenUserId,
        partner: isRecycler
          ? o.citizenName || `Người dân (${displayCode})`
          : o.recycler || "Vựa thu mua EcoLink",
        partnerId: o.partnerId,
        recyclerId: o.recyclerId,
        slot: o.slot || "09:00 - 11:00",
        status: o.status || "pending",
        rawStatus: o.rawStatus,
        isInquiryOnly: o.isInquiryOnly,
        address: o.address,
        categoryCode: o.categoryCode || o.lines?.[0]?.wasteId,
        lines: o.lines,
        weightKg: weightSum > 0 ? weightSum : undefined,
        pricePerKg: o.agreedPricePerKg ?? o.initialPricePerKg,
        lastMessagePreview: o.lastMessagePreview,
        lastMessageSenderId: o.lastMessageSenderId,
        lastMessageSenderRole: o.lastMessageSenderRole,
        lastMessageAt: o.lastMessageAt,
        unreadCount: rawId === currentOrderIdRef.current ? 0 : (o.unreadCount ?? 0),
      }
    })

  const partnerGroups = useMemo(
    () => buildPartnerGroups(availableOrders, isRecycler),
    [availableOrders, isRecycler],
  )

  const activePartnerGroup = useMemo(() => {
    if (currentOrderId) {
      const byOrder = partnerGroups.find((g) => g.orders.some((o) => o.id === currentOrderId))
      if (byOrder) return byOrder
    }
    if (hasPartnerContext) {
      const targetNorm = normPartnerName(partnerFromMap)
      return (
        partnerGroups.find((g) => {
          const idMatch =
            Boolean(partnerIdParam) &&
            (g.partnerId === partnerIdParam || g.recyclerId === partnerIdParam)
          const nameMatch =
            Boolean(targetNorm) &&
            !isGenericPartnerName(g.partnerName) &&
            normPartnerName(g.partnerName) === targetNorm
          return idMatch || nameMatch
        }) ?? null
      )
    }
    return null
  }, [partnerGroups, currentOrderId, hasPartnerContext, partnerIdParam, partnerFromMap])

  const activePartnerGroupRef = useRef<PartnerConversationGroup | null>(null)
  activePartnerGroupRef.current = activePartnerGroup
  const timelineModeRef = useRef<"single" | "merged">(timelineMode)
  timelineModeRef.current = timelineMode

  const cacheThread = (nextThread: OrderChatThreadDto) => {
    setGroupThreadsMap((prev) => ({ ...prev, [nextThread.orderId]: nextThread }))
    if (nextThread.orderId === currentOrderIdRef.current) {
      setThread(nextThread)
    }
  }

  const updateCachedThread = (
    orderId: string,
    updater: (prev: OrderChatThreadDto) => OrderChatThreadDto,
  ) => {
    setGroupThreadsMap((prev) => {
      const existing = prev[orderId]
      if (!existing) return prev
      return { ...prev, [orderId]: updater(existing) }
    })
    if (orderId === currentOrderIdRef.current) {
      setThread((prev) => (prev && prev.orderId === orderId ? updater(prev) : prev))
    }
  }

  const touchOrderPreview = (
    orderId: string,
    preview: string,
    sentAtIso: string,
    unreadDelta: number,
    meta?: {
      senderId?: string
      senderRole?: string
      rawStatus?: string
      status?: string
      isInquiryOnly?: boolean
      slot?: string
    },
  ) => {
    setAvailableOrders((prev) => {
      const idx = prev.findIndex((o) => o.id === orderId)
      if (idx === -1) return prev
      const existing = prev[idx]
      const updated: ChatSessionItem = {
        ...existing,
        lastMessagePreview: preview,
        lastMessageAt: sentAtIso,
        lastMessageSenderId: meta?.senderId ?? existing.lastMessageSenderId,
        lastMessageSenderRole: meta?.senderRole ?? existing.lastMessageSenderRole,
        rawStatus: meta?.rawStatus ?? existing.rawStatus,
        status: meta?.status ?? existing.status,
        isInquiryOnly:
          typeof meta?.isInquiryOnly === "boolean" ? meta.isInquiryOnly : existing.isInquiryOnly,
        slot: meta?.slot ?? existing.slot,
        unreadCount:
          unreadDelta === 0
            ? 0
            : Math.max(0, (existing.unreadCount || 0) + unreadDelta),
      }
      const next = prev.filter((_, i) => i !== idx)
      return [updated, ...next]
    })
  }

  const selectOrderSession = (orderId: string) => {
    setCurrentOrderId(orderId)
    setMobileView("chat")
    setPartnerTyping(false)
    setAvailableOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, unreadCount: 0 } : o)),
    )
    setSearchParams(
      (prev) => {
        if (orderId) prev.set("orderId", orderId)
        else prev.delete("orderId")
        return prev
      },
      { replace: true },
    )
  }

  // 1. Tải danh sách phiên chat thật của tài khoản đang đăng nhập từ PostgreSQL
  useEffect(() => {
    let active = true
    async function loadOrders() {
      try {
        const res = await fetchHandoverOrdersResult(isRecycler ? "recycler" : "user", {
          includeInquiries: true,
        })
        if (!active) return

        setBackendConnected(res.fromBackend)
        const formatted = formatOrdersForList(res.orders)

        setAvailableOrders(formatted)
        setOrdersLoaded(true)

        if (!orderIdParam) {
          if (hasPartnerContext) {
            const partnerMatches = formatted.filter((o) => {
              const idMatch =
                Boolean(partnerIdParam) &&
                (o.partnerId === partnerIdParam || o.recyclerId === partnerIdParam)
              const nameMatch =
                Boolean(partnerFromMap) &&
                normPartnerName(o.partner) === normPartnerName(partnerFromMap)
              return idMatch || nameMatch
            })
            const preferredMatch =
              partnerMatches.find((o) => !orderStatusMeta(o).isClosed && !o.isInquiryOnly) ||
              partnerMatches.find((o) => !orderStatusMeta(o).isClosed) ||
              partnerMatches[0]

            if (preferredMatch) {
              setCurrentOrderId(preferredMatch.id)
              setAvailableOrders((prev) =>
                prev.map((o) => (o.id === preferredMatch.id ? { ...o, unreadCount: 0 } : o)),
              )
              setSearchParams(
                (prev) => {
                  prev.set("orderId", preferredMatch.id)
                  return prev
                },
                { replace: true },
              )
            } else {
              // Sẵn sàng trò chuyện ngay theo ngữ cảnh cơ sở từ /map (tạo đơn nháp ở tin nhắn/đề xuất đầu tiên)
              setCurrentOrderId("")
              setLoading(false)
            }
          } else if (formatted.length > 0) {
            const grouped = buildPartnerGroups(formatted, isRecycler)
            const initialOrder = grouped[0]?.primaryOrder ?? formatted[0]
            setCurrentOrderId(initialOrder.id)
            setAvailableOrders((prev) =>
              prev.map((o) => (o.id === initialOrder.id ? { ...o, unreadCount: 0 } : o)),
            )
            setSearchParams(
              (prev) => {
                prev.set("orderId", initialOrder.id)
                return prev
              },
              { replace: true },
            )
          } else if (!res.fromBackend) {
            // Chỉ khi máy chủ thực sự ngoại tuyến mới chọn mã đơn mẫu để trình diễn
            const offlineDefaultId = isRecycler ? "BH-2609-0199" : "BH-2609-0184"
            setCurrentOrderId(offlineDefaultId)
          } else {
            // Tài khoản hiện tại chưa có đơn bàn giao nào trên PostgreSQL
            setCurrentOrderId("")
            setLoading(false)
          }
        }
      } catch {
        if (active) {
          setOrdersLoaded(true)
          setLoading(false)
        }
      }
    }
    void loadOrders()
    return () => {
      active = false
    }
  }, [role, isRecycler, orderIdParam, hasPartnerContext, partnerIdParam, partnerFromMap, setSearchParams])

  // Cập nhật khi URL param thay đổi
  useEffect(() => {
    if (orderIdParam && orderIdParam !== currentOrderId) {
      setCurrentOrderId(orderIdParam)
      setMobileView("chat")
    } else if (!orderIdParam && hasPartnerContext) {
      setMobileView("chat")
    }
  }, [orderIdParam, hasPartnerContext, currentOrderId])

  // 2. Tải lịch sử thread của đơn
  useEffect(() => {
    let active = true
    async function loadThread() {
      if (!currentOrderId) {
        if (ordersLoaded) {
          setThread(null)
          setLoading(false)
        }
        return
      }
      if (skipNextThreadLoadIdRef.current === currentOrderId) {
        skipNextThreadLoadIdRef.current = null
        return
      }
      setLoading(true)
      setErrorMsg(null)
      try {
        const data = await getOrderChatThread(currentOrderId)
        if (!active) return
        setThread(data)
        setGroupThreadsMap((prev) => ({ ...prev, [currentOrderId]: data }))
        if (!data.isInquiryOnly) {
          if (data.initialPricePerKg) {
            setProposalPrice(data.agreedPricePerKg || data.initialPricePerKg || 7500)
          }
          if (data.estimatedWeightKg) {
            setProposalWeight(data.estimatedWeightKg || 10)
          }
          if (data.proposedTimeSlot || data.scheduledAt) {
            syncProposalScheduleFromRaw(data.proposedTimeSlot, data.scheduledAt)
          }
          if (data.categoryCode) {
            setProposalCategory(data.categoryCode)
          }
          if (data.pickupAddress) {
            setProposalAddress(data.pickupAddress)
          }
        }
        // Đánh dấu đã đọc & xóa badge chưa đọc ở sidebar
        setAvailableOrders((prev) =>
          prev.map((o) => (o.id === currentOrderId ? { ...o, unreadCount: 0 } : o)),
        )
        markMessagesAsRead(currentOrderId).catch(() => {})
      } catch (err) {
        if (!active) return
        setErrorMsg(err instanceof Error ? err.message : "Không thể tải phòng chat.")
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadThread()
    return () => {
      active = false
    }
  }, [currentOrderId, ordersLoaded])

  // 2b. Tải đồng bộ lịch sử nhiều đơn trong cùng phòng khi bật chế độ Gộp tất cả
  useEffect(() => {
    if (timelineMode !== "merged" || !activePartnerGroup || activePartnerGroup.orders.length <= 1) {
      return
    }

    const targetOrders = activePartnerGroup.orders.slice(0, 10)
    const unreadIds = targetOrders.filter((o) => (o.unreadCount || 0) > 0).map((o) => o.id)
    if (unreadIds.length > 0) {
      const unreadSet = new Set(unreadIds)
      setAvailableOrders((prev) =>
        prev.map((o) => (unreadSet.has(o.id) ? { ...o, unreadCount: 0 } : o)),
      )
      for (const uid of unreadIds) {
        markMessagesAsRead(uid).catch(() => {})
      }
    }

    const missingIds = targetOrders.map((o) => o.id).filter((id) => !groupThreadsMap[id])
    if (missingIds.length === 0) return

    let active = true
    setLoadingMergedThreads(true)
    void Promise.all(missingIds.map((id) => getOrderChatThread(id).catch(() => null)))
      .then((results) => {
        if (!active) return
        setGroupThreadsMap((prev) => {
          const next = { ...prev }
          for (const t of results) {
            if (t) next[t.orderId] = t
          }
          return next
        })
      })
      .finally(() => {
        if (active) setLoadingMergedThreads(false)
      })

    return () => {
      active = false
    }
  }, [timelineMode, activePartnerGroup, groupThreadsMap])

  // Tham chiếu khung cuộn tin nhắn (cuộn nội bộ trong khung, không kéo trôi window)
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  const lastScrollSigRef = useRef<string>("")
  const orderPillsScrollRef = useRef<HTMLDivElement | null>(null)

  // Hỗ trợ lăn chuột (dọc -> ngang) cho dải thẻ đa đơn ở đầu khung chat
  useEffect(() => {
    const el = orderPillsScrollRef.current
    if (!el) return
    const handleWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
      if (delta === 0) return
      e.preventDefault()
      el.scrollLeft += delta
    }
    el.addEventListener("wheel", handleWheel, { passive: false })
    return () => {
      el.removeEventListener("wheel", handleWheel)
    }
  }, [activePartnerGroup?.groupKey, activePartnerGroup?.orders.length])

  // Giữ cửa sổ trình duyệt ở đầu trang khi mới điều hướng vào /chat
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "auto" })
    }
  }, [])

  // Tự động cuộn bên trong khung chat khi đổi đơn hoặc có tin nhắn mới
  useEffect(() => {
    const container = messagesContainerRef.current
    if (!container) return
    const activeOrdersCount =
      timelineMode === "merged"
        ? (activePartnerGroup?.orders.reduce(
            (sum, o) => sum + (groupThreadsMap[o.id]?.messages.items.length ?? 0),
            0,
          ) ?? 0)
        : (thread?.messages.items.length ?? 0)
    const items = thread?.messages.items ?? []
    const lastId = items[items.length - 1]?.id ?? ""
    const nextSig = `${timelineMode}|${activePartnerGroup?.groupKey ?? ""}|${currentOrderId ?? "offline"}|${activeOrdersCount}|${lastId}|${partnerTyping ? "1" : "0"}`
    if (lastScrollSigRef.current === nextSig) return
    const switchedOrder = !lastScrollSigRef.current.includes(`|${currentOrderId ?? "offline"}|`)
    lastScrollSigRef.current = nextSig

    container.scrollTo({
      top: container.scrollHeight,
      behavior: switchedOrder ? "auto" : "smooth",
    })
  }, [
    currentOrderId,
    thread?.messages.items,
    timelineMode,
    activePartnerGroup,
    groupThreadsMap,
    partnerTyping,
    mobileView,
  ])

  const joinedRoomsRef = useRef<Set<string>>(new Set())

  // 3. Khởi tạo kết nối thời gian thực SignalR Hub ngay khi mở trang Chat
  useEffect(() => {
    const hub = createNegotiationChatConnection({
      onReceiveMessage: (payload) => {
        const preview =
          payload.message.messageType === "Image"
            ? "Đã gửi ảnh phế liệu"
            : payload.message.messageContent || "Tin nhắn mới"
        const isCurrent = payload.orderId === currentOrderIdRef.current
        const inActiveGroup = Boolean(
          activePartnerGroupRef.current?.orders.some((o) => o.id === payload.orderId),
        )
        const isVisibleInView =
          isCurrent || (timelineModeRef.current === "merged" && inActiveGroup)
        const sentByOther =
          Boolean(sessionIdRef.current) && payload.message.senderUserId !== sessionIdRef.current

        touchOrderPreview(
          payload.orderId,
          preview,
          payload.message.sentAt,
          isVisibleInView ? 0 : sentByOther ? 1 : 0,
          {
            senderId: payload.message.senderUserId,
            senderRole: payload.message.senderRole,
          },
        )

        updateCachedThread(payload.orderId, (prev) => {
          if (prev.messages.items.some((m) => m.id === payload.message.id)) return prev
          return {
            ...prev,
            messages: {
              ...prev.messages,
              items: [...prev.messages.items, payload.message],
              totalRecords: prev.messages.totalRecords + 1,
            },
          }
        })

        if (isVisibleInView) {
          markMessagesAsRead(payload.orderId).catch(() => {})
        }
      },
      onProposalCreated: (payload) => {
        const nextProp = payload.proposalMessage.proposal
        const preview = nextProp?.proposedPricePerKg
          ? `Đề xuất: ${nextProp.proposedPricePerKg.toLocaleString("vi-VN")} đ/kg · ${nextProp.proposedWeightKg} kg`
          : "Bản đề xuất thương lượng"
        const isCurrent = payload.orderId === currentOrderIdRef.current
        const inActiveGroup = Boolean(
          activePartnerGroupRef.current?.orders.some((o) => o.id === payload.orderId),
        )
        const isVisibleInView =
          isCurrent || (timelineModeRef.current === "merged" && inActiveGroup)
        const sentByOther =
          Boolean(sessionIdRef.current) &&
          payload.proposalMessage.senderUserId !== sessionIdRef.current

        touchOrderPreview(
          payload.orderId,
          preview,
          payload.proposalMessage.sentAt,
          isVisibleInView ? 0 : sentByOther ? 1 : 0,
          {
            senderId: payload.proposalMessage.senderUserId,
            senderRole: payload.proposalMessage.senderRole,
            rawStatus: "Negotiating",
            isInquiryOnly: false,
            slot: nextProp?.proposedTimeSlot,
          },
        )

        updateCachedThread(payload.orderId, (prev) => {
          const supersededSet = new Set(payload.supersededMessageIds || [])
          const updatedItems = prev.messages.items.map((m) => {
            if (supersededSet.has(m.id) && m.proposal) {
              return {
                ...m,
                proposal: { ...m.proposal, proposalStatus: "Superseded" as const },
              }
            }
            return m
          })
          if (!updatedItems.some((m) => m.id === payload.proposalMessage.id)) {
            updatedItems.push(payload.proposalMessage)
          }
          return {
            ...prev,
            orderStatus: "Negotiating",
            isInquiryOnly: false,
            initialPricePerKg:
              prev.initialPricePerKg ?? nextProp?.proposedPricePerKg ?? prev.initialPricePerKg,
            estimatedWeightKg: nextProp?.proposedWeightKg ?? prev.estimatedWeightKg,
            proposedTimeSlot: nextProp?.proposedTimeSlot ?? prev.proposedTimeSlot,
            categoryCode: nextProp?.categoryCode ?? prev.categoryCode,
            pickupAddress: nextProp?.pickupAddress ?? prev.pickupAddress,
            activeProposal: payload.proposalMessage,
            messages: {
              ...prev.messages,
              items: updatedItems,
              totalRecords: updatedItems.length,
            },
          }
        })

        if (isVisibleInView) {
          markMessagesAsRead(payload.orderId).catch(() => {})
        }
      },
      onProposalResponded: (payload) => {
        const isAccepted = payload.result.proposalStatus === "Accepted"
        const isCurrent = payload.orderId === currentOrderIdRef.current
        const inActiveGroup = Boolean(
          activePartnerGroupRef.current?.orders.some((o) => o.id === payload.orderId),
        )
        const isVisibleInView =
          isCurrent || (timelineModeRef.current === "merged" && inActiveGroup)

        touchOrderPreview(
          payload.orderId,
          isAccepted ? "Đã chấp thuận điều khoản thu gom" : "Đã phản hồi bản đề xuất",
          payload.result.acceptedAt || new Date().toISOString(),
          isVisibleInView ? 0 : 1,
          {
            senderRole: "System",
            rawStatus: payload.result.orderStatus,
            status: isAccepted ? "accepted" : undefined,
          },
        )

        updateCachedThread(payload.orderId, (prev) => {
          const updatedItems = prev.messages.items.map((m) => {
            if (m.id === payload.result.proposalMessageId && m.proposal) {
              return {
                ...m,
                proposal: {
                  ...m.proposal,
                  proposalStatus: payload.result.proposalStatus,
                },
              }
            }
            return m
          })

          const sysMsg = payload.result.systemMessage
          if (sysMsg && !updatedItems.some((m) => m.id === sysMsg.id)) {
            updatedItems.push(sysMsg)
          }

          return {
            ...prev,
            orderStatus: payload.result.orderStatus,
            isProposalLocked: payload.result.isProposalLocked,
            agreedPricePerKg: payload.result.agreedPricePerKg ?? prev.agreedPricePerKg,
            estimatedWeightKg: payload.result.confirmedWeightKg ?? prev.estimatedWeightKg,
            confirmedTimeSlot: payload.result.confirmedTimeSlot ?? prev.confirmedTimeSlot,
            acceptedAt: payload.result.acceptedAt ?? prev.acceptedAt,
            activeProposal: isAccepted ? null : prev.activeProposal,
            messages: {
              ...prev.messages,
              items: updatedItems,
              totalRecords: updatedItems.length,
            },
          }
        })
      },
      onMessagesMarkedAsRead: (payload) => {
        updateCachedThread(payload.orderId, (prev) => ({
          ...prev,
          messages: {
            ...prev.messages,
            items: prev.messages.items.map((m) => ({ ...m, isRead: true })),
          },
        }))
      },
      onUserTypingChanged: (payload) => {
        const inActiveGroup = Boolean(
          activePartnerGroupRef.current?.orders.some((o) => o.id === payload.orderId),
        )
        if (payload.orderId === currentOrderIdRef.current || inActiveGroup) {
          if (payload.isTyping) {
            setPartnerTyping(true)
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
            typingTimeoutRef.current = window.setTimeout(() => {
              setPartnerTyping(false)
            }, 3000)
          } else {
            setPartnerTyping(false)
          }
        }
      },
      onOrderChatUpdated: (payload) => {
        void fetchHandoverOrdersResult(isRecycler ? "recycler" : "user", {
          includeInquiries: true,
        })
          .then((res) => {
            setAvailableOrders(formatOrdersForList(res.orders))
            const activeId = currentOrderIdRef.current
            const inActiveGroup = Boolean(
              payload?.orderId &&
                activePartnerGroupRef.current?.orders.some((o) => o.id === payload.orderId),
            )
            if (!activeId && !hasPartnerContextRef.current && payload?.orderId) {
              setCurrentOrderId(payload.orderId)
              setSearchParams(
                (prev) => {
                  prev.set("orderId", payload.orderId)
                  return prev
                },
                { replace: true },
              )
            } else if (
              payload?.orderId &&
              (payload.orderId === activeId ||
                (timelineModeRef.current === "merged" && inActiveGroup)) &&
              (payload.eventType === "OrderStatusUpdated" ||
                payload.eventType === "OrderTimeSlotUpdated")
            ) {
              void getOrderChatThread(payload.orderId)
                .then(cacheThread)
                .catch(() => {})
            }
          })
          .catch(() => {})
      },
      onReconnecting: () => setConnectionStatus("reconnecting"),
      onReconnected: () => {
        setConnectionStatus("connected")
        if (!hub) return
        const idsToJoin = new Set<string>(
          activePartnerGroupRef.current
            ? activePartnerGroupRef.current.orders.slice(0, 10).map((o) => o.id).filter(isGuid)
            : [],
        )
        if (isGuid(currentOrderIdRef.current)) idsToJoin.add(currentOrderIdRef.current)
        const nextJoined = new Set<string>()
        for (const id of idsToJoin) {
          nextJoined.add(id)
          joinOrderChatRoom(hub, id).catch(() => {})
        }
        joinedRoomsRef.current = nextJoined
      },
      onClose: () => {
        joinedRoomsRef.current.clear()
        setConnectionStatus("disconnected")
      },
    })

    if (!hub) return
    hubRef.current = hub

    hub
      .start()
      .then(() => {
        setConnectionStatus("connected")
        const idsToJoin = new Set<string>(
          activePartnerGroupRef.current
            ? activePartnerGroupRef.current.orders.slice(0, 10).map((o) => o.id).filter(isGuid)
            : [],
        )
        if (isGuid(currentOrderIdRef.current)) idsToJoin.add(currentOrderIdRef.current)
        const nextJoined = new Set<string>()
        for (const id of idsToJoin) {
          nextJoined.add(id)
          void joinOrderChatRoom(hub, id).catch(() => {})
        }
        joinedRoomsRef.current = nextJoined
      })
      .catch(async (err) => {
        setConnectionStatus("disconnected")
        const msg = err instanceof Error ? err.message : String(err ?? "")
        const status = (err as { statusCode?: number } | null)?.statusCode
        if (status === 401 || /\b401\b|Unauthorized/i.test(msg)) {
          if (getRefreshToken()) {
            const renewed = await rotateRefreshTokenSingleFlight()
            if (renewed) return
          }
          clearSessionOnUnauthorized()
        }
      })

    return () => {
      joinedRoomsRef.current.clear()
      hub.stop().catch(() => {})
      hubRef.current = null
    }
  }, [role, session?.id, isRecycler, setSearchParams])

  // Tham gia / rời phòng chat của toàn bộ các đơn thuộc đối tác đang mở
  const activeGroupOrderIdsKey = useMemo(() => {
    const ids = activePartnerGroup
      ? activePartnerGroup.orders.slice(0, 10).map((o) => o.id).filter(isGuid)
      : isGuid(currentOrderId)
        ? [currentOrderId]
        : []
    return Array.from(new Set(ids)).join(",")
  }, [activePartnerGroup, currentOrderId])

  useEffect(() => {
    const hub = hubRef.current
    if (!hub || connectionStatus !== "connected") return

    const desired = new Set(activeGroupOrderIdsKey ? activeGroupOrderIdsKey.split(",") : [])
    const joined = joinedRoomsRef.current

    for (const id of desired) {
      if (!joined.has(id)) {
        joined.add(id)
        joinOrderChatRoom(hub, id).catch(() => {})
      }
    }
    for (const oldId of Array.from(joined)) {
      if (!desired.has(oldId)) {
        joined.delete(oldId)
        leaveOrderChatRoom(hub, oldId).catch(() => {})
      }
    }
  }, [activeGroupOrderIdsKey, connectionStatus])

  // Đảm bảo luôn có orderId ghi được tin nhắn trên PostgreSQL trong cùng phòng đối tác
  const ensureActiveOrderId = async (): Promise<string> => {
    const currentOrderMeta = currentOrderId
      ? availableOrders.find((o) => o.id === currentOrderId)
      : undefined
    const isCurrentChatOpen = thread
      ? thread.orderId === currentOrderId
        ? thread.isChatOpen
        : isOrderChatWritable(currentOrderMeta)
      : isOrderChatWritable(currentOrderMeta)

    if (currentOrderId && isCurrentChatOpen) {
      return currentOrderId
    }

    const writableSibling = activePartnerGroup?.orders.find((o) => isOrderChatWritable(o))
    if (writableSibling) {
      selectOrderSession(writableSibling.id)
      return writableSibling.id
    }

    const targetPartnerId =
      activePartnerGroup?.partnerId || activePartnerGroup?.recyclerId || partnerIdParam || undefined
    const targetPartnerName = activePartnerGroup?.partnerName || partnerFromMap || undefined

    if (isOwnCollectionPartner(targetPartnerId ?? partnerIdParam, session)) {
      throw new Error("Không thể tạo cuộc trò chuyện thương lượng với cơ sở của chính bạn.")
    }
    if (!targetPartnerId && !targetPartnerName) {
      throw new Error("Vui lòng chọn một cơ sở thu mua từ bản đồ hoặc chọn cuộc trò chuyện có sẵn.")
    }
    if (isRecycler) {
      throw new Error("Đơn bàn giao hiện đã đóng kênh chat; vui lòng chọn đơn khác đang hoạt động.")
    }

    const created = await ensureInquiryOrderForPartner({
      partnerId: targetPartnerId,
      partnerName: targetPartnerName,
    })

    const newId = created.id
    setAvailableOrders((prev) => {
      if (prev.some((o) => o.id === newId)) return prev
      return [
        {
          id: newId,
          displayCode: created.displayCode || formatOrderDisplayCode(newId),
          partner:
            created.partnerName ||
            targetPartnerName ||
            "Vựa thu mua EcoLink",
          partnerId: targetPartnerId,
          recyclerId: targetPartnerId,
          slot: "",
          status: "pending",
          rawStatus: "Negotiating",
          isInquiryOnly: true,
          address: activePartnerGroup?.address || addressFromMap || undefined,
          lastMessageAt: new Date().toISOString(),
          unreadCount: 0,
        },
        ...prev,
      ]
    })

    skipNextThreadLoadIdRef.current = newId
    setCurrentOrderId(newId)
    setMobileView("chat")
    setSearchParams(
      (prev) => {
        prev.set("orderId", newId)
        return prev
      },
      { replace: true },
    )

    if (hubRef.current && isGuid(newId)) {
      joinedRoomsRef.current.add(newId)
      await joinOrderChatRoom(hubRef.current, newId).catch(() => {})
    }

    return newId
  }

  const sendTextDirect = async (rawText: string) => {
    const text = rawText.trim()
    if (sending) return
    if (!text) {
      setChatErr("Vui lòng nhập nội dung tin nhắn hoặc chọn ảnh phế liệu để gửi.")
      return
    }
    if (text.length > 2000) {
      setChatErr("Nội dung tin nhắn không được vượt quá 2000 ký tự.")
      return
    }

    setChatErr("")
    setSending(true)
    try {
      const prevOrderId = currentOrderId
      const targetOrderId = await ensureActiveOrderId()
      const created = await sendChatMessage(targetOrderId, {
        messageType: "Text",
        messageContent: text,
      })
      setDraft("")

      touchOrderPreview(targetOrderId, text, created.sentAt || new Date().toISOString(), 0, {
        senderId: session?.id,
        senderRole: role === "recycler" ? "Recycler" : "User",
      })

      if (!prevOrderId || targetOrderId !== prevOrderId) {
        skipNextThreadLoadIdRef.current = targetOrderId
        setCurrentOrderId(targetOrderId)
        setMobileView("chat")
        setSearchParams(
          (prev) => {
            prev.set("orderId", targetOrderId)
            return prev
          },
          { replace: true },
        )
        const freshThread = await getOrderChatThread(targetOrderId)
        cacheThread(freshThread)
        markMessagesAsRead(targetOrderId).catch(() => {})
      } else {
        updateCachedThread(targetOrderId, (prev) => {
          if (prev.messages.items.some((m) => m.id === created.id)) return prev
          return {
            ...prev,
            messages: {
              ...prev.messages,
              items: [...prev.messages.items, created],
              totalRecords: prev.messages.totalRecords + 1,
            },
          }
        })
      }
    } catch (err) {
      setChatErr(err instanceof Error ? err.message : "Không thể gửi tin nhắn.")
    } finally {
      setSending(false)
    }
  }

  // Gửi tin nhắn Text
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    await sendTextDirect(draft)
  }

  // Tải ảnh thực tế phế liệu lên R2 và gửi tin nhắn Image
  const handleSelectImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setChatErr("")
    const validType =
      /^image\/(jpeg|jpg|png|webp)$/i.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)
    if (!validType) {
      setChatErr(`Tệp "${file.name}" không phải ảnh JPG, PNG hoặc WEBP hợp lệ.`)
      if (fileInputRef.current) fileInputRef.current.value = ""
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setChatErr(`Ảnh "${file.name}" vượt quá dung lượng tối đa 10 MB.`)
      if (fileInputRef.current) fileInputRef.current.value = ""
      return
    }

    setUploadingImage(true)
    try {
      const prevOrderId = currentOrderId
      const targetOrderId = await ensureActiveOrderId()
      const uploaded = await uploadChatAttachment(targetOrderId, file)
      const created = await sendChatMessage(targetOrderId, {
        messageType: "Image",
        attachmentUrl: uploaded.attachmentUrl,
        messageContent: `Ảnh chụp phế liệu: ${file.name}`,
      })

      touchOrderPreview(
        targetOrderId,
        "Đã gửi ảnh phế liệu",
        created.sentAt || new Date().toISOString(),
        0,
        {
          senderId: session?.id,
          senderRole: role === "recycler" ? "Recycler" : "User",
        },
      )

      if (!prevOrderId || targetOrderId !== prevOrderId) {
        skipNextThreadLoadIdRef.current = targetOrderId
        setCurrentOrderId(targetOrderId)
        setMobileView("chat")
        setSearchParams(
          (prev) => {
            prev.set("orderId", targetOrderId)
            return prev
          },
          { replace: true },
        )
        const freshThread = await getOrderChatThread(targetOrderId)
        cacheThread(freshThread)
        markMessagesAsRead(targetOrderId).catch(() => {})
      } else {
        updateCachedThread(targetOrderId, (prev) => {
          if (prev.messages.items.some((m) => m.id === created.id)) return prev
          return {
            ...prev,
            messages: {
              ...prev.messages,
              items: [...prev.messages.items, created],
              totalRecords: prev.messages.totalRecords + 1,
            },
          }
        })
      }
    } catch (err) {
      setChatErr(err instanceof Error ? err.message : "Tải ảnh phế liệu thất bại.")
    } finally {
      setUploadingImage(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  // Gửi đề xuất giá, loại phế liệu, điểm hẹn & ngày/khung giờ mới (BR-NEG-04 + Chiều A Lên đơn trong Chat)
  const handleSendProposal = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!Number.isFinite(proposalPrice) || proposalPrice <= 0) {
      setProposalErr("Vui lòng nhập đơn giá thu mua đề xuất lớn hơn 0 đ/kg.")
      return
    }
    if (!Number.isFinite(proposalWeight) || proposalWeight <= 0) {
      setProposalErr("Vui lòng nhập khối lượng ước tính lớn hơn 0 kg.")
      return
    }
    const scheduleErr = validateAppointmentSelection(proposalDate, proposalSlot)
    if (scheduleErr) {
      setProposalErr(scheduleErr)
      return
    }
    if (proposalAddress.trim().length < 5 || proposalAddress.trim().length > 255) {
      setProposalErr("Địa điểm thu gom phải từ 5 đến 255 ký tự.")
      return
    }
    if (proposalNote.trim().length > 500) {
      setProposalErr("Ghi chú đề xuất không được vượt quá 500 ký tự.")
      return
    }
    setProposalErr("")

    const combinedSlot = formatCombinedAppointmentSlot(proposalDate, proposalSlot)

    setSubmittingProposal(true)
    try {
      const prevOrderId = currentOrderId
      const cleanAddress = proposalAddress.trim() || DEFAULT_CHAT_PICKUP_ADDRESS
      const targetOrderId = await ensureActiveOrderId()

      const createdProposal = await sendProposal(targetOrderId, {
        proposedPricePerKg: Number(proposalPrice),
        proposedWeightKg: Number(proposalWeight),
        proposedTimeSlot: combinedSlot,
        categoryCode: proposalCategory,
        pickupAddress: cleanAddress,
        note: proposalNote.trim() || undefined,
      })

      touchOrderPreview(
        targetOrderId,
        `Đề xuất: ${Number(proposalPrice).toLocaleString("vi-VN")} đ/kg · ${Number(proposalWeight)} kg`,
        createdProposal.sentAt || new Date().toISOString(),
        0,
        {
          senderId: session?.id,
          senderRole: role === "recycler" ? "Recycler" : "User",
          rawStatus: "Negotiating",
          isInquiryOnly: false,
          slot: proposalSlot,
        },
      )

      if (!prevOrderId || targetOrderId !== prevOrderId) {
        skipNextThreadLoadIdRef.current = targetOrderId
        setCurrentOrderId(targetOrderId)
        setMobileView("chat")
        setSearchParams(
          (prev) => {
            prev.set("orderId", targetOrderId)
            return prev
          },
          { replace: true },
        )
        const freshThread = await getOrderChatThread(targetOrderId)
        cacheThread(freshThread)
        markMessagesAsRead(targetOrderId).catch(() => {})
      } else {
        updateCachedThread(targetOrderId, (prev) => {
          const items = prev.messages.items.map((m) => {
            if (m.proposal && m.proposal.proposalStatus === "Pending") {
              return {
                ...m,
                proposal: { ...m.proposal, proposalStatus: "Superseded" as const },
              }
            }
            return m
          })
          return {
            ...prev,
            orderStatus: "Negotiating",
            isInquiryOnly: false,
            initialPricePerKg: prev.initialPricePerKg ?? Number(proposalPrice),
            categoryCode: proposalCategory,
            pickupAddress: cleanAddress,
            estimatedWeightKg: Number(proposalWeight),
            proposedTimeSlot: combinedSlot,
            activeProposal: createdProposal,
            messages: {
              ...prev.messages,
              items: [...items, createdProposal],
              totalRecords: items.length + 1,
            },
          }
        })
      }
      setIsProposalModalOpen(false)
      setProposalNote("")
    } catch (err) {
      setProposalErr(err instanceof Error ? err.message : "Không thể gửi đề xuất thương lượng.")
    } finally {
      setSubmittingProposal(false)
    }
  }

  // Phản hồi đề xuất: mở hộp thoại xác nhận trong ứng dụng thay vì confirm() trình duyệt (BR-NEG-03, BR-NEG-05)
  const handleRespondProposal = (
    targetOrderId: string,
    messageId: string,
    isAccepted: boolean,
  ) => {
    if (!targetOrderId) return
    setPendingConfirm({ kind: "proposal", orderId: targetOrderId, messageId, isAccepted })
  }

  const executeRespondProposal = async (
    targetOrderId: string,
    messageId: string,
    isAccepted: boolean,
  ) => {
    if (!targetOrderId) return
    setChatErr("")
    try {
      const result = await respondToProposal(targetOrderId, messageId, {
        isAccepted,
        responseNote: isAccepted ? "Đồng ý chốt điều khoản này." : "Đã từ chối đề xuất.",
      })

      touchOrderPreview(
        targetOrderId,
        isAccepted ? "Đã chốt điều khoản thu gom" : "Đã từ chối bản đề xuất",
        result.acceptedAt || new Date().toISOString(),
        0,
        {
          senderRole: "System",
          rawStatus: result.orderStatus,
          status: isAccepted ? "accepted" : undefined,
        },
      )

      updateCachedThread(targetOrderId, (prev) => {
        const updated = prev.messages.items.map((m) => {
          if (m.id === messageId && m.proposal) {
            return {
              ...m,
              proposal: { ...m.proposal, proposalStatus: result.proposalStatus },
            }
          }
          return m
        })

        if (result.systemMessage) {
          updated.push(result.systemMessage)
        }

        return {
          ...prev,
          orderStatus: result.orderStatus,
          isProposalLocked: result.isProposalLocked,
          agreedPricePerKg: result.agreedPricePerKg ?? prev.agreedPricePerKg,
          confirmedTimeSlot: result.confirmedTimeSlot ?? prev.confirmedTimeSlot,
          acceptedAt: result.acceptedAt ?? prev.acceptedAt,
          activeProposal: isAccepted ? null : prev.activeProposal,
          messages: {
            ...prev.messages,
            items: updated,
            totalRecords: updated.length,
          },
        }
      })
    } catch (err) {
      setChatErr(err instanceof Error ? err.message : "Thao tác không thành công.")
    }
  }

  // Recycler chấp nhận trực tiếp điều khoản ban đầu (R-05 / BR-NEG-05)
  const handleAcceptInitialTerms = (targetOrderId: string = currentOrderId) => {
    if (!targetOrderId) return
    setPendingConfirm({ kind: "initial", orderId: targetOrderId })
  }

  const executeAcceptInitialTerms = async (targetOrderId: string) => {
    if (!targetOrderId) return
    setChatErr("")
    try {
      const result = await acceptOrderInitialTerms(targetOrderId)
      touchOrderPreview(
        targetOrderId,
        "Đã xác nhận lịch hẹn ban đầu",
        result.acceptedAt || new Date().toISOString(),
        0,
        {
          senderRole: "System",
          rawStatus: "Accepted",
          status: "accepted",
        },
      )
      updateCachedThread(targetOrderId, (prev) => {
        const updated = [...prev.messages.items]
        if (result.systemMessage) {
          updated.push(result.systemMessage)
        }
        return {
          ...prev,
          orderStatus: "Accepted",
          isProposalLocked: true,
          agreedPricePerKg: result.agreedPricePerKg ?? prev.initialPricePerKg,
          confirmedTimeSlot: result.confirmedTimeSlot ?? prev.proposedTimeSlot,
          activeProposal: null,
          messages: {
            ...prev.messages,
            items: updated,
            totalRecords: updated.length,
          },
        }
      })
    } catch (err) {
      setChatErr(err instanceof Error ? err.message : "Không thể chốt đơn.")
    }
  }

  const matchedOrderMeta = currentOrderId
    ? availableOrders.find((o) => o.id === currentOrderId)
    : undefined
  const isInquiryOrder = Boolean(
    currentOrderId && (thread ? thread.isInquiryOnly : matchedOrderMeta?.isInquiryOnly),
  )

  const partnerDisplayName = !currentOrderId
    ? isRecycler
      ? "Chọn đoạn chat"
      : activePartnerGroup?.partnerName || partnerFromMap || "Chọn cơ sở để trò chuyện"
    : isRecycler
      ? thread?.citizenName || matchedOrderMeta?.partner || activePartnerGroup?.partnerName || "Người dân EcoLink"
      : thread?.facilityName || matchedOrderMeta?.partner || activePartnerGroup?.partnerName || partnerFromMap || "Vựa phế liệu EcoGreen"
  const partnerAddress = isInquiryOrder
    ? addressFromMap || matchedOrderMeta?.address || activePartnerGroup?.address || DEFAULT_CHAT_PICKUP_ADDRESS
    : thread?.pickupAddress ||
      matchedOrderMeta?.address ||
      activePartnerGroup?.address ||
      addressFromMap ||
      (currentOrderId ? ADDRESS : "Chưa chọn điểm hẹn")
  const orderDisplayCode = !currentOrderId
    ? hasPartnerContext || activePartnerGroup
      ? "Hỏi giá · Chưa lên đơn"
      : "Chưa chọn phiên chat"
    : isInquiryOrder
      ? "Hỏi giá · Chưa lên đơn"
      : formatOrderDisplayCode(currentOrderId)
  const handleHandoverCreated = (created: HandoverCreatedPayload) => {
    setHandoverModalOpen(false)
    setHandoverLockPartner(false)
    const item: ChatSessionItem = {
      id: created.id,
      displayCode: created.displayCode || formatOrderDisplayCode(created.id),
      citizenUserId: session?.id,
      partner: created.partnerName || activePartnerGroup?.partnerName || partnerFromMap || "Cơ sở thu mua",
      partnerId: created.partnerId,
      recyclerId: created.partnerId,
      slot: `${created.dateVi} · ${created.slot}`,
      status: "pending",
      rawStatus: "Pending",
      isInquiryOnly: false,
      address: created.address,
      categoryCode: created.categoryCode,
      lines: created.lines?.map((l) => ({ wasteId: l.wasteId, kg: l.kg })),
      weightKg: created.weightKg,
      pricePerKg: created.unitPricePerKg,
      lastMessagePreview: `Yêu cầu mới · ${created.weightKg} kg (${created.dateVi} ${created.slot})`,
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
    }
    setAvailableOrders((prev) => [item, ...prev.filter((o) => o.id !== item.id)])
    selectOrderSession(created.id)
    void getOrderChatThread(created.id).then(cacheThread).catch(() => {})
  }

  // Tính tiền ước tính
  const activePrice = thread?.agreedPricePerKg || thread?.initialPricePerKg || matchedOrderMeta?.pricePerKg || 7000
  const activeWeight = thread?.estimatedWeightKg || matchedOrderMeta?.weightKg || 10
  const estimatedTotal = activePrice * activeWeight
  const statusLower = (thread?.orderStatus ?? matchedOrderMeta?.rawStatus ?? "").toLowerCase()
  const nextStepAction: { to?: string; action?: () => void; label: string } = (() => {
    if (!currentOrderId) {
      return isRecycler
        ? { to: "/recycler/requests", label: "Xem đơn thu gom" }
        : {
            action: () => {
              setHandoverLockPartner(Boolean(activePartnerGroup || hasPartnerContext))
              setHandoverModalOpen(true)
            },
            label: "Tạo yêu cầu bàn giao",
          }
    }
    if (statusLower === "accepted" || statusLower === "scheduled") {
      return isRecycler
        ? {
            to: `/recycler/receipt?orderId=${encodeURIComponent(currentOrderId)}`,
            label: "Cân & Lập biên nhận",
          }
        : {
            action: () => setShowInfoPanel(true),
            label: "Xem lịch thu gom",
          }
    }
    if (statusLower === "awaitingconfirmation" || statusLower === "collected") {
      return isRecycler
        ? {
            to: `/recycler/receipt?orderId=${encodeURIComponent(currentOrderId)}`,
            label: "Xem biên nhận đã lập",
          }
        : {
            to: `/user/receipt?orderId=${encodeURIComponent(currentOrderId)}`,
            label: "Xác nhận biên nhận",
          }
    }
    if (statusLower === "disputed") {
      return {
        to: isRecycler
          ? `/recycler/receipt?orderId=${encodeURIComponent(currentOrderId)}`
          : `/user/receipt?orderId=${encodeURIComponent(currentOrderId)}`,
        label: "Xem biên nhận khiếu nại",
      }
    }
    if (statusLower === "completed") {
      return isRecycler
        ? { to: "/recycler/requests", label: "Danh sách đơn" }
        : {
            to: `/user/receipt?orderId=${encodeURIComponent(currentOrderId)}`,
            label: "Xem biên nhận & Đánh giá",
          }
    }
    return isRecycler
      ? { to: "/recycler/requests", label: "Xem đơn thu gom" }
      : {
          action: () => {
            setHandoverLockPartner(Boolean(activePartnerGroup || hasPartnerContext))
            setHandoverModalOpen(true)
          },
          label: "Tạo thêm đơn mới",
        }
  })()

  // Bộ lọc & thống kê cho danh sách Messenger bên trái (1 phòng chat mỗi đối tác)
  const totalUnreadAll = useMemo(
    () => partnerGroups.reduce((sum, g) => sum + g.totalUnreadCount, 0),
    [partnerGroups],
  )
  const otherUnreadCount = useMemo(
    () =>
      partnerGroups
        .filter((g) => g.groupKey !== activePartnerGroup?.groupKey)
        .reduce((sum, g) => sum + g.totalUnreadCount, 0),
    [partnerGroups, activePartnerGroup?.groupKey],
  )
  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return partnerGroups.filter((g) => {
      if (listFilter === "unread" && g.totalUnreadCount <= 0) return false
      if (listFilter === "active" && !g.orders.some((o) => !orderStatusMeta(o).isClosed)) {
        return false
      }
      if (listFilter === "closed" && !g.orders.every((o) => orderStatusMeta(o).isClosed)) {
        return false
      }
      if (!q) return true
      if (`${g.partnerName} ${g.address ?? ""}`.toLowerCase().includes(q)) return true
      return g.orders.some((o) =>
        `${o.displayCode} ${o.address ?? ""} ${o.lastMessagePreview ?? ""}`
          .toLowerCase()
          .includes(q),
      )
    })
  }, [partnerGroups, searchQuery, listFilter])

  // Tập ảnh đã chia sẻ trong luồng chat cho Drawer Info bên phải
  const sharedImages = useMemo(() => {
    const sourceMessages =
      timelineMode === "merged" && activePartnerGroup
        ? [...activePartnerGroup.orders]
            .reverse()
            .flatMap((o) => groupThreadsMap[o.id]?.messages.items ?? [])
        : (thread?.messages.items ?? [])
    const seen = new Set<string>()
    return sourceMessages.filter((m) => {
      if (!m.attachmentUrl || m.messageType !== "Image") return false
      if (seen.has(m.id)) return false
      seen.add(m.id)
      return true
    })
  }, [timelineMode, activePartnerGroup, groupThreadsMap, thread?.messages.items])

  const openProposalModal = () => {
    setProposalErr("")
    syncProposalScheduleFromRaw(thread?.proposedTimeSlot, thread?.scheduledAt)
    setIsProposalModalOpen(true)
  }

  const openInRoomHandoverModal = () => {
    setHandoverLockPartner(Boolean(activePartnerGroup || hasPartnerContext))
    setHandoverModalOpen(true)
  }

  const modalInitialPartnerId = handoverLockPartner
    ? activePartnerGroup?.partnerId || activePartnerGroup?.recyclerId || partnerIdParam || ""
    : partnerIdParam || activePartnerGroup?.recyclerId || matchedOrderMeta?.recyclerId || ""
  const modalInitialPartnerName = handoverLockPartner
    ? activePartnerGroup?.partnerName || partnerFromMap || ""
    : partnerFromMap || activePartnerGroup?.partnerName || matchedOrderMeta?.partner || ""

  const renderOrderSummaryCard = (
    orderMeta: ChatSessionItem | undefined,
    orderThread: OrderChatThreadDto | null | undefined,
    inMergedTimeline = false,
  ) => {
    const oId = orderThread?.orderId || orderMeta?.id || ""
    if (!oId) return null
    const inquiry = Boolean(orderThread ? orderThread.isInquiryOnly : orderMeta?.isInquiryOnly)
    const displayCode = orderMeta?.displayCode || formatOrderDisplayCode(oId)
    const stMeta = orderStatusMeta({
      isInquiryOnly: inquiry,
      rawStatus: orderThread?.orderStatus || orderMeta?.rawStatus,
      status: orderMeta?.status,
    })
    const linesText =
      orderMeta?.lines && orderMeta.lines.length > 0
        ? orderMeta.lines.map((l) => `${wasteLineLabel(l.wasteId)} (${l.kg} kg)`).join(", ")
        : categoryLabel(orderThread?.categoryCode || orderMeta?.categoryCode)
    const unitPrice =
      orderThread?.agreedPricePerKg || orderThread?.initialPricePerKg || orderMeta?.pricePerKg || 0
    const weight = orderThread?.estimatedWeightKg || orderMeta?.weightKg || 0
    const slotText =
      orderThread?.confirmedTimeSlot || orderThread?.proposedTimeSlot || orderMeta?.slot || ""
    const addrText = orderThread?.pickupAddress || orderMeta?.address || ""
    const rawSt = (orderThread?.orderStatus || orderMeta?.rawStatus || "").toLowerCase()
    const isFocused = oId === currentOrderId && timelineMode === "single"

    return (
      <div
        key={`card-${oId}`}
        className={`rounded-2xl border p-3.5 shadow-2xs transition-colors ${
          isFocused
            ? "border-brand/30 bg-white"
            : "border-line bg-white/95"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft pb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand-deep">
              <Package className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-xs font-bold text-ink">
                  {inquiry ? "Phiên hỏi giá" : displayCode}
                </span>
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${stMeta.badgeCls}`}
                >
                  {stMeta.label}
                </span>
              </div>
              {slotText && !inquiry && (
                <p className="text-[11px] text-muted">Lịch hẹn: {slotText}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {inMergedTimeline && (
              <button
                type="button"
                onClick={() => {
                  setTimelineMode("single")
                  selectOrderSession(oId)
                }}
                className="rounded-full border border-brand/25 bg-brand/8 px-2.5 py-1 text-[11px] font-semibold text-brand-deep hover:bg-brand/15"
              >
                Tập trung đơn này
              </button>
            )}
            {isRecycler && rawSt === "pending" && !orderThread?.isProposalLocked && (
              <button
                type="button"
                onClick={() => handleAcceptInitialTerms(oId)}
                className="btn-primary min-h-8 px-2.5 text-[11px] font-semibold"
              >
                Chốt lịch ban đầu
              </button>
            )}
            {(rawSt === "accepted" || rawSt === "scheduled") && isRecycler && (
              <Link
                to={`/recycler/receipt?orderId=${encodeURIComponent(oId)}`}
                className="btn-outline min-h-8 px-2.5 text-[11px] font-semibold"
              >
                Cân &amp; Lập biên nhận
              </Link>
            )}
            {(rawSt === "awaitingconfirmation" ||
              rawSt === "collected" ||
              rawSt === "completed" ||
              rawSt === "disputed") && (
              <Link
                to={
                  isRecycler
                    ? `/recycler/receipt?orderId=${encodeURIComponent(oId)}`
                    : `/user/receipt?orderId=${encodeURIComponent(oId)}`
                }
                className={
                  !isRecycler && (rawSt === "awaitingconfirmation" || rawSt === "collected")
                    ? "btn-primary min-h-8 px-2.5 text-[11px] font-semibold"
                    : "btn-outline min-h-8 px-2.5 text-[11px] font-semibold"
                }
              >
                {isRecycler
                  ? "Xem biên nhận"
                  : rawSt === "awaitingconfirmation" || rawSt === "collected"
                    ? "Xác nhận biên nhận"
                    : "Xem biên nhận"}
              </Link>
            )}
          </div>
        </div>

        {!inquiry && (
          <div className="mt-2.5 grid gap-1.5 text-xs text-body sm:grid-cols-2">
            <p className="sm:col-span-2">
              <span className="text-muted">Phế liệu: </span>
              <strong className="font-semibold text-ink">{linesText}</strong>
            </p>
            {weight > 0 && (
              <p>
                <span className="text-muted">Ước tính: </span>
                <strong className="font-semibold text-ink tabular-nums">{weight} kg</strong>
                {unitPrice > 0 && (
                  <span className="text-brand-deep font-semibold tabular-nums">
                    {" "}
                    · {unitPrice.toLocaleString("vi-VN")} đ/kg
                  </span>
                )}
              </p>
            )}
            {addrText && (
              <p className="truncate">
                <span className="text-muted">Điểm hẹn: </span>
                <span className="text-ink">{addrText}</span>
              </p>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderMessageBubble = (
    m: NonNullable<OrderChatThreadDto["messages"]["items"]>[number],
    idx: number,
    arr: NonNullable<OrderChatThreadDto["messages"]["items"]>,
  ) => {
    const prevMsg = idx > 0 ? arr[idx - 1] : null
    const showDateDivider =
      !prevMsg || toDayKey(new Date(prevMsg.sentAt)) !== toDayKey(new Date(m.sentAt))

    const isMe =
      Boolean(session?.id && m.senderUserId === session.id) ||
      (role === "user" && m.senderRole === "User") ||
      (role === "recycler" && m.senderRole === "Recycler")

    return (
      <div key={m.id} className="flex flex-col gap-1.5">
        {showDateDivider && (
          <div className="my-1 flex justify-center">
            <span className="rounded-full bg-surface-2 px-3 py-0.5 text-[10px] font-semibold text-muted">
              {formatDayDivider(m.sentAt)}
            </span>
          </div>
        )}

        {m.messageType === "System" ? (
          <div className="my-1 flex justify-center">
            <div className="max-w-[90%] rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-center text-[13px] leading-5 font-medium text-emerald-800">
              {m.messageContent}
            </div>
          </div>
        ) : m.messageType === "Proposal" && m.proposal ? (
          (() => {
            const p = m.proposal
            const isPending = p.proposalStatus === "Pending"
            const isSuperseded = p.proposalStatus === "Superseded"
            const isAccepted = p.proposalStatus === "Accepted"
            const isRejected = p.proposalStatus === "Rejected"
            const proposalOrderThread =
              m.orderId === currentOrderId ? thread : groupThreadsMap[m.orderId]

            return (
              <div className={`flex items-end gap-2 ${isMe ? "justify-end" : "justify-start"} my-1`}>
                {!isMe && (
                  <div
                    className={`hidden sm:flex size-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${avatarToneClass(
                      partnerDisplayName,
                    )}`}
                  >
                    {getInitials(partnerDisplayName)}
                  </div>
                )}
                <div className={`flex flex-col ${isMe ? "items-end" : "items-start"} max-w-full`}>
                  <div
                    className={`w-full max-w-[min(100%,400px)] rounded-2xl border p-3.5 sm:p-4 transition-all ${
                      isSuperseded
                        ? "border-line bg-surface-2/60 text-muted opacity-65"
                        : isAccepted
                          ? "border-emerald-300 bg-emerald-50/80 shadow-xs"
                          : isPending
                            ? "border-amber-300 bg-amber-50/90 shadow-sm ring-1 ring-amber-200"
                            : "border-red-200 bg-red-50/70"
                    }`}
                  >
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-2">
                      <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
                        Bản đề xuất ·{" "}
                        <span className="font-mono text-xs text-brand-deep">
                          {formatOrderDisplayCode(m.orderId)}
                        </span>
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isAccepted
                            ? "bg-emerald-100 text-emerald-800"
                            : isSuperseded
                              ? "bg-gray-200 text-gray-600"
                              : isPending
                                ? "bg-amber-200 text-amber-900"
                                : "bg-red-100 text-red-800"
                        }`}
                      >
                        {isAccepted
                          ? "Đã chấp thuận"
                          : isSuperseded
                            ? "Đã thay thế"
                            : isPending
                              ? "Đang chờ"
                              : isRejected
                                ? "Đã từ chối"
                                : "Đã đóng"}
                      </span>
                    </div>

                    <div className="mb-2.5 grid grid-cols-2 gap-2 text-sm text-body">
                      <div className="rounded-lg border border-line-soft bg-white/85 p-2">
                        <span className="block text-xs text-muted">Đơn giá đề xuất</span>
                        <span className="text-sm font-bold text-brand-deep tabular-nums">
                          {p.proposedPricePerKg.toLocaleString("vi-VN")} đ/kg
                        </span>
                      </div>
                      <div className="rounded-lg border border-line-soft bg-white/85 p-2">
                        <span className="block text-xs text-muted">Khối lượng</span>
                        <span className="text-sm font-bold text-ink tabular-nums">
                          {p.proposedWeightKg} kg
                        </span>
                      </div>
                      <div className="col-span-2 flex items-center justify-between gap-2 rounded-lg border border-brand/25 bg-brand/8 px-3 py-2">
                        <span className="text-xs font-semibold text-brand-deep">
                          Tổng giá ước tính
                        </span>
                        <span className="text-sm font-bold text-brand-deep tabular-nums">
                          {Math.round(
                            (p.proposedPricePerKg || 0) * (p.proposedWeightKg || 0),
                          ).toLocaleString("vi-VN")}{" "}
                          đ
                        </span>
                      </div>
                      <div className="col-span-2 rounded-lg border border-line-soft bg-white/85 p-2">
                        <span className="block text-xs text-muted">Khung giờ thu gom</span>
                        <span className="font-bold text-ink">{p.proposedTimeSlot}</span>
                      </div>
                      {(p.categoryCode || p.pickupAddress) && (
                        <div className="col-span-2 space-y-1 rounded-lg border border-line-soft bg-white/85 p-2">
                          {p.categoryCode && (
                            <p>
                              <span className="text-muted">Loại phế liệu: </span>
                              <b className="text-ink">{categoryLabel(p.categoryCode)}</b>
                            </p>
                          )}
                          {p.pickupAddress && (
                            <p>
                              <span className="text-muted">Điểm hẹn: </span>
                              <b className="text-ink">{p.pickupAddress}</b>
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {p.note && (
                      <p className="mb-2.5 rounded-lg bg-white/70 p-2 text-sm leading-6 italic text-body">
                        &ldquo;{p.note}&rdquo;
                      </p>
                    )}

                    {isPending && (
                      <div className="border-t border-line/60 pt-2">
                        {!isMe ? (
                          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                            <button
                              type="button"
                              onClick={() => handleRespondProposal(m.orderId, m.id, true)}
                              className="btn-primary col-span-2 min-h-10 px-3 text-[13px] font-semibold sm:min-h-9 sm:flex-1"
                            >
                              Chấp nhận
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (m.orderId !== currentOrderId) {
                                  selectOrderSession(m.orderId)
                                }
                                setProposalErr("")
                                setProposalPrice(p.proposedPricePerKg)
                                setProposalWeight(p.proposedWeightKg)
                                syncProposalScheduleFromRaw(
                                  p.proposedTimeSlot,
                                  proposalOrderThread?.scheduledAt,
                                )
                                if (p.categoryCode) setProposalCategory(p.categoryCode)
                                if (p.pickupAddress) setProposalAddress(p.pickupAddress)
                                setIsProposalModalOpen(true)
                              }}
                              className="btn-outline min-h-10 px-3 text-[13px] font-semibold text-ink sm:min-h-9"
                            >
                              Đề xuất lại
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRespondProposal(m.orderId, m.id, false)}
                              className="btn-ghost min-h-10 px-3 text-[13px] font-semibold text-red-600 sm:min-h-9"
                            >
                              Từ chối
                            </button>
                          </div>
                        ) : (
                          <p className="text-center text-xs font-medium text-amber-800">
                            Đang chờ {partnerDisplayName} phản hồi (BR-NEG-03)
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="mt-1 px-1 text-[10px] text-muted">
                    {m.senderName} ·{" "}
                    {new Date(m.sentAt).toLocaleTimeString("vi-VN", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>
            )
          })()
        ) : (
          <div className={`flex items-end gap-2 ${isMe ? "justify-end" : "justify-start"}`}>
            {!isMe && (
              <div
                className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${avatarToneClass(
                  partnerDisplayName,
                )}`}
              >
                {getInitials(partnerDisplayName)}
              </div>
            )}
            <div
              className={`flex flex-col ${isMe ? "items-end" : "items-start"} max-w-[82%] sm:max-w-[72%]`}
            >
              <div
                className={`rounded-2xl px-3.5 py-2 shadow-2xs ${
                  isMe
                    ? "rounded-br-xs bg-brand text-white"
                    : "rounded-bl-xs border border-line bg-white text-ink"
                }`}
              >
                {m.attachmentUrl && (
                  <div className="mb-1.5 overflow-hidden rounded-xl">
                    <img
                      src={m.attachmentUrl}
                      alt="Ảnh đính kèm"
                      onClick={() => setPreviewImageUrl(m.attachmentUrl || null)}
                      className="max-h-[220px] w-full cursor-pointer object-cover transition-opacity hover:opacity-90"
                    />
                  </div>
                )}
                {m.messageContent && (
                  <p className="whitespace-pre-wrap text-[15px] leading-6 break-words">
                    {m.messageContent}
                  </p>
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-1 px-1 text-[10px] text-muted">
                <span>
                  {new Date(m.sentAt).toLocaleTimeString("vi-VN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                {isMe &&
                  (m.isRead ? (
                    <span className="inline-flex items-center gap-0.5 text-brand">
                      <CheckCheck className="size-3" />
                      Đã xem
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5">
                      <Check className="size-3" />
                      Đã gửi
                    </span>
                  ))}
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={
        isRecycler
          ? "flex w-full flex-col"
          : "mx-auto flex w-full max-w-[1360px] flex-col px-0 sm:px-5 sm:py-3 lg:px-6 lg:py-4"
      }
    >
      {/* Khung Messenger chiếm trọn vùng làm việc trên cả Web và Mobile */}
      {selfChatNotice && (
        <div
          role="status"
          className="mx-3 mt-2 mb-1 flex items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand/8 px-3.5 py-2.5 text-sm text-brand-deep sm:mx-0"
        >
          <span>Bạn không thể tự nhắn thương lượng hoặc đặt lịch với cơ sở thu mua của chính mình.</span>
          <button
            type="button"
            onClick={() => setSelfChatNotice(false)}
            aria-label="Đóng thông báo"
            className="shrink-0 rounded-full p-1 text-brand-deep hover:bg-brand/15"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
      <div
        className={`relative flex min-h-[460px] overflow-hidden bg-surface ${
          isRecycler
            ? "h-[calc(100dvh-56px)] w-full border-0"
            : "h-[calc(100dvh-138px)] border-y border-line shadow-[0_18px_46px_-18px_rgba(15,31,21,0.12)] sm:h-[calc(100dvh-168px)] sm:rounded-[18px] sm:border lg:h-[calc(100dvh-112px)] lg:min-h-[580px]"
        }`}
      >
          {/* CỘT TRÁI: DANH SÁCH ĐOẠN CHAT */}
          <aside
            aria-label="Danh sách cuộc trò chuyện"
            className={`${
              mobileView === "list" ? "flex" : "hidden md:flex"
            } w-full shrink-0 flex-col border-line bg-surface md:border-r ${
              isRecycler
                ? "md:w-[282px] lg:w-[298px] xl:w-[320px]"
                : "md:w-[282px] lg:w-[298px] xl:w-[324px]"
            }`}
          >
            {/* Header Sidebar */}
            <div className="flex items-center justify-between gap-2 border-b border-line-soft px-3.5 py-3 sm:px-4">
              <div className="flex min-w-0 items-center gap-1.5">
                <h1 className="truncate text-base font-bold tracking-tight text-ink sm:text-[17px]">
                  Thương lượng
                </h1>
                {totalUnreadAll > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-white tabular-nums">
                    {totalUnreadAll}
                  </span>
                )}
                <span
                  title={
                    connectionStatus === "connected"
                      ? "Kết nối thời gian thực"
                      : connectionStatus === "reconnecting"
                        ? "Đang kết nối lại..."
                        : "Ngoại tuyến"
                  }
                  className={`size-2 shrink-0 rounded-full ${
                    connectionStatus === "connected"
                      ? "bg-emerald-500"
                      : connectionStatus === "reconnecting"
                        ? "bg-amber-500"
                        : "bg-sage"
                  }`}
                />
              </div>

              {isRecycler ? (
                <Link
                  to="/recycler/requests"
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-brand/25 bg-brand/8 px-2.5 text-xs font-semibold text-brand-deep transition-colors hover:bg-brand/15 sm:text-[13px]"
                  title="Đi tới danh sách yêu cầu thu gom"
                >
                  <ClipboardList className="size-3.5 shrink-0" />
                  <span>Đơn thu gom</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setHandoverLockPartner(false)
                    setHandoverModalOpen(true)
                  }}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-brand px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-brand-deep sm:text-[13px]"
                  title="Tạo yêu cầu bàn giao mới"
                >
                  <Plus className="size-3.5 shrink-0" />
                  <span>Tạo yêu cầu</span>
                </button>
              )}
            </div>

            {/* Thanh tìm kiếm & bộ lọc segmented */}
            <div className="flex flex-col gap-2.5 border-b border-line-soft px-3 py-3">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3.5 size-4 text-muted" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isRecycler
                      ? "Tìm người dân, địa chỉ, mã BH-..."
                      : "Tìm cơ sở, mã đơn BH-..."
                  }
                  aria-label="Tìm cuộc trò chuyện"
                  className="min-h-11 w-full rounded-full border border-line bg-surface-2/80 pl-10 pr-9 text-base text-ink placeholder:text-muted focus:border-brand focus:bg-white focus:outline-none sm:text-[15px]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute right-2 rounded-full p-1.5 text-muted hover:bg-surface-3 hover:text-ink"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-0.5 rounded-xl border border-line-soft bg-surface-2/80 p-1 text-[11px] sm:text-xs">
                {(
                  [
                    { id: "all", label: "Tất cả" },
                    { id: "unread", label: "Chưa đọc" },
                    { id: "active", label: "Đang mở" },
                    { id: "closed", label: "Đã đóng" },
                  ] as const
                ).map((tab) => {
                  const active = listFilter === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setListFilter(tab.id)}
                      className={`min-h-9 rounded-lg px-1.5 py-1 font-semibold whitespace-nowrap transition-all ${
                        active
                          ? "bg-white text-brand-deep shadow-2xs ring-1 ring-black/5"
                          : "text-body hover:text-ink"
                      }`}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>
            </div>

          {/* Danh sách thẻ cuộc trò chuyện (1 phòng duy nhất mỗi đối tác) */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {hasPartnerContext && !activePartnerGroup && !currentOrderId && (
              <button
                type="button"
                onClick={() => setMobileView("chat")}
                className="flex w-full items-center gap-3 rounded-xl border border-brand/30 bg-brand/8 p-2.5 text-left transition-colors"
              >
                <div
                  className={`relative flex size-11 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${avatarToneClass(
                    partnerFromMap || "M",
                  )}`}
                >
                  {getInitials(partnerFromMap || "Cơ sở")}
                  <span className="absolute bottom-0 right-0 size-3 rounded-full border-2 border-white bg-emerald-500" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-ink">
                      {partnerFromMap || "Cơ sở thu mua"}
                    </span>
                    <span className="shrink-0 text-[10px] font-semibold text-brand">Mới</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span className="rounded-full border border-brand/25 bg-white px-2 py-0.5 text-[10px] font-semibold text-brand-deep">
                      Hỏi giá mới
                    </span>
                  </div>
                  <p className="mt-1 truncate text-sm text-muted">
                    Nhắn tin hỏi giá hoặc lên đơn ngay...
                  </p>
                </div>
              </button>
            )}

            {!ordersLoaded ? (
              <div className="space-y-2 p-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-xl p-2 animate-pulse">
                    <div className="size-11 shrink-0 rounded-full bg-surface-3" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-3/4 rounded bg-surface-3" />
                      <div className="h-3 w-1/2 rounded bg-surface-2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredGroups.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                <MessageSquare className="size-8 text-muted/60" />
                <p className="text-sm font-semibold text-ink">
                  {partnerGroups.length === 0
                    ? "Chưa có cuộc trò chuyện nào"
                    : "Không tìm thấy đoạn chat phù hợp"}
                </p>
                <p className="text-sm leading-6 text-muted">
                  {partnerGroups.length === 0
                    ? isRecycler
                      ? "Đơn và tin nhắn từ Người dân sẽ hiển thị tại đây."
                      : "Chọn cơ sở trên bản đồ hoặc tạo yêu cầu bàn giao để nhắn tin trực tiếp."
                    : "Thử xóa từ khóa tìm kiếm hoặc chọn bộ lọc Tất cả."}
                </p>
                {partnerGroups.length === 0 && (
                  <Link
                    to={isRecycler ? "/recycler/requests" : "/map"}
                    className="btn-outline mt-1 min-h-10 px-3.5 text-[13px] font-semibold sm:min-h-9"
                  >
                    {isRecycler ? "Xem yêu cầu đến" : "Tìm cơ sở trên bản đồ"}
                  </Link>
                )}
              </div>
            ) : (
              filteredGroups.map((g) => {
                const isGroupSelected = activePartnerGroup?.groupKey === g.groupKey
                const focusedOrder =
                  (isGroupSelected && g.orders.find((o) => o.id === currentOrderId)) ||
                  g.primaryOrder
                const meta = orderStatusMeta(focusedOrder)
                const anyOpen = g.orders.some((o) => !orderStatusMeta(o).isClosed)
                const unread = g.totalUnreadCount
                const latest = g.latestOrder
                const minePrefix =
                  Boolean(session?.id && latest.lastMessageSenderId === session.id) ||
                  (!isRecycler && latest.lastMessageSenderRole === "User") ||
                  (isRecycler && latest.lastMessageSenderRole === "Recycler")
                const fallbackPreview = latest.categoryCode
                  ? `${categoryLabel(latest.categoryCode)}${latest.weightKg ? ` · ${latest.weightKg} kg` : ""}`
                  : latest.slot
                    ? `Khung giờ ${latest.slot}`
                    : "Nhấn để xem chi tiết trao đổi"
                const rawSnippet = latest.lastMessagePreview
                  ? `${minePrefix ? "Bạn: " : ""}${latest.lastMessagePreview}`
                  : fallbackPreview
                const snippet =
                  g.orders.length > 1 && !latest.isInquiryOnly
                    ? `${latest.displayCode}: ${rawSnippet}`
                    : rawSnippet

                const qLower = searchQuery.trim().toLowerCase()
                const handleSelectGroup = () => {
                  const queryMatchedOrder = qLower
                    ? g.orders.find((o) => o.displayCode.toLowerCase().includes(qLower))
                    : undefined
                  const targetOrder =
                    queryMatchedOrder ||
                    (isGroupSelected ? focusedOrder : g.primaryOrder)
                  selectOrderSession(targetOrder.id)
                }

                return (
                  <button
                    key={g.groupKey}
                    type="button"
                    onClick={handleSelectGroup}
                    className={`group flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                      isGroupSelected
                        ? "border-brand/25 bg-brand/10"
                        : "border-transparent hover:bg-surface-2"
                    }`}
                  >
                    <div
                      className={`relative flex size-11 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${avatarToneClass(
                        g.partnerName,
                      )}`}
                    >
                      {getInitials(g.partnerName)}
                      <span
                        className={`absolute bottom-0 right-0 size-3 rounded-full border-2 border-white ${
                          anyOpen ? "bg-emerald-500" : meta.dotCls
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate text-sm ${
                            unread > 0 || isGroupSelected
                              ? "font-bold text-ink"
                              : "font-semibold text-ink"
                          }`}
                        >
                          {g.partnerName}
                        </span>
                        <span
                          className={`shrink-0 text-[10px] tabular-nums ${
                            unread > 0 ? "font-bold text-brand" : "text-muted"
                          }`}
                        >
                          {formatShortChatTime(g.lastActivityAt)}
                        </span>
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badgeCls}`}
                        >
                          {focusedOrder.isInquiryOnly
                            ? meta.label
                            : `${focusedOrder.displayCode} · ${meta.label}`}
                        </span>
                        {g.orders.length > 1 && (
                          <span className="inline-flex shrink-0 items-center rounded-full border border-brand/25 bg-brand/10 px-2 py-0.5 text-[10px] font-bold text-brand-deep tabular-nums">
                            {g.orders.length} đơn
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p
                          className={`min-w-0 flex-1 truncate text-sm leading-5 ${
                            unread > 0 ? "font-semibold text-ink" : "text-muted"
                          }`}
                        >
                          {snippet}
                        </p>
                        {unread > 0 && (
                          <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white tabular-nums">
                            {unread > 99 ? "99+" : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </aside>

        {/* CỘT GIỮA: KHUNG CHAT THỜI GIAN THỰC */}
        <section
          aria-label="Khung chat thương lượng"
          className={`${
            mobileView === "chat" ? "flex" : "hidden md:flex"
          } min-w-0 flex-1 flex-col bg-surface`}
        >
          {/* Header Messenger gọn gàng */}
          <header className="flex items-center justify-between gap-2 border-b border-line px-3 sm:px-4 py-2.5 bg-surface">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileView("list")}
                aria-label="Quay lại danh sách đoạn chat"
                className="relative flex size-10 shrink-0 items-center justify-center rounded-full text-body hover:bg-surface-2 md:hidden"
              >
                <ArrowLeft className="size-5" />
                {otherUnreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-brand" />
                )}
              </button>

              <div
                className={`flex size-10 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${avatarToneClass(
                  partnerDisplayName,
                )}`}
              >
                {currentOrderId || hasPartnerContext ? (
                  getInitials(partnerDisplayName)
                ) : isRecycler ? (
                  <UserIcon className="size-4.5" />
                ) : (
                  <Store className="size-4.5" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm sm:text-base font-bold text-ink">
                    {partnerDisplayName}
                  </p>
                  {currentOrderId && (
                    <span className="hidden sm:inline-flex shrink-0 rounded-full bg-surface-2 px-2 py-0.5 font-mono text-xs font-semibold text-brand-deep">
                      {orderDisplayCode}
                    </span>
                  )}
                  {activePartnerGroup && activePartnerGroup.orders.length > 1 && (
                    <span className="hidden md:inline-flex shrink-0 rounded-full border border-brand/25 bg-brand/8 px-2 py-0.5 text-[11px] font-semibold text-brand-deep tabular-nums">
                      {activePartnerGroup.orders.length} đơn
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-muted">
                  {partnerTyping ? (
                    <span className="font-semibold text-brand">Đang nhập tin nhắn...</span>
                  ) : (
                    <>
                      <span className={currentOrderId ? "sm:hidden" : ""}>{orderDisplayCode}</span>
                      <span className="hidden sm:inline">
                        {currentOrderId ? partnerAddress : ` · ${partnerAddress}`}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {currentOrderId &&
                isRecycler &&
                thread?.orderStatus === "Pending" &&
                !thread.isProposalLocked && (
                  <button
                    type="button"
                    onClick={() => handleAcceptInitialTerms(currentOrderId)}
                    className="btn-primary hidden sm:inline-flex min-h-9 px-3 text-[13px] font-semibold"
                  >
                    Chốt lịch ban đầu
                  </button>
                )}

              {currentOrderId &&
                (thread?.isProposalLocked ||
                  statusLower === "completed" ||
                  statusLower === "awaitingconfirmation" ||
                  statusLower === "collected" ||
                  statusLower === "disputed") &&
                (nextStepAction.to ? (
                  <Link
                    to={nextStepAction.to}
                    className={`${
                      !isRecycler &&
                      (statusLower === "awaitingconfirmation" || statusLower === "collected")
                        ? "btn-primary"
                        : "btn-outline"
                    } hidden lg:inline-flex min-h-9 px-3 text-[13px] font-semibold`}
                  >
                    {nextStepAction.label}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={nextStepAction.action}
                    className="btn-outline hidden lg:inline-flex min-h-9 px-3 text-[13px] font-semibold"
                  >
                    {nextStepAction.label}
                  </button>
                ))}

              <button
                type="button"
                onClick={() => setShowInfoPanel((v) => !v)}
                aria-label="Thông tin đơn và ảnh đính kèm"
                aria-expanded={showInfoPanel}
                title="Thông tin đơn & Ảnh đính kèm"
                className={`flex size-10 items-center justify-center rounded-full border transition-colors ${
                  showInfoPanel
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-transparent text-brand hover:bg-surface-2"
                }`}
              >
                <Info className="size-4.5" />
              </button>
            </div>
          </header>

          {/* Thanh chuyển đổi đa đơn & tạo đơn mới ngay trong phòng chat */}
          {activePartnerGroup && activePartnerGroup.orders.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b border-line-soft bg-surface-2/75 px-3 sm:px-4 py-2">
              <div
                ref={orderPillsScrollRef}
                onWheel={(e) => {
                  if (e.defaultPrevented || e.currentTarget.scrollWidth <= e.currentTarget.clientWidth) return
                  const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
                  if (delta !== 0) {
                    e.currentTarget.scrollLeft += delta
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
              >
                {activePartnerGroup.orders.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.scrollIntoView({
                        behavior: "smooth",
                        block: "nearest",
                        inline: "nearest",
                      })
                      setTimelineMode((prev) => (prev === "merged" ? "single" : "merged"))
                    }}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      timelineMode === "merged"
                        ? "border-brand bg-brand text-white shadow-2xs"
                        : "border-line bg-white text-body hover:border-brand/35 hover:text-ink"
                    }`}
                    title="Xem gộp toàn bộ tin nhắn và đơn giao dịch với đối tác này"
                  >
                    <Layers className="size-3.5 shrink-0" />
                    <span>Gộp tất cả ({activePartnerGroup.orders.length})</span>
                  </button>
                )}

                {activePartnerGroup.orders.map((o) => {
                  const meta = orderStatusMeta(o)
                  const isActivePill = timelineMode === "single" && o.id === currentOrderId
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.scrollIntoView({
                          behavior: "smooth",
                          block: "nearest",
                          inline: "nearest",
                        })
                        setTimelineMode("single")
                        selectOrderSession(o.id)
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        isActivePill
                          ? "border-brand bg-brand/12 text-brand-deep ring-1 ring-brand/25"
                          : "border-line bg-white text-body hover:border-sage-line hover:text-ink"
                      }`}
                    >
                      <span className={`size-2 shrink-0 rounded-full ${meta.dotCls}`} />
                      <span className="font-mono">
                        {o.isInquiryOnly ? "Hỏi giá" : o.displayCode}
                      </span>
                      <span className="text-[11px] font-medium text-muted">
                        · {meta.label}
                        {!o.isInquiryOnly && o.weightKg ? ` (${o.weightKg} kg)` : ""}
                      </span>
                      {(o.unreadCount || 0) > 0 && (
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white tabular-nums">
                          {o.unreadCount}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>

              {!isRecycler && (
                <button
                  type="button"
                  onClick={openInRoomHandoverModal}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-brand/30 bg-white px-2.5 py-1 text-xs font-semibold text-brand-deep shadow-2xs transition-colors hover:bg-brand/10"
                  title="Tạo thêm đơn bàn giao mới ngay với đối tác này"
                >
                  <Plus className="size-3.5 shrink-0" />
                  <span className="hidden sm:inline">Thêm đơn mới</span>
                  <span className="sm:hidden">Thêm đơn</span>
                </button>
              )}
            </div>
          )}

          {/* Dải tóm tắt đơn & thao tác nhanh cho Recycler trên cả Mobile và Web */}
          {isRecycler && timelineMode === "single" && currentOrderId && !isInquiryOrder && thread && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-surface-2/65 px-3 py-2 text-xs sm:px-4">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-body">
                <span className="font-semibold text-ink">
                  {categoryLabel(thread.categoryCode)} · {activeWeight} kg
                </span>
                <span className="font-bold text-brand-deep tabular-nums">
                  {activePrice.toLocaleString("vi-VN")} đ/kg (~
                  {estimatedTotal.toLocaleString("vi-VN")} đ)
                </span>
                <span className="hidden text-muted sm:inline">
                  · {thread.confirmedTimeSlot || thread.proposedTimeSlot || "09:00 - 11:00"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {thread.orderStatus === "Pending" && !thread.isProposalLocked && (
                  <button
                    type="button"
                    onClick={() => handleAcceptInitialTerms(currentOrderId)}
                    className="btn-primary inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold sm:hidden"
                  >
                    Chốt lịch
                  </button>
                )}
                {(thread.isProposalLocked ||
                  statusLower === "completed" ||
                  statusLower === "awaitingconfirmation" ||
                  statusLower === "collected" ||
                  statusLower === "disputed") &&
                  (nextStepAction.to ? (
                    <Link
                      to={nextStepAction.to}
                      className={
                        !isRecycler &&
                        (statusLower === "awaitingconfirmation" || statusLower === "collected")
                          ? "btn-primary inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold lg:hidden"
                          : "inline-flex min-h-8 items-center rounded-full border border-brand/35 bg-white px-3 text-xs font-semibold text-brand-deep transition-colors hover:bg-brand/10 lg:hidden"
                      }
                    >
                      {nextStepAction.label}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={nextStepAction.action}
                      className="inline-flex min-h-8 items-center rounded-full border border-brand/35 bg-white px-3 text-xs font-semibold text-brand-deep transition-colors hover:bg-brand/10 lg:hidden"
                    >
                      {nextStepAction.label}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Luồng tin nhắn */}
          <div
            ref={messagesContainerRef}
            className="flex flex-1 flex-col gap-2.5 overflow-y-auto bg-page/60 px-3 sm:px-5 py-4"
          >
            {loading && timelineMode === "single" ? (
              <div className="flex h-full items-center justify-center text-sm text-muted">
                Đang tải lịch sử thương lượng...
              </div>
            ) : !currentOrderId && ordersLoaded && (backendConnected || hasPartnerContext) ? (
              hasPartnerContext ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
                  <div
                    className={`flex size-16 items-center justify-center rounded-full border text-lg font-bold ${avatarToneClass(
                      partnerFromMap || "Cơ sở",
                    )}`}
                  >
                    {getInitials(partnerFromMap || "Cơ sở")}
                  </div>
                  <p className="text-base font-bold text-ink">
                    Trò chuyện &amp; Thương lượng cùng {partnerFromMap || "cơ sở thu mua"}
                  </p>
                  <p className="max-w-[52ch] text-sm leading-6 text-muted">
                    Nhắn tin hỏi giá, gửi ảnh phế liệu thực tế hoặc bấm Lên đơn &amp; Đề xuất giá
                    ngay tại đây. Lịch sử trao đổi được lưu bất biến (BR-NEG-01).
                  </p>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setIsProposalModalOpen(true)}
                      className="btn-primary min-h-10 px-4 text-sm font-semibold"
                    >
                      Lên đơn &amp; Đề xuất giá ngay
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() =>
                        void sendTextDirect(
                          "Chào cơ sở, mình muốn hỏi giá thu mua hôm nay và hẹn lịch bàn giao.",
                        )
                      }
                      className="btn-outline min-h-10 px-4 text-sm font-semibold"
                    >
                      Hỏi giá thu mua hôm nay
                    </button>
                    <button
                      type="button"
                      onClick={openInRoomHandoverModal}
                      className="btn-ghost min-h-10 px-4 text-sm font-medium text-muted hover:text-ink"
                    >
                      Đặt lịch kèm ghim bản đồ
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
                  <MessageSquare className="size-10 text-brand/40" />
                  <p className="text-base font-bold text-ink">
                    Chọn một cuộc trò chuyện để bắt đầu
                  </p>
                  <p className="max-w-[50ch] text-sm leading-6 text-muted">
                    {isRecycler
                      ? "Khi người dân nhắn tin thương lượng hoặc gửi yêu cầu thu gom tới cơ sở, tin nhắn sẽ xuất hiện ở danh sách bên trái."
                      : "Chọn điểm thu mua trên bản đồ hoặc tạo yêu cầu bàn giao ngay tại đây."}
                  </p>
                  {isRecycler ? (
                    <Link
                      to="/recycler/requests"
                      className="btn-primary min-h-10 px-5 text-sm font-semibold"
                    >
                      Đi tới Tiếp nhận yêu cầu
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setHandoverLockPartner(false)
                        setHandoverModalOpen(true)
                      }}
                      className="btn-primary min-h-10 px-5 text-sm font-semibold"
                    >
                      Tạo yêu cầu bàn giao mới
                    </button>
                  )}
                </div>
              )
            ) : errorMsg && timelineMode === "single" ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">
                {errorMsg}
              </div>
            ) : (
              <>
                <p className="self-center rounded-full border border-line-soft bg-white px-3 py-1 text-center text-xs text-muted shadow-2xs">
                  Toàn bộ trao đổi được lưu phục vụ đối soát minh bạch (BR-NEG-01)
                </p>

                {timelineMode === "merged" && activePartnerGroup ? (
                  <>
                    {loadingMergedThreads && (
                      <div className="self-center rounded-full border border-line bg-white px-3 py-1 text-xs text-muted">
                        Đang đồng bộ lịch sử tất cả các đơn...
                      </div>
                    )}
                    {[...activePartnerGroup.orders].reverse().map((ord) => {
                      const ordThread =
                        ord.id === currentOrderId ? thread : groupThreadsMap[ord.id]
                      const ordItems = ordThread?.messages.items ?? []
                      return (
                        <div key={`group-sec-${ord.id}`} className="flex flex-col gap-2.5">
                          <div className="my-1">
                            {renderOrderSummaryCard(ord, ordThread, true)}
                          </div>
                          {ordItems.length === 0 ? (
                            <p className="self-center text-xs text-muted italic">
                              {ordThread
                                ? "Chưa có tin nhắn nào trong đơn này."
                                : "Đang tải tin nhắn..."}
                            </p>
                          ) : (
                            ordItems.map((m, idx, arr) => renderMessageBubble(m, idx, arr))
                          )}
                        </div>
                      )
                    })}
                  </>
                ) : (
                  <>
                    {currentOrderId &&
                      !isInquiryOrder &&
                      renderOrderSummaryCard(matchedOrderMeta, thread, false)}

                    {(thread?.messages.items || []).map((m, idx, arr) =>
                      renderMessageBubble(m, idx, arr),
                    )}
                  </>
                )}

                {/* Chỉ báo đang nhập */}
                {partnerTyping && (
                  <div className="flex items-center gap-2 px-1 py-1 text-xs italic text-muted animate-pulse">
                    <div
                      className={`flex size-6 items-center justify-center rounded-full border text-[9px] font-bold ${avatarToneClass(
                        partnerDisplayName,
                      )}`}
                    >
                      {getInitials(partnerDisplayName)}
                    </div>
                    <span className="rounded-full border border-line bg-white px-3 py-1">
                      Đang nhập tin nhắn...
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {chatErr && (
            <p
              role="alert"
              className="mx-3 mb-2 rounded-xl border border-warn/35 bg-warn/10 px-3.5 py-2 text-sm leading-6 font-medium text-warn"
            >
              {chatErr}
            </p>
          )}

          {/* Thanh nhập tin nhắn kiểu Messenger */}
          <form
            noValidate
            onSubmit={handleSendMessage}
            className="flex items-center gap-1.5 sm:gap-2 border-t border-line bg-surface px-2.5 sm:px-4 py-2.5"
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleSelectImage}
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
            />
            <button
              type="button"
              disabled={!canCompose || uploadingImage}
              onClick={() => fileInputRef.current?.click()}
              className="flex size-11 sm:size-10 shrink-0 items-center justify-center rounded-full text-brand transition-colors hover:bg-surface-2 disabled:opacity-40"
              title="Gửi ảnh chụp thực tế phế liệu"
              aria-label="Đính kèm ảnh phế liệu"
            >
              {uploadingImage ? (
                <Clock className="size-4.5 animate-spin" />
              ) : (
                <ImagePlus className="size-5" />
              )}
            </button>

            {canCompose && !thread?.isProposalLocked && (
              <button
                type="button"
                onClick={openProposalModal}
                className="inline-flex min-h-11 sm:min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-brand/30 bg-brand/8 px-2.5 sm:px-3 text-xs sm:text-[13px] font-semibold text-brand transition-colors hover:bg-brand/15"
                title="Lên đơn hoặc gửi đề xuất điều chỉnh giá, khối lượng và khung giờ"
              >
                <ClipboardList className="size-4 shrink-0" />
                <span>
                  {currentOrderId && !isInquiryOrder ? "Đề xuất" : "Lên đơn"}
                  <span className="hidden sm:inline">
                    {currentOrderId && !isInquiryOrder ? " giá" : " & Đề xuất"}
                  </span>
                </span>
              </button>
            )}

            {canCompose && thread?.isProposalLocked && !isRecycler && (
              <button
                type="button"
                onClick={openInRoomHandoverModal}
                className="inline-flex min-h-11 sm:min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-brand/30 bg-brand/8 px-3 text-[13px] font-semibold text-brand transition-colors hover:bg-brand/15"
                title="Tạo thêm đơn bàn giao mới ngay trong phòng chat này"
              >
                <Plus className="size-4 shrink-0" />
                <span className="hidden sm:inline">Tạo đơn mới</span>
              </button>
            )}

            <input
              value={draft}
              disabled={!canCompose}
              onChange={(e) => {
                const val = e.target.value
                setDraft(val)
                setChatErr("")
                if (hubRef.current && currentOrderId) {
                  sendTypingIndicator(hubRef.current, currentOrderId, true).catch(() => {})
                }
              }}
              placeholder={
                !canCompose
                  ? "Chọn một đoạn chat để bắt đầu..."
                  : !currentOrderId && hasPartnerContext
                    ? `Nhắn tin hỏi giá với ${partnerDisplayName}...`
                    : `Nhắn tin cho ${partnerDisplayName}...`
              }
              className="min-h-11 sm:min-h-10 min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 text-base text-ink placeholder:text-muted focus:border-brand focus:bg-white focus:outline-none disabled:opacity-60 sm:text-[15px]"
            />

            <button
              type="submit"
              disabled={!canCompose || sending}
              aria-label="Gửi tin nhắn"
              className="btn-primary min-h-11 sm:min-h-10 shrink-0 rounded-full px-3.5 sm:px-4 text-sm font-semibold"
            >
              <SendHorizontal className="size-4 shrink-0" />
              <span className="hidden sm:inline">{sending ? "Đang gửi..." : "Gửi"}</span>
            </button>
          </form>
        </section>

        {/* PANEL PHẢI (DRAWER / SIDEBAR THÔNG TIN ĐƠN & ẢNH CHIA SẺ KIỂU MESSENGER) */}
        {showInfoPanel && (
          <>
            <div
              onClick={() => setShowInfoPanel(false)}
              className="absolute inset-0 z-20 bg-black/25 xl:hidden"
              aria-hidden="true"
            />
            <aside
              aria-label="Thông tin đơn và tệp đính kèm"
              className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[310px] flex-col border-l border-line bg-surface shadow-xl xl:static xl:z-auto xl:w-[300px] xl:shrink-0 xl:shadow-none"
            >
              <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
                <h2 className="text-sm font-bold text-ink">Chi tiết giao dịch</h2>
                <button
                  type="button"
                  onClick={() => setShowInfoPanel(false)}
                  aria-label="Đóng bảng chi tiết"
                  className="rounded-full p-1 text-muted hover:bg-surface-2 hover:text-ink"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
                <div className="flex flex-col items-center text-center">
                  <div
                    className={`flex size-14 items-center justify-center rounded-full border text-base font-bold ${avatarToneClass(
                      partnerDisplayName,
                    )}`}
                  >
                    {getInitials(partnerDisplayName)}
                  </div>
                  <p className="mt-2 font-bold text-base text-ink">{partnerDisplayName}</p>
                  <span className="mt-1 rounded-full bg-surface-2 px-2.5 py-0.5 font-mono text-xs text-brand-deep">
                    {orderDisplayCode}
                  </span>
                  <p className="mt-1.5 flex items-start justify-center gap-1 text-[13px] leading-5 text-muted">
                    <MapPin className="mt-0.5 size-3.5 shrink-0" />
                    <span>{partnerAddress}</span>
                  </p>
                </div>

                {currentOrderId && !isInquiryOrder && (
                  <div className="space-y-2 rounded-xl border border-line bg-surface-2/70 p-3">
                    <p className="font-bold text-ink">Điều khoản hiện tại</p>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Loại phế liệu</span>
                      <span className="font-semibold text-ink text-right">
                        {categoryLabel(thread?.categoryCode)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Đơn giá</span>
                      <span className="font-bold text-brand-deep tabular-nums">
                        {activePrice.toLocaleString("vi-VN")} đ/kg
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Khối lượng</span>
                      <span className="font-semibold text-ink tabular-nums">{activeWeight} kg</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Khung giờ</span>
                      <span className="font-semibold text-ink text-right">
                        {thread?.confirmedTimeSlot || thread?.proposedTimeSlot || "09:00 - 11:00"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 border-t border-line-soft pt-2">
                      <span className="text-muted">Ước tính</span>
                      <span className="font-bold text-brand-deep tabular-nums">
                        ~{estimatedTotal.toLocaleString("vi-VN")} đ
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  {canCompose && !thread?.isProposalLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowInfoPanel(false)
                        openProposalModal()
                      }}
                      className="btn-outline min-h-10 w-full justify-center text-[13px] font-semibold sm:min-h-9"
                    >
                      {currentOrderId && !isInquiryOrder
                        ? "Đề xuất giá & giờ mới"
                        : "Lên đơn & Đề xuất giá"}
                    </button>
                  )}

                  {currentOrderId &&
                    isRecycler &&
                    thread?.orderStatus === "Pending" &&
                    !thread.isProposalLocked && (
                      <button
                        type="button"
                        onClick={() => handleAcceptInitialTerms(currentOrderId)}
                        className="btn-primary min-h-10 w-full justify-center text-[13px] font-semibold sm:min-h-9"
                      >
                        Chốt lịch ban đầu
                      </button>
                    )}

                  {nextStepAction.to ? (
                    <Link
                      to={nextStepAction.to}
                      className="btn-primary min-h-10 w-full justify-center text-[13px] font-semibold sm:min-h-9"
                    >
                      {nextStepAction.label}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowInfoPanel(false)
                        nextStepAction.action?.()
                      }}
                      className="btn-primary min-h-10 w-full justify-center text-[13px] font-semibold sm:min-h-9"
                    >
                      {nextStepAction.label}
                    </button>
                  )}
                </div>

                {currentOrderId &&
                  !isRecycler &&
                  (statusLower === "accepted" || statusLower === "scheduled") && (
                    <Link
                      to={`/feedback?orderId=${encodeURIComponent(currentOrderId)}`}
                      className="inline-flex min-h-9 items-center text-xs font-semibold text-muted hover:text-brand-deep hover:underline"
                    >
                      Khiếu nại sự cố
                    </Link>
                  )}

                {/* Danh sách tất cả các đơn trong cùng phòng chat */}
                {activePartnerGroup && activePartnerGroup.orders.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-line bg-surface-2/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-ink">
                        Các đơn trong phòng ({activePartnerGroup.orders.length})
                      </p>
                      {!isRecycler && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowInfoPanel(false)
                            openInRoomHandoverModal()
                          }}
                          className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-deep hover:underline"
                        >
                          <Plus className="size-3.5" />
                          Thêm đơn
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {activePartnerGroup.orders.map((o) => {
                        const oMeta = orderStatusMeta(o)
                        const isSelected = o.id === currentOrderId && timelineMode === "single"
                        return (
                          <button
                            key={`info-ord-${o.id}`}
                            type="button"
                            onClick={() => {
                              setTimelineMode("single")
                              selectOrderSession(o.id)
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                              isSelected
                                ? "border-brand/35 bg-white font-semibold text-brand-deep shadow-2xs"
                                : "border-line-soft bg-white/75 text-body hover:bg-white"
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block font-mono font-bold text-ink">
                                {o.isInquiryOnly ? "Hỏi giá" : o.displayCode}
                              </span>
                              <span className="block truncate text-[11px] text-muted">
                                {o.weightKg ? `${o.weightKg} kg · ` : ""}
                                {o.slot || "Chưa chốt giờ"}
                              </span>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${oMeta.badgeCls}`}
                            >
                              {oMeta.label}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Ảnh đính kèm đã chia sẻ trong phòng chat */}
                <div>
                  <p className="mb-2 font-bold text-ink">
                    Ảnh đã chia sẻ ({sharedImages.length})
                  </p>
                  {sharedImages.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-line p-3 text-center text-sm leading-6 text-muted">
                      Chưa có ảnh phế liệu nào trong đoạn chat này.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5">
                      {sharedImages.map((img) => (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => setPreviewImageUrl(img.attachmentUrl || null)}
                          className="aspect-square overflow-hidden rounded-lg border border-line hover:opacity-85"
                        >
                          <img
                            src={img.attachmentUrl || ""}
                            alt="Ảnh phế liệu"
                            className="size-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </>
        )}
      </div>

      {/* Modal tạo yêu cầu bàn giao tích hợp trong Chat */}
      <HandoverRequestModal
        open={handoverModalOpen}
        onClose={() => {
          setHandoverModalOpen(false)
          setHandoverLockPartner(false)
        }}
        initialPartnerId={modalInitialPartnerId}
        initialPartnerName={modalInitialPartnerName}
        initialWaste={wasteFromParam}
        lockPartner={handoverLockPartner}
        onCreated={handleHandoverCreated}
      />

      {/* Modal Đề Xuất Giá & Khung Giờ Mới */}
      {isProposalModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Đề xuất giá và khung giờ thu gom"
          onClick={() => setIsProposalModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[490px] rounded-2xl border border-line bg-surface-2/80 p-1 shadow-2xl"
          >
            <div className="max-h-[90dvh] overflow-y-auto rounded-[14px] bg-surface p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between border-b border-line-soft pb-3">
                <h3 className="text-base font-bold text-ink">
                  {currentOrderId && !isInquiryOrder
                    ? "Đề xuất giá & Khung giờ thu gom"
                    : "Lên đơn & Đề xuất giá thu gom"}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsProposalModalOpen(false)}
                  aria-label="Đóng hộp thoại đề xuất"
                  className="grid size-10 place-items-center rounded-full border border-line bg-surface-2 text-muted transition-colors hover:text-ink"
                >
                  <X className="size-4.5" />
                </button>
              </div>

            <form noValidate onSubmit={handleSendProposal} className="flex flex-col gap-4 text-sm">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink">
                  Loại phế liệu thu gom: <RequiredMark />
                </label>
                <select
                  value={proposalCategory}
                  onChange={(e) => setProposalCategory(e.target.value)}
                  className="input min-h-11 text-base sm:text-[15px]"
                >
                  {CHAT_WASTE_CATEGORIES.map((cat) => (
                    <option key={cat.code} value={cat.code}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink">
                  Đơn giá thu mua đề xuất (VNĐ/kg): <RequiredMark />
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1000"
                    step="500"
                    value={proposalPrice}
                    onChange={(e) => setProposalPrice(Number(e.target.value))}
                    className="input min-h-11 text-base font-bold text-brand sm:text-[15px]"
                  />
                  <span className="shrink-0 text-sm text-muted">VNĐ / kg</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[6500, 7000, 7500, 8000].map((pr) => (
                    <button
                      key={pr}
                      type="button"
                      onClick={() => setProposalPrice(pr)}
                      className="min-h-10 rounded-full border border-line bg-surface-2 px-3 text-[13px] font-semibold transition-colors hover:bg-brand/10 hover:text-brand sm:min-h-9"
                    >
                      {pr.toLocaleString("vi-VN")} đ
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink">
                  Khối lượng ước tính (kg): <RequiredMark />
                </label>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={proposalWeight}
                  onChange={(e) => setProposalWeight(Number(e.target.value))}
                  className="input min-h-11 text-base sm:text-[15px]"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand/8 px-3.5 py-2.5 text-sm">
                <span className="font-semibold text-brand-deep">Tổng giá ước tính</span>
                <span className="text-base font-bold text-brand-deep tabular-nums">
                  {Math.round(
                    Math.max(0, proposalPrice || 0) * Math.max(0, proposalWeight || 0),
                  ).toLocaleString("vi-VN")}{" "}
                  đ
                </span>
              </div>

              <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block leading-6 font-semibold text-ink">
                    Ngày hẹn thu gom:{" "}
                    <span className="whitespace-nowrap">
                      <RequiredMark />
                    </span>
                  </label>
                  <input
                    type="date"
                    min={appointmentBounds.minDate}
                    max={appointmentBounds.maxDate}
                    value={proposalDate}
                    onChange={(e) => {
                      const nextDate = e.target.value
                      setProposalDate(nextDate)
                      setProposalErr("")
                      if (nextDate && isTimeSlotInPastForDate(nextDate, proposalSlot)) {
                        const firstValid = TIME_SLOTS.find(
                          (s) => !isTimeSlotInPastForDate(nextDate, s),
                        )
                        if (firstValid) setProposalSlot(firstValid)
                      }
                    }}
                    className="input min-h-11 text-base sm:text-[15px]"
                    required
                  />
                  <span className="mt-1 block text-xs text-muted">
                    Hôm nay ({formatIsoDateToVi(appointmentBounds.minDate)}) đến +30 ngày
                  </span>
                </div>

                <div>
                  <label className="mb-1.5 block leading-6 font-semibold text-ink">
                    Khung giờ thu gom:{" "}
                    <span className="whitespace-nowrap">
                      <RequiredMark />
                    </span>
                  </label>
                  <select
                    value={proposalSlot}
                    onChange={(e) => {
                      setProposalSlot(e.target.value)
                      setProposalErr("")
                    }}
                    className="input min-h-11 text-base sm:text-[15px]"
                  >
                    {TIME_SLOTS.map((slot) => {
                      const past = isTimeSlotInPastForDate(proposalDate, slot)
                      return (
                        <option key={slot} value={slot} disabled={past}>
                          {slot}
                          {past ? " (đã qua)" : ""}
                        </option>
                      )
                    })}
                  </select>
                </div>
              </div>

              {proposalErr && (
                <p
                  role="alert"
                  className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm leading-6 font-medium text-warn"
                >
                  {proposalErr}
                </p>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink">
                  Địa điểm thu gom / Điểm hẹn đầu ngõ: <RequiredMark />
                </label>
                <input
                  type="text"
                  value={proposalAddress}
                  onChange={(e) => setProposalAddress(e.target.value)}
                  placeholder="Ví dụ: Cổng phụ Khu CNC Hòa Lạc (gần ĐH FPT), Thạch Thất"
                  className="input min-h-11 text-base sm:text-[15px]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink">
                  Ghi chú cho đối tác (tuỳ chọn):
                </label>
                <textarea
                  rows={2}
                  value={proposalNote}
                  onChange={(e) => setProposalNote(e.target.value)}
                  placeholder="Ví dụ: Rác đã phân loại sạch, buộc bao sẵn; hoặc Kho bận tuyến sáng, hẹn đầu giờ chiều..."
                  className="input min-h-12 py-2.5 text-base sm:text-[15px]"
                />
              </div>

              <div className="mt-2 flex items-center justify-end gap-3 border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setIsProposalModalOpen(false)}
                  className="btn-ghost min-h-10 px-4 text-sm font-semibold sm:min-h-9"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submittingProposal}
                  className="btn-primary min-h-10 px-5 text-sm font-semibold sm:min-h-9"
                >
                  {submittingProposal ? "Đang gửi..." : "Gửi bản đề xuất"}
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác nhận Chấp nhận / Từ chối đề xuất (thay thế confirm() trình duyệt) */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-confirm-title"
          onClick={() => {
            if (!confirmingAction) setPendingConfirm(null)
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-line bg-white p-5 shadow-2xl"
          >
            <h3 id="chat-confirm-title" className="text-base font-bold text-ink">
              {pendingConfirm.kind === "initial"
                ? "Chấp nhận lịch hẹn & đơn giá ban đầu"
                : pendingConfirm.isAccepted
                  ? "Xác nhận chốt đơn thương lượng"
                  : "Từ chối bản đề xuất thương lượng"}
            </h3>
            <p className="mt-2 text-sm leading-6 text-body">
              {pendingConfirm.kind === "initial"
                ? "Bạn xác nhận đồng ý với lịch hẹn và đơn giá ban đầu do người dân đề xuất?"
                : pendingConfirm.isAccepted
                  ? "Bạn có chắc chắn đồng ý chốt đơn với các điều khoản trong bản đề xuất này không?"
                  : "Bạn muốn từ chối bản đề xuất này? Hai bên vẫn có thể gửi đề xuất mới."}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-line-soft pt-3.5">
              <button
                type="button"
                disabled={confirmingAction}
                onClick={() => setPendingConfirm(null)}
                className="btn-ghost min-h-10 px-4 text-sm font-semibold sm:min-h-9"
              >
                Huỷ
              </button>
              <button
                type="button"
                disabled={confirmingAction}
                onClick={async () => {
                  const current = pendingConfirm
                  if (!current || confirmingAction) return
                  setConfirmingAction(true)
                  try {
                    if (current.kind === "initial") {
                      await executeAcceptInitialTerms(current.orderId)
                    } else {
                      await executeRespondProposal(
                        current.orderId,
                        current.messageId,
                        current.isAccepted,
                      )
                    }
                    setPendingConfirm(null)
                  } finally {
                    setConfirmingAction(false)
                  }
                }}
                className={`min-h-10 rounded-xl px-4 text-sm font-semibold text-white transition-colors disabled:opacity-60 sm:min-h-9 ${
                  pendingConfirm.kind === "proposal" && !pendingConfirm.isAccepted
                    ? "bg-warn hover:opacity-90"
                    : "btn-primary"
                }`}
              >
                {confirmingAction
                  ? "Đang xử lý..."
                  : pendingConfirm.kind === "proposal" && !pendingConfirm.isAccepted
                    ? "Từ chối đề xuất"
                    : "Xác nhận đồng ý"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Phóng To Ảnh */}
      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-black/80 p-4"
        >
          <div className="relative max-h-[90vh] max-w-3xl">
            <img
              src={previewImageUrl}
              alt="Ảnh phóng to"
              className="max-h-[85vh] w-auto rounded-xl object-contain shadow-2xl"
            />
            <p className="mt-2 text-center text-xs text-white">Nhấp bất kỳ đâu để đóng</p>
          </div>
        </div>
      )}
    </div>
  )
}

import {
  ApiError,
  apiRequest,
  clearSessionOnUnauthorized,
  ensureActiveAuthSession,
  rotateRefreshTokenSingleFlight,
} from "@/lib/api"
import type { CollectionPartnerDto } from "@/lib/recyclerDiscoveryApi"
import {
  getAccessToken,
  getInMemoryJwtRole,
  getRefreshToken,
  getSession,
  hasLiveBackendAuth,
  hasSessionCookieFlag,
  isRealJwt,
  isStoredAccessTokenExpired,
  type Role,
} from "@/lib/session"
import {
  buildScheduledAtIso,
  formatCombinedAppointmentSlot,
  formatIsoDateToVi,
  getDefaultAppointmentDateAndSlot,
  splitCombinedAppointmentSlot,
} from "@/data/handover"
import { APPLICATIONS, type Application } from "@/data/ops"

/* ------------------------------------------------------------------ DTOs */

export interface AuthLoginResponseDto {
  accessToken: string
  refreshToken?: string
  user?: {
    id: string
    username: string
    email: string
    fullName: string
    role: string
  }
}

export interface RecyclerApplicationDetailDto {
  userId: string
  username: string
  email: string
  applicantFullName: string
  currentRole: string
  facilityName: string
  representativeName?: string | null
  businessAddress: string
  latitude: number
  longitude: number
  operatingHours: string
  contactPhone: string
  description?: string | null
  recyclerType?: "Facility" | "Individual" | string
  legalPermitUrl?: string | null
  businessPhotoUrl?: string | null
  identityCardFrontUrl?: string | null
  identityCardBackUrl?: string | null
  businessPhotoUrls?: string[]
  verificationStatus: "Pending" | "Verified" | "Rejected" | string
  activeStatus: "Online" | "Offline" | string
  rejectionReason?: string | null
  submittedAt: string
  reviewedAt?: string | null
  reviewedBy?: string | null
}

interface PagedResultDto<T> {
  items: T[]
  pageNumber: number
  pageSize: number
  totalRecords: number
}

interface DocumentUploadResponseDto {
  fileUrl: string
  objectKey: string
}

export interface RecyclerProfileDto {
  recyclerId: string
  facilityName: string
  representativeName?: string | null
  businessAddress: string
  latitude: number
  longitude: number
  operatingHours: string
  contactPhone: string
  description?: string | null
  legalPermitUrl?: string | null
  businessPhotoUrl?: string | null
  recyclerType?: "Facility" | "Individual" | string
  businessPhotoUrls?: string[]
  verificationStatus: string
  activeStatus: string
  rejectionReason?: string | null
  busyReason?: string | null
  activePriceCount: number
}

export interface ScheduleDayDto {
  dayOfWeek: number
  isClosed: boolean
  openTime?: string | null
  closeTime?: string | null
}

export interface AvailabilityDto {
  isOnline: boolean
  activeStatus: string
  verificationStatus: string
  busyReason?: string | null
  operatingHours: string
  weeklySchedule?: ScheduleDayDto[]
  activePriceCount: number
}

export interface TradeOrderLineApiDto {
  wasteId: string
  kg: number
}

export interface WasteCategoryDto {
  id: string
  code: string
  name: string
  description?: string | null
  standardBinColor?: string | null
  iconUrl?: string | null
  isRecyclable?: boolean
  status?: string
}

export interface RecyclerPriceDto {
  id: string
  wasteCategoryId: string
  wasteCategoryCode: string
  wasteCategoryName: string
  pricePerKg: number
  minQuantityKg: number
  collectionConditions?: string | null
  isActive: boolean
  effectiveFrom: string
  effectiveTo?: string | null
  lastUpdatedAt: string
  isOutdated: boolean
}

export interface BulkPriceItemRequest {
  wasteCategoryId: string
  isActive: boolean
  pricePerKg: number
  minQuantityKg?: number
  collectionConditions?: string | null
}

export interface ReceiptItemRequest {
  itemId?: string | null
  wasteCategoryId?: string | null
  actualWeightKg: number
}

export interface CreateReceiptRequest {
  items: ReceiptItemRequest[]
  scaleProofPhotoUrls: string[]
  receiptImageUrl?: string | null
}

export interface ReceiptLineDto {
  itemId?: string | null
  wasteCategoryId: string
  wasteCategoryCode: string
  wasteCategoryName: string
  estimatedWeightKg: number
  actualWeightKg: number
  unitPricePerKg: number
  subTotal: number
  isExtra: boolean
}

export interface ReceiptDto {
  receiptId?: string | null
  receiptCode?: string | null
  requestId: string
  requestCode: string
  requestStatus: string
  lines: ReceiptLineDto[]
  totalWeightKg: number
  totalAmountCash: number
  estimatedWeightKg: number
  deviationPercent: number
  hasDeviationWarning: boolean
  deviationMessage?: string | null
  points: number
  pointsCredited: boolean
  scaleProofPhotoUrls: string[]
  receiptImageUrl?: string | null
  createdAt?: string | null
  confirmedByUserAt?: string | null
  isLocked: boolean
  canConfirm: boolean
  recycler?: { id: string; name: string; phone?: string | null; address?: string | null }
  requester?: { id: string; name: string; phone?: string | null; address?: string | null }
}

export interface HandoverItemApiDto {
  id: string
  wasteCategoryId: string
  wasteCategoryCode: string
  wasteCategoryName: string
  estimatedWeightKg: number
  actualWeightKg?: number | null
  agreedPricePerKg?: number | null
  itemNote?: string | null
}

export interface HandoverPartyApiDto {
  id: string
  name: string
  phone?: string | null
  address?: string | null
}

export interface HandoverRequestDetailApiDto {
  id: string
  requestCode: string
  status: string
  items: HandoverItemApiDto[]
  totalEstimatedWeightKg: number
  photoUrls: string[]
  proposedTimeSlot: string
  confirmedTimeSlot?: string | null
  pickupAddress?: string | null
  userNote?: string | null
  recyclerNote?: string | null
  cancelReason?: string | null
  cancelledByRole?: string | null
  isLateCancellation?: boolean
  isContactRevealed?: boolean
  hasReceipt: boolean
  canEdit?: boolean
  canCancel?: boolean
  recycler?: HandoverPartyApiDto | null
  requester?: HandoverPartyApiDto | null
  createdAt?: string
  updatedAt?: string
}

export interface TransactionHistoryItemDto {
  receiptId: string
  receiptCode: string
  requestId: string
  requestCode: string
  completedAt: string
  counterpartName: string
  categories: string[]
  totalWeightKg: number
  totalAmountCash: number
  pointsAwarded: number
}

export interface TransactionHistoryDto {
  items: TransactionHistoryItemDto[]
  page: number
  pageSize: number
  totalCount: number
  totalWeightKg: number
  totalAmountCash: number
  totalPoints: number
}

export interface TradeOrderApiDto {
  id: string
  userId: string
  citizenName?: string | null
  partnerId: string
  recyclerUserId?: string | null
  partnerName?: string | null
  status: string
  scheduledAt: string
  estimatedWeightKg: number
  categoryCode?: string | null
  initialPricePerKg?: number | null
  agreedPricePerKg?: number | null
  proposedTimeSlot?: string | null
  confirmedTimeSlot?: string | null
  pickupAddress?: string | null
  pickupLatitude?: number | null
  pickupLongitude?: number | null
  note?: string | null
  cancelReason?: string | null
  lines?: TradeOrderLineApiDto[] | null
  isInquiryOnly?: boolean
  qrCodeValue: string
  lastMessagePreview?: string | null
  lastMessageSenderId?: string | null
  lastMessageSenderRole?: string | null
  lastMessageAt?: string | null
  unreadCount?: number | null
}

export interface StaffApplicationView extends Application {
  userId?: string
  recyclerType?: "Facility" | "Individual" | string
  representativeName?: string
  phone?: string
  email?: string
  latitude: number
  longitude: number
  legalPermitUrl?: string
  businessPhotoUrl?: string
  businessPhotoUrls?: string[]
  identityCardFrontUrl?: string
  identityCardBackUrl?: string
  fromBackend?: boolean
}

/* ------------------------------------------------------------------ Demo Role JWT Bridge & Local Sync */

const DEMO_BACKEND_CREDENTIALS: Record<Role, { usernameOrEmail: string; password: string }> = {
  user: { usernameOrEmail: "user", password: "user123" },
  recycler: { usernameOrEmail: "recycler", password: "recycler123" },
  staff: { usernameOrEmail: "staff", password: "staff123" },
  admin: { usernameOrEmail: "admin", password: "admin123" },
}

const OFFLINE_SYNC_KEY = "ecolink:workflow-sync:v1"

interface LocalWorkflowSyncState {
  /** Trạng thái Online/Offline của cơ sở thu mua mẫu EcoGreen khi chạy ngoại tuyến */
  demoRecyclerOnline: boolean
  demoRecyclerLat?: number
  demoRecyclerLng?: number
  demoRecyclerAddress?: string
  /** Hồ sơ đăng ký cơ sở mới nộp hoặc đã duyệt ở chế độ ngoại tuyến */
  customApplications: StaffApplicationView[]
  /** Đơn hẹn bàn giao rác mới tạo có kèm toạ độ điểm hẹn đầu ngõ */
  handoverOrders: {
    id: string
    displayCode?: string
    citizenUserId?: string
    citizenName?: string
    recyclerId?: string
    recycler: string
    address: string
    pickupLat: number
    pickupLng: number
    date: string
    slot: string
    lines: { wasteId: string; kg: number }[]
    initialPricePerKg?: number
    agreedPricePerKg?: number
    status: "pending" | "accepted" | "collected" | "done" | "cancelled" | "declined" | "broken"
    reason?: string
  }[]
  customPrices?: RecyclerPriceDto[]
  customReceipts?: Record<string, ReceiptDto>
  customTransactions?: TransactionHistoryItemDto[]
}

const DEFAULT_SYNC_STATE: LocalWorkflowSyncState = {
  demoRecyclerOnline: true,
  customApplications: [],
  handoverOrders: [],
  customReceipts: {},
  customTransactions: [],
}

function readSyncState(): LocalWorkflowSyncState {
  if (typeof localStorage === "undefined") return DEFAULT_SYNC_STATE
  try {
    const raw = localStorage.getItem(OFFLINE_SYNC_KEY)
    if (!raw) return DEFAULT_SYNC_STATE
    const parsed = JSON.parse(raw) as Partial<LocalWorkflowSyncState>
    return {
      demoRecyclerOnline:
        typeof parsed.demoRecyclerOnline === "boolean" ? parsed.demoRecyclerOnline : true,
      demoRecyclerLat: parsed.demoRecyclerLat,
      demoRecyclerLng: parsed.demoRecyclerLng,
      demoRecyclerAddress: parsed.demoRecyclerAddress,
      customApplications: Array.isArray(parsed.customApplications)
        ? parsed.customApplications
        : [],
      handoverOrders: Array.isArray(parsed.handoverOrders) ? parsed.handoverOrders : [],
      customPrices: Array.isArray(parsed.customPrices) ? parsed.customPrices : undefined,
      customReceipts: parsed.customReceipts || {},
      customTransactions: Array.isArray(parsed.customTransactions)
        ? parsed.customTransactions
        : [],
    }
  } catch {
    return DEFAULT_SYNC_STATE
  }
}

function writeSyncState(next: LocalWorkflowSyncState) {
  if (typeof localStorage === "undefined") return
  try {
    localStorage.setItem(OFFLINE_SYNC_KEY, JSON.stringify(next))
  } catch {
    // Bỏ qua nếu bộ nhớ trình duyệt bị chặn
  }
}

const inMemoryRoleTokens: Partial<Record<Role, string>> = {}

/**
 * Tự động lấy JWT tương ứng với vai trò hiện tại nếu đang ở chế độ dùng thử không đăng nhập.
 * Khi đã đăng nhập Backend qua HttpOnly Cookie (`fromBackend === true`), tuyệt đối không tráo đổi Cookie.
 */
export async function ensureRoleJwt(role: Role): Promise<string | null> {
  if (typeof window === "undefined") return null

  const currentSession = getSession()
  const existingToken = getAccessToken()
  const roleMatches =
    currentSession &&
    (currentSession.role === role || (role === "staff" && currentSession.role === "admin"))

  if (roleMatches && existingToken) {
    if (isRealJwt(existingToken)) {
      const jwtRole = getInMemoryJwtRole()
      const jwtRoleMatches =
        !jwtRole || jwtRole === role || (role === "staff" && jwtRole === "admin")
      if (isStoredAccessTokenExpired(10) || !jwtRoleMatches) {
        if (getRefreshToken()) {
          return rotateRefreshTokenSingleFlight()
        }
        clearSessionOnUnauthorized()
        return null
      }
      return existingToken
    }

    // Phiên đang xác thực qua HttpOnly Cookie sau reload: để trình duyệt tự gửi Cookie
    return existingToken
  }

  // Nếu người dùng đã đăng nhập Backend thật theo đúng vai trò này nhưng token trong RAM chưa có -> xoay vòng từ Cookie
  if (
    (currentSession?.fromBackend || hasSessionCookieFlag()) &&
    roleMatches
  ) {
    if (getRefreshToken()) {
      return rotateRefreshTokenSingleFlight()
    }
    clearSessionOnUnauthorized()
    return null
  }

  // Nếu đang đăng nhập tài khoản Backend khác vai trò -> không gọi login đè Cookie của phiên hiện tại
  if (currentSession?.fromBackend || hasSessionCookieFlag()) {
    return null
  }

  const cachedRoleToken = inMemoryRoleTokens[role]
  if (cachedRoleToken) return cachedRoleToken

  const creds = DEMO_BACKEND_CREDENTIALS[role]
  try {
    const res = await apiRequest<AuthLoginResponseDto>("/api/v1/auth/login", {
      method: "POST",
      headers: { "X-EcoLink-No-Cookie": "1" },
      body: JSON.stringify(creds),
    })
    const token = res.data?.accessToken
    if (token) {
      inMemoryRoleTokens[role] = token
      return token
    }
  } catch {
    // Nếu tài khoản staff chưa có trên DB cũ, dự phòng sang admin cho quyền thẩm định Staff,Admin
    if (role === "staff") {
      try {
        const adminRes = await apiRequest<AuthLoginResponseDto>("/api/v1/auth/login", {
          method: "POST",
          headers: { "X-EcoLink-No-Cookie": "1" },
          body: JSON.stringify(DEMO_BACKEND_CREDENTIALS.admin),
        })
        const token = adminRes.data?.accessToken
        if (token) {
          inMemoryRoleTokens[role] = token
          return token
        }
      } catch {
        return null
      }
    }
  }
  return null
}

async function authorizedRequest<T>(
  role: Role,
  path: string,
  options: RequestInit = {},
) {
  const activeSession = getSession()
  const isActingRealUser = Boolean(
    activeSession?.fromBackend &&
      (activeSession.role === role || (role === "staff" && activeSession.role === "admin")),
  )
  let token = await ensureRoleJwt(role)
  const makeHeaders = (jwt: string | null) => {
    const h = new Headers(options.headers)
    if (isRealJwt(jwt)) h.set("Authorization", `Bearer ${jwt}`)
    return h
  }

  try {
    return await apiRequest<T>(path, {
      ...options,
      headers: makeHeaders(token),
    })
  } catch (err) {
    if (!isActingRealUser && err instanceof ApiError && err.status === 401) {
      delete inMemoryRoleTokens[role]
      token = await ensureRoleJwt(role)
      if (token) {
        return apiRequest<T>(path, {
          ...options,
          headers: makeHeaders(token),
        })
      }
    }
    throw err
  }
}

/* ------------------------------------------------------------------ Link 1: Đăng ký cơ sở (U-17) */

export type RecyclerPartnerType = "Facility" | "Individual"

export interface SubmitRecyclerOnboardingInput {
  recyclerType: RecyclerPartnerType
  facilityName: string
  representativeName: string
  phone: string
  email: string
  businessAddress: string
  latitude: number
  longitude: number
  materials: string[]
  permitFile?: File | null
  facilityPhotoFiles?: File[]
  cccdFrontFile?: File | null
  cccdBackFile?: File | null
  documents?: File[]
}

export interface SubmitRecyclerOnboardingResult {
  referenceCode: string
  syncedWithBackend: boolean
  userId?: string
  generatedUsername?: string
  generatedPassword?: string
}

export async function uploadSingleDocument(
  file: File,
  documentType: "permit" | "facility-photo" | "cccd-front" | "cccd-back",
): Promise<string> {
  const form = new FormData()
  form.append("file", file)
  form.append("documentType", documentType)

  const res = await apiRequest<DocumentUploadResponseDto>(
    "/api/v1/recycler-applications/upload-document",
    {
      method: "POST",
      body: form,
    },
  )
  return res.data.fileUrl
}

async function uploadWithOfflineFallback(
  file: File,
  documentType: "permit" | "facility-photo" | "cccd-front" | "cccd-back",
  folder: string,
): Promise<string> {
  try {
    return await uploadSingleDocument(file, documentType)
  } catch (uploadErr) {
    if (
      (uploadErr instanceof ApiError && !uploadErr.isNetworkError) ||
      hasLiveBackendAuth()
    ) {
      throw uploadErr
    }
    return `https://mock-r2.ecolink.vn/recycler-kyb/${folder}/${encodeURIComponent(file.name)}`
  }
}

export function formatRecyclerApplicationCode(
  userId: string,
  submittedAtIso?: string | null,
): string {
  const parsedDate = submittedAtIso ? new Date(submittedAtIso) : null
  const year =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.getFullYear()
      : new Date().getFullYear()
  const cleanId = userId.replace(/-/g, "")
  return `HS-${year}-${cleanId.slice(-6).toUpperCase()}`
}

export async function fetchMyRecyclerApplication(): Promise<RecyclerApplicationDetailDto | null> {
  await ensureActiveAuthSession()
  if (!getAccessToken()) return null

  try {
    const res = await apiRequest<RecyclerApplicationDetailDto>(
      "/api/v1/recycler-applications/me",
      { method: "GET" },
    )
    return res.data ?? null
  } catch (err) {
    if (
      err instanceof ApiError &&
      (err.status === 404 || err.status === 401 || err.isNetworkError)
    ) {
      return null
    }
    return null
  }
}

export async function submitRecyclerOnboarding(
  input: SubmitRecyclerOnboardingInput,
): Promise<SubmitRecyclerOnboardingResult> {
  await ensureActiveAuthSession()
  const now = new Date()
  const dd = String(now.getDate()).padStart(2, "0")
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const yyyy = now.getFullYear()
  const description = `Thu mua: ${input.materials.join(", ")}`
  const cleanPhone = input.phone.replace(/[\s.\-()]/g, "")

  const slug =
    input.facilityName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toLowerCase()
      .slice(0, 12) || "recycler"
  const suffix = String(Date.now()).slice(-5)
  const username = `${slug}_${suffix}`
  const email = input.email.trim()

  const currentSession = getSession()
  const isAuthenticatedUpgrade = Boolean(getAccessToken())
  const resolvedRepresentative = (
    input.representativeName.trim() || currentSession?.name?.trim() || ""
  ).slice(0, 100)

  try {
    const isIndividual = input.recyclerType === "Individual"
    let legalPermitUrl = ""
    let businessPhotoUrl = ""
    let businessPhotoUrls: string[] | undefined
    let identityCardFrontUrl: string | undefined
    let identityCardBackUrl: string | undefined

    if (isIndividual) {
      if (input.cccdFrontFile) {
        identityCardFrontUrl = await uploadWithOfflineFallback(
          input.cccdFrontFile,
          "cccd-front",
          "identity-cards",
        )
      }
      if (input.cccdBackFile) {
        identityCardBackUrl = await uploadWithOfflineFallback(
          input.cccdBackFile,
          "cccd-back",
          "identity-cards",
        )
      }
    } else {
      const permit = input.permitFile ?? input.documents?.[0] ?? null
      const photos =
        input.facilityPhotoFiles && input.facilityPhotoFiles.length > 0
          ? input.facilityPhotoFiles
          : input.documents?.slice(1) ?? []

      if (permit) {
        legalPermitUrl = await uploadWithOfflineFallback(permit, "permit", "legal-permits")
      }
      if (photos.length > 0) {
        businessPhotoUrls = await Promise.all(
          photos.map((photo) =>
            uploadWithOfflineFallback(photo, "facility-photo", "facility-photos"),
          ),
        )
        businessPhotoUrl = businessPhotoUrls[0] ?? ""
      }
    }

    if (isAuthenticatedUpgrade) {
      const res = await apiRequest<RecyclerApplicationDetailDto>(
        "/api/v1/recycler-applications",
        {
          method: "POST",
          body: JSON.stringify({
            recyclerType: input.recyclerType,
            facilityName: input.facilityName.trim(),
            representativeName: resolvedRepresentative,
            businessAddress: input.businessAddress.trim(),
            latitude: input.latitude,
            longitude: input.longitude,
            operatingHours: "08:00 - 18:00",
            contactPhone: cleanPhone,
            description,
            legalPermitUrl,
            businessPhotoUrl,
            businessPhotoUrls: isIndividual ? undefined : businessPhotoUrls,
            identityCardFrontUrl: isIndividual ? identityCardFrontUrl : undefined,
            identityCardBackUrl: isIndividual ? identityCardBackUrl : undefined,
          }),
        },
      )

      const createdId = res.data?.userId ?? currentSession?.id ?? ""
      const shortCode = createdId
        ? formatRecyclerApplicationCode(createdId, res.data?.submittedAt)
        : `HS-${yyyy}-${suffix}`

      return {
        referenceCode: shortCode,
        syncedWithBackend: true,
        userId: createdId || undefined,
      }
    }

    const generatedPassword = `Eco@${suffix}99`
    const res = await apiRequest<AuthLoginResponseDto>("/api/v1/auth/register-recycler", {
      method: "POST",
      body: JSON.stringify({
        username,
        email,
        password: generatedPassword,
        fullName: resolvedRepresentative,
        phoneNumber: cleanPhone,
        recyclerType: input.recyclerType,
        facilityName: input.facilityName.trim(),
        representativeName: resolvedRepresentative,
        businessAddress: input.businessAddress.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
        operatingHours: "08:00 - 18:00",
        contactPhone: cleanPhone,
        description,
        legalPermitUrl,
        businessPhotoUrl,
        businessPhotoUrls: isIndividual ? undefined : businessPhotoUrls,
        identityCardFrontUrl: isIndividual ? identityCardFrontUrl : undefined,
        identityCardBackUrl: isIndividual ? identityCardBackUrl : undefined,
      }),
    })

    const createdId = res.data?.user?.id ?? ""
    const shortCode = createdId
      ? formatRecyclerApplicationCode(createdId)
      : `HS-${yyyy}-${suffix}`

    return {
      referenceCode: shortCode,
      syncedWithBackend: true,
      userId: createdId || undefined,
      generatedUsername: username,
      generatedPassword,
    }
  } catch (err) {
    if (hasLiveBackendAuth() || !(err instanceof ApiError && err.isNetworkError)) {
      throw err
    }

    // Dự phòng ngoại tuyến: chỉ chạy khi thực sự không có máy chủ Backend và chưa đăng nhập thực
    const fallbackCode = `HS-${yyyy}-${suffix.slice(-4)}`
    const state = readSyncState()
    const offlineDocs =
      input.recyclerType === "Individual"
        ? [input.cccdFrontFile?.name, input.cccdBackFile?.name].filter((x): x is string => Boolean(x))
        : [
            input.permitFile?.name,
            ...(input.facilityPhotoFiles ?? []).map((f) => f.name),
          ].filter((x): x is string => Boolean(x))
    const offlineApp: StaffApplicationView = {
      id: fallbackCode,
      recyclerType: input.recyclerType,
      name: input.facilityName.trim(),
      representativeName: input.representativeName.trim() || undefined,
      phone: input.phone.trim(),
      email,
      address: input.businessAddress.trim(),
      materials: input.materials.join(", "),
      docs: offlineDocs.length > 0 ? offlineDocs : (input.documents ?? []).map((d) => d.name),
      date: `${dd}/${mm}/${yyyy}`,
      status: "pending",
      latitude: input.latitude,
      longitude: input.longitude,
      fromBackend: false,
    }
    writeSyncState({
      ...state,
      customApplications: [offlineApp, ...state.customApplications],
    })

    return {
      referenceCode: fallbackCode,
      syncedWithBackend: false,
    }
  }
}

/* ------------------------------------------------------------------ Link 2: Bật/Tắt hoạt động & Kho bãi (R-02, R-01) */

export async function fetchRecyclerStatus(): Promise<{
  profile: RecyclerProfileDto
  isOnline: boolean
  weeklySchedule: ScheduleDayDto[]
  fromBackend: boolean
}> {
  try {
    const [profileRes, availRes] = await Promise.all([
      authorizedRequest<RecyclerProfileDto>("recycler", "/api/v1/recycler/profile", {
        method: "GET",
      }),
      authorizedRequest<AvailabilityDto>("recycler", "/api/v1/recycler/availability", {
        method: "GET",
      }),
    ])

    const state = readSyncState()
    writeSyncState({
      ...state,
      demoRecyclerOnline: availRes.data.isOnline,
      demoRecyclerLat: profileRes.data.latitude,
      demoRecyclerLng: profileRes.data.longitude,
      demoRecyclerAddress: profileRes.data.businessAddress,
    })

    return {
      profile: profileRes.data,
      isOnline: availRes.data.isOnline,
      weeklySchedule: Array.isArray(availRes.data.weeklySchedule) ? availRes.data.weeklySchedule : [],
      fromBackend: true,
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
    const state = readSyncState()
    return {
      profile: {
        recyclerId: "99999991-9999-9999-9999-999999999991",
        facilityName: "Trạm Thu Gom Tái Chế Xanh Hòa Lạc",
        representativeName: "Đỗ Văn Hùng",
        businessAddress:
          state.demoRecyclerAddress ??
          "Thôn 3, Xã Tân Xã (Gần Khu CNC Hòa Lạc & ĐH FPT), Thạch Thất, Hà Nội",
        latitude: state.demoRecyclerLat ?? 21.0182,
        longitude: state.demoRecyclerLng ?? 105.5345,
        operatingHours: "07:30 - 19:00",
        contactPhone: "0968112233",
        verificationStatus: "Verified",
        activeStatus: state.demoRecyclerOnline ? "Online" : "Offline",
        activePriceCount: 4,
      },
      isOnline: state.demoRecyclerOnline,
      weeklySchedule: [],
      fromBackend: false,
    }
  }
}

export async function toggleRecyclerOnlineStatus(nextOnline: boolean): Promise<{
  isOnline: boolean
  message: string
  fromBackend: boolean
}> {
  const state = readSyncState()
  try {
    const res = await authorizedRequest<AvailabilityDto>(
      "recycler",
      "/api/v1/recycler/availability",
      {
        method: "PATCH",
        body: JSON.stringify({
          isOnline: nextOnline,
          busyReason: nextOnline ? null : "Tạm ngưng nhận yêu cầu mới trên bản đồ",
        }),
      },
    )

    writeSyncState({
      ...state,
      demoRecyclerOnline: res.data.isOnline,
    })

    return {
      isOnline: res.data.isOnline,
      message: res.data.isOnline
        ? "Đã bật trực tuyến trên CSDL. Cơ sở của bạn đang hiển thị ngay trên bản đồ /map."
        : "Đã chuyển sang tạm nghỉ. Ghim cơ sở đã ẩn khỏi bản đồ /map (các lịch đang chờ vẫn giữ nguyên — BR-MTH-06).",
      fromBackend: true,
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }

    writeSyncState({
      ...state,
      demoRecyclerOnline: nextOnline,
    })
    return {
      isOnline: nextOnline,
      message: nextOnline
        ? "Đã bật. Cơ sở hiện trên bản đồ ngay (chế độ đồng bộ trình duyệt)."
        : "Đã tắt. Cơ sở không còn hiện trên bản đồ và không nhận yêu cầu mới. Lịch đang chờ vẫn giữ nguyên.",
      fromBackend: false,
    }
  }
}

export async function updateRecyclerWarehousePin(
  currentProfile: RecyclerProfileDto,
  nextLat: number,
  nextLng: number,
  nextAddress: string,
): Promise<{ profile: RecyclerProfileDto; fromBackend: boolean }> {
  const state = readSyncState()
  try {
    const res = await authorizedRequest<RecyclerProfileDto>(
      "recycler",
      "/api/v1/recycler/profile",
      {
        method: "PUT",
        body: JSON.stringify({
          facilityName: currentProfile.facilityName,
          representativeName: currentProfile.representativeName,
          businessAddress: nextAddress.trim() || currentProfile.businessAddress,
          latitude: nextLat,
          longitude: nextLng,
          contactPhone: currentProfile.contactPhone,
          operatingHours: currentProfile.operatingHours,
          description: currentProfile.description,
          legalPermitUrl: currentProfile.legalPermitUrl,
          businessPhotoUrl: currentProfile.businessPhotoUrl,
        }),
      },
    )

    writeSyncState({
      ...state,
      demoRecyclerLat: res.data.latitude,
      demoRecyclerLng: res.data.longitude,
      demoRecyclerAddress: res.data.businessAddress,
    })

    return { profile: res.data, fromBackend: true }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
    const updated: RecyclerProfileDto = {
      ...currentProfile,
      latitude: nextLat,
      longitude: nextLng,
      businessAddress: nextAddress.trim() || currentProfile.businessAddress,
    }
    writeSyncState({
      ...state,
      demoRecyclerLat: nextLat,
      demoRecyclerLng: nextLng,
      demoRecyclerAddress: updated.businessAddress,
    })
    return { profile: updated, fromBackend: false }
  }
}

export async function updateRecyclerProfile(
  currentProfile: RecyclerProfileDto,
  patch: Partial<
    Pick<
      RecyclerProfileDto,
      | "facilityName"
      | "representativeName"
      | "businessAddress"
      | "latitude"
      | "longitude"
      | "contactPhone"
      | "operatingHours"
      | "description"
      | "businessPhotoUrl"
    >
  >,
): Promise<{ profile: RecyclerProfileDto; message: string; fromBackend: boolean }> {
  const merged: RecyclerProfileDto = {
    ...currentProfile,
    ...patch,
  }
  try {
    const res = await authorizedRequest<RecyclerProfileDto>(
      "recycler",
      "/api/v1/recycler/profile",
      {
        method: "PUT",
        body: JSON.stringify({
          facilityName: merged.facilityName.trim(),
          representativeName: merged.representativeName?.trim() || null,
          businessAddress: merged.businessAddress.trim(),
          latitude: merged.latitude,
          longitude: merged.longitude,
          contactPhone: merged.contactPhone.trim(),
          operatingHours: merged.operatingHours?.trim() || null,
          description: merged.description?.trim() || null,
          businessPhotoUrl: merged.businessPhotoUrl?.trim() || null,
        }),
      },
    )
    return {
      profile: res.data,
      message: res.message || "Đã cập nhật hồ sơ cơ sở thu mua thành công.",
      fromBackend: true,
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
    return {
      profile: merged,
      message: "Đã cập nhật thông tin cơ sở ở chế độ demo ngoại tuyến.",
      fromBackend: false,
    }
  }
}

export async function updateRecyclerWeeklySchedule(
  days: ScheduleDayDto[],
): Promise<{ availability: AvailabilityDto; message: string; fromBackend: boolean }> {
  try {
    const res = await authorizedRequest<AvailabilityDto>(
      "recycler",
      "/api/v1/recycler/availability/schedule",
      {
        method: "PUT",
        body: JSON.stringify({ days }),
      },
    )
    return {
      availability: res.data,
      message: res.message || "Đã cập nhật lịch hoạt động theo tuần.",
      fromBackend: true,
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
    const openDays = days.filter((d) => !d.isClosed && d.openTime && d.closeTime)
    const summary =
      openDays.length > 0
        ? `${openDays[0].openTime} - ${openDays[0].closeTime}`
        : "Tạm đóng cả tuần"
    return {
      availability: {
        isOnline: openDays.length > 0,
        activeStatus: openDays.length > 0 ? "Online" : "Offline",
        verificationStatus: "Verified",
        operatingHours: summary,
        weeklySchedule: days,
        activePriceCount: 4,
      },
      message: "Đã lưu lịch hoạt động tuần (chế độ ngoại tuyến).",
      fromBackend: false,
    }
  }
}

/* ------------------------------------------------------------------ Link 3a: Thẩm định hồ sơ Staff (S-04) */

const FALLBACK_COORDS_BY_ID: Record<string, { lat: number; lng: number }> = {
  "HS-0231": { lat: 10.7578, lng: 106.6785 },
  "HS-0228": { lat: 10.7692, lng: 106.6986 },
  "HS-0219": { lat: 10.8795, lng: 106.8032 },
  "HS-0210": { lat: 10.7885, lng: 106.6821 },
}

export function getInitialStaffApplications(): StaffApplicationView[] {
  return APPLICATIONS.map((a) => {
    const coords = FALLBACK_COORDS_BY_ID[a.id] ?? { lat: 21.0124, lng: 105.5253 }
    return {
      ...a,
      latitude: coords.lat,
      longitude: coords.lng,
      fromBackend: false,
    }
  })
}

function formatDateVi(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "Hôm nay"
  const dd = String(d.getDate()).padStart(2, "0")
  const mm = String(d.getMonth() + 1).padStart(2, "0")
  return `${dd}/${mm}/${d.getFullYear()}`
}

function mapDtoToStaffView(dto: RecyclerApplicationDetailDto): StaffApplicationView {
  const status: Application["status"] =
    dto.verificationStatus === "Verified"
      ? "approved"
      : dto.verificationStatus === "Rejected"
        ? "rejected"
        : "pending"

  const recyclerType = dto.recyclerType === "Individual" ? "Individual" : "Facility"
  const businessPhotoUrls = Array.isArray(dto.businessPhotoUrls) && dto.businessPhotoUrls.length > 0
    ? dto.businessPhotoUrls.filter((u) => Boolean(u && u.trim()))
    : dto.businessPhotoUrl
      ? [dto.businessPhotoUrl]
      : []

  const docs: string[] = []
  if (recyclerType === "Individual") {
    if (dto.identityCardFrontUrl) docs.push("CCCD mặt trước")
    if (dto.identityCardBackUrl) docs.push("CCCD mặt sau")
  } else {
    if (dto.legalPermitUrl) docs.push("Giấy phép kinh doanh / pháp lý")
    if (businessPhotoUrls.length > 0) docs.push(`Bộ ảnh kho bãi (${businessPhotoUrls.length}/5)`)
  }
  if (docs.length === 0) docs.push("Hồ sơ đăng ký điện tử")

  const rawDesc = dto.description?.replace(/^Thu mua:\s*/i, "").trim()

  return {
    id: formatRecyclerApplicationCode(dto.userId, dto.submittedAt),
    userId: dto.userId,
    recyclerType,
    name: dto.facilityName,
    representativeName: dto.representativeName ?? dto.applicantFullName,
    phone: dto.contactPhone,
    email: dto.email,
    address: dto.businessAddress,
    materials: rawDesc || "Nhựa, Giấy, Kim loại",
    docs,
    date: formatDateVi(dto.submittedAt),
    status,
    note: dto.rejectionReason ?? undefined,
    latitude: Number(dto.latitude) || 21.0124,
    longitude: Number(dto.longitude) || 105.5253,
    legalPermitUrl: dto.legalPermitUrl ?? undefined,
    businessPhotoUrl: dto.businessPhotoUrl ?? undefined,
    businessPhotoUrls,
    identityCardFrontUrl: dto.identityCardFrontUrl ?? undefined,
    identityCardBackUrl: dto.identityCardBackUrl ?? undefined,
    fromBackend: true,
  }
}

export async function fetchStaffApplications(): Promise<{
  items: StaffApplicationView[]
  fromBackend: boolean
}> {
  try {
    const res = await authorizedRequest<PagedResultDto<RecyclerApplicationDetailDto>>(
      "staff",
      "/api/v1/recycler-applications?pageNumber=1&pageSize=50&sortOrder=desc",
      { method: "GET" },
    )
    const mapped = res.data.items.map(mapDtoToStaffView)
    return { items: mapped, fromBackend: true }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
    const state = readSyncState()
    const base = getInitialStaffApplications()
    const merged = [...state.customApplications, ...base]
    return { items: merged, fromBackend: false }
  }
}

export async function decideStaffApplication(
  app: StaffApplicationView,
  isApproved: boolean,
  rejectionReason?: string,
): Promise<{ updated: StaffApplicationView; fromBackend: boolean }> {
  if (app.userId) {
    try {
      const res = await authorizedRequest<RecyclerApplicationDetailDto>(
        "staff",
        `/api/v1/recycler-applications/${encodeURIComponent(app.userId)}/verification`,
        {
          method: "PUT",
          body: JSON.stringify({
            isApproved,
            rejectionReason: isApproved ? null : rejectionReason,
          }),
        },
      )
      return {
        updated: mapDtoToStaffView(res.data),
        fromBackend: true,
      }
    } catch (err) {
      if ((err instanceof ApiError && !err.isNetworkError) || hasLiveBackendAuth()) {
        throw err
      }
    }
  }

  const nextStatus: Application["status"] = isApproved ? "approved" : "rejected"
  const updated: StaffApplicationView = {
    ...app,
    status: nextStatus,
    note: isApproved ? undefined : rejectionReason,
  }

  const state = readSyncState()
  const existsInCustom = state.customApplications.some((c) => c.id === app.id)
  const nextCustom = existsInCustom
    ? state.customApplications.map((c) => (c.id === app.id ? updated : c))
    : [updated, ...state.customApplications]

  writeSyncState({
    ...state,
    customApplications: nextCustom,
  })

  return { updated, fromBackend: false }
}

/* ------------------------------------------------------------------ Link 3b: Đặt lịch bàn giao & Điểm hẹn (U-07) */

const WASTE_ID_TO_CATEGORY: Record<string, string> = {
  pet: "plastic",
  hdpe: "plastic",
  carton: "cardboard",
  "office-paper": "paper",
  paper: "paper",
  aluminum: "metal",
  alu: "metal",
  steel: "metal",
  glass: "glass",
  battery: "trash",
  circuit: "trash",
  organic: "trash",
}

const CATEGORY_TO_WASTE_ID: Record<string, string> = {
  plastic: "pet",
  cardboard: "carton",
  paper: "office-paper",
  metal: "aluminum",
  glass: "glass",
  trash: "battery",
}

export function formatOrderDisplayCode(id: string): string {
  const trimmed = (id ?? "").trim()
  if (!trimmed) return "BH-000000"
  if (trimmed.toUpperCase().startsWith("BH-")) return trimmed.toUpperCase()
  const compact = trimmed.replace(/-/g, "").slice(0, 6).toUpperCase()
  return `BH-${compact || "000000"}`
}

export type HandoverUiStatus =
  | "pending"
  | "accepted"
  | "collected"
  | "done"
  | "cancelled"
  | "declined"
  | "broken"

export interface SyncedHandoverOrder {
  /** UUID (Guid) thật trên PostgreSQL (hoặc mã cục bộ khi máy chủ tắt) */
  id: string
  /** Mã rút gọn thân thiện hiển thị trên giao diện (VD: BH-A3F18C) */
  displayCode: string
  citizenUserId?: string
  citizenName?: string
  partnerId?: string
  recyclerId?: string
  recycler: string
  address: string
  pickupLat?: number
  pickupLng?: number
  date: string
  slot: string
  lines: { wasteId: string; kg: number }[]
  categoryCode?: string
  initialPricePerKg?: number
  agreedPricePerKg?: number
  status: HandoverUiStatus
  rawStatus?: string
  isInquiryOnly?: boolean
  reason?: string
  fromBackend?: boolean
  lastMessagePreview?: string
  lastMessageSenderId?: string
  lastMessageSenderRole?: string
  lastMessageAt?: string
  unreadCount?: number
}

function mapBackendOrderStatus(rawStatus?: string | null, hasReason?: boolean): HandoverUiStatus {
  const s = (rawStatus ?? "").trim().toLowerCase()
  if (s === "accepted" || s === "scheduled" || s === "in_progress" || s === "inprogress") return "accepted"
  if (s === "completed" || s === "done") return "done"
  if (s === "collected" || s === "awaitingconfirmation" || s === "awaiting_confirmation") return "collected"
  if (s === "rejected" || s === "declined") return "declined"
  if (s === "cancelled" || s === "canceled" || s === "expired" || s === "disputed") {
    return hasReason ? "cancelled" : "cancelled"
  }
  return "pending"
}

function mapApiOrderToSynced(o: TradeOrderApiDto): SyncedHandoverOrder {
  const fallbackWasteId = o.categoryCode
    ? (CATEGORY_TO_WASTE_ID[o.categoryCode.toLowerCase()] ?? o.categoryCode.toLowerCase())
    : "pet"

  const mappedLines =
    Array.isArray(o.lines) && o.lines.length > 0
      ? o.lines.map((l) => ({
          wasteId: l.wasteId === "alu" ? "aluminum" : l.wasteId === "paper" ? "office-paper" : l.wasteId,
          kg: Number(l.kg) || 1,
        }))
      : [{ wasteId: fallbackWasteId, kg: Number(o.estimatedWeightKg) || 5 }]

  const parsedSchedule = splitCombinedAppointmentSlot(
    o.confirmedTimeSlot || o.proposedTimeSlot,
    o.scheduledAt,
  )

  return {
    id: o.id,
    displayCode: formatOrderDisplayCode(o.id),
    citizenUserId: o.userId || undefined,
    citizenName: o.citizenName?.trim() || undefined,
    partnerId: o.partnerId,
    recyclerId: o.recyclerUserId || o.partnerId,
    recycler: o.partnerName?.trim() || "Cơ sở thu mua EcoLink",
    address: o.pickupAddress?.trim() || "Điểm hẹn bàn giao",
    pickupLat: o.pickupLatitude ?? undefined,
    pickupLng: o.pickupLongitude ?? undefined,
    date: parsedSchedule.dateVi || formatDateVi(o.scheduledAt),
    slot: parsedSchedule.timeSlot,
    lines: mappedLines,
    categoryCode: o.categoryCode ?? undefined,
    initialPricePerKg:
      typeof o.initialPricePerKg === "number" ? Number(o.initialPricePerKg) : undefined,
    agreedPricePerKg:
      typeof o.agreedPricePerKg === "number" ? Number(o.agreedPricePerKg) : undefined,
    status: mapBackendOrderStatus(o.status, Boolean(o.cancelReason)),
    rawStatus: o.status,
    isInquiryOnly: Boolean(o.isInquiryOnly),
    reason: o.cancelReason ?? undefined,
    fromBackend: true,
    lastMessagePreview: o.lastMessagePreview?.trim() || undefined,
    lastMessageSenderId: o.lastMessageSenderId ?? undefined,
    lastMessageSenderRole: o.lastMessageSenderRole ?? undefined,
    lastMessageAt: o.lastMessageAt ?? undefined,
    unreadCount: typeof o.unreadCount === "number" ? o.unreadCount : 0,
  }
}

export interface CreateHandoverInput {
  partnerId?: string
  partnerName?: string
  rows: { wasteId: string; kg: number; unitPrice: number }[]
  appointmentDateIso?: string
  slot: string
  pickupAddress: string
  pickupLat: number
  pickupLng: number
  isInquiryDraft?: boolean
}

export async function createHandoverOrder(input: CreateHandoverInput): Promise<{
  id: string
  displayCode: string
  orderCode: string
  syncedWithBackend: boolean
  partnerName?: string
  citizenName?: string
}> {
  const isInquiryDraft = Boolean(input.isInquiryDraft)
  const totalKg = isInquiryDraft ? 0 : input.rows.reduce((sum, r) => sum + r.kg, 0)
  const primary = isInquiryDraft ? undefined : input.rows[0]
  const categoryCode = isInquiryDraft
    ? undefined
    : primary
      ? (WASTE_ID_TO_CATEGORY[primary.wasteId] ?? primary.wasteId)
      : "plastic"
  const partnerGuid =
    input.partnerId && /^[0-9a-fA-F-]{36}$/.test(input.partnerId)
      ? input.partnerId
      : "22222222-2222-2222-2222-222222222222"

  const resolvedSchedule = splitCombinedAppointmentSlot(
    input.slot,
    input.appointmentDateIso || getDefaultAppointmentDateAndSlot().dateIso,
  )
  const dateIso = input.appointmentDateIso || resolvedSchedule.dateIso
  const combinedSlot = isInquiryDraft
    ? undefined
    : formatCombinedAppointmentSlot(dateIso, resolvedSchedule.timeSlot)
  const scheduledAtIso = isInquiryDraft
    ? new Date(Date.now() + 2 * 3600 * 1000).toISOString()
    : buildScheduledAtIso(dateIso, resolvedSchedule.timeSlot)

  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const yyyy = now.getFullYear()

  let orderId = `BH-${yyyy.toString().slice(-2)}${mm}-${String(Date.now()).slice(-4)}`
  let displayCode = orderId
  let resolvedPartnerName = input.partnerName || "Vựa phế liệu EcoGreen"
  let resolvedCitizenName = getSession()?.name || undefined
  let syncedWithBackend = false

  try {
    const res = await authorizedRequest<TradeOrderApiDto>("user", "/api/v1/trade/orders", {
      method: "POST",
      body: JSON.stringify({
        partnerId: partnerGuid,
        scheduledAt: scheduledAtIso,
        estimatedWeightKg: totalKg,
        ...(categoryCode ? { categoryCode } : {}),
        ...(isInquiryDraft ? {} : { initialPricePerKg: primary?.unitPrice ?? 5500 }),
        ...(isInquiryDraft ? {} : { proposedTimeSlot: combinedSlot }),
        pickupAddress: isInquiryDraft ? "" : input.pickupAddress.trim(),
        ...(isInquiryDraft ? {} : { pickupLatitude: input.pickupLat, pickupLongitude: input.pickupLng }),
        ...(isInquiryDraft ? {} : { lines: input.rows.map((r) => ({ wasteId: r.wasteId, kg: r.kg })) }),
        note: isInquiryDraft
          ? "Phiên trao đổi hỏi giá từ Chat (BR-NEG-01)"
          : "Điểm hẹn bàn giao đầu ngõ/sảnh đã ghim trên bản đồ",
        isInquiryDraft,
      }),
    })

    const createdId = res.data?.id
    if (createdId) {
      // Giữ nguyên UUID (Guid) thật của PostgreSQL làm id chính thức
      orderId = createdId
      displayCode = formatOrderDisplayCode(createdId)
    }
    if (res.data?.partnerName) {
      resolvedPartnerName = res.data.partnerName
    }
    if (res.data?.citizenName) {
      resolvedCitizenName = res.data.citizenName
    }
    syncedWithBackend = true
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
    syncedWithBackend = false
  }

  if (!isInquiryDraft) {
    const state = readSyncState()
    writeSyncState({
      ...state,
      handoverOrders: [
        {
          id: orderId,
          displayCode,
          citizenUserId: getSession()?.id || undefined,
          citizenName: resolvedCitizenName,
          recyclerId: partnerGuid,
          recycler: resolvedPartnerName,
          address: input.pickupAddress.trim(),
          pickupLat: input.pickupLat,
          pickupLng: input.pickupLng,
          date: formatIsoDateToVi(dateIso),
          slot: resolvedSchedule.timeSlot,
          lines: input.rows.map((r) => ({ wasteId: r.wasteId, kg: r.kg })),
          initialPricePerKg: primary?.unitPrice ?? 5500,
          status: "pending",
        },
        ...state.handoverOrders.filter((x) => x.id !== orderId),
      ],
    })
  }

  return {
    id: orderId,
    displayCode,
    orderCode: displayCode,
    syncedWithBackend,
    partnerName: resolvedPartnerName,
    citizenName: resolvedCitizenName,
  }
}

export async function fetchHandoverOrdersResult(
  role: "user" | "recycler",
  options?: { includeInquiries?: boolean },
): Promise<{
  orders: SyncedHandoverOrder[]
  fromBackend: boolean
}> {
  const includeInquiries = Boolean(options?.includeInquiries)
  const state = readSyncState()
  try {
    // Lấy đơn theo đúng JWT của tài khoản đang đăng nhập (không truyền cứng userId seed)
    const res = await authorizedRequest<TradeOrderApiDto[]>(role, "/api/v1/trade/orders", {
      method: "GET",
    })

    const mapped = (res.data ?? []).map(mapApiOrderToSynced)
    const apiItems = includeInquiries ? mapped : mapped.filter((o) => !o.isInquiryOnly)
    return {
      orders: apiItems,
      fromBackend: true,
    }
  } catch {
    // Dự phòng sang đơn lưu cục bộ khi máy chủ Backend chưa bật
    const localItems: SyncedHandoverOrder[] = state.handoverOrders.map((h) => ({
      ...h,
      displayCode: h.displayCode || formatOrderDisplayCode(h.id),
      fromBackend: false,
    }))
    return {
      orders: localItems,
      fromBackend: false,
    }
  }
}

export async function fetchSyncedHandoverOrders(
  role: "user" | "recycler",
  options?: { includeInquiries?: boolean },
): Promise<SyncedHandoverOrder[]> {
  const res = await fetchHandoverOrdersResult(role, options)
  return res.orders
}

export async function updateHandoverOrderStatus(
  orderId: string,
  role: "user" | "recycler",
  nextStatus: "Accepted" | "Rejected" | "Cancelled",
  reason?: string,
): Promise<{ syncedWithBackend: boolean; order?: SyncedHandoverOrder }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)
  let syncedWithBackend = false
  let mappedOrder: SyncedHandoverOrder | undefined

  if (isUuid) {
    try {
      const res = await authorizedRequest<TradeOrderApiDto>(
        role,
        `/api/v1/trade/orders/${orderId}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: nextStatus,
            reason: reason?.trim() || undefined,
          }),
        },
      )
      if (res.data) {
        mappedOrder = mapApiOrderToSynced(res.data)
      }
      syncedWithBackend = true
    } catch (err) {
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        throw err
      }
      syncedWithBackend = false
    }
  }

  // Đồng bộ cả bộ nhớ đệm cục bộ
  const uiStatus: HandoverUiStatus =
    nextStatus === "Accepted"
      ? "accepted"
      : nextStatus === "Rejected"
        ? "declined"
        : role === "recycler"
          ? "broken"
          : "cancelled"

  const state = readSyncState()
  if (state.handoverOrders.some((x) => x.id === orderId)) {
    writeSyncState({
      ...state,
      handoverOrders: state.handoverOrders.map((x) =>
        x.id === orderId
          ? {
              ...x,
              status: uiStatus,
              reason: reason?.trim() || x.reason,
            }
          : x,
      ),
    })
  }

  return { syncedWithBackend, order: mappedOrder }
}

export async function updateHandoverOrderTimeSlot(
  orderId: string,
  proposedTimeSlot: string,
  appointmentDateIso?: string,
): Promise<{ syncedWithBackend: boolean }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)
  const parsed = splitCombinedAppointmentSlot(proposedTimeSlot, appointmentDateIso)
  const dateIso = appointmentDateIso || parsed.dateIso
  const combinedSlot = formatCombinedAppointmentSlot(dateIso, parsed.timeSlot)
  let syncedWithBackend = false

  if (isUuid) {
    try {
      await authorizedRequest<TradeOrderApiDto>("user", `/api/v1/trade/orders/${orderId}/time-slot`, {
        method: "PATCH",
        body: JSON.stringify({ proposedTimeSlot: combinedSlot }),
      })
      syncedWithBackend = true
    } catch (err) {
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        throw err
      }
      syncedWithBackend = false
    }
  }

  const state = readSyncState()
  if (state.handoverOrders.some((x) => x.id === orderId)) {
    writeSyncState({
      ...state,
      handoverOrders: state.handoverOrders.map((x) =>
        x.id === orderId
          ? { ...x, date: formatIsoDateToVi(dateIso), slot: parsed.timeSlot }
          : x,
      ),
    })
  }

  return { syncedWithBackend }
}

export interface UpdateHandoverOrderInput {
  items: { wasteCategoryId: string; wasteId?: string; estimatedWeightKg: number; itemNote?: string }[]
  photoUrls: string[]
  proposedTimeSlotIso: string
  dateVi?: string
  slot?: string
  pickupAddress: string
  latitude?: number | null
  longitude?: number | null
  userNote?: string | null
}

export async function updateHandoverOrder(
  orderId: string,
  input: UpdateHandoverOrderInput,
): Promise<{ order: HandoverRequestDetailApiDto | null; message: string; syncedWithBackend: boolean }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)
  if (!isUuid && hasLiveBackendAuth()) {
    throw new Error("Đơn bàn giao này không phải bản ghi Backend hợp lệ để cập nhật.")
  }

  const safePhotos =
    input.photoUrls.filter((u) => /^https?:\/\//i.test(u.trim())).slice(0, 5)
  const photoUrls =
    safePhotos.length > 0 ? safePhotos : ["https://r2.ecolink.vn/handover/default-waste.jpg"]

  let syncedWithBackend = false
  let updatedDto: HandoverRequestDetailApiDto | null = null
  let message = "Đã cập nhật yêu cầu bàn giao."

  if (isUuid) {
    try {
      const res = await authorizedRequest<HandoverRequestDetailApiDto>(
        "user",
        `/api/v1/handover-requests/${orderId}`,
        {
          method: "PUT",
          body: JSON.stringify({
            items: input.items.map((it) => ({
              wasteCategoryId: it.wasteCategoryId,
              estimatedWeightKg: Number(it.estimatedWeightKg.toFixed(2)),
              itemNote: it.itemNote?.trim() || null,
            })),
            photoUrls,
            proposedTimeSlot: input.proposedTimeSlotIso,
            pickupAddress: input.pickupAddress.trim(),
            latitude: input.latitude ?? null,
            longitude: input.longitude ?? null,
            userNote: input.userNote?.trim() || null,
          }),
        },
      )
      updatedDto = res.data ?? null
      message = res.message || message
      syncedWithBackend = true
    } catch (err) {
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        throw err
      }
    }
  }

  const state = readSyncState()
  if (state.handoverOrders.some((x) => x.id === orderId)) {
    writeSyncState({
      ...state,
      handoverOrders: state.handoverOrders.map((x) =>
        x.id === orderId
          ? {
              ...x,
              date: input.dateVi ?? x.date,
              slot: input.slot ?? x.slot,
              address: input.pickupAddress.trim(),
              pickupLat: input.latitude ?? x.pickupLat,
              pickupLng: input.longitude ?? x.pickupLng,
              lines: input.items.map((it) => ({
                wasteId: it.wasteId ?? x.lines[0]?.wasteId ?? "plastic",
                kg: it.estimatedWeightKg,
              })),
            }
          : x,
      ),
    })
  }

  return { order: updatedDto, message, syncedWithBackend }
}

export function findCachedHandoverOrder(orderId: string): SyncedHandoverOrder | null {
  const state = readSyncState()
  const found = state.handoverOrders.find(
    (x) => x.id === orderId || x.displayCode === orderId,
  )
  if (!found) return null
  return {
    ...found,
    displayCode: found.displayCode || formatOrderDisplayCode(found.id),
    fromBackend: false,
  }
}

/**
 * Đồng bộ danh sách dự phòng ngoại tuyến trên `/map` với thao tác Bật/Tắt của Recycler
 * và các hồ sơ vừa được Staff duyệt khi chưa bật máy chủ Backend.
 */
export function applyOfflineWorkflowToPartners(
  basePartners: CollectionPartnerDto[],
): CollectionPartnerDto[] {
  const state = readSyncState()

  let next = basePartners
    .filter((p) => {
      if (p.id === "22222222-2222-2222-2222-222222222222" && !state.demoRecyclerOnline) {
        return false
      }
      return true
    })
    .map((p) => {
      if (p.id === "22222222-2222-2222-2222-222222222222") {
        return {
          ...p,
          latitude: state.demoRecyclerLat ?? p.latitude,
          longitude: state.demoRecyclerLng ?? p.longitude,
          address: state.demoRecyclerAddress ?? p.address,
        }
      }
      return p
    })

  const approvedOffline = state.customApplications.filter((a) => a.status === "approved")
  for (const app of approvedOffline) {
    if (next.some((p) => p.id === app.id || p.facilityName === app.name)) continue
    next = [
      {
        id: app.userId ?? app.id,
        facilityName: app.name,
        representativeName: app.representativeName ?? "Chủ cơ sở",
        address: app.address,
        latitude: app.latitude,
        longitude: app.longitude,
        distanceKm: 0,
        contactPhone: app.phone ?? "0901234567",
        operatingHours: "08:00 - 18:00",
        description: `Thu mua: ${app.materials}`,
        materials: [
          {
            categoryCode: "plastic",
            categoryName: "Nhựa tái chế (Plastic)",
            pricePerKg: 6900,
            minimumQuantityKg: 1,
          },
          {
            categoryCode: "paper",
            categoryName: "Giấy báo & Tài liệu (Paper)",
            pricePerKg: 4600,
            minimumQuantityKg: 2,
          },
          {
            categoryCode: "metal",
            categoryName: "Kim loại & Vỏ lon (Metal)",
            pricePerKg: 25000,
            minimumQuantityKg: 0.5,
          },
        ],
      },
      ...next,
    ]
  }

  return next
}

/* ------------------------------------------------------------------ Module 04: Danh mục & Bảng giá cơ sở (R-01, R-02) */

export async function fetchWasteCategories(): Promise<{
  items: WasteCategoryDto[]
  fromBackend: boolean
}> {
  try {
    const res = await apiRequest<WasteCategoryDto[]>("/api/v1/waste-categories", {
      method: "GET",
    })
    if (Array.isArray(res.data)) {
      return { items: res.data, fromBackend: true }
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
  }

  const fallback: WasteCategoryDto[] = [
    { id: "11111111-1111-1111-1111-111111111101", code: "plastic", name: "Nhựa tái chế (Plastic)", standardBinColor: "Cam", isRecyclable: true, status: "Active" },
    { id: "11111111-1111-1111-1111-111111111102", code: "paper", name: "Giấy báo & Tài liệu (Paper)", standardBinColor: "Xanh dương", isRecyclable: true, status: "Active" },
    { id: "11111111-1111-1111-1111-111111111103", code: "cardboard", name: "Bìa Carton (Cardboard)", standardBinColor: "Nâu vàng", isRecyclable: true, status: "Active" },
    { id: "11111111-1111-1111-1111-111111111104", code: "metal", name: "Kim loại & Vỏ lon (Metal)", standardBinColor: "Xám kim loại", isRecyclable: true, status: "Active" },
    { id: "11111111-1111-1111-1111-111111111105", code: "glass", name: "Thủy tinh (Glass)", standardBinColor: "Trắng", isRecyclable: true, status: "Active" },
  ]
  return { items: fallback, fromBackend: false }
}

export async function fetchRecyclerPrices(
  keyword?: string,
  isActive?: boolean,
): Promise<{ items: RecyclerPriceDto[]; fromBackend: boolean }> {
  try {
    const params = new URLSearchParams()
    if (keyword) params.append("keyword", keyword)
    if (typeof isActive === "boolean") params.append("isActive", String(isActive))
    const query = params.toString() ? `?${params.toString()}` : ""

    const res = await authorizedRequest<RecyclerPriceDto[]>(
      "recycler",
      `/api/v1/recycler/prices${query}`,
      { method: "GET" },
    )
    if (Array.isArray(res.data)) {
      return { items: res.data, fromBackend: true }
    }
  } catch {
    // Dự phòng sang bộ nhớ cục bộ
  }

  const state = readSyncState()
  if (state.customPrices && state.customPrices.length > 0) {
    let filtered = state.customPrices
    if (typeof isActive === "boolean") {
      filtered = filtered.filter((p) => p.isActive === isActive)
    }
    if (keyword) {
      const kw = keyword.toLowerCase()
      filtered = filtered.filter(
        (p) =>
          p.wasteCategoryName.toLowerCase().includes(kw) ||
          p.wasteCategoryCode.toLowerCase().includes(kw),
      )
    }
    return { items: filtered, fromBackend: false }
  }

  return { items: [], fromBackend: false }
}

export async function saveRecyclerPrices(
  items: BulkPriceItemRequest[],
): Promise<{ items: RecyclerPriceDto[]; syncedWithBackend: boolean }> {
  try {
    const res = await authorizedRequest<RecyclerPriceDto[]>(
      "recycler",
      "/api/v1/recycler/prices",
      {
        method: "PUT",
        body: JSON.stringify({ items }),
      },
    )
    if (Array.isArray(res.data)) {
      const state = readSyncState()
      writeSyncState({ ...state, customPrices: res.data })
      return { items: res.data, syncedWithBackend: true }
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
  }

  const now = new Date().toISOString()
  const localItems: RecyclerPriceDto[] = items.map((it, idx) => ({
    id: `local-price-${idx + 1}`,
    wasteCategoryId: it.wasteCategoryId,
    wasteCategoryCode: it.wasteCategoryId.slice(0, 8),
    wasteCategoryName: it.wasteCategoryId,
    pricePerKg: it.pricePerKg,
    minQuantityKg: it.minQuantityKg ?? 1,
    collectionConditions: it.collectionConditions ?? null,
    isActive: it.isActive,
    effectiveFrom: now,
    effectiveTo: null,
    lastUpdatedAt: now,
    isOutdated: false,
  }))

  const state = readSyncState()
  writeSyncState({ ...state, customPrices: localItems })
  return { items: localItems, syncedWithBackend: false }
}

/* ------------------------------------------------------------------ Module 07: Lập & Xác nhận biên nhận (R-06, U-09, U-12) */

export async function fetchRecyclerHandoverDetail(
  requestId: string,
): Promise<HandoverRequestDetailApiDto | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (!isUuid) return null
  try {
    const res = await authorizedRequest<HandoverRequestDetailApiDto>(
      "recycler",
      `/api/v1/recycler/handover-requests/${requestId}`,
      { method: "GET" },
    )
    return res.data ?? null
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || !err.isNetworkError)) {
      return null
    }
    return null
  }
}

export async function fetchUserHandoverDetail(
  requestId: string,
): Promise<HandoverRequestDetailApiDto | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (!isUuid) return null
  try {
    const res = await authorizedRequest<HandoverRequestDetailApiDto>(
      "user",
      `/api/v1/handover-requests/${requestId}`,
      { method: "GET" },
    )
    return res.data ?? null
  } catch {
    return null
  }
}

export async function fetchUserHandoverRequestsList(
  status?: string,
  page = 1,
  pageSize = 30,
  search?: string,
): Promise<{ items: HandoverRequestDetailApiDto[]; fromBackend: boolean }> {
  try {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
    if (status) params.append("status", status)
    if (search?.trim()) params.append("search", search.trim())
    const res = await authorizedRequest<{ items: HandoverRequestDetailApiDto[] }>(
      "user",
      `/api/v1/handover-requests?${params.toString()}`,
      { method: "GET" },
    )
    return {
      items: Array.isArray(res.data?.items) ? res.data.items : [],
      fromBackend: true,
    }
  } catch {
    return { items: [], fromBackend: false }
  }
}

export async function uploadReceiptProofPhoto(
  requestId: string,
  file: File,
): Promise<string> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (isUuid) {
    const form = new FormData()
    form.append("file", file)
    try {
      const res = await authorizedRequest<DocumentUploadResponseDto>(
        "recycler",
        `/api/v1/recycler/handover-requests/${requestId}/receipt/upload-proof`,
        {
          method: "POST",
          body: form,
        },
      )
      if (res.data?.fileUrl) return res.data.fileUrl
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Fallback tới endpoint upload bằng chứng chung nếu bản server cũ chưa có route upload-proof
        const fallbackForm = new FormData()
        fallbackForm.append("file", file)
        const fallbackRes = await authorizedRequest<DocumentUploadResponseDto>(
          "recycler",
          "/api/v1/complaints/upload-evidence",
          { method: "POST", body: fallbackForm },
        )
        if (fallbackRes.data?.fileUrl) return fallbackRes.data.fileUrl
      }
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        throw err
      }
    }
  }

  if (hasLiveBackendAuth()) {
    throw new Error("Không thể tải ảnh bằng chứng cân lên máy chủ.")
  }
  return `https://images.ecolink.vn/proofs/${encodeURIComponent(file.name)}`
}

const PREVIEW_PLACEHOLDER_PHOTO = "https://images.ecolink.vn/proofs/preview-placeholder.jpg"

export async function previewHandoverReceipt(
  requestId: string,
  req: CreateReceiptRequest,
): Promise<ReceiptDto | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (!isUuid) return null

  const validPhotos = (req.scaleProofPhotoUrls ?? []).filter((u) => /^https?:\/\//i.test(u.trim()))
  const res = await authorizedRequest<ReceiptDto>(
    "recycler",
    `/api/v1/recycler/handover-requests/${requestId}/receipt/preview`,
    {
      method: "POST",
      body: JSON.stringify({
        items: req.items,
        scaleProofPhotoUrls:
          validPhotos.length > 0 ? validPhotos.slice(0, 5) : [PREVIEW_PLACEHOLDER_PHOTO],
        receiptImageUrl: req.receiptImageUrl ?? null,
      }),
    },
  )
  return res.data ?? null
}

export async function createHandoverReceipt(
  requestId: string,
  req: CreateReceiptRequest,
): Promise<{ receipt: ReceiptDto; syncedWithBackend: boolean }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (!isUuid && hasLiveBackendAuth()) {
    throw new Error("Đơn bàn giao này chưa đồng bộ mã UUID với PostgreSQL. Vui lòng tải lại trang.")
  }

  if (isUuid) {
    try {
      const res = await authorizedRequest<ReceiptDto>(
        "recycler",
        `/api/v1/recycler/handover-requests/${requestId}/receipt`,
        {
          method: "POST",
          body: JSON.stringify(req),
        },
      )
      if (res.data) {
        const state = readSyncState()
        const customReceipts = { ...state.customReceipts, [requestId]: res.data }
        writeSyncState({ ...state, customReceipts })
        return { receipt: res.data, syncedWithBackend: true }
      }
    } catch (err) {
      // Fail Loud on 4xx/5xx or when authenticated to real backend: do not create fake #REC-... receipts
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        throw err
      }
    }
  }

  // Dự phòng ngoại tuyến (chỉ dùng cho chế độ Demo không đăng nhập và backend không chạy)
  const order = findCachedHandoverOrder(requestId)
  const totalWeight = req.items.reduce((s, it) => s + it.actualWeightKg, 0)
  const unitPrice = order?.agreedPricePerKg || order?.initialPricePerKg || 5500
  const totalAmount = totalWeight * unitPrice

  const localReceipt: ReceiptDto = {
    receiptId: `REC-${Date.now()}`,
    receiptCode: `REC-${String(Date.now()).slice(-6)}`,
    requestId,
    requestCode: order?.displayCode || formatOrderDisplayCode(requestId),
    requestStatus: "AwaitingConfirmation",
    lines: req.items.map((it) => ({
      itemId: it.itemId ?? null,
      wasteCategoryId: it.wasteCategoryId || "plastic",
      wasteCategoryCode: it.wasteCategoryId || "plastic",
      wasteCategoryName: it.wasteCategoryId || "Phế liệu",
      estimatedWeightKg: it.actualWeightKg,
      actualWeightKg: it.actualWeightKg,
      unitPricePerKg: unitPrice,
      subTotal: it.actualWeightKg * unitPrice,
      isExtra: false,
    })),
    totalWeightKg: totalWeight,
    totalAmountCash: totalAmount,
    estimatedWeightKg: totalWeight,
    deviationPercent: 0,
    hasDeviationWarning: false,
    deviationMessage: null,
    points: 0,
    pointsCredited: false,
    scaleProofPhotoUrls: req.scaleProofPhotoUrls || [],
    receiptImageUrl: req.receiptImageUrl || null,
    createdAt: new Date().toISOString(),
    confirmedByUserAt: null,
    isLocked: false,
    canConfirm: true,
    recycler: { id: "22222222-2222-2222-2222-222222222222", name: order?.recycler || "Cơ sở EcoLink" },
    requester: { id: "11111111-1111-1111-1111-111111111111", name: order?.citizenName || "Người dân EcoLink" },
  }

  const state = readSyncState()
  const customReceipts = { ...state.customReceipts, [requestId]: localReceipt }
  const handoverOrders = state.handoverOrders.map((h) =>
    h.id === requestId ? { ...h, status: "collected" as const } : h,
  )
  writeSyncState({ ...state, customReceipts, handoverOrders })

  return { receipt: localReceipt, syncedWithBackend: false }
}

export async function fetchRecyclerReceipt(requestId: string): Promise<ReceiptDto | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (isUuid) {
    try {
      const res = await authorizedRequest<ReceiptDto>(
        "recycler",
        `/api/v1/recycler/handover-requests/${requestId}/receipt`,
        { method: "GET" },
      )
      if (res.data) return res.data
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        const state = readSyncState()
        if (state.customReceipts?.[requestId]) {
          const { [requestId]: _removed, ...rest } = state.customReceipts
          writeSyncState({ ...state, customReceipts: rest })
        }
        return null
      }
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        return null
      }
    }
  }

  if (hasLiveBackendAuth()) {
    return null
  }

  const state = readSyncState()
  return state.customReceipts?.[requestId] || null
}

export async function fetchUserReceipt(requestId: string): Promise<ReceiptDto | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (isUuid) {
    try {
      const res = await authorizedRequest<ReceiptDto>(
        "user",
        `/api/v1/handover-requests/${requestId}/receipt`,
        { method: "GET" },
      )
      if (res.data) return res.data
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        const state = readSyncState()
        if (state.customReceipts?.[requestId]) {
          const { [requestId]: _removed, ...rest } = state.customReceipts
          writeSyncState({ ...state, customReceipts: rest })
        }
        return null
      }
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        return null
      }
    }
  }

  if (hasLiveBackendAuth()) {
    return null
  }

  const state = readSyncState()
  return state.customReceipts?.[requestId] || null
}

export async function confirmHandoverReceipt(
  requestId: string,
): Promise<{ receipt: ReceiptDto | null; syncedWithBackend: boolean }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (!isUuid && hasLiveBackendAuth()) {
    throw new Error("Mã yêu cầu không hợp lệ để xác nhận biên nhận trên máy chủ.")
  }

  if (isUuid) {
    try {
      const res = await authorizedRequest<ReceiptDto>(
        "user",
        `/api/v1/handover-requests/${requestId}/receipt/confirm`,
        { method: "POST" },
      )
      if (res.data) {
        return { receipt: res.data, syncedWithBackend: true }
      }
    } catch (err) {
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        throw err
      }
    }
  }

  const state = readSyncState()
  const cached = state.customReceipts?.[requestId]
  if (cached) {
    const updated: ReceiptDto = {
      ...cached,
      confirmedByUserAt: new Date().toISOString(),
      isLocked: true,
      canConfirm: false,
      requestStatus: "Completed",
    }
    const customReceipts = { ...state.customReceipts, [requestId]: updated }
    const handoverOrders = state.handoverOrders.map((h) =>
      h.id === requestId ? { ...h, status: "done" as const } : h,
    )
    writeSyncState({ ...state, customReceipts, handoverOrders })
    return { receipt: updated, syncedWithBackend: false }
  }

  return { receipt: null, syncedWithBackend: false }
}

export async function disputeHandoverReceipt(
  requestId: string,
  reason: string,
  evidenceUrls: string[] = [],
): Promise<{ receipt: ReceiptDto | null; syncedWithBackend: boolean }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
  if (!isUuid && hasLiveBackendAuth()) {
    throw new Error("Mã yêu cầu không hợp lệ để gửi khiếu nại biên nhận lên máy chủ.")
  }

  if (isUuid) {
    try {
      const res = await authorizedRequest<ReceiptDto>(
        "user",
        `/api/v1/handover-requests/${requestId}/receipt/dispute`,
        {
          method: "POST",
          body: JSON.stringify({ reason, evidencePhotoUrls: evidenceUrls }),
        },
      )
      if (res.data) {
        return { receipt: res.data, syncedWithBackend: true }
      }
    } catch (err) {
      if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
        throw err
      }
    }
  }

  const state = readSyncState()
  const cached = state.customReceipts?.[requestId]
  if (cached) {
    const updated: ReceiptDto = {
      ...cached,
      requestStatus: "Disputed",
    }
    const customReceipts = { ...state.customReceipts, [requestId]: updated }
    writeSyncState({ ...state, customReceipts })
    return { receipt: updated, syncedWithBackend: false }
  }

  return { receipt: null, syncedWithBackend: false }
}

export async function fetchUserTransactions(
  from?: string,
  to?: string,
  page = 1,
  pageSize = 20,
  search?: string,
): Promise<{ data: TransactionHistoryDto; fromBackend: boolean }> {
  try {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
    if (from) params.append("from", from)
    if (to) params.append("to", to)
    if (search?.trim()) params.append("search", search.trim())

    const res = await authorizedRequest<TransactionHistoryDto>(
      "user",
      `/api/v1/transactions?${params.toString()}`,
      { method: "GET" },
    )
    if (res.data) {
      return { data: res.data, fromBackend: true }
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
  }

  if (hasLiveBackendAuth()) {
    return {
      data: {
        items: [],
        page,
        pageSize,
        totalCount: 0,
        totalWeightKg: 0,
        totalAmountCash: 0,
        totalPoints: 0,
      },
      fromBackend: false,
    }
  }

  const state = readSyncState()
  const customItems = state.customTransactions || []
  return {
    data: {
      items: customItems,
      page,
      pageSize,
      totalCount: customItems.length,
      totalWeightKg: customItems.reduce((s, it) => s + it.totalWeightKg, 0),
      totalAmountCash: customItems.reduce((s, it) => s + it.totalAmountCash, 0),
      totalPoints: customItems.reduce((s, it) => s + it.pointsAwarded, 0),
    },
    fromBackend: false,
  }
}

export async function fetchRecyclerTransactions(
  from?: string,
  to?: string,
  page = 1,
  pageSize = 20,
  search?: string,
): Promise<{ data: TransactionHistoryDto; fromBackend: boolean }> {
  try {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
    if (from) params.append("from", from)
    if (to) params.append("to", to)
    if (search?.trim()) params.append("search", search.trim())

    const res = await authorizedRequest<TransactionHistoryDto>(
      "recycler",
      `/api/v1/recycler/transactions?${params.toString()}`,
      { method: "GET" },
    )
    if (res.data) {
      return { data: res.data, fromBackend: true }
    }
  } catch (err) {
    if (hasLiveBackendAuth() || (err instanceof ApiError && !err.isNetworkError)) {
      throw err
    }
  }

  return {
    data: {
      items: [],
      page,
      pageSize,
      totalCount: 0,
      totalWeightKg: 0,
      totalAmountCash: 0,
      totalPoints: 0,
    },
    fromBackend: false,
  }
}



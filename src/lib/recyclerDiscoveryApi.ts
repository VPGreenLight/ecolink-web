import { apiRequest, type ApiResponse } from "@/lib/api"
import type { WasteSortingGuideDto } from "@/lib/wasteScanApi"

export type DiscoverableCategory = "plastic" | "paper" | "cardboard" | "metal" | "glass"
export type RecyclerSortBy = "distance" | "price_desc" | "rating_desc"

export interface AcceptedMaterialDto {
  categoryCode: string
  categoryName: string
  pricePerKg: number
  minimumQuantityKg: number
  collectionConditions?: string | null
  lastUpdatedAt?: string | null
}

export interface CollectionPartnerDto {
  id: string
  facilityName: string
  representativeName?: string | null
  address: string
  latitude: number
  longitude: number
  distanceKm: number
  contactPhone: string
  operatingHours: string
  description?: string | null
  businessPhotoUrl?: string | null
  recyclerType?: "Facility" | "Individual" | string
  businessPhotoUrls?: string[]
  hasVerifiedBadge?: boolean
  isFeatured?: boolean
  isOnline?: boolean
  activeStatus?: string | null
  averageRating?: number
  totalReviews?: number
  materials: AcceptedMaterialDto[]
}

export function isPartnerOnline(partner: CollectionPartnerDto): boolean {
  if (typeof partner.isOnline === "boolean") return partner.isOnline
  if (partner.activeStatus) {
    return partner.activeStatus.trim().toLowerCase() === "online"
  }
  return true
}

export function getOwnRecyclerPartnerId(
  session?: { id?: string; role?: string; username?: string } | null,
  profileRecyclerId?: string | null,
): string | null {
  if (!session || session.role !== "recycler") return null
  if (profileRecyclerId?.trim()) return profileRecyclerId.trim()
  if (session.id?.trim()) return session.id.trim()
  const uname = session.username?.trim().toLowerCase()
  if (uname === "recycler") return "22222222-2222-2222-2222-222222222222"
  if (uname === "recycler_pro") return "22222223-2222-2222-2222-222222222223"
  return null
}

export function isOwnCollectionPartner(
  partnerId?: string | null,
  session?: { id?: string; role?: string; username?: string } | null,
  profileRecyclerId?: string | null,
): boolean {
  if (!partnerId || !session || session.role !== "recycler") return false
  const ownId = getOwnRecyclerPartnerId(session, profileRecyclerId)
  return Boolean(ownId && partnerId.trim().toLowerCase() === ownId.toLowerCase())
}

export interface DiscoveryFallbackSuggestionDto {
  suggestedExpandedRadiusKm: number
  guidanceMessage: string
  publicBinSortingGuide?: WasteSortingGuideDto | null
  allowCommunityPickupPost: boolean
}

export interface NearbyRecyclerSearchResponseDto {
  totalFound: number
  searchRadiusKm: number
  filteredCategory?: string | null
  items: CollectionPartnerDto[]
  fallbackSuggestion?: DiscoveryFallbackSuggestionDto | null
}

export interface NearbyRecyclerFilter {
  lat: number
  lng: number
  category?: DiscoverableCategory | ""
  radiusKm?: number
  keyword?: string
  sortBy?: RecyclerSortBy
}

export const DISCOVERY_CATEGORIES: readonly {
  value: "" | DiscoverableCategory
  label: string
}[] = [
  { value: "", label: "Tất cả phế liệu" },
  { value: "plastic", label: "Nhựa (Plastic)" },
  { value: "paper", label: "Giấy báo (Paper)" },
  { value: "cardboard", label: "Bìa Carton" },
  { value: "metal", label: "Kim loại & Lon" },
  { value: "glass", label: "Thủy tinh" },
]

export const RADIUS_OPTIONS = [2, 5, 10, 25] as const

export interface LocationPreset {
  id: string
  label: string
  address: string
  lat: number
  lng: number
}

/** Các toạ độ khu vực thực tế để gợi ý tức thì (0 HTTP request) khi người dùng đang gõ
 *  hoặc chọn nhanh mà không cần chia sẻ vị trí nhà riêng (BR-MTH-05, MSG-MTH-02).
 *  Mặc định ưu tiên khu vực Hà Nội (Hòa Lạc & các quận nội thành) lên đầu danh sách. */
export const LOCATION_PRESETS: readonly LocationPreset[] = [
  {
    id: "hn-hl-cnc",
    label: "Hòa Lạc — Khu CNC & ĐH FPT, Hà Nội",
    address: "Khu Công nghệ cao Hòa Lạc, Xã Hòa Lạc, Thành phố Hà Nội",
    lat: 21.0124,
    lng: 105.5253,
  },
  {
    id: "hn-hl-ngatu",
    label: "Hòa Lạc — Ngã tư Hòa Lạc & Tân Xã, Hà Nội",
    address: "Khu vực Ngã tư Hòa Lạc - Tân Xã, Xã Hạ Bằng, Thành phố Hà Nội",
    lat: 21.0045,
    lng: 105.5238,
  },
  {
    id: "hn-cg",
    label: "Cầu Giấy — Xuân Thủy, Hà Nội",
    address: "Khu vực Xuân Thủy - Dịch Vọng Hậu, Phường Cầu Giấy, Thành phố Hà Nội",
    lat: 21.0368,
    lng: 105.7825,
  },
  {
    id: "hn-dd",
    label: "Đống Đa — Tây Sơn & Ngã Tư Sở, Hà Nội",
    address: "Khu vực Tây Sơn - Ngã Tư Sở, Phường Đống Đa, Thành phố Hà Nội",
    lat: 21.0065,
    lng: 105.8225,
  },
  {
    id: "hn-hbt",
    label: "Bạch Mai — Bách Khoa, Hà Nội",
    address: "Khu vực Bách Khoa - Giải Phóng, Phường Bạch Mai, Thành phố Hà Nội",
    lat: 21.0045,
    lng: 105.8465,
  },
  {
    id: "hn-hk",
    label: "Hoàn Kiếm — Hồ Gươm, Hà Nội",
    address: "Khu vực Tràng Tiền - Hồ Hoàn Kiếm, Phường Hoàn Kiếm, Thành phố Hà Nội",
    lat: 21.0285,
    lng: 105.8542,
  },
  {
    id: "hn-ntl",
    label: "Từ Liêm — Mỹ Đình, Hà Nội",
    address: "Khu vực Bến xe Mỹ Đình - Đại lộ Thăng Long, Phường Từ Liêm, Thành phố Hà Nội",
    lat: 21.0288,
    lng: 105.7785,
  },
  {
    id: "dn-hc",
    label: "Hải Châu — Cầu Rồng, Đà Nẵng",
    address: "Khu vực Cầu Rồng, Phường Hải Châu, Thành phố Đà Nẵng",
    lat: 16.0611,
    lng: 108.2232,
  },
  {
    id: "hcm-q1",
    label: "Bến Thành — Trung tâm TP.HCM",
    address: "Khu vực Chợ Bến Thành, Phường Bến Thành, Thành phố Hồ Chí Minh",
    lat: 10.7725,
    lng: 106.698,
  },
  {
    id: "hcm-bt",
    label: "Thạnh Mỹ Tây — Cầu Sài Gòn, TP.HCM",
    address: "Khu vực Nguyễn Hữu Cảnh & Cầu Sài Gòn, Phường Thạnh Mỹ Tây, Thành phố Hồ Chí Minh",
    lat: 10.7938,
    lng: 106.7182,
  },
  {
    id: "hcm-tb",
    label: "Tân Bình — Cộng Hòa, TP.HCM",
    address: "Ngã tư Cộng Hòa - Hoàng Hoa Thám, Quận Tân Bình, TP.HCM",
    lat: 10.7995,
    lng: 106.657,
  },
  {
    id: "hcm-q7",
    label: "Quận 7 — Nguyễn Thị Thập, TP.HCM",
    address: "Khu vực P. Tân Phú & Phú Mỹ Hưng, Quận 7, TP.HCM",
    lat: 10.7324,
    lng: 106.7215,
  },
  {
    id: "hcm-td",
    label: "TP. Thủ Đức — Ngã tư Thủ Đức, TP.HCM",
    address: "Khu vực Hiệp Phú & Làng Đại học, TP. Thủ Đức, TP.HCM",
    lat: 10.8505,
    lng: 106.7717,
  },
  {
    id: "ct-nk",
    label: "Ninh Kiều — Bến Ninh Kiều, Cần Thơ",
    address: "Khu vực Tân An, Quận Ninh Kiều, Cần Thơ",
    lat: 10.0341,
    lng: 105.7875,
  },
]

export function isDiscoverableCategory(val?: string | null): val is DiscoverableCategory {
  if (!val) return false
  const v = val.trim().toLowerCase()
  return (
    v === "plastic" ||
    v === "paper" ||
    v === "cardboard" ||
    v === "metal" ||
    v === "glass"
  )
}

/** Tìm kiếm các cơ sở thu gom đã xác minh (Verified) & đang mở cửa (Online) quanh GPS (UC U-05). */
export async function searchNearbyRecyclers(
  filter: NearbyRecyclerFilter,
  signal?: AbortSignal,
): Promise<ApiResponse<NearbyRecyclerSearchResponseDto>> {
  const params = new URLSearchParams()
  params.set("lat", String(filter.lat))
  params.set("lng", String(filter.lng))
  params.set("radiusKm", String(filter.radiusKm ?? 10))
  params.set("sortBy", filter.sortBy ?? "distance")

  if (filter.category && isDiscoverableCategory(filter.category)) {
    params.set("category", filter.category.trim().toLowerCase())
  }
  if (filter.keyword && filter.keyword.trim()) {
    params.set("keyword", filter.keyword.trim())
  }

  return apiRequest<NearbyRecyclerSearchResponseDto>(
    `/api/v1/recyclers/nearby?${params.toString()}`,
    {
      method: "GET",
      signal,
    },
  )
}

/** Xem chi tiết hồ sơ công khai, giờ mở cửa và bảng giá niêm yết của 1 cơ sở thu gom (UC U-05). */
export async function getRecyclerPublicDetail(
  recyclerId: string,
  lat?: number,
  lng?: number,
  signal?: AbortSignal,
): Promise<CollectionPartnerDto> {
  const params = new URLSearchParams()
  if (typeof lat === "number" && lat !== 0) params.set("lat", String(lat))
  if (typeof lng === "number" && lng !== 0) params.set("lng", String(lng))
  const qs = params.toString()

  const res = await apiRequest<CollectionPartnerDto>(
    `/api/v1/recyclers/${encodeURIComponent(recyclerId)}${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      signal,
    },
  )
  return res.data
}

/**
 * Chiếu toạ độ GPS thật (lat, lng) của cơ sở thu mua sang vị trí phần trăm (left%, top%)
 * dự phòng cho môi trường SSR chưa nạp DOM trình duyệt.
 */
export function projectPartnerPinPosition(
  userLat: number,
  userLng: number,
  partnerLat: number,
  partnerLng: number,
  radiusKm: number,
  indexFallback: number = 0,
): { left: string; top: string } {
  const safeRadius = Math.max(radiusKm, 1)
  const kmPerDegLat = 111.32
  const kmPerDegLng = 111.32 * Math.cos((userLat * Math.PI) / 180)

  const dNorthKm = (partnerLat - userLat) * kmPerDegLat
  const dEastKm = (partnerLng - userLng) * kmPerDegLng

  const dist = Math.hypot(dEastKm, dNorthKm)
  if (dist < 0.08) {
    const angle = ((indexFallback + 1) * Math.PI) / 3
    return {
      left: `${Math.round(50 + Math.cos(angle) * 14)}%`,
      top: `${Math.round(50 - Math.sin(angle) * 14)}%`,
    }
  }

  const scale = Math.min(1, dist / safeRadius)
  const ux = dEastKm / dist
  const uy = dNorthKm / dist
  const offsetPct = 12 + scale * 25

  const left = Math.max(14, Math.min(86, 50 + ux * offsetPct))
  const top = Math.max(16, Math.min(84, 50 - uy * offsetPct))

  return {
    left: `${left.toFixed(1)}%`,
    top: `${top.toFixed(1)}%`,
  }
}

export function formatDistance(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return "Gần bạn"
  if (distanceKm < 1) {
    return `${Math.max(50, Math.round(distanceKm * 1000))} m`
  }
  return `${distanceKm.toLocaleString("vi-VN", { maximumFractionDigits: 2 })} km`
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")} đ`
}

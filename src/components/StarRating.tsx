import { useState } from "react"
import { Star } from "lucide-react"

export const STAR_RATING_LABELS: Record<number, string> = {
  1: "Rất không hài lòng",
  2: "Chưa hài lòng",
  3: "Bình thường",
  4: "Hài lòng",
  5: "Rất hài lòng",
}

export function StarRatingInput({
  value,
  onChange,
  disabled = false,
  ariaLabel = "Chọn số sao đánh giá",
  showLabel = true,
  size = "lg",
}: {
  value: number
  onChange: (stars: number) => void
  disabled?: boolean
  ariaLabel?: string
  showLabel?: boolean
  size?: "md" | "lg"
}) {
  const [hovered, setHovered] = useState(0)
  const activeScore = hovered || value
  const iconSize = size === "md" ? "size-5" : "size-6"

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        onMouseLeave={() => setHovered(0)}
        className="inline-flex items-center gap-1 rounded-2xl border border-line-soft bg-surface-2/60 px-2.5 py-1.5"
      >
        {[1, 2, 3, 4, 5].map((n) => {
          const isActive = n <= activeScore
          const isHovered = !disabled && hovered === n
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${n} sao — ${STAR_RATING_LABELS[n]}`}
              disabled={disabled}
              onMouseEnter={() => {
                if (!disabled) setHovered(n)
              }}
              onFocus={() => {
                if (!disabled) setHovered(n)
              }}
              onBlur={() => setHovered(0)}
              onClick={() => {
                if (!disabled) onChange(n)
              }}
              className={`grid size-9 place-items-center rounded-xl transition-transform duration-150 sm:size-10 ${
                disabled
                  ? "cursor-not-allowed opacity-60"
                  : `cursor-pointer focus-visible:outline-2 focus-visible:outline-brand ${
                      isHovered ? "scale-110" : "hover:scale-105"
                    }`
              }`}
            >
              <Star
                aria-hidden="true"
                strokeWidth={1.75}
                className={`${iconSize} transition-colors duration-150 ${
                  isActive
                    ? "fill-amber-400 text-amber-500 drop-shadow-[0_1px_2px_rgba(245,158,11,0.3)]"
                    : "fill-slate-100 text-slate-300"
                }`}
              />
            </button>
          )
        })}
      </div>

      {showLabel && (
        <span
          className={`text-sm ${
            activeScore > 0 ? "font-semibold text-amber-700" : "text-muted"
          }`}
        >
          {activeScore > 0
            ? `${activeScore}/5 · ${STAR_RATING_LABELS[activeScore] ?? ""}`
            : "Chọn từ 1 đến 5 sao"}
        </span>
      )}
    </div>
  )
}

const DISPLAY_SIZE_CLS = {
  xs: "size-3.5",
  sm: "size-4",
  md: "size-5",
} as const

export function StarRatingDisplay({
  rating,
  max = 5,
  size = "sm",
  showValue = false,
  valueText,
  className = "",
}: {
  rating: number
  max?: number
  size?: "xs" | "sm" | "md"
  showValue?: boolean
  valueText?: string
  className?: string
}) {
  const filledCount = Math.round(rating)
  const iconCls = DISPLAY_SIZE_CLS[size]

  return (
    <span
      className={`inline-flex items-center gap-0.5 ${className}`.trim()}
      aria-label={`${rating} trên ${max} sao`}
    >
      {Array.from({ length: max }, (_, idx) => {
        const n = idx + 1
        const isFilled = n <= filledCount
        return (
          <Star
            key={n}
            aria-hidden="true"
            strokeWidth={1.75}
            className={`${iconCls} shrink-0 ${
              isFilled ? "fill-amber-400 text-amber-500" : "fill-slate-100 text-slate-300"
            }`}
          />
        )
      })}
      {showValue && (
        <span className="ml-1.5 text-xs font-semibold tabular-nums text-ink">
          {valueText ?? `${rating}/${max}`}
        </span>
      )}
    </span>
  )
}

export function StarRatingBadge({
  rating,
  count,
  countSuffix,
  decimals = 1,
  className = "",
}: {
  rating: number
  count?: number
  countSuffix?: string
  decimals?: number
  className?: string
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 font-semibold tabular-nums ${className}`.trim()}
    >
      <Star
        aria-hidden="true"
        strokeWidth={1.75}
        className="size-3.5 shrink-0 fill-amber-400 text-amber-500"
      />
      <span>{rating.toFixed(decimals)}</span>
      {typeof count === "number" && (
        <span>
          ({count}
          {countSuffix ? ` ${countSuffix}` : ""})
        </span>
      )}
    </span>
  )
}

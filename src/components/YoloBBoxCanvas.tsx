import { useRef, useState } from "react"

export interface YoloBoxNorm {
  xCenter: number
  yCenter: number
  width: number
  height: number
}

interface AiPreviewBox {
  label: string
  confidence: number
  box: YoloBoxNorm
}

interface YoloBBoxCanvasProps {
  imageUrl: string
  alt: string
  box: YoloBoxNorm | null
  onChange: (next: YoloBoxNorm | null) => void
  labelText?: string
  aiPreviewBoxes?: AiPreviewBox[]
}

type DragMode =
  | { kind: "draw"; startX: number; startY: number }
  | { kind: "move"; startX: number; startY: number; orig: YoloBoxNorm }
  | { kind: "resize"; corner: "nw" | "ne" | "sw" | "se"; orig: YoloBoxNorm }

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

function round4(v: number) {
  return Math.round(v * 10000) / 10000
}

function toCorners(b: YoloBoxNorm) {
  const x1 = clamp01(b.xCenter - b.width / 2)
  const y1 = clamp01(b.yCenter - b.height / 2)
  const x2 = clamp01(b.xCenter + b.width / 2)
  const y2 = clamp01(b.yCenter + b.height / 2)
  return { x1, y1, x2, y2 }
}

function fromCorners(x1: number, y1: number, x2: number, y2: number): YoloBoxNorm | null {
  const lx1 = clamp01(Math.min(x1, x2))
  const ly1 = clamp01(Math.min(y1, y2))
  const lx2 = clamp01(Math.max(x1, x2))
  const ly2 = clamp01(Math.max(y1, y2))
  const width = lx2 - lx1
  const height = ly2 - ly1
  if (width < 0.02 || height < 0.02) return null
  return {
    xCenter: round4((lx1 + lx2) / 2),
    yCenter: round4((ly1 + ly2) / 2),
    width: round4(width),
    height: round4(height),
  }
}

export default function YoloBBoxCanvas({
  imageUrl,
  alt,
  box,
  onChange,
  labelText,
  aiPreviewBoxes = [],
}: YoloBBoxCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [drag, setDrag] = useState<DragMode | null>(null)
  const [draftBox, setDraftBox] = useState<YoloBoxNorm | null>(null)

  const activeBox = draftBox ?? box

  const getNormPoint = (e: React.PointerEvent<Element>) => {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const rect = svg.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
    return {
      x: clamp01((e.clientX - rect.left) / rect.width),
      y: clamp01((e.clientY - rect.top) / rect.height),
    }
  }

  const handleBackgroundPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getNormPoint(e)
    setDrag({ kind: "draw", startX: pt.x, startY: pt.y })
    setDraftBox(null)
  }

  const handleMovePointerDown = (e: React.PointerEvent<SVGRectElement>) => {
    if (e.button !== 0 || !activeBox) return
    e.stopPropagation()
    svgRef.current?.setPointerCapture(e.pointerId)
    const pt = getNormPoint(e)
    setDrag({ kind: "move", startX: pt.x, startY: pt.y, orig: activeBox })
  }

  const handleResizePointerDown = (
    corner: "nw" | "ne" | "sw" | "se",
    e: React.PointerEvent<SVGCircleElement>,
  ) => {
    if (e.button !== 0 || !activeBox) return
    e.stopPropagation()
    svgRef.current?.setPointerCapture(e.pointerId)
    setDrag({ kind: "resize", corner, orig: activeBox })
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return
    const pt = getNormPoint(e)

    if (drag.kind === "draw") {
      setDraftBox(fromCorners(drag.startX, drag.startY, pt.x, pt.y))
      return
    }

    if (drag.kind === "move") {
      const dx = pt.x - drag.startX
      const dy = pt.y - drag.startY
      const halfW = drag.orig.width / 2
      const halfH = drag.orig.height / 2
      const nx = Math.max(halfW, Math.min(1 - halfW, drag.orig.xCenter + dx))
      const ny = Math.max(halfH, Math.min(1 - halfH, drag.orig.yCenter + dy))
      setDraftBox({
        xCenter: round4(nx),
        yCenter: round4(ny),
        width: round4(drag.orig.width),
        height: round4(drag.orig.height),
      })
      return
    }

    const c = toCorners(drag.orig)
    let x1 = c.x1
    let y1 = c.y1
    let x2 = c.x2
    let y2 = c.y2
    if (drag.corner === "nw") {
      x1 = pt.x
      y1 = pt.y
    } else if (drag.corner === "ne") {
      x2 = pt.x
      y1 = pt.y
    } else if (drag.corner === "sw") {
      x1 = pt.x
      y2 = pt.y
    } else {
      x2 = pt.x
      y2 = pt.y
    }
    const next = fromCorners(x1, y1, x2, y2)
    if (next) setDraftBox(next)
  }

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (draftBox) {
      onChange(draftBox)
    }
    setDrag(null)
    setDraftBox(null)
  }

  const activeCorners = activeBox ? toCorners(activeBox) : null

  return (
    <div className="flex flex-col items-center justify-center bg-surface-2 p-2">
      <div className="relative inline-block max-w-full overflow-hidden rounded-lg border border-line bg-black/5">
        <img
          src={imageUrl}
          alt={alt}
          draggable={false}
          className="block max-h-[420px] w-auto max-w-full select-none"
        />
        <svg
          ref={svgRef}
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          onPointerDown={handleBackgroundPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-0 h-full w-full cursor-crosshair touch-none select-none"
        >
          {/* Khung AI gợi ý gốc (nét đứt mờ) khi chưa hoặc đang có khung chính */}
          {aiPreviewBoxes.map((item, idx) => {
            const c = toCorners(item.box)
            return (
              <rect
                key={`${item.label}-${idx}`}
                x={c.x1 * 1000}
                y={c.y1 * 1000}
                width={(c.x2 - c.x1) * 1000}
                height={(c.y2 - c.y1) * 1000}
                fill="rgba(59, 130, 246, 0.06)"
                stroke="#3b82f6"
                strokeWidth="2"
                strokeDasharray="8 6"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            )
          })}

          {/* Khung Ground-Truth đang chọn/vẽ */}
          {activeCorners && (
            <g>
              <rect
                x={activeCorners.x1 * 1000}
                y={activeCorners.y1 * 1000}
                width={(activeCorners.x2 - activeCorners.x1) * 1000}
                height={(activeCorners.y2 - activeCorners.y1) * 1000}
                fill="rgba(22, 163, 74, 0.14)"
                stroke="#16a34a"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
                className="cursor-move"
                onPointerDown={handleMovePointerDown}
              />

              {/* 4 điểm neo góc để kéo chỉnh kích thước */}
              {(
                [
                  ["nw", activeCorners.x1, activeCorners.y1, "cursor-nwse-resize"],
                  ["ne", activeCorners.x2, activeCorners.y1, "cursor-nesw-resize"],
                  ["sw", activeCorners.x1, activeCorners.y2, "cursor-nesw-resize"],
                  ["se", activeCorners.x2, activeCorners.y2, "cursor-nwse-resize"],
                ] as const
              ).map(([corner, cx, cy, cursorCls]) => (
                <circle
                  key={corner}
                  cx={cx * 1000}
                  cy={cy * 1000}
                  r={12}
                  fill="#ffffff"
                  stroke="#15803d"
                  strokeWidth="3"
                  vectorEffect="non-scaling-stroke"
                  className={cursorCls}
                  onPointerDown={(e) => handleResizePointerDown(corner, e)}
                />
              ))}
            </g>
          )}
        </svg>

        {/* Nhãn HTML đặt ngoài SVG để không bị kéo dãn theo tỷ lệ ảnh */}
        {activeCorners && labelText && (
          <span
            style={{
              left: `${activeCorners.x1 * 100}%`,
              top: `${activeCorners.y1 * 100}%`,
            }}
            className={`pointer-events-none absolute z-10 max-w-[85%] truncate rounded bg-green-700 px-2 py-0.5 text-[11px] font-semibold leading-tight text-white shadow-sm ${
              activeCorners.y1 > 0.08 ? "-translate-y-full -mt-0.5" : "mt-1 ml-1"
            }`}
          >
            {labelText}
          </span>
        )}
      </div>
    </div>
  )
}

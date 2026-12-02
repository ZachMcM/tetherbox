import * as React from "react"
import { cn } from "cn"

type BuddyShape = "circle" | "squircle" | "triangle"
type BuddyColor =
  | "coral"
  | "amber"
  | "lime"
  | "mint"
  | "sky"
  | "iris"
  | "rose"
  | "stone"
type BuddyGaze = "ahead" | "left" | "right" | "up" | "up-right" | "down"

interface BuddyLook {
  shape: BuddyShape
  color: BuddyColor
  gaze: BuddyGaze
}

type Vec = readonly [number, number, number]
type Mat = readonly [number, number, number, number, number, number, number, number, number]

const glyph = "#"
const span = 2.4
const minSize = 24
const defaultMinOpacity = 0.15
const frameMs = 83
const blinkPeriod = 4.6
const blinkLength = 0.18
const stillSeconds = 0.9
const maxPixelRatio = 2
const eyeLean = 0.22
const light = normalize([-0.5, 0.6, 0.65])

const faces: Record<BuddyShape, { y: number; z: number; spread: number }> = {
  circle: { y: 0.1, z: 0.94, spread: 0.4 },
  squircle: { y: 0.04, z: 0.78, spread: 0.42 },
  triangle: { y: -0.36, z: 0.44, spread: 0.36 },
}

const gazes: Record<BuddyGaze, readonly [number, number]> = {
  ahead: [0, 0],
  left: [-1, 0],
  right: [1, 0],
  up: [0, 1],
  "up-right": [0.75, 0.75],
  down: [0, -1],
}

function normalize(v: Vec): Vec {
  const length = Math.hypot(...v)
  return [v[0] / length, v[1] / length, v[2] / length]
}

function sphere(x: number, y: number, z: number) {
  return Math.hypot(x, y, z) - 1
}

function roundedBox(x: number, y: number, z: number) {
  const half = 0.78
  const radius = 0.34
  const qx = Math.abs(x) - (half - radius)
  const qy = Math.abs(y) - (half - radius)
  const qz = Math.abs(z) - (half - radius)
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
    Math.min(Math.max(qx, qy, qz), 0) -
    radius
  )
}

function triangularPrism(x: number, y: number, z: number) {
  const k = Math.sqrt(3)
  const halfSide = 0.86
  let px = Math.abs(x) - halfSide
  let py = y + 0.26 + halfSide / k

  if (px + k * py > 0) {
    const nx = (px - k * py) / 2
    py = (-k * px - py) / 2
    px = nx
  }

  px -= Math.min(Math.max(px, -2 * halfSide), 0)
  const flat = -Math.hypot(px, py) * Math.sign(py) - 0.14
  const depth = Math.abs(z) - 0.34
  return (
    Math.min(Math.max(flat, depth), 0) +
    Math.hypot(Math.max(flat, 0), Math.max(depth, 0)) -
    0.1
  )
}

const distances: Record<BuddyShape, (x: number, y: number, z: number) => number> = {
  circle: sphere,
  squircle: roundedBox,
  triangle: triangularPrism,
}

function rowsForSize(size: number) {
  if (size >= 56) return Math.max(14, Math.round(size / 10))
  if (size >= 40) return 11
  if (size >= 28) return 9
  if (size >= 20) return 7
  return 6
}

function timeOffset(look: BuddyLook) {
  let hash = 7
  for (const char of `${look.shape}${look.color}${look.gaze}`) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  }
  return (hash % 90) / 10
}

function pose(shape: BuddyShape, seconds: number) {
  const still = shape === "circle"
  const yaw = still ? 0 : 0.5 * Math.sin(seconds * 0.7)
  const pitch = still ? 0 : 0.28
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const matrix: Mat = [cy, 0, sy, sp * sy, cp, -sp * cy, -cp * sy, sp, cp * cy]
  return { matrix, bob: 0.04 * Math.sin(seconds * 1.9) }
}

function toObject(m: Mat, x: number, y: number, z: number): Vec {
  return [
    m[0] * x + m[3] * y + m[6] * z,
    m[1] * x + m[4] * y + m[7] * z,
    m[2] * x + m[5] * y + m[8] * z,
  ]
}

function toView(m: Mat, x: number, y: number, z: number): Vec {
  return [
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z,
  ]
}

interface Frame {
  seconds: number
  blink: boolean
}

interface Ink {
  cellWidth: number
  minOpacity: number
}

function paint(
  context: CanvasRenderingContext2D,
  look: BuddyLook,
  size: number,
  { cellWidth, minOpacity }: Ink,
  frame: Frame
) {
  const distance = distances[look.shape]
  const face = faces[look.shape]
  const gaze = gazes[look.gaze]
  const rows = rowsForSize(size)
  const cellHeight = size / rows
  const cols = Math.ceil(size / cellWidth)
  const scale = size / span
  const { matrix, bob } = pose(look.shape, frame.seconds)
  const ray = toObject(matrix, 0, 0, -1)
  const drift = look.shape === "circle" ? 0.1 * Math.sin(frame.seconds * 0.7) : 0

  const eyes = [-1, 1].map((side) => {
    const [x, y] = toView(
      matrix,
      (side * face.spread) / 2 + gaze[0] * 0.2 + drift,
      face.y + gaze[1] * 0.16,
      face.z
    )
    return [x, y + bob] as const
  })
  const eyeWidth = Math.max(0.13, (cellWidth / scale) * 1.05)
  const eyeHeight = frame.blink
    ? (cellHeight / scale) * 0.9
    : Math.max(0.34, (cellHeight / scale) * 2.05)

  const inEye = (x: number, y: number) =>
    eyes.some(([ex, ey]) => {
      const dy = y - ey
      return Math.abs(dy) < eyeHeight / 2 && Math.abs(x - ex - eyeLean * dy) < eyeWidth / 2
    })

  const surface = (x: number, y: number): Vec | undefined => {
    const origin = toObject(matrix, x, y, 3)
    let travelled = 0

    for (let step = 0; step < 48 && travelled < 6; step++) {
      const point: Vec = [
        origin[0] + ray[0] * travelled,
        origin[1] + ray[1] * travelled,
        origin[2] + ray[2] * travelled,
      ]
      const gap = distance(...point)
      if (gap < 0.002) return point
      travelled += gap
    }

    return undefined
  }

  const brightness = ([px, py, pz]: Vec) => {
    const e = 0.004
    const normal = toView(
      matrix,
      distance(px + e, py, pz) - distance(px - e, py, pz),
      distance(px, py + e, pz) - distance(px, py - e, pz),
      distance(px, py, pz + e) - distance(px, py, pz - e)
    )
    const diffuse =
      (normal[0] * light[0] + normal[1] * light[1] + normal[2] * light[2]) /
      (Math.hypot(...normal) || 1)
    return 0.2 + 0.65 * Math.max(diffuse, 0)
  }

  context.clearRect(0, 0, size, size)

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = ((col + 0.5) * cellWidth - size / 2) / scale
      const y = (size / 2 - (row + 0.5) * cellHeight) / scale

      if (x * x + (y - bob) * (y - bob) > 2.4 || inEye(x, y)) continue

      const point = surface(x, y - bob)
      if (point === undefined) continue

      context.globalAlpha = minOpacity + (1 - minOpacity) * brightness(point)
      context.fillText(glyph, (col + 0.5) * cellWidth, (row + 0.5) * cellHeight)
    }
  }

  context.globalAlpha = 1
}

const frameListeners = new Set<(now: number) => void>()
let frameRequest = 0
let lastFrame = 0

function onFrame(now: number) {
  frameRequest = requestAnimationFrame(onFrame)
  if (now - lastFrame < frameMs) return

  lastFrame = now
  for (const listener of frameListeners) listener(now)
}

function subscribeToFrames(listener: (now: number) => void) {
  frameListeners.add(listener)
  if (frameListeners.size === 1) frameRequest = requestAnimationFrame(onFrame)

  return () => {
    frameListeners.delete(listener)
    if (frameListeners.size === 0) cancelAnimationFrame(frameRequest)
  }
}

function colorVariable(color: BuddyColor): Record<"--buddy-color", string> {
  return { "--buddy-color": `var(--buddy-${color})` }
}

function Buddy({
  shape,
  color,
  gaze,
  size: requestedSize = minSize,
  animated = true,
  className,
  style,
  ...props
}: BuddyLook & {
  size?: number
  animated?: boolean
} & Omit<React.ComponentProps<"canvas">, "color">) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const size = Math.max(requestedSize, minSize)

  React.useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext("2d")
    if (!canvas || !context) return

    const look: BuddyLook = { shape, color, gaze }
    const offset = timeOffset(look)
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const ink: Ink = { cellWidth: 1, minOpacity: defaultMinOpacity }
    let disposed = false
    let unsubscribe = () => {}

    function draw(now: number) {
      if (!context) return

      if (!animated || motion.matches) {
        paint(context, look, size, ink, { seconds: stillSeconds, blink: false })
        return
      }

      const seconds = now / 1000 + offset
      const blink = seconds % blinkPeriod > blinkPeriod - blinkLength
      paint(context, look, size, ink, { seconds, blink })
    }

    function setup() {
      if (!canvas || !context) return

      const ratio = Math.min(window.devicePixelRatio || 1, maxPixelRatio)
      canvas.width = Math.round(size * ratio)
      canvas.height = Math.round(size * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.font = `700 ${size / rowsForSize(size)}px ui-monospace, monospace`
      context.textAlign = "center"
      context.textBaseline = "middle"
      const style = getComputedStyle(canvas)
      const minOpacity = Number.parseFloat(style.getPropertyValue("--buddy-min-opacity"))
      context.fillStyle = style.color
      ink.cellWidth = context.measureText("M").width
      ink.minOpacity = Number.isFinite(minOpacity) ? minOpacity : defaultMinOpacity
      draw(performance.now())
    }

    function start() {
      unsubscribe()
      unsubscribe = animated && !motion.matches ? subscribeToFrames(draw) : () => {}
      setup()
    }

    const themeObserver = new MutationObserver(setup)
    themeObserver.observe(document.documentElement, { attributeFilter: ["class"] })
    motion.addEventListener("change", start)

    void document.fonts.ready.then(() => {
      if (!disposed) setup()
    })

    start()

    return () => {
      disposed = true
      unsubscribe()
      themeObserver.disconnect()
      motion.removeEventListener("change", start)
    }
  }, [shape, color, gaze, size, animated])

  return (
    <canvas
      ref={canvasRef}
      data-slot="buddy"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      style={{
        width: size,
        height: size,
        ...colorVariable(color),
        ...style,
      }}
      {...props}
    />
  )
}

export { Buddy }

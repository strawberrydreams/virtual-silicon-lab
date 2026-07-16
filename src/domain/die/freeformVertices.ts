import type { FreeformVertex } from '../project'

const UNIT_RECTANGLE: readonly FreeformVertex[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
]

// CP1-2: reject pathological freeform input before it reaches the die outline.
const MAX_FREEFORM_VERTICES = 64
const DUPLICATE_EPSILON = 1e-9
const DEGENERATE_AREA_EPSILON = 1e-9

function clamp01(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(1, Math.max(0, value))
}

function dropDuplicateVertices(vertices: FreeformVertex[]): FreeformVertex[] {
  const deduped: FreeformVertex[] = []
  for (const vertex of vertices) {
    const previous = deduped[deduped.length - 1]
    if (previous && Math.hypot(previous.x - vertex.x, previous.y - vertex.y) < DUPLICATE_EPSILON) {
      continue
    }
    deduped.push(vertex)
  }
  // Wrap-around: the closing edge (last -> first) would otherwise be zero-length.
  const first = deduped[0]
  const last = deduped[deduped.length - 1]
  if (
    deduped.length > 1 &&
    first &&
    last &&
    Math.hypot(first.x - last.x, first.y - last.y) < DUPLICATE_EPSILON
  ) {
    deduped.pop()
  }
  return deduped
}

function shoelaceArea(vertices: FreeformVertex[]): number {
  let area = 0
  for (let index = 0; index < vertices.length; index += 1) {
    const current = vertices[index]
    const next = vertices[(index + 1) % vertices.length]
    area += current.x * next.y - next.x * current.y
  }
  return area / 2
}

function unitRectangleFallback(): FreeformVertex[] {
  return UNIT_RECTANGLE.map((vertex) => ({ ...vertex }))
}

export function resolveFreeformVertices(value: unknown): FreeformVertex[] {
  const source =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const raw = Array.isArray(source.vertices) ? source.vertices : []
  const vertices: FreeformVertex[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const point = entry as Record<string, unknown>
    const x = clamp01(point.x)
    const y = clamp01(point.y)
    if (x === null || y === null) continue
    vertices.push({ x, y })
  }

  const deduped = dropDuplicateVertices(vertices)
  if (deduped.length < 3) return unitRectangleFallback()
  if (deduped.length > MAX_FREEFORM_VERTICES) return unitRectangleFallback()
  if (Math.abs(shoelaceArea(deduped)) < DEGENERATE_AREA_EPSILON) return unitRectangleFallback()

  return deduped
}

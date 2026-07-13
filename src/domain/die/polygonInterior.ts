import type { Point } from './dieOutline'
import { pointInPolygon } from './polygonClamp'

// CP1-2: number of cells sampled per axis when the polygon's area centroid falls
// outside the polygon (concave shapes). ~24x24 balances accuracy against cost —
// this only runs once per die-outline resolution, not per frame.
const INTERIOR_GRID_RESOLUTION = 24
const DEGENERATE_AREA_EPSILON = 1e-9
// A signed-area centroid can land exactly on an edge or reflex vertex of a
// concave polygon, where pointInPolygon still reports "inside" (pointOnSegment
// matches the boundary). Such a point has ~zero clearance, so taking the fast
// path and returning it as the shrink anchor would re-collapse a clamped block
// to ~0x0 — the very CP1-2 failure this module exists to prevent. Require the
// fast-path centroid to be strictly interior; anything on/near the boundary
// falls through to the max-clearance grid search below.
const CENTROID_CLEARANCE_EPSILON = 1e-9

function boundingBox(polygon: Point[]) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const point of polygon) {
    minX = Math.min(minX, point.x)
    maxX = Math.max(maxX, point.x)
    minY = Math.min(minY, point.y)
    maxY = Math.max(maxY, point.y)
  }
  if (!Number.isFinite(minX)) return { minX: 0, maxX: 0, minY: 0, maxY: 0 }
  return { minX, maxX, minY, maxY }
}

// True signed-area centroid (not a naive vertex average). For a concave polygon
// this can still land outside the polygon, on a reflex vertex, or on the boundary.
function signedAreaCentroid(polygon: Point[]): Point | null {
  let area = 0
  let cx = 0
  let cy = 0
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index]
    const next = polygon[(index + 1) % polygon.length]
    const cross = current.x * next.y - next.x * current.y
    area += cross
    cx += (current.x + next.x) * cross
    cy += (current.y + next.y) * cross
  }
  area /= 2
  if (Math.abs(area) < DEGENERATE_AREA_EPSILON) return null
  const centroid = { x: cx / (6 * area), y: cy / (6 * area) }
  if (!Number.isFinite(centroid.x) || !Number.isFinite(centroid.y)) return null
  return centroid
}

function distanceToSegment(point: Point, from: Point, to: Point): number {
  const segmentX = to.x - from.x
  const segmentY = to.y - from.y
  const lengthSquared = segmentX * segmentX + segmentY * segmentY
  if (lengthSquared < 1e-12) return Math.hypot(point.x - from.x, point.y - from.y)
  const t = Math.min(
    1,
    Math.max(0, ((point.x - from.x) * segmentX + (point.y - from.y) * segmentY) / lengthSquared),
  )
  const projectedX = from.x + t * segmentX
  const projectedY = from.y + t * segmentY
  return Math.hypot(point.x - projectedX, point.y - projectedY)
}

// Minimum distance from a point to any polygon edge — used to rank interior
// candidates so the "most interior" (best clearance) one wins.
function clearance(point: Point, polygon: Point[]): number {
  let minDistance = Infinity
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    minDistance = Math.min(minDistance, distanceToSegment(point, polygon[previous], polygon[index]))
  }
  return minDistance
}

/**
 * CP1-2: returns a point guaranteed to be strictly inside (or, for degenerate
 * input, at least finite and deterministic for) a simple polygon that may be
 * concave. Used as a shrink/clamp anchor instead of a naive vertex average,
 * which can land on a reflex vertex or outside the polygon for concave shapes
 * and cause `clampBlockToPolygon` to collapse a block to zero size.
 */
export function polygonInteriorPoint(polygon: Point[]): Point {
  const areaCentroid = signedAreaCentroid(polygon)
  if (
    areaCentroid &&
    pointInPolygon(areaCentroid, polygon) &&
    clearance(areaCentroid, polygon) > CENTROID_CLEARANCE_EPSILON
  ) {
    return areaCentroid
  }

  const { minX, maxX, minY, maxY } = boundingBox(polygon)
  let best: Point | null = null
  let bestClearance = -Infinity
  for (let row = 0; row < INTERIOR_GRID_RESOLUTION; row += 1) {
    for (let column = 0; column < INTERIOR_GRID_RESOLUTION; column += 1) {
      const candidate = {
        x: minX + ((maxX - minX) * (column + 0.5)) / INTERIOR_GRID_RESOLUTION,
        y: minY + ((maxY - minY) * (row + 0.5)) / INTERIOR_GRID_RESOLUTION,
      }
      if (!pointInPolygon(candidate, polygon)) continue
      const candidateClearance = clearance(candidate, polygon)
      if (candidateClearance > bestClearance) {
        bestClearance = candidateClearance
        best = candidate
      }
    }
  }
  if (best) return best

  // Degenerate polygon: no sampled point landed inside. Fall back to the bbox
  // center so callers always get a finite point rather than throwing.
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
}

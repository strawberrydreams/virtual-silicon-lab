import { describe, expect, it } from 'vitest'
import type { Point } from './dieOutline'
import { pointInPolygon } from './polygonClamp'
import { polygonInteriorPoint } from './polygonInterior'

const square: Point[] = [
  { x: 0, y: 0 },
  { x: 600, y: 0 },
  { x: 600, y: 600 },
  { x: 0, y: 600 },
]

// A "U" / horseshoe: two vertical legs joined by a base, with a notch open at the
// top. Its area centroid falls inside the empty notch, not the polygon itself, so
// resolving an interior point requires the grid-sample fallback.
const horseshoe: Point[] = [
  { x: 0, y: 0 },
  { x: 300, y: 0 },
  { x: 300, y: 300 },
  { x: 200, y: 300 },
  { x: 200, y: 100 },
  { x: 100, y: 100 },
  { x: 100, y: 300 },
  { x: 0, y: 300 },
]

// An L-shape whose true signed-area centroid (250, 250) sits comfortably inside
// with clearance ~70 — exercises the fast path (return the area centroid).
const lShape: Point[] = [
  { x: 0, y: 0 },
  { x: 600, y: 0 },
  { x: 600, y: 300 },
  { x: 300, y: 300 },
  { x: 300, y: 600 },
  { x: 0, y: 600 },
]

// A symmetric up-pointing arrowhead (dart). Its signed-area centroid lands
// exactly on the reflex vertex (200, 150): pointInPolygon reports it as inside
// (pointOnSegment matches the boundary) yet it has zero clearance. Returning it
// as the shrink anchor would re-collapse a clamped block to ~0x0 (CP1-2), so it
// must fall through to the max-clearance grid search.
const arrowhead: Point[] = [
  { x: 0, y: 0 },
  { x: 200, y: 300 },
  { x: 400, y: 0 },
  { x: 200, y: 150 },
]

// Independent oracles used to prove the on-boundary fixture actually exercises
// the clearance guard (rather than trusting the implementation under test).
function areaCentroid(polygon: Point[]): Point {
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
  return { x: cx / (6 * area), y: cy / (6 * area) }
}

function minEdgeDistance(point: Point, polygon: Point[]): number {
  let min = Infinity
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const from = polygon[previous]
    const to = polygon[index]
    const abx = to.x - from.x
    const aby = to.y - from.y
    const lengthSquared = abx * abx + aby * aby
    const t =
      lengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((point.x - from.x) * abx + (point.y - from.y) * aby) / lengthSquared),
          )
    min = Math.min(min, Math.hypot(point.x - (from.x + t * abx), point.y - (from.y + t * aby)))
  }
  return min
}

describe('polygonInteriorPoint', () => {
  it('returns an interior point for a convex polygon', () => {
    const point = polygonInteriorPoint(square)
    expect(pointInPolygon(point, square)).toBe(true)
  })

  it('returns a point strictly inside a concave horseshoe polygon, not a reflex vertex', () => {
    const point = polygonInteriorPoint(horseshoe)
    expect(pointInPolygon(point, horseshoe)).toBe(true)
    expect(point).not.toEqual({ x: 200, y: 100 })
    expect(point).not.toEqual({ x: 100, y: 100 })
  })

  it('returns the signed-area centroid unchanged when it is comfortably interior', () => {
    const point = polygonInteriorPoint(lShape)
    const oracle = areaCentroid(lShape)
    expect(point.x).toBeCloseTo(oracle.x, 6)
    expect(point.y).toBeCloseTo(oracle.y, 6)
    expect(minEdgeDistance(point, lShape)).toBeGreaterThan(1)
  })

  it('rejects an on-boundary area centroid and returns a point with real clearance', () => {
    // Independent oracles prove the fixture's centroid really is on the boundary,
    // so this test exercises the clearance guard rather than the impl's own math.
    const centroid = areaCentroid(arrowhead)
    expect(pointInPolygon(centroid, arrowhead)).toBe(true)
    expect(minEdgeDistance(centroid, arrowhead)).toBeCloseTo(0, 6)

    const point = polygonInteriorPoint(arrowhead)
    expect(pointInPolygon(point, arrowhead)).toBe(true)
    expect(point).not.toEqual(centroid)
    // A clamped block is shrunk toward this anchor, so it needs breathing room
    // from every edge — a zero-clearance anchor collapses the block (CP1-2).
    expect(minEdgeDistance(point, arrowhead)).toBeGreaterThan(1)
  })

  it('returns a finite point without throwing for a degenerate (zero-area) polygon', () => {
    const collinear: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
    ]
    expect(() => polygonInteriorPoint(collinear)).not.toThrow()
    const point = polygonInteriorPoint(collinear)
    expect(Number.isFinite(point.x)).toBe(true)
    expect(Number.isFinite(point.y)).toBe(true)
  })
})

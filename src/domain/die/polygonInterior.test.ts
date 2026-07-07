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

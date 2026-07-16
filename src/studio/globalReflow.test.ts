import { describe, expect, it } from 'vitest'
import type { Block, Die } from '../domain/project'
import { outlineToPolygon, resolveDieOutline } from '../domain/die/dieOutline'
import { pointInPolygon } from '../domain/die/polygonClamp'
import { reflowBlocksGlobally } from './globalReflow'

const die: Die = { shape: 'rect', width: 480, height: 320, background: 'studio-test' }

function block(id: string, x: number, y: number, w = 112, h = 72): Block {
  return {
    id,
    type: id === 'mem' ? 'QuantumMemory' : id === 'io' ? 'IO' : 'CPU',
    category: id === 'dream' || id === 'mem' ? 'fantasy' : 'real',
    x,
    y,
    w,
    h,
    rotation: 0,
    glow: true,
    zIndex: Number(id.length),
  }
}

function overlaps(a: Block, b: Block) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function rotatedCorners(block: Block) {
  const radians = ((block.rotation ?? 0) * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return [
    { x: 0, y: 0 },
    { x: block.w, y: 0 },
    { x: 0, y: block.h },
    { x: block.w, y: block.h },
  ].map((corner) => ({
    x: block.x + corner.x * cos - corner.y * sin,
    y: block.y + corner.x * sin + corner.y * cos,
  }))
}

describe('reflowBlocksGlobally', () => {
  it('packs blocks inside the die without overlap', () => {
    const result = reflowBlocksGlobally({
      blocks: [
        block('cpu', 32, 32),
        block('gpu', 144, 32),
        block('mem', 80, 160, 240, 64),
        block('io', 240, 160, 112, 64),
      ],
      die,
      targetBlockId: 'gpu',
      target: { x: 20, y: 20 },
    })

    for (const candidate of result) {
      expect(candidate.x).toBeGreaterThanOrEqual(0)
      expect(candidate.y).toBeGreaterThanOrEqual(0)
      expect(candidate.x + candidate.w).toBeLessThanOrEqual(die.width)
      expect(candidate.y + candidate.h).toBeLessThanOrEqual(die.height)
    }
    for (let index = 0; index < result.length; index += 1) {
      for (let other = index + 1; other < result.length; other += 1) {
        expect(overlaps(result[index], result[other])).toBe(false)
      }
    }
  })

  it('moves non-target blocks when a target is inserted near the start of the global layout', () => {
    const source = [
      block('cpu', 32, 32),
      block('gpu', 160, 32),
      block('dream', 288, 32),
      block('mem', 32, 160, 240, 64),
    ]
    const result = reflowBlocksGlobally({
      blocks: source,
      die,
      targetBlockId: 'mem',
      target: { x: 20, y: 20 },
    })

    const movedNonTarget = result.filter((candidate) => {
      const original = source.find((item) => item.id === candidate.id)
      return (
        candidate.id !== 'mem' &&
        original &&
        (candidate.x !== original.x || candidate.y !== original.y)
      )
    })
    expect(movedNonTarget.length).toBeGreaterThan(0)
  })

  it('packs a target near the bottom-right into a bottom-right die zone', () => {
    const result = reflowBlocksGlobally({
      blocks: [
        block('cpu', 32, 32),
        block('gpu', 160, 32),
        block('mem', 32, 160, 120, 64),
        block('io', 240, 160, 96, 64),
      ],
      die,
      targetBlockId: 'io',
      target: { x: die.width - 64, y: die.height - 48 },
    })

    const target = result.find((candidate) => candidate.id === 'io')!
    expect(target.x).toBeGreaterThan(die.width / 2)
    expect(target.y).toBeGreaterThan(die.height / 2)
  })

  it('is deterministic and does not mutate source blocks', () => {
    const source = [block('cpu', 32, 32), block('gpu', 160, 32), block('mem', 32, 160, 240, 64)]
    const snapshot = structuredClone(source)

    const first = reflowBlocksGlobally({
      blocks: source,
      die,
      targetBlockId: 'gpu',
      target: { x: 30, y: 30 },
    })
    const second = reflowBlocksGlobally({
      blocks: source,
      die,
      targetBlockId: 'gpu',
      target: { x: 30, y: 30 },
    })

    expect(first).toEqual(second)
    expect(source).toEqual(snapshot)
  })

  it('keeps reflowed blocks inside a circular die outline', () => {
    const circle: Die = { shape: 'circle', width: 400, height: 400, background: 'studio-test' }
    const result = reflowBlocksGlobally({
      blocks: [
        block('cpu', 0, 0),
        block('gpu', 0, 0),
        block('mem', 0, 0, 200, 64),
        block('io', 0, 0),
      ],
      die: circle,
      targetBlockId: 'cpu',
      target: { x: 0, y: 0 },
    })

    const cx = circle.width / 2
    const cy = circle.height / 2
    const radius = circle.width / 2
    for (const candidate of result) {
      const corners = [
        [candidate.x, candidate.y],
        [candidate.x + candidate.w, candidate.y],
        [candidate.x, candidate.y + candidate.h],
        [candidate.x + candidate.w, candidate.y + candidate.h],
      ]
      for (const [px, py] of corners) {
        expect(Math.hypot(px - cx, py - cy)).toBeLessThanOrEqual(radius + 1e-6)
      }
    }
  })

  it('preserves block rotation during reflow', () => {
    const result = reflowBlocksGlobally({
      blocks: [{ ...block('cpu', 32, 32), rotation: 30 }, block('gpu', 160, 32)],
      die,
      targetBlockId: 'gpu',
      target: { x: 0, y: 0 },
    })

    expect(result.find((candidate) => candidate.id === 'cpu')!.rotation).toBe(30)
  })

  it('shrinks tiles to stay in bounds without overlap when the die is overcrowded', () => {
    const small: Die = { shape: 'rect', width: 200, height: 160, background: 'studio-test' }
    const many = Array.from({ length: 12 }, (_, index) => block(`b${index}`, 0, 0, 90, 70))

    const result = reflowBlocksGlobally({
      blocks: many,
      die: small,
      targetBlockId: 'b0',
      target: { x: 0, y: 0 },
    })

    for (const candidate of result) {
      expect(candidate.x).toBeGreaterThanOrEqual(-1e-6)
      expect(candidate.y).toBeGreaterThanOrEqual(-1e-6)
      expect(candidate.x + candidate.w).toBeLessThanOrEqual(small.width + 1e-6)
      expect(candidate.y + candidate.h).toBeLessThanOrEqual(small.height + 1e-6)
    }
    for (let index = 0; index < result.length; index += 1) {
      for (let other = index + 1; other < result.length; other += 1) {
        expect(overlaps(result[index], result[other])).toBe(false)
      }
    }
  })

  it('writes a numeric rotation even when a block is missing one', () => {
    const noRotation = { ...block('cpu', 32, 32) } as Partial<Block>
    delete noRotation.rotation

    const result = reflowBlocksGlobally({
      blocks: [noRotation as Block, block('gpu', 160, 32)],
      die,
      targetBlockId: 'gpu',
      target: { x: 0, y: 0 },
    })

    expect(result.find((candidate) => candidate.id === 'cpu')!.rotation).toBe(0)
  })

  it('keeps reflowed blocks inside a non-square circular die using the smaller axis', () => {
    const circle: Die = { shape: 'circle', width: 400, height: 240, background: 'studio-test' }
    const result = reflowBlocksGlobally({
      blocks: [block('cpu', 0, 0), block('gpu', 0, 0), block('io', 0, 0)],
      die: circle,
      targetBlockId: 'cpu',
      target: { x: 0, y: 0 },
    })

    const cx = circle.width / 2
    const cy = circle.height / 2
    const radius = Math.min(circle.width, circle.height) / 2
    for (const candidate of result) {
      const corners = [
        [candidate.x, candidate.y],
        [candidate.x + candidate.w, candidate.y],
        [candidate.x, candidate.y + candidate.h],
        [candidate.x + candidate.w, candidate.y + candidate.h],
      ]
      for (const [px, py] of corners) {
        expect(Math.hypot(px - cx, py - cy)).toBeLessThanOrEqual(radius + 1e-6)
      }
    }
  })

  it('keeps reflowed blocks inside an l-shape die outline', () => {
    const lShape: Die = { shape: 'l-shape', width: 480, height: 320, background: 'studio-test' }
    const polygon = outlineToPolygon(resolveDieOutline(lShape))
    const result = reflowBlocksGlobally({
      blocks: [
        block('cpu', 32, 32),
        block('gpu', 144, 32),
        block('mem', 80, 160, 240, 64),
        block('io', 240, 160, 112, 64),
      ],
      die: lShape,
      targetBlockId: 'gpu',
      target: { x: 20, y: 20 },
    })

    for (const candidate of result) {
      for (const corner of rotatedCorners(candidate)) {
        expect(pointInPolygon(corner, polygon)).toBe(true)
      }
    }
  })

  it('keeps reflowed blocks inside a plus-shape die outline', () => {
    const plus: Die = { shape: 'plus', width: 400, height: 400, background: 'studio-test' }
    const polygon = outlineToPolygon(resolveDieOutline(plus))
    const result = reflowBlocksGlobally({
      blocks: [block('cpu', 0, 0), block('gpu', 0, 0), block('mem', 0, 0, 200, 64), block('io', 0, 0)],
      die: plus,
      targetBlockId: 'cpu',
      target: { x: 0, y: 0 },
    })

    for (const candidate of result) {
      for (const corner of rotatedCorners(candidate)) {
        expect(pointInPolygon(corner, polygon)).toBe(true)
      }
    }
  })

  it('keeps reflowed blocks inside a concave freeform die outline', () => {
    // Freeform vertices carve out the bottom-right quadrant, mirroring an l-shape notch.
    const freeform: Die = {
      shape: 'freeform',
      width: 480,
      height: 320,
      background: 'studio-test',
      freeform: {
        vertices: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 0.5 },
          { x: 0.5, y: 0.5 },
          { x: 0.5, y: 1 },
          { x: 0, y: 1 },
        ],
      },
    }
    const polygon = outlineToPolygon(resolveDieOutline(freeform))
    const result = reflowBlocksGlobally({
      blocks: [
        block('cpu', 32, 32),
        block('gpu', 144, 32),
        block('mem', 80, 160, 240, 64),
        block('io', 240, 160, 112, 64),
      ],
      die: freeform,
      targetBlockId: 'gpu',
      target: { x: 20, y: 20 },
    })

    for (const candidate of result) {
      // CP1-2: a concave freeform outline must never collapse a reflowed block to
      // a 0x0 point when re-clamping to the true die polygon.
      expect(candidate.w).toBeGreaterThan(0)
      expect(candidate.h).toBeGreaterThan(0)
      for (const corner of rotatedCorners(candidate)) {
        expect(pointInPolygon(corner, polygon)).toBe(true)
      }
    }
  })

  it('leaves a circular die reflow unchanged by the polygon re-clamp (no-op)', () => {
    const circle: Die = { shape: 'circle', width: 400, height: 400, background: 'studio-test' }
    const source = [
      block('cpu', 0, 0),
      block('gpu', 0, 0),
      block('mem', 0, 0, 200, 64),
      block('io', 0, 0),
    ]
    const result = reflowBlocksGlobally({
      blocks: source,
      die: circle,
      targetBlockId: 'cpu',
      target: { x: 0, y: 0 },
    })

    // Values captured from the pre-existing (pre-re-clamp) packing behavior: the
    // inscribed square already stays inside a circular die, so the final polygon
    // clamp must be a no-op here.
    const expected: Record<string, { x: number; y: number; w: number; h: number }> = {
      cpu: { x: 69.89235226167526, y: 105.34724823704487, w: 45.12441305956132, h: 29.00855125257513 },
      gpu: { x: 69.89235226167526, y: 140.80214421241448, w: 45.12441305956132, h: 29.00855125257513 },
      mem: { x: 69.89235226167526, y: 176.25704018778407, w: 49.19674941317477, h: 15.742959812215926 },
      io: { x: 69.89235226167526, y: 69.89235226167526, w: 45.12441305956132, h: 29.00855125257513 },
    }
    expect(result).toEqual(
      source.map((original) => ({ ...original, rotation: 0, ...expected[original.id] })),
    )
  })

  it('leaves a hexagonal die reflow unchanged by the polygon re-clamp (no-op)', () => {
    const hexagon: Die = { shape: 'hexagon', width: 400, height: 400, background: 'studio-test' }
    const source = [
      block('cpu', 0, 0),
      block('gpu', 0, 0),
      block('mem', 0, 0, 200, 64),
      block('io', 0, 0),
    ]
    const result = reflowBlocksGlobally({
      blocks: source,
      die: hexagon,
      targetBlockId: 'cpu',
      target: { x: 0, y: 0 },
    })

    // Values captured from the pre-existing (pre-re-clamp) packing behavior: the
    // inscribed square already stays inside the hexagon's incircle, so the final
    // polygon clamp must be a no-op here.
    const expected: Record<string, { x: number; y: number; w: number; h: number }> = {
      cpu: { x: 88.83922135982587, y: 119.17148080073736, w: 38.01250099199898, h: 24.43660778057077 },
      gpu: { x: 88.83922135982587, y: 149.50374024164884, w: 38.01250099199898, h: 24.43660778057077 },
      mem: { x: 88.83922135982587, y: 179.83599968256033, w: 38.01250099199898, h: 12.16400031743967 },
      io: { x: 88.83922135982587, y: 88.83922135982587, w: 38.01250099199898, h: 24.43660778057077 },
    }
    expect(result).toEqual(
      source.map((original) => ({ ...original, rotation: 0, ...expected[original.id] })),
    )
  })
})

import { BLOCK_TYPES } from '../project'

/** The 16 real + fantasy block types the editor can render, derived from the canonical list. */
export const KNOWN_BLOCK_TYPES: ReadonlySet<string> = new Set<string>(BLOCK_TYPES)

const MIN_SIZE = 24
export const MAX_BLOCK_LABEL = 80

/**
 * Caps an AI-produced label/name to a bounded length so adversarial AI copy can't inflate the
 * project payload. Treats anything that isn't a non-empty string as absent.
 */
export function capBlockLabel(
  value: string | undefined,
  max: number = MAX_BLOCK_LABEL,
): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  return value.slice(0, max)
}

function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo
  return Math.max(lo, Math.min(hi, value))
}

/** Converts a fractional block rect into a pixel rect clamped inside the die bounds. */
export function clampFractionalBlock(
  die: { width: number; height: number },
  frac: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  const w = clamp(frac.w * die.width, MIN_SIZE, die.width)
  const h = clamp(frac.h * die.height, MIN_SIZE, die.height)
  const x = clamp(frac.x * die.width, 0, die.width - w)
  const y = clamp(frac.y * die.height, 0, die.height - h)
  return { x, y, w, h }
}

import { describe, expect, it } from 'vitest'
import { capBlockLabel, MAX_BLOCK_LABEL } from './blockClamp'

describe('capBlockLabel', () => {
  it('leaves a short label unchanged', () => {
    expect(capBlockLabel('L3')).toBe('L3')
  })

  it('slices a label longer than the max to the max length', () => {
    const long = 'x'.repeat(MAX_BLOCK_LABEL + 20)
    const capped = capBlockLabel(long)
    expect(capped).toHaveLength(MAX_BLOCK_LABEL)
    expect(capped).toBe(long.slice(0, MAX_BLOCK_LABEL))
  })

  it('leaves a label exactly at the max length unchanged', () => {
    const exact = 'y'.repeat(MAX_BLOCK_LABEL)
    expect(capBlockLabel(exact)).toBe(exact)
  })

  it('returns undefined for undefined input', () => {
    expect(capBlockLabel(undefined)).toBeUndefined()
  })

  it('returns undefined for a non-string value', () => {
    expect(capBlockLabel(42 as unknown as string)).toBeUndefined()
  })

  it('returns undefined for an empty string', () => {
    expect(capBlockLabel('')).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import {
  BLOCK_TYPES,
  CURRENT_SCHEMA_VERSION,
  FANTASY_BLOCK_TYPES,
  isBlockType,
  type BlockType,
  type RemixOrigin,
} from './project'

describe('schema version', () => {
  it('is 9 for v10 camera pose authoring', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(10)
  })

  it('RemixOrigin carries chip id, slug, and title', () => {
    const origin: RemixOrigin = { chipId: 'c1', slug: 's1', title: 'T1' }

    expect(origin).toEqual({ chipId: 'c1', slug: 's1', title: 'T1' })
  })
})

describe('BLOCK_TYPES / isBlockType', () => {
  it('recognizes every canonical block type', () => {
    for (const type of BLOCK_TYPES) {
      expect(isBlockType(type)).toBe(true)
    }
  })

  it('rejects a bogus string', () => {
    expect(isBlockType('Nonsense')).toBe(false)
  })

  it('FANTASY_BLOCK_TYPES is a subset of BLOCK_TYPES', () => {
    for (const type of FANTASY_BLOCK_TYPES) {
      expect(BLOCK_TYPES).toContain(type)
    }
  })

  it('BlockType includes exactly the 16 canonical literal names', () => {
    // Compile-time check: if BLOCK_TYPES drops or renames an entry, this literal
    // array stops being assignable to BlockType[] and the build fails.
    const allBlockTypeLiterals: BlockType[] = [
      'CPU',
      'GPU',
      'DSP',
      'SRAM',
      'Cache',
      'DAC',
      'ADC',
      'PLL',
      'IO',
      'USB',
      'EmotionEngine',
      'DreamSynth',
      'QuantumMemory',
      'ConsciousnessProcessor',
      'RealityDistortionUnit',
      'TimeCore',
    ]
    // Runtime check: also catches BLOCK_TYPES gaining an entry not listed above.
    expect([...BLOCK_TYPES].sort()).toEqual([...allBlockTypeLiterals].sort())
  })
})

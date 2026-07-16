import { describe, expect, it } from 'vitest'
import { resolveApiUrl } from './apiUrl'

describe('resolveApiUrl', () => {
  it('keeps relative paths when no API origin is configured', () => {
    expect(resolveApiUrl('/api/gallery', '')).toBe('/api/gallery')
  })

  it('prefixes API and server asset paths with the configured origin', () => {
    expect(resolveApiUrl('/api/gallery', 'https://api.example.com/')).toBe(
      'https://api.example.com/api/gallery',
    )
    expect(resolveApiUrl('/uploads/poster.png', 'https://api.example.com/')).toBe(
      'https://api.example.com/uploads/poster.png',
    )
  })

  it('does not rewrite absolute URLs', () => {
    expect(resolveApiUrl('https://cdn.example.com/image.png', 'https://api.example.com')).toBe(
      'https://cdn.example.com/image.png',
    )
  })
})

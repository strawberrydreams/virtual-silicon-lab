import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('favicon', () => {
  it('uses the local 512px maskable icon as the page favicon', () => {
    const html = readFileSync('index.html', 'utf8')

    expect(html).toContain(
      '<link rel="icon" type="image/png" sizes="512x512" href="/images/icon/icon-512-maskable.png" />',
    )
    expect(existsSync('images/icon/icon-512-maskable.png')).toBe(true)
  })
})

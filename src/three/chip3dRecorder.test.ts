import { describe, expect, it, vi } from 'vitest'
import { yieldToBrowser } from './chip3dRecorder'

describe('yieldToBrowser', () => {
  it('lets the browser paint through requestAnimationFrame', async () => {
    let frame: FrameRequestCallback | undefined
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        frame = callback
        return 1
      }),
    )
    let resolved = false
    const pending = yieldToBrowser().then(() => {
      resolved = true
    })

    await Promise.resolve()
    expect(resolved).toBe(false)
    frame?.(0)
    await pending
    expect(resolved).toBe(true)
    vi.unstubAllGlobals()
  })
})

import { describe, expect, it } from 'vitest'
import { createTestApp, jsonRequest, VALID_SIGNUP } from './helpers'

describe('mutating API rate limit', () => {
  it('returns 429 after too many requests in the same window', async () => {
    let now = 1_000
    const { app } = createTestApp(() => now, { rateLimit: { windowMs: 1_000, max: 2 } })

    const first = await app.request(
      '/api/auth/login',
      jsonRequest('POST', { email: VALID_SIGNUP.email, password: VALID_SIGNUP.password }),
    )
    const second = await app.request(
      '/api/auth/login',
      jsonRequest('POST', { email: VALID_SIGNUP.email, password: VALID_SIGNUP.password }),
    )
    const limited = await app.request(
      '/api/auth/login',
      jsonRequest('POST', { email: VALID_SIGNUP.email, password: VALID_SIGNUP.password }),
    )

    expect(first.status).toBe(401)
    expect(second.status).toBe(401)
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('1')
    await expect(limited.json()).resolves.toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again soon.' },
    })

    now += 1_001
    const afterWindow = await app.request(
      '/api/auth/login',
      jsonRequest('POST', { email: VALID_SIGNUP.email, password: VALID_SIGNUP.password }),
    )
    expect(afterWindow.status).toBe(401)
  })

  it('uses tighter per-endpoint limits for sensitive paths', async () => {
    const { app } = createTestApp(() => 1_000, {
      rateLimit: {
        windowMs: 1_000,
        max: 10,
        overrides: {
          'POST:/api/auth/login': { windowMs: 1_000, max: 1 },
        },
      },
    })

    expect(
      (
        await app.request(
          '/api/auth/login',
          jsonRequest('POST', { email: VALID_SIGNUP.email, password: VALID_SIGNUP.password }),
        )
      ).status,
    ).toBe(401)
    expect(
      (
        await app.request(
          '/api/auth/login',
          jsonRequest('POST', { email: VALID_SIGNUP.email, password: VALID_SIGNUP.password }),
        )
      ).status,
    ).toBe(429)
  })

  it('rate-limits sync PUT requests', async () => {
    const { app } = createTestApp(() => 1_000, { rateLimit: { windowMs: 1_000, max: 1 } })

    expect((await app.request('/api/sync/projects/p1', { method: 'PUT' })).status).toBe(401)
    expect((await app.request('/api/sync/projects/p1', { method: 'PUT' })).status).toBe(429)
  })

  it('does not trust a spoofed forwarded address unless trustProxy is enabled', async () => {
    const { app } = createTestApp(() => 1_000, { rateLimit: { windowMs: 1_000, max: 1 } })
    const first = await app.request('/api/auth/login', {
      ...jsonRequest('POST', { email: 'a', password: 'b' }),
      headers: { ...jsonRequest('POST', {}).headers, 'x-forwarded-for': '1.1.1.1' },
    })
    const second = await app.request('/api/auth/login', {
      ...jsonRequest('POST', { email: 'a', password: 'b' }),
      headers: { ...jsonRequest('POST', {}).headers, 'x-forwarded-for': '2.2.2.2' },
    })

    expect(first.status).not.toBe(429)
    expect(second.status).toBe(429)
  })
})

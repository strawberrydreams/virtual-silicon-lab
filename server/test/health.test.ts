import { describe, expect, it } from 'vitest'
import { CURRENT_SCHEMA_VERSION } from '@domain/project'
import { createTestApp } from './helpers'

describe('GET /api/health', () => {
  it('reports ok with the shared domain project schema version', async () => {
    const { app } = createTestApp()
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      projectSchemaVersion: CURRENT_SCHEMA_VERSION,
      accessMode: 'open',
    })
  })

  it('sets defensive security headers', async () => {
    const { app } = createTestApp()
    const response = await app.request('/api/health')

    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('returns 404 for unknown api routes', async () => {
    const { app } = createTestApp()
    const res = await app.request('/api/nope')
    expect(res.status).toBe(404)
  })
})

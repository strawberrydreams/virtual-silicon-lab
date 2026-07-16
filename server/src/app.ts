import type Database from 'better-sqlite3'
import { Hono } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { CURRENT_SCHEMA_VERSION } from '@domain/project'
import { accountRoutes } from './accounts/routes'
import { aiRoutes } from './ai/routes'
import { createAnthropicProvider } from './ai/anthropicProvider'
import { resolveAiConfig } from './ai/config'
import { createFakeProvider } from './ai/fakeProvider'
import type { AiProvider } from './ai/provider'
import { contestRoutes } from './contests/routes'
import type { AccessMode, RuntimeConfig } from './config'
import type { EmailProvider } from './email/provider'
import type { PublishedImageStore } from './images/fileImageStore'
import { inviteRoutes } from './invites/routes'
import { moderationRoutes } from './moderation/routes'
import { publishRoutes } from './publish/routes'
import { profileRoutes } from './profiles/routes'
import { reactionsRoutes } from './reactions/routes'
import { seoRoutes } from './seo/routes'
import { createRateLimiter, type RateLimitOptions } from './rateLimit'
import { shareRoutes } from './share/routes'
import { syncRoutes } from './sync/routes'

export type AppDeps = {
  db: Database.Database
  sessionSecret: string
  now?: () => number
  publicBaseUrl?: string
  secureCookies?: boolean
  uploadMaxBytes?: number
  rateLimit?: RateLimitOptions
  imageStore?: PublishedImageStore
  accessMode?: AccessMode
  signupsOpen?: boolean
  emailProvider?: EmailProvider
  requireVerifiedPublish?: boolean
  adminEmails?: string[]
  galleryLockdown?: boolean
  aiProvider?: AiProvider
  aiDailyQuota?: number
  syncMaxBytes?: number
  syncMaxProjects?: number
  requestMaxBytes?: number
  trustProxy?: boolean
  allowedOrigin?: string
}

// Single source of truth for turning validated runtime config into app deps. The server
// entry point must route every config field through here so a new RuntimeConfig knob can't be
// silently dropped on the way into createApp (as galleryLockdown was). Runtime-only
// collaborators (db, image store, email provider) are passed separately.
export function buildAppDeps(
  config: RuntimeConfig,
  runtime: {
    db: Database.Database
    imageStore?: PublishedImageStore
    emailProvider?: EmailProvider
  },
): AppDeps {
  const aiConfig = resolveAiConfig()
  const aiProvider =
    aiConfig.provider === 'anthropic' && aiConfig.apiKey !== undefined
      ? createAnthropicProvider({ apiKey: aiConfig.apiKey, model: aiConfig.model })
      : createFakeProvider()
  return {
    db: runtime.db,
    imageStore: runtime.imageStore,
    emailProvider: runtime.emailProvider,
    sessionSecret: config.sessionSecret,
    publicBaseUrl: config.publicBaseUrl,
    secureCookies: config.secureCookies,
    uploadMaxBytes: config.uploadMaxBytes,
    rateLimit: config.rateLimit,
    accessMode: config.accessMode,
    requireVerifiedPublish: config.requireVerifiedPublish,
    adminEmails: config.adminEmails,
    galleryLockdown: config.galleryLockdown,
    aiProvider,
    aiDailyQuota: aiConfig.dailyQuota,
    syncMaxBytes: config.syncMaxBytes,
    syncMaxProjects: config.syncMaxProjects,
    requestMaxBytes: config.requestMaxBytes,
    trustProxy: config.trustProxy,
    allowedOrigin: config.allowedOrigin,
  }
}

export function resolveAccessMode(deps: Pick<AppDeps, 'accessMode' | 'signupsOpen'>): AccessMode {
  if (deps.accessMode !== undefined) return deps.accessMode
  return deps.signupsOpen === false ? 'closed' : 'open'
}

export function createApp(deps: AppDeps) {
  const app = new Hono()
  const rateLimiter =
    deps.rateLimit === undefined
      ? undefined
      : createRateLimiter(deps.rateLimit, deps.now ?? Date.now)

  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('X-Frame-Options', 'DENY')
    c.header('Referrer-Policy', 'no-referrer')
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    )
    if (deps.secureCookies === true) {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    }
  })

  if (deps.allowedOrigin !== undefined) {
    app.use(
      '/api/*',
      cors({
        origin: deps.allowedOrigin,
        credentials: true,
        allowHeaders: ['Content-Type'],
        allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      }),
    )
  }

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: deps.requestMaxBytes ?? 20 * 1024 * 1024,
      onError: (c) =>
        c.json(
          { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' } },
          413,
        ),
    }),
  )

  if (rateLimiter !== undefined) {
    app.use('/api/*', async (c, next) => {
      if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method)) {
        await next()
        return
      }
      const forwardedFor = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
      let directAddress = 'unknown'
      try {
        directAddress = getConnInfo(c).remote.address ?? 'unknown'
      } catch {
        // app.request() and non-Node adapters may not expose connection info.
      }
      const ip =
        deps.trustProxy === true
          ? forwardedFor || c.req.header('cf-connecting-ip') || directAddress
          : directAddress
      const path = new URL(c.req.url).pathname
      const override = deps.rateLimit?.overrides?.[`${c.req.method}:${path}`]
      const decision = rateLimiter.check(`${ip}:${c.req.method}:${path}`, override)
      if (!decision.ok) {
        c.header('Retry-After', String(decision.retryAfterSeconds))
        return c.json(
          { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again soon.' } },
          429,
        )
      }
      await next()
    })
  }

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      projectSchemaVersion: CURRENT_SCHEMA_VERSION,
      accessMode: resolveAccessMode(deps),
    }),
  )
  app.get('/uploads/*', (c) => {
    const bytes = deps.imageStore?.readPublishedImage(new URL(c.req.url).pathname) ?? null
    if (bytes === null) return c.body(null, 404)
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  })
  app.route('/api', accountRoutes(deps))
  app.route('/api', aiRoutes(deps))
  app.route('/api', inviteRoutes(deps))
  app.route('/api', publishRoutes(deps))
  app.route('/api', syncRoutes(deps))
  app.route('/api', moderationRoutes(deps))
  app.route('/api', reactionsRoutes(deps))
  app.route('/api', contestRoutes(deps))
  app.route('/api', profileRoutes(deps))
  app.route('/', seoRoutes(deps))
  app.route('/', shareRoutes(deps))

  return app
}

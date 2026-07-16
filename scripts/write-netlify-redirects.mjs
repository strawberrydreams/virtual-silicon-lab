import { writeFileSync } from 'node:fs'
import process from 'node:process'
import { URL } from 'node:url'

function normalizedOrigin(value) {
  if (!value) return null
  const url = new URL(value)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('VSL_NETLIFY_PROXY_ORIGIN must be an http(s) URL.')
  }
  return url.toString().replace(/\/$/, '')
}

const origin = normalizedOrigin(process.env.VSL_NETLIFY_PROXY_ORIGIN)
if (process.env.NETLIFY === 'true' && origin === null) {
  throw new Error('VSL_NETLIFY_PROXY_ORIGIN is required for Netlify deploys.')
}
const proxyRules = origin
  ? [
      `/api/*  ${origin}/api/:splat  200`,
      `/s/*  ${origin}/s/:splat  200`,
      `/uploads/*  ${origin}/uploads/:splat  200`,
    ]
  : []

writeFileSync('dist/_redirects', [...proxyRules, '/*  /index.html  200', ''].join('\n'))

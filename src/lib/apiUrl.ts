type ViteImportMeta = ImportMeta & { env?: { VITE_API_BASE_URL?: string } }

export class ApiServerUnreachableError extends Error {
  constructor() {
    super('Share server is unreachable.')
    this.name = 'ApiServerUnreachableError'
  }
}

function configuredApiBase(): string {
  return (import.meta as ViteImportMeta).env?.VITE_API_BASE_URL?.trim() ?? ''
}

export function resolveApiUrl(path: string, base = configuredApiBase()): string {
  if (/^https?:\/\//i.test(path) || base === '') return path
  return `${base.replace(/\/$/, '')}/${path.replace(/^\//, '')}`
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const configuredBase = configuredApiBase()
  const url = resolveApiUrl(path, configuredBase)
  const requestInit = configuredBase === '' ? init : { ...init, credentials: 'include' as const }
  let response: Response
  try {
    response = requestInit === undefined ? await fetch(url) : await fetch(url, requestInit)
  } catch {
    throw new ApiServerUnreachableError()
  }
  if ([502, 503, 504].includes(response.status)) throw new ApiServerUnreachableError()
  if (
    path.startsWith('/api/') &&
    response.ok &&
    response.headers.get('content-type')?.includes('text/html')
  ) {
    throw new ApiServerUnreachableError()
  }
  return response
}

import 'server-only'
import { cookies } from 'next/headers'

/**
 * First-party attribution storage.
 *
 * The browser posts click ids and UTM parameters to /api/attribution after the visitor accepts cookies.
 * The server stores them in a cookie it sets itself, so Safari does not shorten the lifetime.
 * At order time the server reads the cookie and passes the values to the tracking webhook.
 */

export const ATTRIBUTION_COOKIE = 'sf_attr'

const CLICK_KEYS = ['gclid', 'gbraid', 'wbraid'] as const
const KEYS = [...CLICK_KEYS, 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'landing', 'referrer'] as const

export type Attribution = Partial<Record<(typeof KEYS)[number], string>>

const MAX_AGE_SECONDS = 90 * 24 * 60 * 60

function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  // Remove control characters and limit the length.
  const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200)
  return text || undefined
}

function parse(raw: string | undefined): Attribution {
  if (!raw) return {}
  try {
    const data = JSON.parse(decodeURIComponent(raw)) as Record<string, unknown>
    const result: Attribution = {}
    for (const key of KEYS) {
      const value = clean(data[key])
      if (value) result[key] = value
    }
    return result
  } catch {
    return {}
  }
}

export async function readAttribution(): Promise<Attribution> {
  return parse((await cookies()).get(ATTRIBUTION_COOKIE)?.value)
}

/** A new ad click replaces the stored values (last click). Otherwise the first touch stays. */
export async function mergeAttribution(input: Record<string, unknown>): Promise<void> {
  const jar = await cookies()
  const current = parse(jar.get(ATTRIBUTION_COOKIE)?.value)

  const incoming: Attribution = {}
  for (const key of KEYS) {
    const value = clean(input[key])
    if (value) incoming[key] = value
  }

  const hasNewClick = CLICK_KEYS.some(key => incoming[key])
  const next = hasNewClick || Object.keys(current).length === 0 ? incoming : current
  if (Object.keys(next).length === 0) return

  jar.set(ATTRIBUTION_COOKIE, encodeURIComponent(JSON.stringify(next)), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE_SECONDS
  })
}

/** Ids from the Google cookies on this domain. They exist only after the visitor accepted cookies. */
export async function readGoogleIds(): Promise<{ clientId?: string; gclAw?: string }> {
  const jar = await cookies()
  const clientId = jar.get('_ga')?.value.match(/^GA\d+\.\d+\.(\d+\.\d+)$/)?.[1]
  const gclAw = jar.get('_gcl_aw')?.value.split('.').slice(2).join('.') || undefined
  return { clientId, gclAw }
}

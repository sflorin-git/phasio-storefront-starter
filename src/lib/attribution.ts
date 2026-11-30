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

export const CLICK_ID_MAX_LENGTH = 200
export const VALUE_MAX_LENGTH = 100
/** Browsers drop a cookie above 4096 bytes. Next.js percent-encodes the value, which can make it much longer. */
export const COOKIE_MAX_BYTES = 3800
/** Removed in this order when the encoded value is too long. Click ids are never removed. */
const DROP_ORDER = ['utm_content', 'utm_term', 'referrer', 'landing', 'utm_campaign', 'utm_medium', 'utm_source'] as const

function clean(key: (typeof KEYS)[number], value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const isClick = (CLICK_KEYS as readonly string[]).includes(key)
  const text = isClick
    ? value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, CLICK_ID_MAX_LENGTH)
    : value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, VALUE_MAX_LENGTH)
  return text || undefined
}

/** Keeps the known keys, with clean values. */
export function sanitize(data: Record<string, unknown>): Attribution {
  const result: Attribution = {}
  for (const key of KEYS) {
    const value = clean(key, data[key])
    if (value) result[key] = value
  }
  return result
}

function parse(raw: string | undefined): Attribution {
  if (!raw) return {}
  // Next.js decodes the cookie value. Older cookies were encoded twice, so try one more decode.
  for (const text of [raw, safeDecode(raw)]) {
    try {
      const data = JSON.parse(text) as unknown
      if (data && typeof data === 'object' && !Array.isArray(data)) return sanitize(data as Record<string, unknown>)
    } catch {
      // Try the next form.
    }
  }
  return {}
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * A new ad click replaces the stored values (last click). Otherwise the first touch stays.
 * Returns null when nothing must be written.
 */
export function mergeValues(current: Attribution, input: Record<string, unknown>): Attribution | null {
  const incoming = sanitize(input)
  const hasNewClick = CLICK_KEYS.some(key => incoming[key])
  if (!hasNewClick && Object.keys(current).length > 0) return null
  return Object.keys(incoming).length > 0 ? fit(incoming) : null
}

const encodedLength = (value: Attribution) => ATTRIBUTION_COOKIE.length + 1 + encodeURIComponent(JSON.stringify(value)).length

function fit(value: Attribution): Attribution {
  const result = { ...value }
  for (const key of DROP_ORDER) {
    if (encodedLength(result) <= COOKIE_MAX_BYTES) break
    delete result[key]
  }
  return result
}

export async function readAttribution(): Promise<Attribution> {
  return parse((await cookies()).get(ATTRIBUTION_COOKIE)?.value)
}

export async function mergeAttribution(input: Record<string, unknown>): Promise<void> {
  const jar = await cookies()
  const next = mergeValues(parse(jar.get(ATTRIBUTION_COOKIE)?.value), input)
  if (!next) return

  // Next.js percent-encodes the value, so JSON can go in as it is.
  jar.set(ATTRIBUTION_COOKIE, JSON.stringify(next), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE_SECONDS
  })
}

/** Removes the stored attribution, for example when the visitor withdraws consent. */
export async function clearAttribution(): Promise<void> {
  ;(await cookies()).delete(ATTRIBUTION_COOKIE)
}

/** Ids from the Google cookies on this domain. They exist only after the visitor accepted cookies. */
export async function readGoogleIds(): Promise<{ clientId?: string; gclAw?: string }> {
  const jar = await cookies()
  const clientId = jar.get('_ga')?.value.match(/^GA\d+\.\d+\.(\d+\.\d+)$/)?.[1]
  const gclAw = jar.get('_gcl_aw')?.value.split('.').slice(2).join('.') || undefined
  return { clientId, gclAw }
}

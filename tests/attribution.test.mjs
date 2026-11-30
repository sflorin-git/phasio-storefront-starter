import { beforeEach, describe, expect, mock, test } from 'bun:test'

const jar = new Map()

mock.module('server-only', () => ({}))
mock.module('next/headers', () => ({
  cookies: async () => ({
    get: name => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name, value) => jar.set(name, value),
    delete: name => jar.delete(name)
  })
}))

const { ATTRIBUTION_COOKIE, CLICK_ID_MAX_LENGTH, VALUE_MAX_LENGTH, mergeAttribution, mergeValues, readAttribution, sanitize } =
  await import('../src/lib/attribution.ts')

beforeEach(() => jar.clear())

describe('mergeValues', () => {
  test('the first touch is stored when nothing is stored yet', () => {
    expect(mergeValues({}, { utm_source: 'newsletter', landing: '/' })).toEqual({ utm_source: 'newsletter', landing: '/' })
  })

  test('a new click id replaces all stored values', () => {
    const current = { gclid: 'old', utm_source: 'google', utm_campaign: 'spring', landing: '/old' }
    expect(mergeValues(current, { gbraid: 'new-braid', landing: '/new' })).toEqual({ gbraid: 'new-braid', landing: '/new' })
  })

  test('without a click id the first touch stays', () => {
    const current = { gclid: 'first', utm_source: 'google' }
    expect(mergeValues(current, { utm_source: 'newsletter', utm_campaign: 'autumn', landing: '/x' })).toBeNull()
  })

  test('a visit without any values writes nothing', () => {
    expect(mergeValues({}, {})).toBeNull()
    expect(mergeValues({}, { gclid: '   ', unknown: 'x' })).toBeNull()
  })
})

describe('sanitize', () => {
  test('drops unknown keys and values that are not strings', () => {
    expect(sanitize({ gclid: 'abc', evil: 'x', utm_source: 42, utm_medium: null, utm_term: ['a'] })).toEqual({ gclid: 'abc' })
  })

  test('removes control characters and surrounding spaces', () => {
    expect(sanitize({ utm_campaign: '  spring\u0000\n sale\u007f ' })).toEqual({ utm_campaign: 'spring sale' })
  })

  test('keeps only URL-safe base64 characters in click ids', () => {
    expect(sanitize({ gclid: 'Cj0KCQ_a-b<script>"; x=1' })).toEqual({ gclid: 'Cj0KCQ_a-bscriptx1' })
  })

  test('limits the length of click ids and other values', () => {
    const result = sanitize({ gclid: 'a'.repeat(500), utm_content: 'b'.repeat(500) })
    expect(result.gclid).toHaveLength(CLICK_ID_MAX_LENGTH)
    expect(result.utm_content).toHaveLength(VALUE_MAX_LENGTH)
  })
})

describe('cookie', () => {
  test('stores, reads back, and keeps the first touch', async () => {
    await mergeAttribution({ gclid: 'click-1', utm_source: 'google' })
    await mergeAttribution({ utm_source: 'newsletter' })
    expect(await readAttribution()).toEqual({ gclid: 'click-1', utm_source: 'google' })
  })

  test('reads a cookie that an older version encoded twice', async () => {
    jar.set(ATTRIBUTION_COOKIE, encodeURIComponent(JSON.stringify({ gclid: 'legacy' })))
    expect(await readAttribution()).toEqual({ gclid: 'legacy' })
  })

  test('ignores a damaged cookie', async () => {
    jar.set(ATTRIBUTION_COOKIE, '{not json')
    expect(await readAttribution()).toEqual({})
  })

  test('the largest possible value stays below the browser limit after encoding', async () => {
    const worst = '"'.repeat(1000)
    await mergeAttribution({
      gclid: 'a'.repeat(1000), gbraid: 'b'.repeat(1000), wbraid: 'c'.repeat(1000),
      utm_source: worst, utm_medium: worst, utm_campaign: worst, utm_term: worst, utm_content: worst, landing: worst, referrer: worst
    })
    // Next.js writes the value with encodeURIComponent.
    const header = `${ATTRIBUTION_COOKIE}=${encodeURIComponent(jar.get(ATTRIBUTION_COOKIE))}`
    expect(header.length).toBeLessThan(4096)
    // The click ids are kept; the least important values are removed first.
    const stored = await readAttribution()
    expect(stored.gclid).toHaveLength(CLICK_ID_MAX_LENGTH)
    expect(stored.utm_content).toBeUndefined()
  })

  test('normal values are not trimmed by the size limit', () => {
    const input = { gclid: 'Cj0KCQiA'.repeat(12), utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'sv-3d-print', utm_term: '3d utskrift', utm_content: 'ad-1', landing: '/', referrer: 'www.google.com' }
    expect(mergeValues({}, input)).toEqual(input)
  })
})

import { beforeEach, expect, mock, test } from 'bun:test'

const jar = new Map()
let scheduled = []
let requests = []

mock.module('server-only', () => ({}))
mock.module('next/headers', () => ({
  cookies: async () => ({ get: name => (jar.has(name) ? { value: jar.get(name) } : undefined) })
}))
mock.module('next/server', () => ({ after: callback => { scheduled.push(callback) } }))

globalThis.fetch = async (url, init) => {
  requests.push({ url, init })
  return new Response(null, { status: 200 })
}

const { notifyTracking } = await import('../src/lib/track-order.ts')

beforeEach(() => {
  jar.clear()
  scheduled = []
  requests = []
  delete process.env.TRACKING_WEBHOOK_URL
  delete process.env.TRACKING_WEBHOOK_SECRET
})

test('does nothing without a webhook URL', async () => {
  await notifyTracking({ event: 'order_created', orderId: 1 })
  expect(scheduled).toHaveLength(0)
})

test('sends the order, the attribution and the Google ids after the response', async () => {
  process.env.TRACKING_WEBHOOK_URL = 'https://hooks.example/track'
  process.env.TRACKING_WEBHOOK_SECRET = 'test-secret'
  jar.set('sf_attr', JSON.stringify({ gclid: 'click-1', utm_source: 'google' }))
  jar.set('_ga', 'GA1.1.123456789.1700000000')
  jar.set('_gcl_aw', 'GCL.1700000000.click-1')

  await notifyTracking({ event: 'order_created', orderId: 4711, value: 120, currency: 'SEK', leadRequested: false })
  expect(requests).toHaveLength(0)

  await scheduled[0]()
  expect(requests).toHaveLength(1)
  const { url, init } = requests[0]
  expect(url).toBe('https://hooks.example/track')
  expect(init.headers['X-Tracking-Secret']).toBe('test-secret')
  expect(JSON.parse(init.body)).toMatchObject({
    event: 'order_created',
    orderId: 4711,
    value: 120,
    currency: 'SEK',
    leadRequested: false,
    attribution: { gclid: 'click-1', utm_source: 'google' },
    google: { clientId: '123456789.1700000000', gclAw: 'click-1' }
  })
})

test('a failing webhook does not throw', async () => {
  process.env.TRACKING_WEBHOOK_URL = 'https://hooks.example/track'
  globalThis.fetch = async () => { throw new Error('offline') }
  const warn = console.warn
  console.warn = () => {}
  try {
    await notifyTracking({ event: 'order_paid', orderId: 1, method: 'invoice' })
    await expect(scheduled[0]()).resolves.toBeUndefined()
  } finally {
    console.warn = warn
  }
})

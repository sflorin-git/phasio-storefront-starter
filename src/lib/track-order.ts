import 'server-only'
import { after } from 'next/server'
import { readAttribution, readGoogleIds } from './attribution'

type OrderEvent = {
  event: 'order_created' | 'order_paid'
  orderId: number
  value?: number
  currency?: string
  /** True when the manufacturer must review the quote (a lead, not a purchase). */
  leadRequested?: boolean
  method?: 'invoice' | 'purchase_order'
}

/**
 * Sends the order id together with the attribution to the tracking webhook (for example n8n).
 * The webhook joins this record with the Phasio webhook QUOTE_CONVERTED by order id.
 *
 * The cookies are read now, and the request is sent after the response (after() also runs when the
 * action redirects), so a slow webhook does not delay the customer. Tracking must never block an
 * order, so errors are only logged.
 */
export async function notifyTracking(data: OrderEvent): Promise<void> {
  const url = process.env.TRACKING_WEBHOOK_URL
  if (!url) return

  let body: string
  try {
    const [attribution, google] = await Promise.all([readAttribution(), readGoogleIds()])
    body = JSON.stringify({ ...data, attribution, google, sentAt: new Date().toISOString() })
  } catch (error) {
    console.warn(`Tracking webhook skipped for ${data.event} ${data.orderId}:`, error)
    return
  }

  const secret = process.env.TRACKING_WEBHOOK_SECRET
  after(async () => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(secret ? { 'X-Tracking-Secret': secret } : {}) },
        body,
        signal: AbortSignal.timeout(5000)
      })
      if (!response.ok) console.warn(`Tracking webhook returned ${response.status} for ${data.event} ${data.orderId}`)
    } catch (error) {
      console.warn(`Tracking webhook failed for ${data.event} ${data.orderId}:`, error)
    }
  })
}

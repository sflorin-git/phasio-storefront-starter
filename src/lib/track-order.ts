import 'server-only'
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
 * Tracking must never block an order, so errors are ignored.
 */
export async function notifyTracking(data: OrderEvent): Promise<void> {
  const url = process.env.TRACKING_WEBHOOK_URL
  if (!url) return

  try {
    const [attribution, google] = await Promise.all([readAttribution(), readGoogleIds()])
    const secret = process.env.TRACKING_WEBHOOK_SECRET
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(secret ? { 'X-Tracking-Secret': secret } : {}) },
      body: JSON.stringify({ ...data, attribution, google, sentAt: new Date().toISOString() }),
      signal: AbortSignal.timeout(3000)
    })
  } catch {
    // Ignored on purpose.
  }
}

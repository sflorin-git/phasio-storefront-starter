'use client'

import { useEffect, useState } from 'react'

declare global {
  interface Window {
    dataLayer?: unknown[]
  }
}

type Params = Record<string, unknown>

const CONSENT_KEY = 'sf_consent'
const ATTRIBUTION_SENT_KEY = 'sf_attr_sent'
const ATTRIBUTION_PARAMS = ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']

const DENIED = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' }
const GRANTED = { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' }

function dataLayer(): unknown[] {
  window.dataLayer = window.dataLayer ?? []
  return window.dataLayer
}

// gtag.js and GTM expect the arguments object in the data layer, not an array.
const gtag = function () {
  // eslint-disable-next-line prefer-rest-params
  dataLayer().push(arguments)
} as (...args: unknown[]) => void

/** Pushes an event to the data layer. The ecommerce object is cleared first, as GTM requires. */
export function pushEvent(event: string, params: Params = {}) {
  if ('ecommerce' in params) dataLayer().push({ ecommerce: null })
  dataLayer().push({ event, ...params })
}

let gtmLoaded = false

function loadGtm(id: string) {
  // React runs effects twice in development. Load the container one time only.
  if (gtmLoaded) return
  gtmLoaded = true
  dataLayer().push({ 'gtm.start': Date.now(), event: 'gtm.js' })
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtm.js?id=${id}`
  document.head.appendChild(script)
}

/**
 * The address and referrer of the first page in this page load. Kept in memory only (no storage before
 * consent), so that a visitor who accepts after a client-side navigation still sends the gclid of the ad click.
 */
let entry: { href: string; referrer: string } | null = null

/** Sends click ids and UTM parameters to the server, which stores them in a first-party cookie. */
function captureAttribution() {
  const url = new URL(entry?.href ?? window.location.href)
  const referrerText = entry?.referrer ?? document.referrer
  const body: Record<string, string> = {}
  for (const key of ATTRIBUTION_PARAMS) {
    const value = url.searchParams.get(key)
    if (value) body[key] = value
  }

  // Without parameters, send the landing page once per session (first touch).
  const hasParameters = Object.keys(body).length > 0
  try {
    if (!hasParameters && sessionStorage.getItem(ATTRIBUTION_SENT_KEY)) return
    sessionStorage.setItem(ATTRIBUTION_SENT_KEY, '1')
  } catch {
    // Storage can be blocked. Send anyway.
  }

  body.landing = url.pathname
  if (referrerText) {
    try {
      const referrer = new URL(referrerText)
      if (referrer.hostname !== url.hostname) body.referrer = referrer.hostname
    } catch {
      // An invalid referrer is ignored.
    }
  }

  void fetch('/api/attribution', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true
  })
}

/**
 * Consent Mode v2 (all storage denied by default), the GTM container, and a small consent banner.
 * Replace the banner with a CMP later: it only has to call the same gtag consent update.
 */
export function Tracking({ gtmId }: { gtmId?: string }) {
  const [choice, setChoice] = useState<'granted' | 'denied' | 'unset' | null>(null)

  useEffect(() => {
    entry ??= { href: window.location.href, referrer: document.referrer }
    gtag('consent', 'default', { ...DENIED, wait_for_update: 500 })

    let stored: string | null = null
    try {
      stored = localStorage.getItem(CONSENT_KEY)
    } catch {
      // Storage can be blocked. The banner shows again on the next page.
    }
    if (stored === 'granted') {
      gtag('consent', 'update', GRANTED)
      captureAttribution()
    }
    setChoice(stored === 'granted' || stored === 'denied' ? stored : 'unset')

    if (gtmId && /^GTM-[A-Z0-9]+$/.test(gtmId)) loadGtm(gtmId)
  }, [gtmId])

  function decide(value: 'granted' | 'denied') {
    try {
      localStorage.setItem(CONSENT_KEY, value)
    } catch {
      // Ignored: the choice then lasts for this page only.
    }
    if (value === 'granted') {
      gtag('consent', 'update', GRANTED)
      captureAttribution()
    } else {
      gtag('consent', 'update', DENIED)
      // Remove a cookie from an earlier consent. A CMP must do the same when consent is withdrawn.
      void fetch('/api/attribution', { method: 'DELETE', keepalive: true })
    }
    setChoice(value)
  }

  if (choice !== 'unset') return null
  return (
    <div className="consent" role="dialog" aria-label="Cookies">
      <p>We use cookies to measure how this store is used and which ads lead to quotes.</p>
      <button onClick={() => decide('granted')}>Accept</button>
      <button className="secondary" onClick={() => decide('denied')}>Decline</button>
    </div>
  )
}

/**
 * Pushes one event when it first renders. The key keeps a page refresh from counting it twice.
 * clearParam removes a query parameter (for example paid=1) from the address afterwards, so that a
 * bookmark or a shared link does not send the event again from a different browser.
 */
export function TrackOnce({
  event,
  once,
  ecommerce,
  params,
  clearParam
}: {
  event: string
  once: string
  ecommerce?: Params
  params?: Params
  clearParam?: string
}) {
  useEffect(() => {
    const key = `sf_tracked_${once}`
    let seen = false
    try {
      seen = Boolean(localStorage.getItem(key))
      if (!seen) localStorage.setItem(key, '1')
    } catch {
      // Storage can be blocked. The event is sent without a duplicate check.
    }
    if (!seen) pushEvent(event, { ...params, ...(ecommerce ? { ecommerce } : {}) })

    if (clearParam) {
      const url = new URL(window.location.href)
      if (url.searchParams.has(clearParam)) {
        url.searchParams.delete(clearParam)
        window.history.replaceState(null, '', url)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}

import { NextResponse } from 'next/server'
import { clearAttribution, mergeAttribution } from '@/lib/attribution'

/** Stores click ids and UTM parameters in a first-party cookie. The browser calls this after consent. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return new NextResponse(null, { status: 400 })

  await mergeAttribution(body as Record<string, unknown>)
  return new NextResponse(null, { status: 204 })
}

/** Removes the cookie. The browser calls this when the visitor declines or withdraws consent. */
export async function DELETE() {
  await clearAttribution()
  return new NextResponse(null, { status: 204 })
}

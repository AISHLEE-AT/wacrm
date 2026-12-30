import crypto from 'crypto'

/**
 * Meta Conversions API (CAPI) Client
 *
 * Server-side event tracking for student signups, leads, course purchases,
 * and WhatsApp conversations without relying on client-side cookies or ad blockers.
 *
 * Meta Graph API Version: v21.0
 * Reference: https://developers.facebook.com/docs/marketing-api/conversions-api
 */

const META_API_VERSION = 'v21.0'
const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`

export type MetaActionSource =
  | 'website'
  | 'app'
  | 'chat'
  | 'email'
  | 'phone_call'
  | 'system_generated'
  | 'other'

export interface MetaUserData {
  /** Unhashed email — will be normalized & SHA-256 hashed automatically */
  email?: string
  /** Unhashed phone number (E.164 preferred) — normalized & SHA-256 hashed */
  phone?: string
  /** First name — normalized & hashed */
  firstName?: string
  /** Last name — normalized & hashed */
  lastName?: string
  /** Client IP address from incoming HTTP request headers */
  clientIpAddress?: string
  /** Client User-Agent from incoming HTTP request headers */
  clientUserAgent?: string
  /** Facebook browser cookie (_fbp) */
  fbp?: string
  /** Facebook click ID cookie (_fbc) */
  fbc?: string
  /** External user ID (e.g. Supabase User UUID) — hashed */
  externalId?: string
}

export interface MetaCustomData {
  value?: number
  currency?: string
  content_name?: string
  content_category?: string
  content_ids?: string[]
  content_type?: 'product' | 'course' | 'subscription'
  order_id?: string
  status?: string
  num_items?: number
  [key: string]: unknown
}

export interface MetaConversionEvent {
  /** Standard event name (e.g., 'Lead', 'CompleteRegistration', 'Purchase') or custom name */
  event_name:
    | 'CompleteRegistration'
    | 'Lead'
    | 'Purchase'
    | 'InitiateCheckout'
    | 'ViewContent'
    | 'Contact'
    | 'Subscribe'
    | string
  /** Unix timestamp in seconds (defaults to current time if omitted) */
  event_time?: number
  /** Unique ID used to deduplicate server and browser Pixel events */
  event_id?: string
  /** URL where the conversion occurred */
  event_source_url?: string
  /** Where the conversion took place (defaults to 'chat' for WhatsApp or 'website') */
  action_source?: MetaActionSource
  /** Customer identity data for matching */
  user_data: MetaUserData
  /** Event metadata like price, currency, course ID */
  custom_data?: MetaCustomData
  /** Flag indicating data processing options (e.g. LDU for California) */
  data_processing_options?: string[]
  data_processing_options_country?: number
  data_processing_options_state?: number
}

export interface SendConversionEventsArgs {
  pixelId: string
  accessToken: string
  events: MetaConversionEvent[]
  /** Optional Meta test event code found in Events Manager -> Test Events */
  testEventCode?: string
}

/**
 * SHA-256 hash helper matching Meta's privacy requirements.
 */
export function hashField(value: string | undefined): string | undefined {
  if (!value) return undefined
  const cleaned = value.trim().toLowerCase()
  if (!cleaned) return undefined
  return crypto.createHash('sha256').update(cleaned).digest('hex')
}

/**
 * Clean phone number for Meta hashing: digits only, country code included.
 */
export function hashPhone(phone: string | undefined): string | undefined {
  if (!phone) return undefined
  // Keep only digits
  const digitsOnly = phone.replace(/\D/g, '')
  if (!digitsOnly) return undefined
  return crypto.createHash('sha256').update(digitsOnly).digest('hex')
}

/**
 * Transform raw user data to Meta's hashed payload format.
 */
export function formatUserData(user: MetaUserData): Record<string, unknown> {
  const result: Record<string, unknown> = {}

  if (user.email) {
    const hashed = hashField(user.email)
    if (hashed) result.em = [hashed]
  }
  if (user.phone) {
    const hashed = hashPhone(user.phone)
    if (hashed) result.ph = [hashed]
  }
  if (user.firstName) {
    const hashed = hashField(user.firstName)
    if (hashed) result.fn = [hashed]
  }
  if (user.lastName) {
    const hashed = hashField(user.lastName)
    if (hashed) result.ln = [hashed]
  }
  if (user.externalId) {
    const hashed = hashField(user.externalId)
    if (hashed) result.external_id = [hashed]
  }
  if (user.clientIpAddress) {
    result.client_ip_address = user.clientIpAddress
  }
  if (user.clientUserAgent) {
    result.client_user_agent = user.clientUserAgent
  }
  if (user.fbp) {
    result.fbp = user.fbp
  }
  if (user.fbc) {
    result.fbc = user.fbc
  }

  return result
}

/**
 * Send conversion events to Meta Conversions API (CAPI).
 */
export async function sendMetaConversionEvents(
  args: SendConversionEventsArgs
): Promise<{ events_received: number; fbtrace_id?: string }> {
  const { pixelId, accessToken, events, testEventCode } = args

  if (!pixelId) {
    throw new Error('sendMetaConversionEvents requires a pixelId / datasetId')
  }
  if (!accessToken) {
    throw new Error('sendMetaConversionEvents requires an accessToken')
  }
  if (!events || events.length === 0) {
    throw new Error('sendMetaConversionEvents requires at least one event')
  }

  const nowSeconds = Math.floor(Date.now() / 1000)

  const formattedEvents = events.map((ev) => ({
    event_name: ev.event_name,
    event_time: ev.event_time || nowSeconds,
    event_id: ev.event_id,
    event_source_url: ev.event_source_url,
    action_source: ev.action_source || 'website',
    user_data: formatUserData(ev.user_data),
    ...(ev.custom_data ? { custom_data: ev.custom_data } : {}),
    ...(ev.data_processing_options
      ? {
          data_processing_options: ev.data_processing_options,
          data_processing_options_country: ev.data_processing_options_country ?? 0,
          data_processing_options_state: ev.data_processing_options_state ?? 0,
        }
      : {}),
  }))

  const bodyPayload: Record<string, unknown> = {
    data: formattedEvents,
  }

  if (testEventCode) {
    bodyPayload.test_event_code = testEventCode
  }

  const url = `${META_API_BASE}/${pixelId}/events`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(bodyPayload),
  })

  if (!response.ok) {
    let errorMsg = `Meta Conversions API returned ${response.status}`
    try {
      const errJson = await response.json()
      if (errJson?.error?.message) {
        errorMsg = errJson.error.message
      }
    } catch {
      // Keep default error
    }
    throw new Error(errorMsg)
  }

  const data = await response.json()
  return {
    events_received: data.events_received ?? events.length,
    fbtrace_id: data.fbtrace_id,
  }
}

/**
 * Convenience helper to track a single event from anywhere in SuprO / WACRM.
 */
export async function trackMetaEvent(
  pixelId: string,
  accessToken: string,
  event: MetaConversionEvent,
  testEventCode?: string
) {
  return sendMetaConversionEvents({
    pixelId,
    accessToken,
    events: [event],
    testEventCode,
  })
}

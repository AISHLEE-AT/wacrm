import { describe, expect, it, vi } from 'vitest'
import {
  hashField,
  hashPhone,
  formatUserData,
  sendMetaConversionEvents,
} from './conversions-api'

describe('Meta Conversions API (CAPI) — hashing & payload formatting', () => {
  it('normalizes and hashes emails with SHA-256', () => {
    const raw = '  Student.Test@Example.COM  '
    const hashed = hashField(raw)
    // sha256 of 'student.test@example.com'
    expect(hashed).toBe(
      '6d53fb5ff66ff1cfadf05d260bf0f72dbc48387d4d36ec50002edc07c633e8f3'
    )
  })

  it('normalizes and hashes phone numbers by stripping non-digit chars', () => {
    const raw = '+91 (987) 654-3210'
    const hashed = hashPhone(raw)
    // sha256 of '919876543210'
    expect(hashed).toBe(
      '92b5072176e723878b5e06ff3ca61898e4eb74e8c46642a0f2db800b17364ab0'
    )
  })

  it('formats user data correctly for Meta payload', () => {
    const formatted = formatUserData({
      email: 'user@supro.ai',
      phone: '+919999999999',
      firstName: 'Rahul',
      clientIpAddress: '103.21.244.2',
      clientUserAgent: 'Mozilla/5.0 Android',
      fbp: 'fb.1.12345678.123',
    })

    expect(formatted.em).toBeDefined()
    expect(Array.isArray(formatted.em)).toBe(true)
    expect(formatted.ph).toBeDefined()
    expect(formatted.fn).toBeDefined()
    expect(formatted.client_ip_address).toBe('103.21.244.2')
    expect(formatted.client_user_agent).toBe('Mozilla/5.0 Android')
    expect(formatted.fbp).toBe('fb.1.12345678.123')
  })

  it('dispatches conversion events payload to graph.facebook.com', async () => {
    let capturedUrl = ''
    let capturedBody: any = null

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        capturedUrl = url
        capturedBody = JSON.parse(String(init.body))
        return new Response(
          JSON.stringify({ events_received: 1, fbtrace_id: 'trace_123' }),
          { status: 200 }
        )
      })
    )

    const result = await sendMetaConversionEvents({
      pixelId: 'pixel_999',
      accessToken: 'token_secret',
      testEventCode: 'TEST9999',
      events: [
        {
          event_name: 'Purchase',
          action_source: 'chat',
          user_data: {
            email: 'student@supro.ai',
            phone: '+919876543210',
          },
          custom_data: {
            currency: 'INR',
            value: 999,
            content_name: 'TNPSC Group 2 Foundation Course',
          },
        },
      ],
    })

    expect(result.events_received).toBe(1)
    expect(capturedUrl).toContain('/pixel_999/events')
    expect(capturedBody.test_event_code).toBe('TEST9999')
    expect(capturedBody.data[0].event_name).toBe('Purchase')
    expect(capturedBody.data[0].action_source).toBe('chat')
    expect(capturedBody.data[0].custom_data.value).toBe(999)
  })
})

import type { EcospendWebhookData } from '@src/models/ecospend/webhooks/ecospend-webhook.class'

import { EventValue } from '@src/types/ecospend/webhooks/event-value'
import { RecordType } from '@src/types/ecospend/webhooks/record-type'
import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { mockConfig } = vi.hoisted(() => ({
  mockConfig: {
    API: { BASE_URL: 'https://api.test:4242', PATHS: { WEBHOOKS: '/webhooks' } },
    STUBS: { WEBHOOK_SIGNING_SECRET: 'test-secret' } // pragma: allowlist secret
  }
}))

vi.mock('@src/config/app', () => ({ default: mockConfig }))

const { webhookClient } = await import('@src/clients/stubs/webhook.client')

const webhook: EcospendWebhookData = {
  consent_id: 'test-consent-id',
  event_id: 'f3b3c7a2-5d1e-4f7a-9c2b-8e6d4a1b0c9f',
  event_timestamp: '2026-12-08T14:42:54.880Z',
  event_value: EventValue.AUTHORISED,
  record_id: 'test-record-id',
  record_type: RecordType.CONSENT
}

describe('webhookClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('posts the signed webhook to the private API', async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 202 }))
    vi.stubGlobal('fetch', mockFetch)

    await webhookClient().send(webhook)

    const serialisedBody = JSON.stringify(webhook)
    const expectedSignature = createHmac('sha256', 'test-secret')
      .update(serialisedBody)
      .digest('hex')
    expect(mockFetch).toHaveBeenCalledWith('https://api.test:4242/webhooks', {
      body: serialisedBody,
      headers: { 'Content-Type': 'application/json', 'X-Signature': expectedSignature },
      method: 'POST'
    })
  })

  it('throws with the status code when the API rejects the webhook', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))

    await expect(webhookClient().send(webhook)).rejects.toThrow('HTTP 401')
  })
})

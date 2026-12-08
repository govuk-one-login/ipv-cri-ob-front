import type { EcospendWebhookData } from '@src/models/ecospend/webhooks/ecospend-webhook.class'

import { createHmac } from 'node:crypto'

import appConfig from '@src/config/app'

const webhookClient = () => ({
  send: async (body: EcospendWebhookData): Promise<void> => {
    const serialisedBody = JSON.stringify(body)
    const signature = createHmac('sha256', appConfig.STUBS.WEBHOOK_SIGNING_SECRET)
      .update(serialisedBody)
      .digest('hex')
    const response = await fetch(`${appConfig.API.BASE_URL}${appConfig.API.PATHS.WEBHOOKS}`, {
      method: 'POST',
      body: serialisedBody,
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': signature
      }
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
  }
})

export { webhookClient }

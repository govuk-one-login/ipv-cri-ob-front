import type { EventValue } from '@src/types/ecospend/webhooks/event-value'
import type { NextFunction, Request, Response } from 'express'
import type { ZodSafeParseResult } from 'zod'

import { webhookClient } from '@src/clients/stubs/webhook.client'
import { EcospendWebhookBuilder } from '@src/models/ecospend/webhooks/ecospend-webhook.class'
import { AccountEventValue, ConsentEventValue } from '@src/types/ecospend/webhooks/event-value'
import { RecordType } from '@src/types/ecospend/webhooks/record-type'
import { addFlash } from '@src/utils/flash'
import { LOGGER } from '@src/utils/logger'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

import paths from '@src/config/paths'

interface OutcomeOption<T = never> {
  text: string
  value: T
}

const consentOutcomeText: Record<ConsentEventValue, string> = {
  Authorized: 'Authorised',
  Canceled: 'Cancelled',
  Failed: 'Failed',
  Processed: 'Processed',
  Rejected: 'Rejected'
}

const accountOutcomeText: Record<AccountEventValue, string> = {
  Created: 'Created',
  Processed: 'Processed'
}

const toOptions = <T extends string>(text: Record<T, string>): OutcomeOption<T>[] =>
  (Object.entries(text) as [T, string][]).map(([value, text]) => ({ text, value }))

const consentOutcomeOptions = toOptions(consentOutcomeText)
const accountOutcomeOptions = toOptions(accountOutcomeText)

const withSelected = <T>(
  options: OutcomeOption<T>[],
  selected: unknown
): ({ selected: boolean } & OutcomeOption<T>)[] =>
  options.map((o) => ({ ...o, selected: o.value === selected }))

const ConsentBodySchema = z.object({
  consent: z.enum(ConsentEventValue)
})

const AccountBodySchema = z.object({
  account: z.enum(AccountEventValue)
})

const getOrCreateRecordID = (
  req: Request,
  consentID: string,
  type: 'account' | 'consent'
): string => {
  const key = `${type}RecordID` as const
  const existing = req.session.webhooksSent?.[consentID]?.[key]
  if (existing) return existing

  const newId = randomUUID()
  req.session.webhooksSent = {
    ...req.session.webhooksSent,
    [consentID]: { ...req.session.webhooksSent?.[consentID], [key]: newId }
  }
  return newId
}

const get = (req: Request, res: Response, _next: NextFunction) => {
  const consentID = req.session.consentID!
  const sessionID = req.session.id
  const sent = req.session.webhooksSent?.[consentID] ?? {}
  res.render('pages/stubs/index.njk', {
    accountOutcomeOptions: withSelected(accountOutcomeOptions, req.query['account']),
    consentID,
    consentOutcomeOptions: withSelected(consentOutcomeOptions, req.query['consent']),
    sentAccount: sent.account,
    sentConsent: sent.consent,
    sessionID
  })
}

const post = async (req: Request, res: Response, _next: NextFunction) => {
  const consentID = req.session.consentID!

  const consentResult = ConsentBodySchema.safeParse(req.body)
  const accountResult = AccountBodySchema.safeParse(req.body)

  let formVals: { eventValue: EventValue; recordType: RecordType } | undefined
  let recordID: string | undefined

  if (consentResult.success) {
    const eventValue = consentResult.data.consent
    const recordType =
      eventValue === 'Processed' ? RecordType.CONSENT_TRANSACTION : RecordType.CONSENT
    formVals = { eventValue, recordType }
    recordID = getOrCreateRecordID(req, consentID, 'consent')
  } else if (accountResult.success) {
    const eventValue = accountResult.data.account
    const recordType =
      eventValue === 'Processed' ? RecordType.ACCOUNT_TRANSACTION : RecordType.ACCOUNT
    formVals = { eventValue, recordType }
    recordID = getOrCreateRecordID(req, consentID, 'account')
  }

  if (!formVals || !recordID) {
    res.redirect(paths.steps.checkDetailsHolding)
    return
  }

  const webhook = EcospendWebhookBuilder.create()
    .setConsentID(consentID)
    .setEventID(randomUUID())
    .setEventValue(formVals.eventValue)
    .setEventTimestamp(new Date())
    .setRecordID(recordID)
    .setRecordType(formVals.recordType)
    .build()

  const WEBHOOK_LOGGER = LOGGER.child({
    component: 'ecospend-webhook-stub',
    consent_id: consentID,
    webhook_type: webhook.record_type
  })

  addFlash(req, {
    message: { content: JSON.stringify(webhook, null, 2), header: 'Webhook created' },
    type: 'info'
  })

  await webhookClient()
    .send(webhook)
    .then(() => {
      storeWebhookHistoryOnSession(req, consentID, consentResult)
      storeWebhookHistoryOnSession(req, consentID, accountResult)
      WEBHOOK_LOGGER.info('webhook send success')
      addFlash(req, {
        message: { header: 'Webhook send success' },
        type: 'success'
      })
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Unknown webhook error'
      WEBHOOK_LOGGER.error({ err }, 'webhook send failure')
      addFlash(req, {
        message: {
          content: message,
          header: 'Webhook send failure'
        },
        type: 'error'
      })
    })

  const searchParams = new URLSearchParams()
  if (req.query['consent']) {
    searchParams.set('consent', req.query['consent'] as string)
  }
  if (req.query['account']) {
    searchParams.set('account', req.query['account'] as string)
  }
  if (consentResult.success) {
    searchParams.set('consent', consentResult.data.consent)
  }
  if (accountResult.success) {
    searchParams.set('account', accountResult.data.account)
  }
  res.redirect(`${paths.stubs.webhook}?${searchParams.toString()}`)
}

const storeWebhookHistoryOnSession = (
  req: Request,
  consentID: string,
  result:
    | ZodSafeParseResult<z.infer<typeof AccountBodySchema>>
    | ZodSafeParseResult<z.infer<typeof ConsentBodySchema>>
) => {
  if (!result.success) return
  const { data } = result
  const webhooksSent = req.session.webhooksSent?.[consentID] ?? {}
  if ('consent' in data) {
    webhooksSent.consent = consentOutcomeText[data.consent]
  } else {
    webhooksSent.account = accountOutcomeText[data.account]
  }
  req.session.webhooksSent = { ...req.session.webhooksSent, [consentID]: webhooksSent }
}

export { get, post }

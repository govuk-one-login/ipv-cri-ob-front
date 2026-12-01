import type { NextFunction, Request, Response } from 'express'

import { describe, expect, it, vi } from 'vitest'

import paths from '@src/config/paths'

const { mockSend } = vi.hoisted(() => ({ mockSend: vi.fn().mockResolvedValue(undefined) }))
const { mockAddFlash } = vi.hoisted(() => ({ mockAddFlash: vi.fn() }))
const { mockChildLogger, mockLogger } = vi.hoisted(() => {
  const mockChildLogger = { error: vi.fn(), info: vi.fn() }
  return { mockChildLogger, mockLogger: { child: vi.fn().mockReturnValue(mockChildLogger) } }
})

vi.mock('@src/clients/stubs/webhook.client', () => ({
  webhookClient: () => ({ send: mockSend })
}))

vi.mock('@src/utils/flash', () => ({ addFlash: mockAddFlash }))
vi.mock('@src/utils/logger', () => ({ LOGGER: mockLogger }))

const { get, post } = await import('@src/controllers/stubs/webhook.controller')

describe('webhook stub controller', () => {
  describe('get', () => {
    it('renders the stub page with session data', () => {
      const render = vi.fn()
      const req = {
        query: {},
        session: { consentID: 'test-consent-id', id: 'test-session-id' }
      } as unknown as Request

      get(req, { render } as unknown as Response, vi.fn() as NextFunction)

      expect(render).toHaveBeenCalledWith(
        'pages/stubs/index.njk',
        expect.objectContaining({ consentID: 'test-consent-id', sessionID: 'test-session-id' })
      )
    })

    it('marks the previous outcome options as selected from query param', () => {
      const render = vi.fn()
      const req = {
        query: { account: 'Processed', consent: 'Canceled' },
        session: { consentID: 'test-consent-id', id: 'test-session-id' }
      } as unknown as Request

      get(req, { render } as unknown as Response, vi.fn() as NextFunction)

      expect(render).toHaveBeenCalledWith(
        'pages/stubs/index.njk',
        expect.objectContaining({
          accountOutcomeOptions: expect.arrayContaining([
            expect.objectContaining({ selected: false, text: 'Created', value: 'Created' }),
            expect.objectContaining({ selected: true, text: 'Processed', value: 'Processed' })
          ]) as object[],
          consentOutcomeOptions: expect.arrayContaining([
            expect.objectContaining({ selected: false, text: 'Authorised', value: 'Authorized' }),
            expect.objectContaining({ selected: true, text: 'Cancelled', value: 'Canceled' })
          ]) as object[]
        })
      )
    })

    it('includes sent webhook history from session', () => {
      const render = vi.fn()
      const req = {
        query: {},
        session: {
          consentID: 'test-consent-id',
          id: 'test-session-id',
          webhooksSent: { 'test-consent-id': { account: 'Created', consent: 'Authorised' } }
        }
      } as unknown as Request

      get(req, { render } as unknown as Response, vi.fn() as NextFunction)

      expect(render).toHaveBeenCalledWith(
        'pages/stubs/index.njk',
        expect.objectContaining({ sentAccount: 'Created', sentConsent: 'Authorised' })
      )
    })
  })

  describe('post', () => {
    it('redirects when body contains no valid webhook values', async () => {
      const redirect = vi.fn()
      const req = {
        body: {},
        query: {},
        session: { consentID: 'test-consent-id' }
      } as unknown as Request

      await post(req, { redirect } as unknown as Response, vi.fn() as NextFunction)

      expect(redirect).toHaveBeenCalledWith(paths.steps.checkDetailsHolding)
    })

    it('reuses existing recordId when already present in session', async () => {
      const existingRecordId = 'existing-record-id'
      const req = {
        axios: vi.fn(),
        body: { consent: 'Authorized' },
        query: {},
        session: {
          consentID: 'test-consent-id',
          webhooksSent: {
            'test-consent-id': { consentRecordId: existingRecordId }
          }
        }
      } as unknown as Request

      await post(req, { redirect: vi.fn() } as unknown as Response, vi.fn() as NextFunction)

      expect(req.session.webhooksSent?.['test-consent-id']?.consentRecordId).toBe(existingRecordId)
    })

    it.each([
      {
        body: { consent: 'Authorized' },
        query: { account: 'Created' },
        expectedRedirect: `${paths.stubs.webhook}?account=Created&consent=Authorized`,
        webhookType: 'Consent'
      },
      {
        body: { consent: 'Processed' },
        query: {},
        expectedRedirect: `${paths.stubs.webhook}?consent=Processed`,
        webhookType: 'ConsentTransaction'
      },
      {
        body: { account: 'Created' },
        query: { consent: 'Authorized' },
        expectedRedirect: `${paths.stubs.webhook}?consent=Authorized&account=Created`,
        webhookType: 'Account'
      },
      {
        body: { account: 'Processed' },
        query: {},
        expectedRedirect: `${paths.stubs.webhook}?account=Processed`,
        webhookType: 'AccountTransaction'
      }
    ])(
      'sends the webhook and redirects with the outcome as a query param',
      async ({ body, query, expectedRedirect, webhookType }) => {
        const redirect = vi.fn()
        const req = {
          axios: vi.fn(),
          body,
          query,
          session: { consentID: 'test-consent-id' }
        } as unknown as Request

        await post(req, { redirect } as unknown as Response, vi.fn() as NextFunction)

        expect(mockSend).toHaveBeenCalled()
        expect(mockLogger.child).toHaveBeenCalledWith(
          expect.objectContaining({
            component: 'ecospend-webhook-stub',
            consent_id: 'test-consent-id',
            webhook_type: webhookType
          })
        )
        expect(mockChildLogger.info).toHaveBeenCalledWith('webhook send success')
        expect(redirect).toHaveBeenCalledWith(expectedRedirect)
      }
    )

    it.each([
      { body: { consent: 'Authorized' }, expected: 'Authorised', key: 'consent' },
      { body: { account: 'Created' }, expected: 'Created', key: 'account' }
    ])(
      'stores $key webhook history on the session after a successful send',
      async ({ body, expected, key }) => {
        const req = {
          axios: vi.fn(),
          body,
          query: {},
          session: { consentID: 'test-consent-id' }
        } as unknown as Request

        await post(req, { redirect: vi.fn() } as unknown as Response, vi.fn() as NextFunction)

        expect(req.session.webhooksSent?.['test-consent-id']?.[key as 'account' | 'consent']).toBe(
          expected
        )
      }
    )

    it('adds an error flash when the webhook send fails', async () => {
      mockSend.mockRejectedValueOnce(new Error('Network error'))
      mockSend.mockRejectedValueOnce(new Error('HTTP 500'))

      const req = {
        body: { consent: 'Authorized' },
        query: {},
        session: { consentID: 'test-consent-id' }
      } as unknown as Request

      await post(req, { redirect: vi.fn() } as unknown as Response, vi.fn() as NextFunction)

      expect(mockChildLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error) }),
        'webhook send failure'
      )
      expect(mockAddFlash).toHaveBeenCalledWith(
        req,
        expect.objectContaining({
          message: expect.objectContaining({ content: 'Network error' }),
          type: 'error'
        })
      )
    })
  })
})

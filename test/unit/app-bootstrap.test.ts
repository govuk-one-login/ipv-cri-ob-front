import type { Express } from 'express'

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@govuk-one-login/di-ipv-cri-common-express/bootstrap/index.js', () => ({
  appSetup: vi
    .fn()
    .mockImplementation(
      async ({ middlewareSetupFn }: { middlewareSetupFn: (app: Express) => void }) => {
        const app = { set: vi.fn(), use: vi.fn() } as unknown as Express
        middlewareSetupFn(app)
        return { app, router: { use: vi.fn() } }
      }
    )
}))
vi.mock(
  '@govuk-one-login/di-ipv-cri-common-express/bootstrap/middleware/request-logging.js',
  () => ({
    requestLoggingMiddleware: vi.fn()
  })
)
vi.mock('@govuk-one-login/di-ipv-cri-common-express/lib/custom-fetch.js', () => ({
  customFetchMiddleware: vi.fn()
}))
vi.mock('@govuk-one-login/di-ipv-cri-common-express/lib/error-handling.js', () => ({
  redirectAsErrorToCallback: vi.fn()
}))
vi.mock('@govuk-one-login/di-ipv-cri-common-express/lib/headers.js', () => ({
  setProtocolHeader: vi.fn()
}))
vi.mock('@govuk-one-login/di-ipv-cri-common-express/lib/i18next/index.js', () => ({
  setI18n: vi.fn()
}))

vi.mock('@govuk-one-login/frontend-ui', () => ({
  frontendUiMiddleware: vi.fn(),
  locals: { getDeviceIntelligence: vi.fn(), getGTM: vi.fn(), getLanguageToggle: vi.fn() },
  setFrontendUiTranslations: vi.fn(),
  settings: { setDeviceIntelligence: vi.fn(), setGTM: vi.fn(), setLanguageToggle: vi.fn() }
}))
vi.mock('@govuk-one-login/frontend-vital-signs', () => ({
  frontendVitalSignsInitFromApp: vi.fn()
}))
vi.mock('@src/middleware', () => ({
  flash: { middleware: vi.fn() },
  saveSessionOnRedirect: { middleware: vi.fn() }
}))
vi.mock('@src/utils/session', () => ({ default: vi.fn().mockResolvedValue({}) }))
vi.mock('@src/config/routes', () => ({ configure: vi.fn() }))
vi.mock('@src/config/helmet', () => ({ default: {} }))

vi.mock('@src/utils/dev-tooling/dev-server', () => ({
  setupDevServer: vi.fn()
}))
vi.mock('@src/utils/dev-tooling/debug-menu', () => ({
  debugMenu: { register: vi.fn(), viewsDir: '/debug-views' }
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('createApp', () => {
  it('does not set up the vite dev server when node env is production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { setupDevServer } = await import('@src/utils/dev-tooling/dev-server')
    const { createApp } = await import('@src/app-bootstrap')
    await createApp()

    expect(setupDevServer).not.toHaveBeenCalled()
  })

  it('sets up the vite dev server when node env is development', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const { appSetup } =
      await import('@govuk-one-login/di-ipv-cri-common-express/bootstrap/index.js')
    const { setupDevServer } = await import('@src/utils/dev-tooling/dev-server')
    const { createApp } = await import('@src/app-bootstrap')
    const { app } = await createApp()

    expect(setupDevServer).toHaveBeenCalledWith(app)
    expect(appSetup).toHaveBeenCalledWith(
      expect.objectContaining({ requestLogging: false, urls: { version: false } })
    )
  })

  it('configures the router in the correct order', async () => {
    const { appSetup } =
      await import('@govuk-one-login/di-ipv-cri-common-express/bootstrap/index.js')
    const { redirectAsErrorToCallback } =
      await import('@govuk-one-login/di-ipv-cri-common-express/lib/error-handling.js')
    const { flash, saveSessionOnRedirect } = await import('@src/middleware')
    const routes = await import('@src/config/routes')
    const { createApp } = await import('@src/app-bootstrap')
    await createApp()

    const { router } = (await vi.mocked(appSetup).mock.results[0]!.value) as {
      router: { use: ReturnType<typeof vi.fn> }
    }

    expect(router.use).toHaveBeenNthCalledWith(1, saveSessionOnRedirect.middleware)
    expect(router.use).toHaveBeenNthCalledWith(2, flash.middleware)
    expect(router.use).toHaveBeenNthCalledWith(3, redirectAsErrorToCallback)
    expect(router.use).toHaveBeenCalledTimes(3)

    const saveSessionCallOrder = vi.mocked(router.use).mock.invocationCallOrder[0]!
    const flashCallOrder = vi.mocked(router.use).mock.invocationCallOrder[1]!
    const routeConfigurationCallOrder = vi.mocked(routes.configure).mock.invocationCallOrder[0]!
    const redirectAsErrorCallOrder = vi.mocked(router.use).mock.invocationCallOrder[2]!

    expect(saveSessionCallOrder).toBeLessThan(flashCallOrder)
    expect(flashCallOrder).toBeLessThan(routeConfigurationCallOrder)
    expect(redirectAsErrorCallOrder).toBeGreaterThan(routeConfigurationCallOrder)
  })

  it('registers redirectAsErrorToCallback as the final router middleware', async () => {
    const { appSetup } =
      await import('@govuk-one-login/di-ipv-cri-common-express/bootstrap/index.js')
    const { redirectAsErrorToCallback } =
      await import('@govuk-one-login/di-ipv-cri-common-express/lib/error-handling.js')
    const { createApp } = await import('@src/app-bootstrap')
    await createApp()

    const { router } = (await vi.mocked(appSetup).mock.results[0]!.value) as {
      router: { use: ReturnType<typeof vi.fn> }
    }

    expect(router.use).toHaveBeenLastCalledWith(redirectAsErrorToCallback)
  })

  it('passes the csrf secret from app config to bootstrap setup', async () => {
    vi.stubEnv('CSRF_SECRET', 'top-secret') // pragma: allowlist secret
    const { appSetup } =
      await import('@govuk-one-login/di-ipv-cri-common-express/bootstrap/index.js')
    const { createApp } = await import('@src/app-bootstrap')
    await createApp()

    expect(appSetup).toHaveBeenCalledWith(
      expect.objectContaining({ csrf: { secret: 'top-secret' } }) // pragma: allowlist secret
    )
  })

  it('configures the helmet security policy', async () => {
    const { appSetup } =
      await import('@govuk-one-login/di-ipv-cri-common-express/bootstrap/index.js')
    const { default: helmetConfig } = await import('@src/config/helmet')
    const { createApp } = await import('@src/app-bootstrap')
    await createApp()

    expect(appSetup).toHaveBeenCalledWith(expect.objectContaining({ helmet: helmetConfig }))
  })

  it('enables request logging in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { appSetup } =
      await import('@govuk-one-login/di-ipv-cri-common-express/bootstrap/index.js')
    const { createApp } = await import('@src/app-bootstrap')
    await createApp()

    expect(appSetup).toHaveBeenCalledWith(
      expect.objectContaining({ requestLogging: true, urls: { version: '/version' } })
    )
  })

  it('sets i18n and applies middleware in the correct order', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const {
      frontendUiMiddleware,
      locals: frontendUiLocals,
      setFrontendUiTranslations
    } = await import('@govuk-one-login/frontend-ui')
    const { setI18n } =
      await import('@govuk-one-login/di-ipv-cri-common-express/lib/i18next/index.js')
    const { setProtocolHeader } =
      await import('@govuk-one-login/di-ipv-cri-common-express/lib/headers.js')
    const { customFetchMiddleware } =
      await import('@govuk-one-login/di-ipv-cri-common-express/lib/custom-fetch.js')
    const { createApp } = await import('@src/app-bootstrap')
    const { app } = await createApp()

    expect(setI18n).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          additionalNamespaces: expect.arrayContaining(['translation', 'errors', 'pages'])
        }),
        onInit: setFrontendUiTranslations,
        router: app
      })
    )
    expect(app.use).toHaveBeenNthCalledWith(1, frontendUiMiddleware)
    expect(app.use).toHaveBeenNthCalledWith(2, frontendUiLocals.getGTM)
    expect(app.use).toHaveBeenNthCalledWith(3, frontendUiLocals.getLanguageToggle)
    expect(app.use).toHaveBeenNthCalledWith(4, frontendUiLocals.getDeviceIntelligence)
    expect(app.use).toHaveBeenNthCalledWith(5, setProtocolHeader)
    expect(app.use).toHaveBeenNthCalledWith(6, customFetchMiddleware)
  })
})

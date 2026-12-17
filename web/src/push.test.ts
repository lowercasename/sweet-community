// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { ApiError, subscribePush } from './api'
import { pushState } from './push'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), subscribePush: vi.fn() }))
afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function browser(permission: NotificationPermission, subscribed = true) {
  const sub = { toJSON: () => ({ endpoint: 'https://web.push.apple.com/device' }) }
  const pushManager = { getSubscription: async () => (subscribed ? sub : null) }
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission })
  vi.stubGlobal('navigator', { serviceWorker: { ready: Promise.resolve({ pushManager }) } })
}

it('confirms the subscription with Sweet before reporting it as on', async () => {
  browser('granted')
  expect(await pushState('kit')).toBe('on')
  expect(subscribePush).toHaveBeenCalledWith({ endpoint: 'https://web.push.apple.com/device' }, 'kit', 'check')
  expect(await pushState('kit')).toBe('on')
  expect(subscribePush).toHaveBeenLastCalledWith({ endpoint: 'https://web.push.apple.com/device' }, 'kit', 'restore')
})

it('leaves disabled devices alone', async () => {
  browser('default')
  expect(await pushState('kit')).toBe('off')
  browser('denied')
  expect(await pushState('kit')).toBe('denied')
  browser('granted', false)
  expect(await pushState('kit')).toBe('off')
  expect(subscribePush).not.toHaveBeenCalled()
})

it('does not register a previously confirmed browser for a different account', async () => {
  browser('granted')
  expect(await pushState('kit')).toBe('on')
  expect(await pushState('mo')).toBe('off')
  expect(subscribePush).toHaveBeenCalledTimes(1)
})

it('offers a new subscription when Sweet cannot verify the current one', async () => {
  browser('granted')
  vi.mocked(subscribePush).mockRejectedValueOnce(new ApiError(409, 'Unavailable'))
  expect(await pushState('kit')).toBe('renew')
})

it('does not treat a network failure as expiry', async () => {
  browser('granted')
  vi.mocked(subscribePush).mockRejectedValueOnce(new ApiError(0, 'Offline'))
  await expect(pushState('kit')).rejects.toThrow('Offline')
})

it('does not offer renewal when the signed-in account changed', async () => {
  browser('granted')
  vi.mocked(subscribePush).mockRejectedValueOnce(new ApiError(403, 'Account changed'))
  await expect(pushState('kit')).rejects.toThrow('Account changed')
})

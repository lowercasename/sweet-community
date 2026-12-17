import { useQuery, useQueryClient } from '@tanstack/react-query'
import { keys } from './data/keys'
import { ApiError, type User, getPushKey, subscribePush, unsubscribePush } from './api'
import { store, stored } from './storage'
import { isInstalled, isIOS } from './install'

/**
 * Web push on this device. The browser
 * holds the subscription, and the server keeps a copy so it can send pushes.
 * On an iPhone push works only once Sweet is added to the home screen.
 */

export type PushState = 'unsupported' | 'install-first' | 'denied' | 'off' | 'renew' | 'on'

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  )
}

/** Safari on iOS allows push only for an app added to the home screen. */
function needsInstall(): boolean {
  return isIOS() && !isInstalled()
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.ready
}

const ownerKey = 'sweet.push.owner'

// A recovery in another tab must finish before an opt-out deletes the registration.
async function withPushLock(action: () => Promise<PushState>) {
  return navigator.locks ? navigator.locks.request('sweet.push', action) : action()
}

export function useDevicePush() {
  const qc = useQueryClient()
  const userId = qc.getQueryData<User | null>(keys.me)?.id
  const queryKey = keys.devicePush(userId)
  const query = useQuery({
    queryKey,
    queryFn: () => withPushLock(() => pushState(userId)),
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchOnMount: 'always',
    retry: false,
  })
  return {
    device: query.error ? null : query.data,
    error: query.error,
    toggleDevice: async () => {
      if (!userId) return
      const state = await withPushLock(() => (query.data === 'on' ? turnPushOff(userId) : turnPushOn(userId)))
      qc.setQueryData(queryKey, state)
    },
  }
}

export async function pushState(userId?: string): Promise<PushState> {
  if (!pushSupported()) return needsInstall() ? 'install-first' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (!userId || Notification.permission !== 'granted') return 'off'
  const owner = stored(ownerKey)
  if (owner && owner !== userId) return 'off'
  const reg = await registration()
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return owner === userId ? 'renew' : 'off'
  try {
    await subscribePush(sub.toJSON(), userId, owner === userId ? 'restore' : 'check')
    store(ownerKey, userId)
    return 'on'
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return 'renew'
    throw error
  }
}

/** Requests permission from the browser, then subscribes with the server. Rejects with the reason on failure. */
async function turnPushOn(userId: string): Promise<PushState> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'denied'
  const reg = await registration()
  const { key } = await getPushKey(userId)
  // The browser can return the expired subscription again unless it is removed first.
  const previous = await reg.pushManager.getSubscription()
  if (previous) await previous.unsubscribe()
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey(key) })
  await subscribePush(sub.toJSON(), userId, 'enable')
  store(ownerKey, userId)
  return 'on'
}

async function turnPushOff(userId: string): Promise<PushState> {
  const reg = await registration()
  const sub = await reg.pushManager.getSubscription()
  if (sub) {
    await unsubscribePush(sub.endpoint, userId)
    store(ownerKey, 'off')
    await sub.unsubscribe()
  }
  return 'off'
}

/** Decodes the server's base64url key into the bytes PushManager expects. */
function vapidKey(key: string): Uint8Array<ArrayBuffer> {
  const padded = key + '='.repeat((4 - (key.length % 4)) % 4)
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

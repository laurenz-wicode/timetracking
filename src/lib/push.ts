import { deletePushSubscription, savePushSubscription } from './api'

export type PushStatus = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()

const store = (s: PushSubscription) => {
  const { p256dh, auth } = s.toJSON().keys as { p256dh: string; auth: string }
  return savePushSubscription(s.endpoint, p256dh, auth)
}

export async function pushStatus(): Promise<PushStatus> {
  if (isIos() && !isInstalled()) return 'needs-install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off'
}

/** Muss direkt aus einem Tipp heraus aufgerufen werden, sonst fragt iOS nicht nach. */
export async function enablePush(): Promise<PushStatus> {
  if ((await Notification.requestPermission()) !== 'granted') return pushStatus()
  const registration = await navigator.serviceWorker.ready
  await store(await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: import.meta.env.VITE_VAPID_PUBLIC_KEY,
  }))
  return 'on'
}

export async function disablePush(): Promise<void> {
  const s = await current()
  if (!s) return
  await deletePushSubscription(s.endpoint)
  await s.unsubscribe()
}

/** Meldet ein vorhandenes Abo beim Start erneut, falls der Browser es erneuert hat. */
export async function syncPush(): Promise<void> {
  if ((await pushStatus()) === 'on') await store((await current())!)
}

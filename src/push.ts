import { getMessaging, getToken, isSupported } from 'firebase/messaging'
import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { app, db } from './firebase'

export type PushSetupResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

const getDeviceId = () => {
  const key = 'ellie-push-device-id'
  const existing = localStorage.getItem(key)
  if (existing) return existing
  const created = crypto.randomUUID()
  localStorage.setItem(key, created)
  return created
}

export async function registerPushDevice(uid: string): Promise<PushSetupResult> {
  if (!app || !db) return { ok: false, message: 'Firebase is not configured.' }
  if (!('serviceWorker' in navigator) || !('Notification' in window)) {
    return { ok: false, message: 'This browser does not support web push notifications.' }
  }
  if (!(await isSupported())) {
    return { ok: false, message: 'Push notifications are not supported in this browser.' }
  }

  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY
  if (!vapidKey) {
    return { ok: false, message: 'Add the Firebase Web Push VAPID key to .env.local, then restart the app.' }
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return { ok: false, message: 'Notification permission was not granted. Enable it in the device settings to continue.' }
  }

  const config = app.options
  const params = new URLSearchParams({
    apiKey: config.apiKey || '',
    authDomain: config.authDomain || '',
    projectId: config.projectId || '',
    storageBucket: config.storageBucket || '',
    messagingSenderId: config.messagingSenderId || '',
    appId: config.appId || '',
  })
  const registration = await navigator.serviceWorker.register(
    `/firebase-messaging-sw.js?${params.toString()}`,
    { scope: '/' },
  )
  const messaging = getMessaging(app)
  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration,
  })

  const deviceId = getDeviceId()
  await setDoc(doc(db, 'users', uid, 'devices', deviceId), {
    token,
    platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'iOS' : 'Web',
    userAgent: navigator.userAgent,
    updatedAt: serverTimestamp(),
    notificationsEnabled: true,
  }, { merge: true })

  return { ok: true, message: 'This device is registered for push notifications.' }
}

/* Firebase Cloud Messaging background handler.
 * Firebase's public web app configuration is passed in the service-worker URL.
 */
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js')
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js')

const params = new URLSearchParams(self.location.search)
const firebaseConfig = {
  apiKey: params.get('apiKey'),
  authDomain: params.get('authDomain'),
  projectId: params.get('projectId'),
  storageBucket: params.get('storageBucket'),
  messagingSenderId: params.get('messagingSenderId'),
  appId: params.get('appId'),
}

if (firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.messagingSenderId && firebaseConfig.appId) {
  firebase.initializeApp(firebaseConfig)
  const messaging = firebase.messaging()

  messaging.onBackgroundMessage((payload) => {
    const title = payload.data?.title || payload.notification?.title || "Ellie's care reminder"
    const options = {
      body: payload.data?.body || payload.notification?.body || 'A little reminder for Ellie.',
      tag: payload.data?.reminderKey || undefined,
      icon: '/ellie-icon.png',
      badge: '/ellie-icon.png',
      data: payload.data || {},
    }
    self.registration.showNotification(title, options)
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL('/', self.location.origin).href
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of clientsList) {
      if ('focus' in client) {
        await client.focus()
        return
      }
    }
    await self.clients.openWindow(target)
  })())
})

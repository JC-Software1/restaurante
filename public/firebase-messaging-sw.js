// Firebase Messaging Service Worker
// JC Restaurant - Push Notifications (Data-Only Messages)

importScripts('https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.22.0/firebase-messaging-compat.js');

// Firebase configuration
firebase.initializeApp({
    apiKey: "AIzaSyDoGAGH3G0ZXbQ0C2oAVu5VVKWhLAjNj10",
    authDomain: "restaurante-24114.firebaseapp.com",
    projectId: "restaurante-24114",
    storageBucket: "restaurante-24114.firebasestorage.app",
    messagingSenderId: "475296003209",
    appId: "1:475296003209:web:31e470e3559f4ccb540258"
});

const messaging = firebase.messaging();

// ✅ Handle data-only messages in background (WhatsApp-style OS notifications)
messaging.onBackgroundMessage((payload) => {
    console.log('📬 Push recibido en background:', payload);

    const data = payload.data || {};
    const title = data.title || '🍽️ CAJOMA';
    const body = data.body || 'Tienes una nueva notificación';
    const emoji = data.emoji || '🔔';
    const clickAction = data.click_action || '/pedidos.html';
    const tag = data.tag || `jc-${data.tipo_solicitud || data.estado || 'msg'}-${data.mesa || ''}-${data.orderId || data.timestamp || ''}`;

    const notificationOptions = {
        body: body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        vibrate: [220, 100, 220, 100, 220],
        tag: tag,
        renotify: true,
        requireInteraction: true,
        silent: false,
        data: { ...data, click_action: clickAction },
        actions: [
            { action: 'view', title: '👀 Abrir' },
            { action: 'close', title: '✕ Cerrar' }
        ]
    };

    return self.registration.showNotification(`${emoji} ${title}`, notificationOptions);
});

// Handle notification click
self.addEventListener('notificationclick', (event) => {
    console.log('🖱️ Click en notificación');
    event.notification.close();

    if (event.action === 'close') return;

    const targetUrl = (event.notification.data && event.notification.data.click_action) || '/pedidos.html';
    const targetPath = targetUrl.split('?')[0];

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if (client.url.includes(targetPath) && 'focus' in client) {
                    return client.focus();
                }
            }
            if (clients.openWindow) {
                return clients.openWindow(targetUrl);
            }
        })
    );
});

// Install event
self.addEventListener('install', (event) => {
    console.log('🔧 Service Worker instalado');
    self.skipWaiting();
});

// Activate event
self.addEventListener('activate', (event) => {
    console.log('✅ Service Worker activado');
    event.waitUntil(clients.claim());
});

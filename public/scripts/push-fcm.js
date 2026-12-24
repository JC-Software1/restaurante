/* ============================================================
   CAJOMA - Módulo compartido de Notificaciones Push Reales (FCM)
   - Solicita permiso apenas el usuario inicia sesión
   - Registra /firebase-messaging-sw.js y obtiene token FCM real
   - Guarda el token en /api/push/register asociado al usuario y restaurante
   - Muestra notificaciones estilo WhatsApp en segundo y primer plano
   ============================================================ */
(function () {
    'use strict';

    var API_URL = 'https://restaurante-1-1bo2.onrender.com/api';
    var FIREBASE_CONFIG = {
        apiKey: "AIzaSyDoGAGH3G0ZXbQ0C2oAVu5VVKWhLAjNj10",
        authDomain: "restaurante-24114.firebaseapp.com",
        projectId: "restaurante-24114",
        storageBucket: "restaurante-24114.firebasestorage.app",
        messagingSenderId: "475296003209",
        appId: "1:475296003209:web:31e470e3559f4ccb540258"
    };
    var VAPID_KEY = 'BA5zJD_PtRo--1vhIMefMpQ1BPbrezjmTzXZe1ScYp3qgpV03sEmTa3P1At7kh9wzIFK-123RoptilmGEFCv9O8';

    var PUBLIC_PAGES = [
        '',
        'index.html',
        'register.html',
        'hacer-pedido.html',
        'seguimiento.html',
        'menu-cliente.html'
    ];

    var sdkPromise = null;
    var swRegistration = null;
    var foregroundBound = false;
    var promptShownThisLoad = false;

    function getCurrentPage() {
        return (window.location.pathname.split('/').pop() || '').toLowerCase();
    }

    function getAuthToken() {
        return localStorage.getItem('token') || sessionStorage.getItem('token') || '';
    }

    function getUser() {
        try {
            var raw = localStorage.getItem('usuario') || sessionStorage.getItem('usuario');
            var user = raw ? JSON.parse(raw) : null;
            if (user && user.id && !user._id) user._id = user.id;
            return user;
        } catch (e) {
            return null;
        }
    }

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var existing = document.querySelector('script[src="' + src + '"]');
            if (existing) {
                if (existing.dataset.loaded === '1') {
                    resolve();
                    return;
                }
                existing.addEventListener('load', resolve, { once: true });
                existing.addEventListener('error', reject, { once: true });
                return;
            }
            var s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.addEventListener('load', function () {
                s.dataset.loaded = '1';
                resolve();
            });
            s.addEventListener('error', reject);
            document.head.appendChild(s);
        });
    }

    async function ensureFirebaseLoaded() {
        if (window.firebase && typeof window.firebase.messaging === 'function') {
            return true;
        }
        if (!sdkPromise) {
            sdkPromise = (async function () {
                await loadScript('https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js');
                await loadScript('https://www.gstatic.com/firebasejs/9.22.0/firebase-messaging-compat.js');
                return true;
            })();
        }
        return sdkPromise;
    }

    async function getMessagingRegistration() {
        if (!('serviceWorker' in navigator)) return null;
        if (swRegistration) return swRegistration;
        swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
        try {
            await navigator.serviceWorker.ready;
        } catch (e) {}
        return swRegistration;
    }

    async function syncFcmTokenWithBackend(fcmToken, user) {
        if (!fcmToken || !user || !user._id) return false;
        var restaurante = user.nombreRestaurante || (user.rol === 'superadmin' ? 'CAJOMA_SUPERADMIN' : 'CAJOMA');
        var pagina = getCurrentPage() || 'pedidos.html';

        try {
            var res = await fetch(API_URL + '/push/register', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + getAuthToken()
                },
                body: JSON.stringify({
                    token: fcmToken,
                    userId: user._id,
                    rol: user.rol || 'mesero',
                    restaurante: restaurante,
                    sede: user.sede || null,
                    pagina: pagina
                })
            });

            if (res.ok) {
                localStorage.setItem('jc_fcm_token', fcmToken);
                localStorage.setItem('notifPermission', 'granted');
                return true;
            }
        } catch (e) {
            console.warn('[FCM] Error sincronizando token en backend:', e.message);
        }
        return false;
    }

    async function showSystemNotification(title, body, data) {
        try {
            var reg = await getMessagingRegistration();
            if (reg && typeof reg.showNotification === 'function' && Notification.permission === 'granted') {
                await reg.showNotification(title, {
                    body: body,
                    icon: '/icon-192.png',
                    badge: '/icon-192.png',
                    vibrate: [220, 100, 220],
                    tag: 'jc-fg-' + ((data && (data.orderId || data.tipo_solicitud || data.estado)) || Date.now()),
                    renotify: true,
                    data: data || {}
                });
            }
        } catch (e) {}
    }

    async function registerFcmForCurrentUser(showWelcomeNotification) {
        var user = getUser();
        if (!user || !user._id) return null;
        if (!('Notification' in window) || Notification.permission !== 'granted') return null;

        try {
            await ensureFirebaseLoaded();
            var registration = await getMessagingRegistration();
            if (!registration || !window.firebase) return null;

            if (!firebase.apps.length) {
                firebase.initializeApp(FIREBASE_CONFIG);
            }
            var messaging = firebase.messaging();
            var fcmToken = await messaging.getToken({
                vapidKey: VAPID_KEY,
                serviceWorkerRegistration: registration
            });

            if (fcmToken) {
                await syncFcmTokenWithBackend(fcmToken, user);

                if (!foregroundBound) {
                    foregroundBound = true;
                    messaging.onMessage(function (payload) {
                        var data = payload.data || {};
                        try {
                            window.dispatchEvent(new CustomEvent('jc-fcm-solicitud', { detail: data }));
                        } catch (e) {}

                        var handledInApp = false;
                        if (data.estado === 'solicitud_mesa' &&
                            document.visibilityState === 'visible' &&
                            window.jcSolicitudes &&
                            typeof window.jcSolicitudes.handlesTipo === 'function' &&
                            window.jcSolicitudes.handlesTipo(data.tipo_solicitud)) {
                            handledInApp = true;
                        }

                        if (!handledInApp) {
                            var emoji = data.emoji || '🔔';
                            var title = data.title || (payload.notification && payload.notification.title) || 'CAJOMA';
                            var body = data.body || (payload.notification && payload.notification.body) || 'Tienes una nueva notificación';
                            showSystemNotification(emoji + ' ' + title, body, data);
                        }
                    });
                }

                if (showWelcomeNotification) {
                    showSystemNotification(
                        '🔔 ¡Notificaciones activadas!',
                        'Recibirás alertas en tiempo real como en WhatsApp.',
                        { click_action: '/' + (getCurrentPage() || 'pedidos.html') }
                    );
                }
            }
            return fcmToken;
        } catch (e) {
            console.warn('[FCM] No se pudo registrar el token FCM:', e.message);
            return null;
        }
    }

    function showFallbackPrompt(onAllow, onDismiss) {
        if (document.getElementById('jcFcmPromptOverlay')) return;
        var overlay = document.createElement('div');
        overlay.id = 'jcFcmPromptOverlay';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(43,33,24,0.62);backdrop-filter:blur(4px);z-index:10050;display:flex;align-items:center;justify-content:center;padding:18px;font-family:Montserrat,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;';
        overlay.innerHTML =
            '<div style="background:#FFFFFF;border:1px solid #D8CDB3;border-radius:20px;padding:26px 24px;max-width:400px;width:100%;box-shadow:0 20px 60px rgba(43,33,24,0.28);text-align:center;color:#2B2118;">' +
                '<div style="font-size:40px;margin-bottom:10px;">🔔</div>' +
                '<h3 style="font-size:19px;font-weight:800;margin:0 0 8px;">Activar notificaciones</h3>' +
                '<p style="font-size:13.5px;color:#6B614F;line-height:1.5;margin:0 0 20px;">Recibe avisos reales en tu dispositivo sobre nuevos pedidos y solicitudes de mesa, incluso con la app en segundo plano.</p>' +
                '<div style="display:flex;gap:10px;justify-content:center;">' +
                    '<button type="button" id="jcFcmDenyBtn" style="flex:1;padding:11px 14px;border-radius:12px;border:1px solid #D8CDB3;background:#EDE3CD;color:#2B2118;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;">Ahora no</button>' +
                    '<button type="button" id="jcFcmAllowBtn" style="flex:1.25;padding:11px 14px;border-radius:12px;border:none;background:linear-gradient(135deg,#183A37 0%,#2B2118 100%);color:#F5EFE1;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;">Permitir</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(overlay);

        document.getElementById('jcFcmAllowBtn').addEventListener('click', function () {
            overlay.remove();
            onAllow();
        });
        document.getElementById('jcFcmDenyBtn').addEventListener('click', function () {
            overlay.remove();
            onDismiss();
        });
    }

    async function promptNotificationPermission() {
        if (promptShownThisLoad) return;
        if (!('Notification' in window) || !('serviceWorker' in navigator)) return;
        if (Notification.permission !== 'default') return;

        var justLoggedIn = localStorage.getItem('jc_prompt_fcm_on_login') === '1';
        var dismissed = localStorage.getItem('jc_fcm_prompt_dismissed') === '1';
        if (!justLoggedIn && dismissed) return;

        promptShownThisLoad = true;
        localStorage.removeItem('jc_prompt_fcm_on_login');

        var handleAllow = async function () {
            try {
                var perm = await Notification.requestPermission();
                if (perm === 'granted') {
                    localStorage.setItem('notifPermission', 'granted');
                    localStorage.removeItem('jc_fcm_prompt_dismissed');
                    await registerFcmForCurrentUser(true);
                } else {
                    localStorage.setItem('notifPermission', 'denied');
                    localStorage.setItem('jc_fcm_prompt_dismissed', '1');
                }
            } catch (e) {
                console.warn('[FCM] Error solicitando permiso:', e.message);
            }
        };

        var handleDismiss = function () {
            localStorage.setItem('jc_fcm_prompt_dismissed', '1');
        };

        if (typeof window.Swal !== 'undefined') {
            // Si ya hay otro modal Swal visible, esperar brevemente a que termine
            if (window.Swal.isVisible && window.Swal.isVisible()) {
                setTimeout(function () {
                    promptShownThisLoad = false;
                    promptNotificationPermission();
                }, 1500);
                return;
            }
            var res = await window.Swal.fire({
                title: 'Activar notificaciones',
                text: 'Recibe alertas en tiempo real de nuevos pedidos y solicitudes de mesa en tu dispositivo, incluso en segundo plano.',
                icon: 'question',
                showCancelButton: true,
                confirmButtonText: 'Permitir',
                cancelButtonText: 'Ahora no',
                confirmButtonColor: '#183A37',
                cancelButtonColor: '#6B614F',
                reverseButtons: true,
                allowOutsideClick: true
            });
            if (res.isConfirmed) {
                await handleAllow();
            } else {
                handleDismiss();
            }
        } else {
            showFallbackPrompt(handleAllow, handleDismiss);
        }
    }

    async function unregisterCurrentToken() {
        var fcmToken = localStorage.getItem('jc_fcm_token');
        if (!fcmToken) return;
        try {
            await fetch(API_URL + '/push/unregister', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: fcmToken })
            });
        } catch (e) {}
        localStorage.removeItem('jc_fcm_token');
    }

    async function init() {
        var page = getCurrentPage();
        if (PUBLIC_PAGES.indexOf(page) !== -1) return;

        var authToken = getAuthToken();
        var user = getUser();
        if (!authToken || !user || !user._id) return;
        if (!('Notification' in window) || !('serviceWorker' in navigator)) return;

        if (Notification.permission === 'granted') {
            await registerFcmForCurrentUser(false);
        } else if (Notification.permission === 'default') {
            setTimeout(promptNotificationPermission, 650);
        }
    }

    window.jcPushFCM = {
        init: init,
        requestAndRegister: registerFcmForCurrentUser,
        promptPermission: promptNotificationPermission,
        unregisterCurrentToken: unregisterCurrentToken
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();

/* ============================================================
   CAJOMA - Módulo compartido de Alertas de Mesa en Tiempo Real
   - Escucha solicitudes activas (llamar_mesero y pedir_cuenta)
   - Reproduce sonido característico distinto para cada tipo
   - Muestra modal persistente dentro de pedidos.html y cocina.html
   - Notifica a pedidos.html para iluminar mesas en naranja o azul
   ============================================================ */
(function () {
    'use strict';

    var API_URL = 'https://restaurante-1-1bo2.onrender.com/api';
    var STYLE_ID = 'jc-solicitudes-alert-styles';
    var MODAL_ID = 'jcSolicitudModalOverlay';

    var activeSolicitudes = [];
    var dismissedKeys = new Set();
    var currentModalSolicitud = null;
    var currentModalOnVerPedido = null;
    var soundLoopTimer = null;
    var pollTimer = null;
    var audioCtx = null;

    function getCurrentPage() {
        return (window.location.pathname.split('/').pop() || '').toLowerCase();
    }

    function getVista() {
        return getCurrentPage().indexOf('cocina') !== -1 ? 'cocina' : 'pedidos';
    }

    function getAuthToken() {
        return localStorage.getItem('token') || sessionStorage.getItem('token') || '';
    }

    function getUser() {
        try {
            var raw = localStorage.getItem('usuario') || sessionStorage.getItem('usuario');
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function normalizarTexto(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    function stripMesaPrefix(texto) {
        return normalizarTexto(texto).replace(/^mesa\s+/, '').trim();
    }

    function mesasCoinciden(mesaA, mesaB) {
        var normA = normalizarTexto(mesaA);
        var normB = normalizarTexto(mesaB);
        if (!normA || !normB) return false;
        if (normA === normB) return true;
        var baseA = stripMesaPrefix(mesaA);
        var baseB = stripMesaPrefix(mesaB);
        return Boolean(baseA && baseB && baseA === baseB);
    }

    function formatMesaLabel(mesa) {
        var str = String(mesa || '').trim();
        if (!str) return 'Mesa';
        return /^mesa\b/i.test(str) ? str : ('Mesa ' + str);
    }

    function solicitudKey(sol) {
        return String(sol._id || '') + ':' + String(sol.createdAt || '');
    }

    function handlesTipo(tipo) {
        var vista = getVista();
        if (vista === 'cocina') {
            return tipo === 'pedir_cuenta';
        }
        var user = getUser();
        if (user && user.rol === 'mesero') {
            return tipo === 'llamar_mesero';
        }
        return tipo === 'llamar_mesero' || tipo === 'pedir_cuenta';
    }

    function ensureAudioContext() {
        try {
            var AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;
            if (!audioCtx) {
                audioCtx = new AudioCtx();
            }
            if (audioCtx.state === 'suspended') {
                audioCtx.resume().catch(function () {});
            }
            return audioCtx;
        } catch (e) {
            return null;
        }
    }

    function unlockAudioOnGesture() {
        var unlock = function () {
            ensureAudioContext();
        };
        document.addEventListener('click', unlock, { passive: true });
        document.addEventListener('touchstart', unlock, { passive: true });
    }

    // Sonido característico de timbre de mesero (dos notas claras de campana)
    function playWaiterBellSound() {
        var ctx = ensureAudioContext();
        if (!ctx) return;
        try {
            var now = ctx.currentTime;
            var notes = [
                { freq: 880, start: 0, dur: 0.22, gain: 0.22 },
                { freq: 1174.66, start: 0.16, dur: 0.38, gain: 0.24 },
                { freq: 1760, start: 0.16, dur: 0.26, gain: 0.08 }
            ];
            notes.forEach(function (n) {
                var osc = ctx.createOscillator();
                var gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(n.freq, now + n.start);
                gain.gain.setValueAtTime(0.001, now + n.start);
                gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + n.start);
                osc.stop(now + n.start + n.dur + 0.02);
            });
        } catch (e) {}
    }

    // Sonido característico de caja / pedir cuenta (timbre ascendente brillante tipo caja registradora)
    function playBillCashSound() {
        var ctx = ensureAudioContext();
        if (!ctx) return;
        try {
            var now = ctx.currentTime;
            var notes = [
                { freq: 1046.5, start: 0, dur: 0.14, type: 'triangle', gain: 0.20 },
                { freq: 1318.5, start: 0.11, dur: 0.16, type: 'triangle', gain: 0.22 },
                { freq: 1567.98, start: 0.22, dur: 0.34, type: 'sine', gain: 0.25 },
                { freq: 2093.0, start: 0.25, dur: 0.28, type: 'sine', gain: 0.12 }
            ];
            notes.forEach(function (n) {
                var osc = ctx.createOscillator();
                var gain = ctx.createGain();
                osc.type = n.type;
                osc.frequency.setValueAtTime(n.freq, now + n.start);
                gain.gain.setValueAtTime(0.001, now + n.start);
                gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.015);
                gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + n.start);
                osc.stop(now + n.start + n.dur + 0.02);
            });
        } catch (e) {}
    }

    function playSoundForTipo(tipo) {
        if (tipo === 'pedir_cuenta') {
            playBillCashSound();
        } else {
            playWaiterBellSound();
        }
    }

    function startSoundLoop(tipo) {
        stopSoundLoop();
        playSoundForTipo(tipo);
        soundLoopTimer = setInterval(function () {
            if (!currentModalSolicitud) {
                stopSoundLoop();
                return;
            }
            if (document.visibilityState === 'visible') {
                playSoundForTipo(currentModalSolicitud.tipo);
            }
        }, 4200);
    }

    function stopSoundLoop() {
        if (soundLoopTimer) {
            clearInterval(soundLoopTimer);
            soundLoopTimer = null;
        }
    }

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = [
            '.jc-sol-overlay { position: fixed; inset: 0; background: rgba(43, 33, 24, 0.68); backdrop-filter: blur(5px); -webkit-backdrop-filter: blur(5px); z-index: 10045; display: none; align-items: center; justify-content: center; padding: 18px; font-family: "Montserrat", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }',
            '.jc-sol-overlay.open { display: flex; animation: jcSolFadeIn 0.2s ease both; }',
            '.jc-sol-card { width: 100%; max-width: 440px; background: #FFFFFF; border-radius: 22px; overflow: hidden; border: 2px solid #D8CDB3; box-shadow: 0 24px 60px rgba(43, 33, 24, 0.34); color: #2B2118; animation: jcSolPop 0.25s cubic-bezier(0.22, 1, 0.36, 1) both; }',
            '.jc-sol-card.tipo-mesero { border-color: #ED8936; }',
            '.jc-sol-card.tipo-cuenta { border-color: #3182CE; }',
            '.jc-sol-head { padding: 20px 22px; color: #FFFFFF; display: flex; align-items: center; gap: 14px; }',
            '.jc-sol-card.tipo-mesero .jc-sol-head { background: linear-gradient(135deg, #DD6B20 0%, #C05621 100%); }',
            '.jc-sol-card.tipo-cuenta .jc-sol-head { background: linear-gradient(135deg, #2B6CB0 0%, #1E4E8C 100%); }',
            '.jc-sol-icon { width: 52px; height: 52px; border-radius: 16px; background: rgba(255, 255, 255, 0.2); display: flex; align-items: center; justify-content: center; font-size: 28px; flex-shrink: 0; animation: jcSolPulseIcon 1.4s ease-in-out infinite; }',
            '.jc-sol-kicker { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.9px; opacity: 0.9; margin-bottom: 4px; }',
            '.jc-sol-title { font-size: 20px; font-weight: 800; line-height: 1.25; }',
            '.jc-sol-body { padding: 20px 22px; background: #F5EFE1; display: flex; flex-direction: column; gap: 14px; }',
            '.jc-sol-msg-box { background: #FFFFFF; border: 1px solid #D8CDB3; border-radius: 14px; padding: 14px 16px; font-size: 15px; font-weight: 700; color: #2B2118; line-height: 1.45; text-align: center; }',
            '.jc-sol-items { background: #FFFFFF; border: 1px solid #D8CDB3; border-radius: 14px; padding: 12px 14px; max-height: 180px; overflow-y: auto; }',
            '.jc-sol-item-row { display: flex; justify-content: space-between; gap: 10px; font-size: 13px; padding: 5px 0; border-bottom: 1px solid #EFE7D4; color: #2B2118; font-weight: 600; }',
            '.jc-sol-item-row:last-child { border-bottom: none; }',
            '.jc-sol-total-row { display: flex; justify-content: space-between; align-items: center; padding-top: 8px; margin-top: 6px; border-top: 2px solid #D8CDB3; font-size: 15px; font-weight: 800; color: #183A37; }',
            '.jc-sol-actions { padding: 16px 22px 20px; background: #FFFFFF; border-top: 1px solid #E6DDC8; display: flex; flex-wrap: wrap; gap: 10px; }',
            '.jc-sol-btn { flex: 1 1 120px; padding: 13px 16px; border-radius: 12px; border: none; font-family: inherit; font-size: 14px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: transform 0.15s ease, opacity 0.15s ease; }',
            '.jc-sol-btn:hover { transform: translateY(-1px); }',
            '.jc-sol-btn:disabled { opacity: 0.6; cursor: not-allowed; transform: none; }',
            '.jc-sol-btn-ok { background: linear-gradient(135deg, #183A37 0%, #2B2118 100%); color: #F5EFE1; box-shadow: 0 4px 14px rgba(24, 58, 55, 0.28); }',
            '.jc-sol-btn-close { background: #EDE3CD; color: #2B2118; border: 1px solid #D8CDB3; }',
            '.jc-sol-btn-order { flex-basis: 100%; background: rgba(201, 162, 39, 0.18); color: #8A6D14; border: 1px solid rgba(201, 162, 39, 0.45); }',
            '@keyframes jcSolFadeIn { from { opacity: 0; } to { opacity: 1; } }',
            '@keyframes jcSolPop { from { opacity: 0; transform: scale(0.94) translateY(8px); } to { opacity: 1; transform: scale(1) translateY(0); } }',
            '@keyframes jcSolPulseIcon { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.08); } }'
        ].join('\n');
        document.head.appendChild(style);
    }

    function ensureModal() {
        ensureStyles();
        var overlay = document.getElementById(MODAL_ID);
        if (overlay) return overlay;

        overlay = document.createElement('div');
        overlay.id = MODAL_ID;
        overlay.className = 'jc-sol-overlay';
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.innerHTML = '<div class="jc-sol-card" id="jcSolCard"></div>';
        document.body.appendChild(overlay);
        return overlay;
    }

    function renderSolicitudModal(sol, options) {
        var opts = options || {};
        var overlay = ensureModal();
        var card = document.getElementById('jcSolCard');
        var isCuenta = sol.tipo === 'pedir_cuenta';
        var mesaLabel = formatMesaLabel(sol.mesa);
        var isCocina = getVista() === 'cocina';

        currentModalSolicitud = sol;
        currentModalOnVerPedido = typeof opts.onVerPedido === 'function' ? opts.onVerPedido : null;

        card.className = 'jc-sol-card ' + (isCuenta ? 'tipo-cuenta' : 'tipo-mesero');

        var detalleCuentaHtml = '';
        if (isCuenta && (Array.isArray(sol.itemsCuenta) && sol.itemsCuenta.length > 0 || sol.totalCuenta != null)) {
            var rows = (sol.itemsCuenta || []).map(function (it) {
                var sub = Number(it.precio || 0) * Number(it.cantidad || 1);
                return '<div class="jc-sol-item-row"><span>' + escapeHtml(it.nombre || 'Producto') + ' × ' + escapeHtml(it.cantidad || 1) + '</span><span>$' + sub.toLocaleString('es-CO') + '</span></div>';
            }).join('');
            var total = Number(sol.totalCuenta || 0);
            var pagado = Number(sol.totalPagado || 0);
            var saldo = Math.max(0, total - pagado);
            detalleCuentaHtml = '<div class="jc-sol-items">' +
                rows +
                '<div class="jc-sol-total-row"><span>Total</span><span>$' + total.toLocaleString('es-CO') + '</span></div>' +
                (pagado > 0 && saldo > 0 ? '<div style="font-size:12px;color:#C0392B;font-weight:700;text-align:right;margin-top:4px;">Saldo pendiente: $' + saldo.toLocaleString('es-CO') + '</div>' : '') +
            '</div>';
        }

        var headline = isCuenta
            ? (mesaLabel + ' está pidiendo la cuenta')
            : (mesaLabel + ' te está necesitando');

        var subMessage = isCuenta
            ? ('<strong>' + escapeHtml(mesaLabel) + '</strong> está pidiendo la cuenta.')
            : ('<strong>' + escapeHtml(mesaLabel) + '</strong> te está necesitando.');

        var actionsHtml = '<button type="button" class="jc-sol-btn jc-sol-btn-ok" id="jcSolEntendidoBtn">✅ Entendido</button>';
        if (!isCocina) {
            actionsHtml += '<button type="button" class="jc-sol-btn jc-sol-btn-close" id="jcSolCerrarBtn">Cerrar</button>';
        }
        if (!isCocina && currentModalOnVerPedido) {
            actionsHtml += '<button type="button" class="jc-sol-btn jc-sol-btn-order" id="jcSolVerPedidoBtn">📋 Ver pedido de la mesa</button>';
        }

        card.innerHTML =
            '<div class="jc-sol-head">' +
                '<div class="jc-sol-icon">' + (isCuenta ? '🧾' : '🔔') + '</div>' +
                '<div>' +
                    '<div class="jc-sol-kicker">' + (isCuenta ? 'Solicitud de Cuenta' : 'Llamado de Mesa') + '</div>' +
                    '<div class="jc-sol-title">' + escapeHtml(headline) + '</div>' +
                '</div>' +
            '</div>' +
            '<div class="jc-sol-body">' +
                '<div class="jc-sol-msg-box">' + subMessage + '</div>' +
                detalleCuentaHtml +
            '</div>' +
            '<div class="jc-sol-actions">' + actionsHtml + '</div>';

        overlay.classList.add('open');

        document.getElementById('jcSolEntendidoBtn').addEventListener('click', function () {
            atenderSolicitud(sol);
        });

        var closeBtn = document.getElementById('jcSolCerrarBtn');
        if (closeBtn) {
            closeBtn.addEventListener('click', function () {
                cerrarModalTemporal(sol);
            });
        }

        var verBtn = document.getElementById('jcSolVerPedidoBtn');
        if (verBtn && currentModalOnVerPedido) {
            verBtn.addEventListener('click', function () {
                var cb = currentModalOnVerPedido;
                hideModal();
                cb();
            });
        }

        startSoundLoop(sol.tipo);
    }

    function hideModal() {
        var overlay = document.getElementById(MODAL_ID);
        if (overlay) overlay.classList.remove('open');
        currentModalSolicitud = null;
        currentModalOnVerPedido = null;
        stopSoundLoop();
    }

    function cerrarModalTemporal(sol) {
        if (sol) {
            dismissedKeys.add(solicitudKey(sol));
        }
        hideModal();
        showNextPendingIfNeeded();
    }

    async function atenderSolicitud(sol) {
        if (!sol || !sol._id) {
            hideModal();
            return;
        }
        var btn = document.getElementById('jcSolEntendidoBtn');
        if (btn) btn.disabled = true;

        try {
            var res = await fetch(API_URL + '/solicitudes/' + encodeURIComponent(sol._id) + '/atender', {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + getAuthToken()
                }
            });
            var data = await res.json();
            if (res.ok && data.success) {
                activeSolicitudes = activeSolicitudes.filter(function (s) { return s._id !== sol._id; });
                dismissedKeys.delete(solicitudKey(sol));
                hideModal();
                notifyUpdated();
                showNextPendingIfNeeded();
            } else {
                if (btn) btn.disabled = false;
            }
        } catch (e) {
            console.warn('[Solicitudes] Error marcando atendida:', e.message);
            if (btn) btn.disabled = false;
        }
    }

    function showNextPendingIfNeeded() {
        if (currentModalSolicitud) return;
        for (var i = 0; i < activeSolicitudes.length; i++) {
            var s = activeSolicitudes[i];
            if (!dismissedKeys.has(solicitudKey(s))) {
                renderSolicitudModal(s);
                return;
            }
        }
    }

    function notifyUpdated() {
        try {
            window.dispatchEvent(new CustomEvent('jc-solicitudes-updated', {
                detail: { solicitudes: activeSolicitudes.slice() }
            }));
        } catch (e) {}
    }

    function solicitudesChanged(prevList, nextList) {
        if (prevList.length !== nextList.length) return true;
        for (var i = 0; i < nextList.length; i++) {
            if (prevList[i]._id !== nextList[i]._id || prevList[i].createdAt !== nextList[i].createdAt) {
                return true;
            }
        }
        return false;
    }

    async function fetchSolicitudesActivas() {
        var token = getAuthToken();
        if (!token) return;
        if (document.hidden) return;

        try {
            var vista = getVista();
            var res = await fetch(API_URL + '/solicitudes/panel?vista=' + encodeURIComponent(vista), {
                headers: {
                    'Authorization': 'Bearer ' + token,
                    'Cache-Control': 'no-cache'
                }
            });

            if (res.status === 401) {
                stopPolling();
                return;
            }
            if (!res.ok) return;

            var payload = await res.json();
            if (!payload || !payload.success || !Array.isArray(payload.data)) return;

            var nextList = payload.data;
            var changed = solicitudesChanged(activeSolicitudes, nextList);
            activeSolicitudes = nextList;

            // Si la solicitud actualmente abierta ya fue marcada como atendida en otro dispositivo, cerrarla
            if (currentModalSolicitud && !activeSolicitudes.some(function (s) { return s._id === currentModalSolicitud._id; })) {
                hideModal();
            }

            if (changed) {
                notifyUpdated();
            }

            showNextPendingIfNeeded();
        } catch (e) {}
    }

    function getMesaSolicitudes(mesaNombre) {
        return activeSolicitudes.filter(function (s) {
            return mesasCoinciden(s.mesa, mesaNombre);
        });
    }

    function openMesaSolicitud(solicitud, onVerPedido) {
        if (!solicitud) return;
        dismissedKeys.delete(solicitudKey(solicitud));
        renderSolicitudModal(solicitud, { onVerPedido: onVerPedido });
    }

    function stopPolling() {
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
    }

    function startPolling() {
        stopPolling();
        var delay = (window.__deviceCaps && window.__deviceCaps.tier === 'low') ? 5000 : 3000;
        fetchSolicitudesActivas();
        pollTimer = setInterval(fetchSolicitudesActivas, delay);
    }

    function init() {
        unlockAudioOnGesture();

        window.addEventListener('jc-fcm-solicitud', function (e) {
            var data = (e && e.detail) || {};
            if (data.estado === 'solicitud_mesa') {
                fetchSolicitudesActivas();
            }
        });

        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) {
                fetchSolicitudesActivas();
            }
        });

        window.addEventListener('beforeunload', function () {
            stopPolling();
            stopSoundLoop();
        });

        startPolling();
    }

    window.jcSolicitudes = {
        getAll: function () { return activeSolicitudes.slice(); },
        getMesaSolicitudes: getMesaSolicitudes,
        openMesaSolicitud: openMesaSolicitud,
        refresh: fetchSolicitudesActivas,
        handlesTipo: handlesTipo,
        mesasCoinciden: mesasCoinciden
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();

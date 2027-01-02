/*
 * Configuración central de APIs (Render) para CAJOMA.
 * Única fuente de verdad de las URLs del backend en el frontend.
 * - Principal (inicio de mes y por defecto): https://restaurante-1-1bo2.onrender.com
 * - Respaldo (si la principal falla / se queda sin horas): https://restaurante-8cji.onrender.com
 * - Cada día 1 del mes (hora Colombia) vuelve automáticamente a la Principal.
 * - Modo global desde BD (/api/system/api-routing) permite forzar Principal/Respaldo en todos los equipos.
 * No requiere redesplegar Netlify: el cambio ocurre en tiempo de ejecución en el navegador.
 */
(function () {
    'use strict';

    if (window.API_CONFIG && window.API_CONFIG.__jcInstalled) {
        return;
    }

    var PRIMARY_ORIGIN = 'https://restaurante-1-1bo2.onrender.com';
    var SECONDARY_ORIGIN = 'https://restaurante-8cji.onrender.com';
    var STORAGE_KEY = 'jc_api_routing_v1';
    var REQUEST_TIMEOUT_MS = 60000;
    var HEALTH_TIMEOUT_MS = 45000;
    var GLOBAL_SYNC_INTERVAL_MS = 45000;
    var ROUTING_ENDPOINT_PATH = '/api/system/api-routing';

    var nativeFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
    var memoryState = null;
    var listeners = [];
    var lastGlobalSyncAt = 0;
    var globalSyncInFlight = null;

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function currentMonthKey() {
        try {
            var parts = new Intl.DateTimeFormat('en-US', {
                timeZone: 'America/Bogota',
                year: 'numeric',
                month: '2-digit'
            }).formatToParts(new Date());
            var y = '';
            var m = '';
            for (var i = 0; i < parts.length; i++) {
                if (parts[i].type === 'year') y = parts[i].value;
                if (parts[i].type === 'month') m = parts[i].value;
            }
            if (y && m) return y + '-' + m;
        } catch (e) {}
        var now = new Date();
        return now.getFullYear() + '-' + pad2(now.getMonth() + 1);
    }

    function isValidOrigin(origin) {
        return origin === PRIMARY_ORIGIN || origin === SECONDARY_ORIGIN;
    }

    function otherOrigin(origin) {
        return origin === PRIMARY_ORIGIN ? SECONDARY_ORIGIN : PRIMARY_ORIGIN;
    }

    function normalizeForcedOrigin(value) {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value !== 'string') return null;
        var trimmed = value.trim().replace(/\/+$/, '');
        return isValidOrigin(trimmed) ? trimmed : null;
    }

    function defaultState() {
        return {
            activeOrigin: PRIMARY_ORIGIN,
            monthKey: currentMonthKey(),
            lastFailAt: 0,
            lastFailReason: '',
            forcedOrigin: null,
            forcedUpdatedAt: null,
            forcedCheckedAt: 0
        };
    }

    function loadState() {
        var s = null;
        try {
            var raw = window.localStorage ? window.localStorage.getItem(STORAGE_KEY) : null;
            if (raw) s = JSON.parse(raw);
        } catch (e) {}
        if (!s || typeof s !== 'object') s = null;
        if (!s && memoryState) s = JSON.parse(JSON.stringify(memoryState));

        var base = defaultState();
        if (s) {
            for (var k in base) {
                if (Object.prototype.hasOwnProperty.call(s, k) && s[k] !== undefined) {
                    base[k] = s[k];
                }
            }
        }

        if (!isValidOrigin(base.activeOrigin)) base.activeOrigin = PRIMARY_ORIGIN;
        base.forcedOrigin = normalizeForcedOrigin(base.forcedOrigin);

        var mk = currentMonthKey();
        var monthChanged = base.monthKey !== mk;
        if (monthChanged) {
            base.activeOrigin = PRIMARY_ORIGIN;
            base.monthKey = mk;
            base.lastFailAt = Date.now();
            base.lastFailReason = 'Cambio de mes: regreso automático a la Principal';
            saveState(base);
            setTimeout(function () {
                emitChange('new-month');
            }, 0);
            return base;
        }

        memoryState = base;
        return base;
    }

    function saveState(s) {
        memoryState = s;
        try {
            if (window.localStorage) {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
            }
        } catch (e) {}
    }

    function getEffectiveOrigin() {
        var s = loadState();
        if (s.forcedOrigin && isValidOrigin(s.forcedOrigin)) return s.forcedOrigin;
        return s.activeOrigin;
    }

    function getOrigin() {
        return getEffectiveOrigin();
    }

    function getApiUrl() {
        return getEffectiveOrigin() + '/api';
    }

    function getAuthUrl() {
        return getEffectiveOrigin() + '/api/auth';
    }

    function labelForOrigin(origin) {
        if (origin === PRIMARY_ORIGIN) return 'Principal (1bo2)';
        if (origin === SECONDARY_ORIGIN) return 'Respaldo (8cji)';
        return String(origin || '');
    }

    function getStatus() {
        var s = loadState();
        var eff = getEffectiveOrigin();
        return {
            activeOrigin: s.activeOrigin,
            effectiveOrigin: eff,
            primaryOrigin: PRIMARY_ORIGIN,
            secondaryOrigin: SECONDARY_ORIGIN,
            usingBackup: eff === SECONDARY_ORIGIN,
            forcedOrigin: s.forcedOrigin || null,
            mode: s.forcedOrigin ? 'forzado' : 'automatico',
            monthKey: s.monthKey,
            label: labelForOrigin(eff) + (s.forcedOrigin ? ' · FORZADO' : (eff === SECONDARY_ORIGIN ? ' · automático (respaldo)' : ' · automático')),
            lastFailAt: s.lastFailAt || 0,
            lastFailReason: s.lastFailReason || ''
        };
    }

    function emitChange(reason) {
        var st = getStatus();
        st.reason = reason || 'change';
        for (var i = 0; i < listeners.length; i++) {
            try { listeners[i](st); } catch (e) {}
        }
        try {
            if (typeof window.CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
                window.dispatchEvent(new window.CustomEvent('jc-api-route-changed', { detail: st }));
            }
        } catch (e) {}
    }

    function onChange(fn) {
        if (typeof fn === 'function') listeners.push(fn);
        return function () {
            listeners = listeners.filter(function (item) { return item !== fn; });
        };
    }

    function switchLocal(origin, reason) {
        if (!isValidOrigin(origin)) return false;
        var s = loadState();
        if (s.activeOrigin !== origin) {
            s.activeOrigin = origin;
            saveState(s);
            emitChange(reason || 'manual-local');
        }
        return true;
    }

    function extractRawUrl(input) {
        if (typeof input === 'string') return input;
        if (typeof URL !== 'undefined' && input instanceof URL) return input.href;
        if (input && typeof input.url === 'string') return input.url;
        return '';
    }

    function isBackendUrl(rawUrl) {
        if (!rawUrl) return false;
        try {
            var u = new URL(rawUrl, window.location && window.location.href ? window.location.href : PRIMARY_ORIGIN);
            return isValidOrigin(u.origin);
        } catch (e) {
            return false;
        }
    }

    function buildUrlOnOrigin(origin, rawUrl) {
        var u = new URL(rawUrl, window.location && window.location.href ? window.location.href : origin);
        return origin + u.pathname + u.search + u.hash;
    }

    function runNativeAttempt(targetOrigin, input, rawUrl, init, timeoutMs) {
        var targetUrl = buildUrlOnOrigin(targetOrigin, rawUrl);
        var opts = init ? Object.assign({}, init) : {};
        var externalSignal = opts.signal || (input && typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
        var ctrl = null;
        var timer = null;
        var selfAborted = false;

        if (!externalSignal && typeof AbortController === 'function') {
            ctrl = new AbortController();
            opts.signal = ctrl.signal;
            timer = setTimeout(function () {
                selfAborted = true;
                try { ctrl.abort(); } catch (e) {}
            }, timeoutMs || REQUEST_TIMEOUT_MS);
        }

        var reqInput;
        try {
            if (typeof Request !== 'undefined' && input instanceof Request) {
                reqInput = new Request(targetUrl, input);
            } else {
                reqInput = targetUrl;
            }
        } catch (e) {
            reqInput = targetUrl;
        }

        return nativeFetch(reqInput, opts).then(function (res) {
            if (timer) clearTimeout(timer);
            return { ok: true, response: res, targetOrigin: targetOrigin };
        }).catch(function (err) {
            if (timer) clearTimeout(timer);
            return {
                ok: false,
                error: err,
                selfAborted: selfAborted,
                externalAborted: !!(externalSignal && externalSignal.aborted),
                targetOrigin: targetOrigin
            };
        });
    }

    function classifyAttempt(attempt) {
        if (!attempt.ok) {
            return {
                failoverable: !attempt.externalAborted,
                proxyError: false,
                networkOrTimeout: !attempt.externalAborted,
                reason: attempt.selfAborted ? 'timeout' : (attempt.error && attempt.error.name === 'AbortError' ? 'abort' : 'network'),
                externalAborted: attempt.externalAborted
            };
        }
        var res = attempt.response;
        var status = res.status;
        if (status === 502 || status === 503 || status === 504) {
            return { failoverable: true, proxyError: true, networkOrTimeout: false, reason: 'http-' + status };
        }
        var ct = '';
        try { ct = String(res.headers && res.headers.get ? res.headers.get('content-type') || '' : ''); } catch (e) {}
        if (status >= 500 && ct.indexOf('text/html') !== -1) {
            return { failoverable: true, proxyError: true, networkOrTimeout: false, reason: 'html-error-' + status };
        }
        return { failoverable: false, proxyError: false, networkOrTimeout: false, reason: 'status-' + status };
    }

    function probeHealth(origin, timeoutMs) {
        if (!isValidOrigin(origin) || !nativeFetch) return Promise.resolve(false);
        function tryEndpoint(path, isFallback) {
            return runNativeAttemptUrl(origin + path, { method: 'GET', cache: 'no-store' }, timeoutMs || HEALTH_TIMEOUT_MS)
                .then(function (res) {
                    if (res.status === 404 && !isFallback) return tryEndpoint('/api/health', true);
                    if (!res.ok) return false;
                    return res.json().then(function (body) {
                        return !!(body && typeof body === 'object');
                    }).catch(function () { return false; });
                })
                .catch(function () { return false; });
        }
        return tryEndpoint('/api/device-capability', false);
    }

    function runNativeAttemptUrl(url, opts, timeoutMs) {
        var o = opts ? Object.assign({}, opts) : {};
        var ctrl = null;
        var timer = null;
        if (!o.signal && typeof AbortController === 'function') {
            ctrl = new AbortController();
            o.signal = ctrl.signal;
            timer = setTimeout(function () {
                try { ctrl.abort(); } catch (e) {}
            }, timeoutMs || HEALTH_TIMEOUT_MS);
        }
        return nativeFetch(url, o).then(function (res) {
            if (timer) clearTimeout(timer);
            return res;
        }).catch(function (err) {
            if (timer) clearTimeout(timer);
            throw err;
        });
    }

    function isRoutingManagementRequest(rawUrl) {
        try {
            var u = new URL(rawUrl, window.location.href);
            return u.pathname === ROUTING_ENDPOINT_PATH;
        } catch (e) {
            return false;
        }
    }

    function canRetryMethod(method, cls, targetOrigin) {
        if (method === 'GET' || method === 'HEAD') return Promise.resolve(true);
        if (cls.proxyError) return Promise.resolve(true);
        if (cls.networkOrTimeout && !cls.externalAborted) {
            return probeHealth(targetOrigin, 10000).then(function (healthy) {
                return !healthy;
            });
        }
        return Promise.resolve(false);
    }

    function wrappedFetch(input, init) {
        if (!nativeFetch) return Promise.reject(new Error('fetch no disponible'));
        var rawUrl = extractRawUrl(input);
        if (!isBackendUrl(rawUrl)) {
            return nativeFetch(input, init);
        }

        var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        var firstOrigin = getEffectiveOrigin();

        function executeOnce(origin) {
            return runNativeAttempt(origin, input, rawUrl, init, REQUEST_TIMEOUT_MS).then(function (attempt) {
                return { attempt: attempt, cls: classifyAttempt(attempt) };
            });
        }

        return executeOnce(firstOrigin).then(function (first) {
            var cls = first.cls;
            if (!cls.failoverable || cls.externalAborted) {
                if (first.attempt.ok) return first.attempt.response;
                return Promise.reject(first.attempt.error);
            }

            var s = loadState();
            var isForced = !!(s.forcedOrigin && isValidOrigin(s.forcedOrigin));
            var isRoutingMgmt = isRoutingManagementRequest(rawUrl);

            if (isForced && !isRoutingMgmt) {
                if (first.attempt.ok) return first.attempt.response;
                return Promise.reject(first.attempt.error);
            }

            var nextOrigin = otherOrigin(firstOrigin);
            return canRetryMethod(method, cls, firstOrigin).then(function (allowed) {
                if (!allowed) {
                    if (first.attempt.ok) return first.attempt.response;
                    return Promise.reject(first.attempt.error);
                }

                var stateNow = loadState();
                stateNow.activeOrigin = nextOrigin;
                stateNow.lastFailAt = Date.now();
                stateNow.lastFailReason = labelForOrigin(firstOrigin) + ' falló (' + cls.reason + '); usando ' + labelForOrigin(nextOrigin);
                saveState(stateNow);
                emitChange('failover');

                return executeOnce(nextOrigin).then(function (second) {
                    if (second.attempt.ok) return second.attempt.response;
                    return Promise.reject(second.attempt.error);
                });
            });
        });
    }

    function syncGlobalRouting(force) {
        if (!nativeFetch) return Promise.resolve(null);
        var now = Date.now();
        if (!force && now - lastGlobalSyncAt < GLOBAL_SYNC_INTERVAL_MS) {
            return globalSyncInFlight || Promise.resolve(getStatus());
        }
        if (globalSyncInFlight) return globalSyncInFlight;
        lastGlobalSyncAt = now;

        var candidates = [getEffectiveOrigin(), otherOrigin(getEffectiveOrigin())];

        function tryCandidate(idx) {
            if (idx >= candidates.length) return null;
            var origin = candidates[idx];
            return runNativeAttemptUrl(origin + ROUTING_ENDPOINT_PATH, { method: 'GET', cache: 'no-store' }, 8000)
                .then(function (res) {
                    if (res.status === 404 || res.status === 405) {
                        var st404 = loadState();
                        st404.forcedCheckedAt = Date.now();
                        saveState(st404);
                        return getStatus();
                    }
                    if (!res.ok) return tryCandidate(idx + 1);
                    return res.json().then(function (body) {
                        if (!body || !body.success || !body.data) return tryCandidate(idx + 1);
                        var prev = loadState();
                        var nextForced = normalizeForcedOrigin(body.data.forcedOrigin);
                        var changed = prev.forcedOrigin !== nextForced;
                        prev.forcedOrigin = nextForced;
                        prev.forcedUpdatedAt = body.data.updatedAt || null;
                        prev.forcedCheckedAt = Date.now();
                        saveState(prev);
                        if (changed) emitChange('global');
                        return getStatus();
                    }).catch(function () {
                        return tryCandidate(idx + 1);
                    });
                })
                .catch(function () {
                    return tryCandidate(idx + 1);
                });
        }

        globalSyncInFlight = Promise.resolve(tryCandidate(0)).then(function (r) {
            globalSyncInFlight = null;
            return r;
        }, function (err) {
            globalSyncInFlight = null;
            throw err;
        });
        return globalSyncInFlight;
    }

    function testOrigin(origin, timeoutMs) {
        var t = Date.now();
        return probeHealth(origin, timeoutMs || HEALTH_TIMEOUT_MS).then(function (healthy) {
            return {
                origin: origin,
                label: labelForOrigin(origin),
                healthy: !!healthy,
                ms: Date.now() - t
            };
        });
    }

    function applyGlobalOverride(forcedOrigin, updatedAt) {
        var s = loadState();
        s.forcedOrigin = normalizeForcedOrigin(forcedOrigin);
        s.forcedUpdatedAt = updatedAt || new Date().toISOString();
        s.forcedCheckedAt = Date.now();
        saveState(s);
        emitChange('global-local');
        return getStatus();
    }

    window.API_CONFIG = {
        __jcInstalled: true,
        PRIMARY_ORIGIN: PRIMARY_ORIGIN,
        SECONDARY_ORIGIN: SECONDARY_ORIGIN,
        getOrigin: getOrigin,
        getBaseUrl: getApiUrl,
        getApiUrl: getApiUrl,
        getAuthUrl: getAuthUrl,
        getStatus: getStatus,
        switchLocal: switchLocal,
        usePrimaryNow: function () { return switchLocal(PRIMARY_ORIGIN, 'manual-local'); },
        useBackupNow: function () { return switchLocal(SECONDARY_ORIGIN, 'manual-local'); },
        testOrigin: testOrigin,
        testPrimary: function () { return probeHealth(PRIMARY_ORIGIN, HEALTH_TIMEOUT_MS); },
        refreshGlobal: syncGlobalRouting,
        applyGlobalOverride: applyGlobalOverride,
        onChange: onChange
    };

    if (nativeFetch) {
        window.fetch = wrappedFetch;
    }

    loadState();

    setInterval(function () {
        var before = memoryState ? memoryState.activeOrigin : null;
        var s = loadState();
        if (before && s.activeOrigin !== before) {
            emitChange('month-reset-interval');
        }
    }, 60000);

    if (typeof setTimeout === 'function') {
        setTimeout(function () {
            syncGlobalRouting(true);
        }, 800);
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') {
                loadState();
                syncGlobalRouting(false);
            }
        });
    }
})();

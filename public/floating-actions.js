(function () {
  const WA_NUMBER = '573016726199';
  const WA_TEXT = encodeURIComponent('Hola CAJOMA, necesito ayuda.');
  const WA_LINK = `https://wa.me/${WA_NUMBER}?text=${WA_TEXT}`;
  const API_URL = 'https://restaurante-1-1bo2.onrender.com/api';

  let demoLimitModalAbierto = false;

  function mostrarModalMembresiaDemo() {
    if (demoLimitModalAbierto || document.getElementById('demoMembresiaModal')) return;
    demoLimitModalAbierto = true;

    if (window.Swal && typeof Swal.close === 'function') Swal.close();
    const swalFireOriginal = window.Swal && typeof Swal.fire === 'function' ? Swal.fire.bind(Swal) : null;
    if (swalFireOriginal) {
      Swal.fire = function () {
        return Promise.resolve({ dismissed: true });
      };
    }

    const overlay = document.createElement('div');
    overlay.id = 'demoMembresiaModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:30000;display:flex;align-items:center;justify-content:center;padding:1.25rem;background:rgba(0,0,0,0.82);backdrop-filter:blur(8px);font-family:Inter,system-ui,sans-serif;';
    overlay.innerHTML = `
      <div style="width:100%;max-width:420px;background:linear-gradient(145deg,#1f1f1f,#121212);border:1px solid rgba(212,165,116,0.35);border-radius:24px;padding:2rem 1.5rem;text-align:center;box-shadow:0 24px 70px rgba(0,0,0,0.6);">
        <div style="width:64px;height:64px;margin:0 auto 1rem;display:flex;align-items:center;justify-content:center;border-radius:50%;background:rgba(212,165,116,0.14);border:1px solid rgba(212,165,116,0.3);font-size:2rem;">🔒</div>
        <h2 style="margin:0 0 0.75rem;font-family:Georgia,serif;font-size:1.6rem;color:#d4a574;">CAJOMA - RESTOBAR</h2>
        <p style="margin:0 0 1.5rem;font-size:1rem;line-height:1.6;color:#e7ded2;">Para seguir utilizando CAJOMA - RESTOBAR debes adquirir la membresía.</p>
        <a href="/register.html" style="display:block;width:100%;padding:0.95rem 1rem;border-radius:14px;background:linear-gradient(135deg,#d4a574,#b8956a);color:#1a1a1a;font-weight:700;text-decoration:none;font-size:1rem;">Crear cuenta</a>
        <button type="button" id="demoMembresiaCerrar" style="margin-top:0.85rem;width:100%;padding:0.7rem;border-radius:12px;background:transparent;color:#d4a574;border:1px solid rgba(212,165,116,0.3);font-weight:600;cursor:pointer;font-size:0.95rem;">Ahora no</button>
      </div>`;

    const cerrar = () => {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      demoLimitModalAbierto = false;
      if (swalFireOriginal) Swal.fire = swalFireOriginal;
    };

    overlay.querySelector('#demoMembresiaCerrar').addEventListener('click', cerrar);
    overlay.addEventListener('click', evento => {
      if (evento.target === overlay) cerrar();
    });
    document.addEventListener('keydown', evento => {
      if (evento.key === 'Escape' && demoLimitModalAbierto) cerrar();
    }, { once: true });

    document.body.appendChild(overlay);
  }

  function instalarInterceptorDemoLimit() {
    if (window.__demoLimitInterceptor) return;
    window.__demoLimitInterceptor = true;

    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async function (...args) {
      const respuesta = await fetchOriginal(...args);

      if (respuesta.status === 403) {
        try {
          const clon = respuesta.clone();
          const datos = await clon.json();
          if (datos && datos.code === 'DEMO_LIMIT') {
            mostrarModalMembresiaDemo();
          }
        } catch (error) {}
      }

      return respuesta;
    };
  }

  function getUser() {
    try {
      return JSON.parse(localStorage.getItem('usuario') || sessionStorage.getItem('usuario') || 'null');
    } catch (e) {
      return null;
    }
  }

  function getToken() {
    return localStorage.getItem('token') || sessionStorage.getItem('token') || '';
  }

  function isDemoUser() {
    const u = getUser();
    return !!(u && (u.esDemo === true || u.email === 'demo@jcrt.demo'));
  }

  function getLogoScopeKey(user) {
    if (!user) return 'default';
    return String(user._id || user.id || user.nitRestaurante || user.nombreRestaurante || 'default');
  }

  function getSavedLogoUrl() {
    const user = getUser();
    const fromUser = (user && ((user.matiasConfig && user.matiasConfig.logoUrl) || user.logoUrl)) || '';
    if (fromUser) return fromUser;
    try {
      const key = 'jc_restaurant_logo_' + getLogoScopeKey(user);
      return localStorage.getItem(key) || '';
    } catch (e) {
      return '';
    }
  }

  function applyBrandLogo(logoUrl) {
    const targetSrc = (logoUrl && typeof logoUrl === 'string' && logoUrl.trim()) ? logoUrl.trim() : '/logo.svg';
    document.querySelectorAll('.sidebar-brand img.brand-logo, img.brand-logo').forEach((img) => {
      if (targetSrc === '/logo.svg') {
        img.removeAttribute('data-fallback-applied');
        if (img.getAttribute('src') !== '/logo.svg') {
          img.setAttribute('src', '/logo.svg');
        }
        return;
      }
      img.removeAttribute('data-fallback-applied');
      if (!img.dataset.jcLogoErrorBound) {
        img.dataset.jcLogoErrorBound = '1';
        img.addEventListener('error', () => {
          if (!img.dataset.fallbackApplied) {
            img.dataset.fallbackApplied = '1';
            img.setAttribute('src', '/logo.svg');
          }
        });
      }
      if (img.getAttribute('src') !== targetSrc) {
        img.setAttribute('src', targetSrc);
      }
    });
  }

  function syncBrandLogo(logoUrl) {
    const user = getUser();
    const scopeKey = getLogoScopeKey(user);
    const cleanUrl = (logoUrl && typeof logoUrl === 'string') ? logoUrl.trim() : '';
    try {
      if (cleanUrl) {
        localStorage.setItem('jc_restaurant_logo_' + scopeKey, cleanUrl);
      } else {
        localStorage.removeItem('jc_restaurant_logo_' + scopeKey);
      }
      if (user) {
        user.logoUrl = cleanUrl;
        user.matiasConfig = user.matiasConfig || {};
        user.matiasConfig.logoUrl = cleanUrl;
        localStorage.setItem('usuario', JSON.stringify(user));
      }
    } catch (e) {}
    applyBrandLogo(cleanUrl);
  }

  window.jcSyncBrandLogo = syncBrandLogo;

  async function initBrandLogoSync() {
    const saved = getSavedLogoUrl();
    applyBrandLogo(saved);

    const user = getUser();
    const token = getToken();
    const scopeKey = getLogoScopeKey(user);
    if (!saved && token && user && user.rol === 'admin') {
      try {
        const checkedKey = 'jc_logo_checked_' + scopeKey;
        if (!sessionStorage.getItem(checkedKey)) {
          sessionStorage.setItem(checkedKey, '1');
          const res = await fetch(`${API_URL}/auth/matias-config`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          if (res.ok) {
            const data = await res.json();
            const remoteLogo = data && data.success && data.data && data.data.logoUrl ? data.data.logoUrl : '';
            if (remoteLogo) {
              syncBrandLogo(remoteLogo);
            }
          }
        }
      } catch (e) {}
    }

    window.addEventListener('storage', (e) => {
      if (e.key && (e.key.startsWith('jc_restaurant_logo_') || e.key === 'usuario')) {
        applyBrandLogo(getSavedLogoUrl());
      }
    });
  }

  function initSidebarEnhancements() {
    const sidebar = document.getElementById('sidebar') || document.querySelector('.sidebar');
    if (!sidebar) return;

    let overlay = document.getElementById('sidebarOverlay') || document.querySelector('.sidebar-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'sidebarOverlay';
      overlay.className = 'sidebar-overlay';
      document.body.insertBefore(overlay, sidebar);
    }

    function syncSidebarState() {
      const isOpen = sidebar.classList.contains('active');
      document.body.classList.toggle('jc-sidebar-open', isOpen);
      if (overlay) {
        overlay.classList.toggle('active', isOpen);
      }
    }

    function closeSidebar() {
      if (!sidebar.classList.contains('active')) return;
      sidebar.classList.remove('active');
      sidebar.classList.remove('collapsed');
      if (overlay) overlay.classList.remove('active');
      const cw = document.getElementById('contentWrapper');
      if (cw) cw.classList.remove('expanded');
      document.body.classList.remove('jc-sidebar-open');
    }

    const observer = new MutationObserver(() => {
      syncSidebarState();
    });
    observer.observe(sidebar, { attributes: true, attributeFilter: ['class'] });

    document.addEventListener('click', (e) => {
      if (!sidebar.classList.contains('active')) return;
      if (sidebar.contains(e.target)) return;
      if (e.target.closest('.menu-toggle')) return;
      closeSidebar();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('active')) {
        closeSidebar();
      }
    });

    syncSidebarState();
  }

  function ensureStyles() {
    if (document.getElementById('jc-floating-actions-style')) return;
    const style = document.createElement('style');
    style.id = 'jc-floating-actions-style';
    style.textContent = `
      .jc-float-wrap{position:fixed;right:18px;bottom:18px;display:flex;flex-direction:column;gap:10px;z-index:9999;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
      .jc-float-btn{min-height:48px;padding:12px 16px;border-radius:999px;border:none;display:inline-flex;align-items:center;gap:10px;font-size:14px;font-weight:800;cursor:pointer;text-decoration:none;box-shadow:0 10px 24px rgba(0,0,0,.18);transition:transform .2s ease,box-shadow .2s ease,opacity .2s ease}
      .jc-float-btn:hover{transform:translateY(-2px);box-shadow:0 14px 30px rgba(0,0,0,.22)}
      .jc-float-btn:active{transform:translateY(0)}
      .jc-float-wa{background:#25D366;color:#fff}
      .jc-float-register{background:linear-gradient(135deg,#C9A227 0%,#E2C45A 100%);color:#2B2118}
      .jc-float-icon{width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
      .jc-float-icon svg{width:20px;height:20px;display:block}
      .jc-demo-badge{position:fixed;left:18px;bottom:18px;z-index:9998;background:rgba(43,33,24,.9);color:#F5EFE1;padding:10px 14px;border-radius:12px;font-size:12px;font-weight:700;box-shadow:0 8px 20px rgba(0,0,0,.18);font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:min(320px,calc(100vw - 36px));line-height:1.5}
      .jc-demo-badge strong{color:#E2C45A}
      body.jc-sidebar-open .menu-toggle,body:has(.sidebar.active) .menu-toggle{opacity:0!important;visibility:hidden!important;pointer-events:none!important;transform:scale(.85)!important}
      @media (max-width: 768px){.jc-float-wrap{right:14px;bottom:14px}.jc-float-btn{padding:12px 14px;font-size:13px}.jc-demo-badge{left:14px;right:14px;bottom:84px;max-width:none}}
      @media (prefers-reduced-motion: reduce){.jc-float-btn{transition:none!important}}
    `;
    document.head.appendChild(style);
  }

  function removeDemoReferralUI() {
    if (!isDemoUser()) return;
    document.querySelectorAll('a[href="referidos.html"], a[href*="referidos.html"]').forEach((el) => {
      el.style.display = 'none';
    });
    const page = (location.pathname.split('/').pop() || '').toLowerCase();
    if (page === 'referidos.html') {
      window.location.replace('administrador.html');
    }
  }

  function loadFcmPushModule() {
    if (window.jcPushFCM || document.querySelector('script[src="/scripts/push-fcm.js"]')) return;
    const script = document.createElement('script');
    script.src = '/scripts/push-fcm.js';
    script.defer = true;
    document.head.appendChild(script);
  }

  function ensureClientesFielesNavLink(canAccess, isAdmin) {
    const sidebarNav = document.querySelector('.sidebar-nav');
    if (!sidebarNav) return;

    const allExisting = Array.from(sidebarNav.querySelectorAll('a[href="clientes-fieles.html"]'));
    if (allExisting.length > 1) {
      allExisting.slice(1).forEach((el) => el.remove());
    }
    const existing = allExisting[0] || null;
    if (!canAccess) {
      if (existing) existing.style.display = 'none';
      return;
    }

    if (existing) {
      existing.style.display = '';
      return;
    }

    const link = document.createElement('a');
    link.href = 'clientes-fieles.html';
    link.className = 'nav-item' + ((location.pathname.split('/').pop() || '').toLowerCase() === 'clientes-fieles.html' ? ' active' : '');
    link.innerHTML = '<span class="nav-icon">⭐</span><span>Clientes fieles</span>';

    const adminSection = document.getElementById('adminSection');
    if (isAdmin && adminSection) {
      const ajustesLink = adminSection.querySelector('a[href="ajustes.html"]');
      if (ajustesLink) {
        adminSection.insertBefore(link, ajustesLink);
      } else {
        adminSection.appendChild(link);
      }
    } else {
      const firstSection = sidebarNav.querySelector('.nav-section');
      if (firstSection) {
        firstSection.appendChild(link);
      } else {
        sidebarNav.appendChild(link);
      }
    }

    if (window.jcIcon && typeof window.jcIcon.replaceNavIcons === 'function') {
      window.jcIcon.replaceNavIcons();
    }
  }

  async function initLoyaltySidebarAccess() {
    const user = getUser();
    const token = getToken();
    if (!user || !token) return;

    if (user.rol === 'admin') {
      ensureClientesFielesNavLink(true, true);
      return;
    }

    if (user.rol === 'cajero') {
      if (user.permisos && user.permisos.sumarSellos === true) {
        ensureClientesFielesNavLink(true, false);
      }
      try {
        const res = await fetch(`${API_URL}/auth/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        const permisos = (data && data.data && data.data.permisos) || {};
        user.permisos = permisos;
        try { localStorage.setItem('usuario', JSON.stringify(user)); } catch (_) {}
        ensureClientesFielesNavLink(permisos.sumarSellos === true, false);
      } catch (_) {}
    } else {
      ensureClientesFielesNavLink(false, false);
    }
  }

  function renameQrNavLink() {
    document.querySelectorAll('.sidebar-nav a[href="qr-generator.html"]').forEach((link) => {
      const spans = link.querySelectorAll('span');
      if (spans.length >= 2) {
        spans[spans.length - 1].textContent = 'Enlaces especiales';
      }
    });
  }

  function ensureReservasNavLink() {
    const user = getUser();
    const sidebarNav = document.querySelector('.sidebar-nav');
    if (!sidebarNav) return;

    const canAccess = !!(user && (user.rol === 'admin' || user.rol === 'cajero'));
    const allExisting = Array.from(sidebarNav.querySelectorAll('a[href="reservas.html"]'));
    if (allExisting.length > 1) allExisting.slice(1).forEach((el) => el.remove());
    const existing = allExisting[0] || null;

    if (!canAccess) {
      if (existing) existing.style.display = 'none';
      return;
    }
    if (existing) {
      existing.style.display = '';
      return;
    }

    const link = document.createElement('a');
    link.href = 'reservas.html';
    link.className = 'nav-item' + ((location.pathname.split('/').pop() || '').toLowerCase() === 'reservas.html' ? ' active' : '');
    link.innerHTML = '<span class="nav-icon">📅</span><span>Reservas</span>';

    const qrLink = sidebarNav.querySelector('a[href="qr-generator.html"]');
    if (qrLink && qrLink.parentNode) {
      qrLink.parentNode.insertBefore(link, qrLink.nextSibling);
    } else {
      const firstSection = sidebarNav.querySelector('.nav-section') || sidebarNav;
      firstSection.appendChild(link);
    }

    if (window.jcIcon && typeof window.jcIcon.replaceNavIcons === 'function') {
      window.jcIcon.replaceNavIcons();
    }
  }

  function ensureThemeStylesheet() {
    const page = (location.pathname.split('/').pop() || '').toLowerCase();
    const skip = new Set(['', 'index.html', 'register.html', 'menu-cliente.html', 'hacer-pedido.html', 'seguimiento.html', 'reservas-cliente.html', 'tarjeta-fidelidad.html']);
    if (skip.has(page)) return;
    if (document.querySelector('link[href*="theme.css"]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/theme.css';
    document.head.appendChild(link);
  }

  function unifySidebarNav() {
    const page = (location.pathname.split('/').pop() || '').toLowerCase();
    const skip = new Set(['', 'index.html', 'register.html', 'menu-cliente.html', 'hacer-pedido.html', 'seguimiento.html', 'reservas-cliente.html', 'tarjeta-fidelidad.html', 'superadmin.html']);
    if (skip.has(page)) return;

    const sidebarNav = document.querySelector('.sidebar-nav');
    if (!sidebarNav) return;

    const user = getUser();
    const isAdmin = !!(user && user.rol === 'admin');
    const isMesero = !!(user && user.rol === 'mesero');
    const isCajero = !!(user && user.rol === 'cajero');
    const isDemo = isDemoUser();
    const canSellos = isAdmin || (isCajero && user && user.permisos && user.permisos.sumarSellos === true);

    const principalItems = [
      { href: 'productos.html', icon: '🍽️', label: 'Platos' },
      { href: 'pedidos.html', icon: '📋', label: 'Pedidos' },
      { href: 'gastos.html', icon: '🧾', label: 'Gastos' },
      { href: 'qr-generator.html', icon: '🔗', label: 'Enlaces especiales' },
      ...(isAdmin || isCajero ? [{ href: 'reservas.html', icon: '📅', label: 'Reservas' }] : []),
      { href: 'reportes.html', icon: '📊', label: 'Reportes' },
      { href: 'facturas.html', icon: '📄', label: 'Facturas' },
      { href: 'cocina.html', icon: '👨‍🍳', label: 'Cocina' },
      { href: 'catalogo-productos.html', icon: '📖', label: 'Catálogo' },
      { href: 'alimentos.html', icon: '🥫', label: 'Alimentos' },
      ...(!isDemo ? [{ href: 'referidos.html', icon: '🎁', label: 'Referidos' }] : []),
      ...(!isAdmin && canSellos ? [{ href: 'clientes-fieles.html', icon: '⭐', label: 'Clientes fieles' }] : [])
    ];

    const adminItems = [
      { href: 'administrador.html', icon: '👥', label: 'Usuarios' },
      { href: 'liquidacion.html', icon: '💰', label: 'Liquidación' },
      { href: 'historial-liquidaciones.html', icon: '📜', label: 'Historial' },
      { href: 'solicitudes.html', icon: '🙋', label: 'Solicitudes' },
      { href: 'clientes-fieles.html', icon: '⭐', label: 'Clientes fieles' },
      { href: 'ajustes.html', icon: '⚙️', label: 'Ajustes' }
    ];

    const renderItem = (item) => {
      const active = page === item.href.toLowerCase() ? ' active' : '';
      return `<a href="${item.href}" class="nav-item${active}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span></a>`;
    };

    if (isMesero) {
      sidebarNav.innerHTML = `<div class="nav-section">${renderItem({ href: 'pedidos.html', icon: '📋', label: 'Pedidos' })}</div>`;
      return;
    }

    sidebarNav.innerHTML = `
      <div class="nav-section">
        <div class="nav-section-title">Principal</div>
        ${principalItems.map(renderItem).join('')}
      </div>
      <div class="nav-section" id="adminSection" style="display:${isAdmin ? 'block' : 'none'};">
        <div class="nav-section-title">Administración</div>
        ${adminItems.map(renderItem).join('')}
      </div>
    `;
  }

  function render() {
    ensureThemeStylesheet();
    ensureStyles();
    removeDemoReferralUI();
    initSidebarEnhancements();
    initBrandLogoSync();
    loadFcmPushModule();
    unifySidebarNav();
    initLoyaltySidebarAccess();

    const page = (location.pathname.split('/').pop() || '').toLowerCase();
    const paginasClienteQR = new Set(['menu-cliente.html', 'hacer-pedido.html', 'seguimiento.html']);
    if (paginasClienteQR.has(page)) return;

    if (document.getElementById('jcFloatingActions')) return;

    const wrap = document.createElement('div');
    wrap.id = 'jcFloatingActions';
    wrap.className = 'jc-float-wrap';

    if (isDemoUser()) {
      const reg = document.createElement('a');
      reg.className = 'jc-float-btn jc-float-register';
      reg.href = 'register.html';
      reg.setAttribute('aria-label', 'Crear mi cuenta');
      reg.innerHTML = '<span class="jc-float-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg></span><span>Crear mi cuenta</span>';
      reg.addEventListener('click', () => {
        try {
          localStorage.removeItem('token');
          localStorage.removeItem('usuario');
        } catch (e) {}
      });
      wrap.appendChild(reg);


    }

    const wa = document.createElement('a');
    wa.className = 'jc-float-btn jc-float-wa';
    wa.href = WA_LINK;
    wa.target = '_blank';
    wa.rel = 'noopener noreferrer';
    wa.setAttribute('aria-label', 'WhatsApp CAJOMA');
    wa.innerHTML = '<span class="jc-float-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.52 3.48A11.94 11.94 0 0 0 12.02 0C5.39 0 .02 5.37.02 12c0 2.12.55 4.19 1.6 6.02L0 24l6.15-1.6A11.95 11.95 0 0 0 12.01 24h.01c6.62 0 12-5.37 12-12 0-3.2-1.25-6.21-3.5-8.52zM12.02 21.82h-.01a9.9 9.9 0 0 1-5.04-1.38l-.36-.21-3.65.95.97-3.56-.24-.37a9.86 9.86 0 0 1-1.51-5.25c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.12 1.03 6.98 2.9a9.82 9.82 0 0 1 2.9 6.99c0 5.45-4.44 9.82-9.94 9.82zm5.43-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51l-.57-.01c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.49 0 1.47 1.07 2.89 1.22 3.09.15.2 2.1 3.21 5.08 4.5.71.31 1.27.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.28.17-1.41-.07-.13-.27-.2-.57-.35z"/></svg></span><span>WhatsApp</span>';
    wrap.appendChild(wa);

    document.body.appendChild(wrap);
  }

  instalarInterceptorDemoLimit();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
})();

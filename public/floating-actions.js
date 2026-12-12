(function () {
  const WA_NUMBER = '573016726199';
  const WA_TEXT = encodeURIComponent('Hola CAJOMA, necesito ayuda.');
  const WA_LINK = `https://wa.me/${WA_NUMBER}?text=${WA_TEXT}`;

  function getUser() {
    try { return JSON.parse(localStorage.getItem('usuario') || 'null'); } catch (e) { return null; }
  }

  function isDemoUser() {
    const u = getUser();
    return !!(u && (u.esDemo === true || u.email === 'demo@jcrt.demo'));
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
    // Si la página actual es referidos, redirigir fuera
    const page = (location.pathname.split('/').pop() || '').toLowerCase();
    if (page === 'referidos.html') {
      window.location.replace('administrador.html');
    }
  }

  function render() {
    if (document.getElementById('jcFloatingActions')) return;
    ensureStyles();
    removeDemoReferralUI();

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

      if (!document.getElementById('jcDemoBadge')) {
        const badge = document.createElement('div');
        badge.id = 'jcDemoBadge';
        badge.className = 'jc-demo-badge';
        badge.innerHTML = '<strong>Modo demo CAJOMA.</strong> Puedes probar todo. Los datos de esta demo se reinician automáticamente cada semana.';
        document.body.appendChild(badge);
      }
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
})();

// Promo de referidos: se muestra una vez después de iniciar sesión (flag en localStorage)
(() => {
  const FLAG = 'mostrar_promo_referidos';
  const SEEN_PREFIX = 'jc_ref_promo_seen_';

  function getStoredUser() {
    try { return JSON.parse(localStorage.getItem('usuario') || 'null'); } catch (e) { return null; }
  }

  function isDemoSession() {
    const u = getStoredUser();
    return !!(localStorage.getItem('esDemo') === 'true' || (u && u.esDemo));
  }

  function getCode() {
    const u = getStoredUser();
    return (u && (u.codigoReferido || u.codigo_referido || u.codigo)) ? String(u.codigoReferido || u.codigo_referido || u.codigo).toUpperCase() : '';
  }

  function getSeenKey() {
    const u = getStoredUser();
    const id = (u && (u._id || u.id || u.email || u.usuario)) || 'anon';
    return SEEN_PREFIX + String(id).toLowerCase();
  }
  function getHintKey() {
    const u = getStoredUser();
    const id = (u && (u._id || u.id || u.email || u.usuario)) || 'anon';
    return 'jc_ref_hint_pending_' + String(id).toLowerCase();
  }

  function isSeen() {
    try { return localStorage.getItem(getSeenKey()) === '1'; } catch (e) { return false; }
  }

  function markSeen() {
    try { localStorage.setItem(getSeenKey(), '1'); } catch (e) {}
  }

  function isHintPending() {
    try { return localStorage.getItem(getHintKey()) === '1'; } catch (e) { return false; }
  }
  function setHintPending() {
    try { localStorage.setItem(getHintKey(), '1'); } catch (e) {}
  }
  function clearHintPending() {
    try { localStorage.removeItem(getHintKey()); } catch (e) {}
  }

  function shouldShow() {
    return localStorage.getItem(FLAG) === '1' && !!localStorage.getItem('token') && !isDemoSession();
  }

  function removeFlag() { localStorage.removeItem(FLAG); }

  function ensureStyles() {
    if (document.getElementById('refPromoStyles')) return;
    const style = document.createElement('style');
    style.id = 'refPromoStyles';
    style.textContent = `
      .ref-promo-overlay{position:fixed;inset:0;background:rgba(43,33,24,.42);display:flex;align-items:center;justify-content:center;padding:16px;z-index:12000;opacity:0;transition:opacity .25s ease}
      .ref-promo-overlay.show{opacity:1}
      .ref-promo-card{width:min(430px,100%);background:#FBF7EE;border:1px solid #E6DDC8;border-radius:20px;box-shadow:0 20px 60px rgba(43,33,24,.24);overflow:hidden;transform:translateY(14px) scale(.98);transition:transform .28s cubic-bezier(.2,.8,.2,1),opacity .28s ease;position:relative}
      .ref-promo-overlay.show .ref-promo-card{transform:translateY(0) scale(1)}
      .ref-promo-top{background:linear-gradient(135deg,#183A37 0%,#234542 55%,#2B2118 100%);padding:22px 20px 18px;color:#F5EFE1;position:relative}
      .ref-promo-close{position:absolute;top:12px;right:12px;width:34px;height:34px;border-radius:10px;border:1px solid rgba(245,239,225,.18);background:rgba(245,239,225,.08);color:#F5EFE1;font-size:18px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}
      .ref-promo-close:hover{background:rgba(245,239,225,.16)}
      .ref-promo-badge{display:inline-flex;align-items:center;padding:6px 10px;border-radius:999px;background:rgba(245,239,225,.1);border:1px solid rgba(245,239,225,.16);font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin-bottom:12px;color:#F3EBCF}
      .ref-promo-title{font-size:28px;line-height:1.1;font-weight:800;margin:0 0 8px;color:#F5EFE1}
      .ref-promo-sub{font-size:13px;line-height:1.7;color:rgba(245,239,225,.9);margin:0;max-width:320px}
      .ref-promo-body{padding:16px}
      .ref-promo-code-wrap{background:#FFFFFF;border:1px solid #E6DDC8;border-radius:14px;padding:12px 14px;margin-bottom:12px}
      .ref-promo-code-label{font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8A7F6B;margin-bottom:6px}
      .ref-promo-code{font-size:28px;font-weight:800;letter-spacing:.14em;color:#183A37;line-height:1}
      .ref-promo-note{font-size:12px;line-height:1.65;color:#6F6657;margin:0 0 14px}
      .ref-promo-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      .ref-promo-btn{min-height:44px;padding:11px 14px;border-radius:12px;font-size:13px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid transparent;transition:transform .2s ease,box-shadow .2s ease,background .2s ease}
      .ref-promo-btn:hover{transform:translateY(-1px)}
      .ref-promo-btn:disabled{opacity:.6;cursor:not-allowed;transform:none;box-shadow:none}
      .ref-promo-btn.copy{background:#fff;color:#2B2118;border-color:#D8CDB3}
      .ref-promo-btn.copy:hover{background:#F5EFE1}
      .ref-promo-btn.wa{background:#25D366;color:#fff}
      .ref-promo-btn.wa:hover{box-shadow:0 8px 18px rgba(37,211,102,.22)}
      .ref-promo-btn.ok{grid-column:1/-1;background:linear-gradient(135deg,#183A37 0%,#2B2118 100%);color:#F5EFE1;box-shadow:0 8px 18px rgba(24,58,55,.18)}
      .ref-promo-btn.ok:hover{box-shadow:0 10px 22px rgba(24,58,55,.24)}
      .ref-spotlight-overlay{position:fixed;inset:0;background:rgba(43,33,24,.62);z-index:13000;opacity:0;transition:opacity .25s ease}
      .ref-spotlight-overlay.show{opacity:1}
      .ref-spotlight-clone{position:fixed;z-index:13020;display:flex;align-items:center;gap:12px;padding:10px 1.5rem;border-radius:12px;background:linear-gradient(135deg,#183A37 0%,#234542 100%);color:#F5EFE1;text-decoration:none;font-size:14px;font-weight:700;box-shadow:0 0 0 2px #C9A227,0 0 0 6px rgba(201,162,39,.18),0 14px 30px rgba(0,0,0,.28);animation:refPulse 1.4s ease-in-out infinite;white-space:nowrap}
      .ref-spotlight-clone .nav-icon{font-size:18px;width:22px;text-align:center}
      .ref-spotlight-tooltip{position:fixed;z-index:13030;max-width:260px;background:#FBF7EE;color:#2B2118;border:1px solid #E6DDC8;border-radius:14px;padding:12px 14px;box-shadow:0 14px 30px rgba(43,33,24,.22);font-size:13px;line-height:1.6;font-weight:600}
      .ref-spotlight-tooltip::before{content:'';position:absolute;left:28px;top:-7px;width:14px;height:14px;background:#FBF7EE;border-left:1px solid #E6DDC8;border-top:1px solid #E6DDC8;transform:rotate(45deg)}
      .ref-spotlight-tooltip .arrow{display:inline-block;color:#C9A227;font-size:18px;margin-right:6px;vertical-align:-2px}
      @keyframes refPulse{0%,100%{box-shadow:0 0 0 2px #C9A227,0 0 0 6px rgba(201,162,39,.18),0 14px 30px rgba(0,0,0,.28)}50%{box-shadow:0 0 0 2px #E2C45A,0 0 0 10px rgba(201,162,39,.12),0 16px 34px rgba(0,0,0,.32)}}
      @media (max-width:480px){
        .ref-promo-overlay{padding:12px;align-items:flex-end}
        .ref-promo-card{width:100%;border-radius:18px}
        .ref-promo-top{padding:18px 16px 16px}
        .ref-promo-title{font-size:24px}
        .ref-promo-sub{font-size:12px;line-height:1.65;max-width:none}
        .ref-promo-body{padding:14px}
        .ref-promo-code{font-size:26px}
        .ref-promo-actions{grid-template-columns:1fr}
        .ref-promo-btn{width:100%}
        .ref-spotlight-tooltip{max-width:220px;font-size:12px}
      }
      @media (prefers-reduced-motion: reduce){.ref-promo-overlay,.ref-promo-card,.ref-promo-btn,.ref-spotlight-overlay,.ref-spotlight-clone{animation:none!important;transition:none!important}}
    `;
    document.head.appendChild(style);
  }

  async function copyText(text, btn) {
    if (!text) return;
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copiado';
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); btn.textContent = 'Copiado'; } catch (_) { btn.textContent = 'Cópialo'; }
      document.body.removeChild(ta);
    }
    setTimeout(() => { btn.textContent = original; }, 1600);
  }

  function buildWhatsappLink(code) {
    const link = `${window.location.origin}/register.html?ref=${encodeURIComponent(code || '')}`;
    const msg = `Hola! Te recomiendo CAJOMA para manejar tu negocio más fácil.\n\nRegístrate con mi código ${code} y recibe 25% de descuento en tu primer mes.\n\n${link}`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }

  function findReferidosLink() {
    const links = Array.from(document.querySelectorAll('a.nav-item[href*="referidos.html"]'));
    return links.find(a => a.offsetParent !== null) || links[0] || null;
  }

  function ensureSidebarOpen() {
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (sidebar) sidebar.classList.add('open');
    if (overlay) overlay.classList.add('active');
  }

  function spotlightReferidos(targetEl, opts) {
    ensureSidebarOpen();
    const target = targetEl || findReferidosLink();
    if (!target) { markSeen(); clearHintPending(); return; }
    const options = opts || {};

    const spot = document.createElement('div');
    spot.className = 'ref-spotlight-overlay';

    const clone = document.createElement('a');
    clone.className = 'ref-spotlight-clone';
    clone.href = 'referidos.html';
    const icon = target.querySelector('.nav-icon');
    clone.innerHTML = (icon ? `<span class="nav-icon">${icon.textContent}</span>` : '') + '<span>Referidos</span>';

    const tip = document.createElement('div');
    tip.className = 'ref-spotlight-tooltip';
    tip.innerHTML = '<span class="arrow">↖</span>Puedes presionar aquí cuando quieras invitar a alguien';
    tip.style.visibility = 'hidden';

    const place = () => {
      const rr = target.getBoundingClientRect();
      clone.style.left = rr.left + 'px';
      clone.style.top = rr.top + 'px';
      clone.style.width = Math.max(rr.width, 180) + 'px';
      clone.style.minHeight = rr.height + 'px';
      const tipLeft = Math.min(window.innerWidth - 250, Math.max(12, rr.left + 10));
      const tipTop = Math.min(window.innerHeight - 100, rr.bottom + 14);
      tip.style.left = tipLeft + 'px';
      tip.style.top = tipTop + 'px';
      tip.style.visibility = 'visible';
    };

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      markSeen();
      clearHintPending();
      spot.classList.remove('show');
      setTimeout(() => { spot.remove(); clone.remove(); tip.remove(); }, 220);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };

    clone.addEventListener('click', (e) => {
      e.preventDefault();
      markSeen();
      window.location.href = 'referidos.html';
    });
    spot.addEventListener('click', cleanup);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);

    document.body.appendChild(spot);
    document.body.appendChild(clone);
    document.body.appendChild(tip);
    place();
    // reubicar tras animación de apertura del sidebar en móvil
    setTimeout(place, 180);
    setTimeout(place, 360);
    requestAnimationFrame(() => spot.classList.add('show'));

    // si se abrió desde el menú toggle, cerrar spotlight al cerrar el menú
    if (options.watchSidebar) {
      const sidebar = document.querySelector('.sidebar');
      const watch = setInterval(() => {
        const open = sidebar && (sidebar.classList.contains('open') || sidebar.classList.contains('active'));
        if (!open) { clearInterval(watch); cleanup(); }
      }, 250);
      const stop = () => clearInterval(watch);
      clone.addEventListener('click', stop);
      spot.addEventListener('click', stop);
    }
  }

  function show(code) {
    ensureStyles();
    const overlay = document.createElement('div');
    overlay.className = 'ref-promo-overlay';
    const safeCode = code || '';
    overlay.innerHTML = `
      <div class="ref-promo-card" role="dialog" aria-modal="true" aria-label="Refiere y gana">
        <div class="ref-promo-top">
          <button class="ref-promo-close" type="button" aria-label="Cerrar">×</button>
          <div class="ref-promo-badge">Beneficio CAJOMA</div>
          <h2 class="ref-promo-title">Refiere y gana</h2>
          <p class="ref-promo-sub">Comparte tu código. Cuando tu invitado sea aprobado, ganas <strong>1 mes gratis</strong> y él recibe <strong>25% de descuento</strong>.</p>
        </div>
        <div class="ref-promo-body">
          <div class="ref-promo-code-wrap">
            <div class="ref-promo-code-label">Tu código personal</div>
            <div class="ref-promo-code" id="refPromoCode">${safeCode || '------'}</div>
          </div>
          <p class="ref-promo-note">Es único y siempre será el mismo para tu cuenta.</p>
          <div class="ref-promo-actions">
            <button class="ref-promo-btn copy" type="button" id="refPromoCopy" ${safeCode ? '' : 'disabled'}>Copiar código</button>
            <a class="ref-promo-btn wa" id="refPromoWa" href="${safeCode ? buildWhatsappLink(safeCode) : '#'}" target="_blank" rel="noopener noreferrer" ${safeCode ? '' : 'aria-disabled="true"'}>Compartir por WhatsApp</a>
            <button class="ref-promo-btn ok" type="button" id="refPromoOk">Entendido</button>
          </div>
        </div>
      </div>`;

    function closeModal(then) {
      overlay.classList.remove('show');
      setTimeout(() => { overlay.remove(); if (then) then(); }, 240);
    }
    function dismissOnly() { markSeen(); closeModal(); }

    overlay.addEventListener('click', (e) => { if (e.target === overlay) dismissOnly(); });
    overlay.querySelector('.ref-promo-close').addEventListener('click', dismissOnly);
    const copyBtn = overlay.querySelector('#refPromoCopy');
    copyBtn.addEventListener('click', () => copyText(safeCode, copyBtn));
    const waBtn = overlay.querySelector('#refPromoWa');
    waBtn.addEventListener('click', (e) => { if (!safeCode) e.preventDefault(); });

    overlay.querySelector('#refPromoOk').addEventListener('click', () => {
      markSeen(); // no volver a mostrar después de entender
      setHintPending(); // mostrar pista al abrir el menú toggle
      const card = overlay.querySelector('.ref-promo-card');
      const target = findReferidosLink();
      if (target && card) {
        const cr = card.getBoundingClientRect();
        ensureSidebarOpen(); // en móvil abre el menú para ubicar el destino
        setTimeout(() => {
          const tr = target.getBoundingClientRect();
          const dx = (tr.left + tr.width / 2) - (cr.left + cr.width / 2);
          const dy = (tr.top + tr.height / 2) - (cr.top + cr.height / 2);
          card.style.transition = 'transform .55s cubic-bezier(.4,0,.2,1), opacity .55s ease';
          card.style.transformOrigin = 'center center';
          card.style.transform = `translate(${dx}px, ${dy}px) scale(0.12)`;
          card.style.opacity = '0.15';
          setTimeout(() => { overlay.remove(); spotlightReferidos(target); }, 560);
        }, 140);
      } else {
        closeModal();
      }
    });

    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));
  }

  function bindMenuHint() {
    if (window.__jcRefHintBound) return;
    window.__jcRefHintBound = true;
    const trigger = () => {
      if (!isHintPending()) return;
      const sidebar = document.querySelector('.sidebar');
      const open = sidebar && (sidebar.classList.contains('open') || sidebar.classList.contains('active'));
      if (!open) return;
      // esperar a que el sidebar termine de abrir y posicionar
      setTimeout(() => {
        if (!isHintPending()) return;
        if (document.querySelector('.ref-spotlight-overlay')) return;
        spotlightReferidos(findReferidosLink(), { watchSidebar: true });
      }, 160);
    };

    document.addEventListener('click', (e) => {
      const toggle = e.target.closest('.menu-toggle, #menuToggle, [data-menu-toggle], .hamburger, .btn-menu');
      if (toggle) setTimeout(trigger, 80);
    });

    // por si el toggle se hace por JS sin click capturable en esos selectores
    const sidebar = document.querySelector('.sidebar');
    if (sidebar && window.MutationObserver) {
      const obs = new MutationObserver(() => trigger());
      obs.observe(sidebar, { attributes: true, attributeFilter: ['class'] });
    }
  }

  async function init() {
    const token = localStorage.getItem('token');
    const usuarioRaw = localStorage.getItem('usuario');
    if (!token || !usuarioRaw) return;

    let usuario = null;
    try { usuario = JSON.parse(usuarioRaw); } catch (e) { return; }
    if (usuario && (usuario.esDemo || usuario.role === 'superadmin')) return;

    const page = (location.pathname.split('/').pop() || '').toLowerCase();
    if (['index.html', 'register.html', ''].includes(page)) return;

    // Siempre enganchar pista si quedó pendiente (p. ej. dio Entendido y luego navegó)
    bindMenuHint();

    // Mostrar solo una vez por inicio de sesión
    const showPromo = localStorage.getItem('mostrar_promo_referidos') === '1';
    if (!showPromo) return;

    // Consumir el flag de inmediato para que no vuelva a salir en esta sesión
    localStorage.removeItem('mostrar_promo_referidos');
    // Si este usuario ya vio y entendió la guía, no mostrar nunca más
    if (isSeen()) return;

    let code = (usuario && usuario.codigoReferido ? String(usuario.codigoReferido) : '').trim().toUpperCase();

    // Si no está en localStorage, intentar obtenerlo fresco del servidor
    if (!code) {
      const apiBase = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? 'http://localhost:4000/api/auth'
        : 'https://restaurante-1-1bo2.onrender.com/api/auth';
      try {
        const resp = await fetch(`${apiBase}/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.data) {
            localStorage.setItem('usuario', JSON.stringify(data.data));
            code = (data.data.codigoReferido || '').toUpperCase();
          }
        }
      } catch (e) { /* silencioso */ }
    }

    // Pequeño delay para que se sienta como bienvenida tras entrar
    setTimeout(() => show(code), 700);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

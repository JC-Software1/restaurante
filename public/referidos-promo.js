(function () {
  const FLAG = 'mostrar_promo_referidos';
  if (localStorage.getItem(FLAG) !== '1') return;

  function getStoredUser() {
    try { return JSON.parse(localStorage.getItem('usuario') || 'null'); } catch (e) { return null; }
  }

  function isDemoUser() {
    const u = getStoredUser();
    return !!(u && (u.esDemo === true || u.email === 'demo@jcrt.demo'));
  }

  function getCode() {
    const u = getStoredUser();
    return (u && (u.codigoReferido || u.codigo_referido || u.codigo)) ? String(u.codigoReferido || u.codigo_referido || u.codigo).toUpperCase() : '';
  }

  function removeFlag() { localStorage.removeItem(FLAG); }

  function ensureStyles() {
    if (document.getElementById('refPromoStyles')) return;
    const style = document.createElement('style');
    style.id = 'refPromoStyles';
    style.textContent = `
      .ref-promo-overlay{position:fixed;inset:0;background:rgba(43,33,24,.42);display:flex;align-items:center;justify-content:center;padding:16px;z-index:12000;opacity:0;transition:opacity .25s ease}
      .ref-promo-overlay.show{opacity:1}
      .ref-promo-card{width:min(430px,100%);background:#FBF7EE;border:1px solid #E6DDC8;border-radius:20px;box-shadow:0 20px 60px rgba(43,33,24,.24);overflow:hidden;transform:translateY(14px) scale(.98);transition:transform .28s cubic-bezier(.2,.8,.2,1);position:relative}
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
      .ref-promo-link{display:block;margin-top:12px;text-align:center;font-size:12px;color:#8A6A12;font-weight:700;text-decoration:none}
      .ref-promo-link:hover{text-decoration:underline}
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
      }
      @media (prefers-reduced-motion: reduce){.ref-promo-overlay,.ref-promo-card,.ref-promo-btn{animation:none!important;transition:none!important}}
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
    const msg = `Hola! Te recomiendo JC-RT para manejar tu negocio más fácil.\n\nRegístrate con mi código ${code} y recibe 25% de descuento en tu primer mes.\n\n${link}`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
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
          <div class="ref-promo-badge">Beneficio JC-RT</div>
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
          </div>
          <a class="ref-promo-link" href="referidos.html">Ver mis referidos</a>
        </div>
      </div>`;

    function close() {
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 240);
    }

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('.ref-promo-close').addEventListener('click', close);
    const copyBtn = overlay.querySelector('#refPromoCopy');
    copyBtn.addEventListener('click', () => copyText(safeCode, copyBtn));
    const waBtn = overlay.querySelector('#refPromoWa');
    waBtn.addEventListener('click', (e) => { if (!safeCode) e.preventDefault(); });

    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));
  }

  async function init() {
    removeFlag();
    if (isDemoUser()) return;
    let code = getCode();

    // Si no hay código en localStorage, intentar obtenerlo del perfil
    if (!code) {
      const token = localStorage.getItem('token');
      if (token) {
        try {
          const resp = await fetch('https://restaurante-1-1bo2.onrender.com/api/auth/me', {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          const data = await resp.json();
          if (resp.ok && data && data.data) {
            localStorage.setItem('usuario', JSON.stringify(data.data));
            code = (data.data.codigoReferido || '').toUpperCase();
          }
        } catch (e) { /* silencioso */ }
      }
    }

    // Mostrar solo en páginas de la app (no en login/registro)
    const page = (location.pathname.split('/').pop() || '').toLowerCase();
    if (['index.html', 'register.html', ''].includes(page)) return;

    // Pequeño delay para que se sienta como bienvenida tras entrar
    setTimeout(() => show(code), 700);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

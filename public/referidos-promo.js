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
      .ref-promo-overlay{position:fixed;inset:0;background:rgba(43,33,24,.45);display:flex;align-items:center;justify-content:center;padding:20px;z-index:12000;opacity:0;transition:opacity .28s ease}
      .ref-promo-overlay.show{opacity:1}
      .ref-promo-card{width:min(560px,100%);background:#FBF7EE;border:1px solid #E6DDC8;border-radius:24px;box-shadow:0 24px 70px rgba(0,0,0,.28);overflow:hidden;transform:translateY(18px) scale(.96);transition:transform .32s cubic-bezier(.2,.8,.2,1);position:relative}
      .ref-promo-overlay.show .ref-promo-card{transform:translateY(0) scale(1)}
      .ref-promo-top{background:linear-gradient(135deg,#183A37 0%,#2B2118 100%);padding:28px 28px 24px;color:#F5EFE1;position:relative;overflow:hidden}
      .ref-promo-glow{position:absolute;border-radius:999px;filter:blur(2px);opacity:.9;animation:refFloat 5s ease-in-out infinite}
      .ref-promo-glow.g1{width:160px;height:160px;right:-40px;top:-50px;background:rgba(201,162,39,.28)}
      .ref-promo-glow.g2{width:90px;height:90px;left:18px;bottom:-30px;background:rgba(245,239,225,.12);animation-delay:.8s}
      .ref-promo-badge{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;background:rgba(245,239,225,.12);border:1px solid rgba(245,239,225,.18);font-size:12px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;margin-bottom:14px;position:relative}
      .ref-promo-title{font-size:34px;line-height:1.05;font-weight:800;margin:0 0 10px;color:#F5EFE1;position:relative}
      .ref-promo-sub{font-size:15px;line-height:1.75;color:rgba(245,239,225,.9);margin:0;position:relative}
      .ref-promo-body{padding:22px 24px 24px}
      .ref-promo-code-wrap{background:#FFFFFF;border:1px solid #E6DDC8;border-radius:16px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}
      .ref-promo-code-label{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#8A7F6B;margin-bottom:4px}
      .ref-promo-code{font-size:30px;font-weight:800;letter-spacing:.12em;color:#183A37;line-height:1}
      .ref-promo-copy{min-height:44px;padding:10px 16px;border:none;border-radius:12px;background:#C9A227;color:#2B2118;font-weight:700;font-size:14px;cursor:pointer;transition:transform .2s ease,box-shadow .2s ease}
      .ref-promo-copy:hover{transform:translateY(-1px);box-shadow:0 8px 18px rgba(201,162,39,.25)}
      .ref-promo-copy:disabled{opacity:.6;cursor:not-allowed;transform:none;box-shadow:none}
      .ref-promo-note{font-size:13px;line-height:1.7;color:#6B614F;margin:0 0 18px}
      .ref-promo-actions{display:flex;gap:10px;flex-wrap:wrap}
      .ref-promo-btn{min-height:44px;padding:12px 18px;border-radius:12px;font-size:14px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;transition:transform .2s ease,box-shadow .2s ease,background .2s ease}
      .ref-promo-btn.primary{background:linear-gradient(135deg,#183A37 0%,#2B2118 100%);color:#F5EFE1;border:none}
      .ref-promo-btn.primary:hover{transform:translateY(-1px);box-shadow:0 8px 18px rgba(24,58,55,.2)}
      .ref-promo-btn.secondary{background:#fff;color:#2B2118;border:1px solid #D8CDB3}
      .ref-promo-btn.secondary:hover{background:#F5EFE1}
      .ref-promo-close{position:absolute;top:14px;right:14px;width:40px;height:40px;border-radius:10px;border:1px solid rgba(245,239,225,.2);background:rgba(245,239,225,.08);color:#F5EFE1;font-size:20px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:2}
      .ref-promo-close:hover{background:rgba(245,239,225,.16)}
      .ref-promo-spark{position:absolute;width:8px;height:8px;background:#C9A227;border-radius:2px;opacity:.9;animation:refSpark 1.8s ease-out forwards;pointer-events:none}
      @keyframes refFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
      @keyframes refSpark{0%{transform:translateY(0) scale(1) rotate(0);opacity:.95}100%{transform:translateY(-90px) scale(.2) rotate(120deg);opacity:0}}
      @media (max-width:640px){.ref-promo-top{padding:24px 20px 20px}.ref-promo-title{font-size:30px}.ref-promo-body{padding:18px 18px 20px}.ref-promo-code-wrap{flex-direction:column;align-items:stretch}.ref-promo-code{font-size:28px}.ref-promo-actions{flex-direction:column}.ref-promo-btn,.ref-promo-copy{width:100%}}
      @media (prefers-reduced-motion: reduce){.ref-promo-overlay,.ref-promo-card,.ref-promo-glow,.ref-promo-spark,.ref-promo-copy,.ref-promo-btn{animation:none!important;transition:none!important}}
    `;
    document.head.appendChild(style);
  }

  function sparkles(container) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = container.querySelector('.ref-promo-top');
    if (!box) return;
    for (let i = 0; i < 10; i++) {
      const s = document.createElement('span');
      s.className = 'ref-promo-spark';
      s.style.left = (12 + Math.random() * 76) + '%';
      s.style.bottom = (8 + Math.random() * 20) + 'px';
      s.style.animationDelay = (Math.random() * 0.5) + 's';
      s.style.background = i % 2 === 0 ? '#C9A227' : '#F5EFE1';
      box.appendChild(s);
      setTimeout(() => s.remove(), 2200);
    }
  }

  async function copyText(text, btn) {
    if (!text) return;
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = '¡Copiado!';
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); btn.textContent = '¡Copiado!'; } catch (_) { btn.textContent = 'Cópialo'; }
      document.body.removeChild(ta);
    }
    setTimeout(() => { btn.textContent = original; }, 1600);
  }

  function show(code) {
    ensureStyles();
    const overlay = document.createElement('div');
    overlay.className = 'ref-promo-overlay';
    overlay.innerHTML = `
      <div class="ref-promo-card" role="dialog" aria-modal="true" aria-label="Refiere y gana">
        <div class="ref-promo-top">
          <button class="ref-promo-close" type="button" aria-label="Cerrar">×</button>
          <div class="ref-promo-glow g1"></div>
          <div class="ref-promo-glow g2"></div>
          <div class="ref-promo-badge">Nuevo beneficio para ti</div>
          <h2 class="ref-promo-title">Refiere y gana</h2>
          <p class="ref-promo-sub">Comparte JC-RT con otro negocio. Cuando se registre y active su cuenta con tu código, tú recibes <strong>1 mes de JC-RT completamente gratis</strong>.</p>
        </div>
        <div class="ref-promo-body">
          <div class="ref-promo-code-wrap">
            <div>
              <div class="ref-promo-code-label">Tu código personal</div>
              <div class="ref-promo-code" id="refPromoCode">${code || 'Cargando...'}</div>
            </div>
            <button class="ref-promo-copy" type="button" id="refPromoCopy" ${code ? '' : 'disabled'}>Copiar código</button>
          </div>
          <p class="ref-promo-note">Es tu código único de 6 caracteres. Siempre será el mismo para tu cuenta, así que puedes compartirlo cuando quieras.</p>
          <div class="ref-promo-actions">
            <a class="ref-promo-btn primary" href="referidos.html">Ver mis referidos</a>
            <button class="ref-promo-btn secondary" type="button" id="refPromoLater">Ahora no</button>
          </div>
        </div>
      </div>`;

    function close() {
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 260);
    }

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('.ref-promo-close').addEventListener('click', close);
    overlay.querySelector('#refPromoLater').addEventListener('click', close);
    const copyBtn = overlay.querySelector('#refPromoCopy');
    copyBtn.addEventListener('click', () => copyText(code, copyBtn));

    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.classList.add('show');
      sparkles(overlay);
    });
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

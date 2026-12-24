/* ============================================================
   CAJOMA - Renderizador compartido de Tarjeta de Fidelidad
   Usado en: ajustes.html (preview), menu-cliente.html,
   tarjeta-fidelidad.html y clientes-fideles.html
   ============================================================ */
(function () {
  'use strict';

  var qrLibPromise = null;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function ensureQrLibrary() {
    if (window.QRCode) return Promise.resolve(true);
    if (qrLibPromise) return qrLibPromise;
    qrLibPromise = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
      s.async = true;
      s.onload = function () { resolve(true); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
    return qrLibPromise;
  }

  function hexToRgba(hex, alpha) {
    var clean = String(hex || '').replace('#', '').trim();
    if (clean.length !== 6) return 'rgba(201, 162, 39, ' + alpha + ')';
    var r = parseInt(clean.slice(0, 2), 16);
    var g = parseInt(clean.slice(2, 4), 16);
    var b = parseInt(clean.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function normalizeConfig(cfg) {
    var c = cfg || {};
    return {
      activa: c.activa !== undefined ? Boolean(c.activa) : true,
      tituloTarjeta: c.tituloTarjeta || 'Tarjeta de Fidelidad',
      subtitulo: c.subtitulo !== undefined ? c.subtitulo : 'Acumula sellos en cada visita y reclama tu premio',
      premioTexto: c.premioTexto || '¡Premio especial por completar tus sellos!',
      totalSellos: Math.max(3, Math.min(20, parseInt(c.totalSellos, 10) || 10)),
      iconoSello: c.iconoSello || '⭐',
      colorFondo: c.colorFondo || '#183A37',
      colorSecundario: c.colorSecundario || '#0F2523',
      colorAcento: c.colorAcento || '#C9A227',
      colorTexto: c.colorTexto || '#F5EFE1',
      posicionLogo: c.posicionLogo || 'arriba-izquierda',
      posicionNombreRestaurante: c.posicionNombreRestaurante || 'junto-logo',
      posicionNombreCliente: c.posicionNombreCliente || 'medio',
      mostrarProgresoBarra: c.mostrarProgresoBarra !== undefined ? Boolean(c.mostrarProgresoBarra) : true
    };
  }

  function renderCardHtml(opts) {
    var options = opts || {};
    var cfg = normalizeConfig(options.config);
    var restaurante = options.restaurante || 'Tu Restaurante';
    var logoUrl = options.logoUrl || '';
    var clienteNombre = options.clienteNombre || 'Cliente Fiel';
    var codigoUnico = options.codigoUnico || 'CF-EJEMPLO';
    var sellosActuales = Math.max(0, Number(options.sellosActuales || 0));
    var premiosCanjeados = Math.max(0, Number(options.premiosCanjeados || 0));
    var qrId = options.qrElementId || '';
    var total = cfg.totalSellos;
    var marcados = Math.min(sellosActuales, total);
    var faltantes = Math.max(0, total - marcados);
    var pct = Math.min(100, Math.round((marcados / total) * 100));

    var posLogo = cfg.posicionLogo;
    var posRest = cfg.posicionNombreRestaurante;
    var posCliente = cfg.posicionNombreCliente;

    var logoEl = (posLogo !== 'oculto' && logoUrl)
      ? '<div style="width:52px;height:52px;border-radius:14px;overflow:hidden;background:rgba(255,255,255,0.12);border:1.5px solid ' + hexToRgba(cfg.colorAcento, 0.55) + ';flex-shrink:0;display:flex;align-items:center;justify-content:center;"><img src="' + escapeHtml(logoUrl) + '" alt="' + escapeHtml(restaurante) + '" style="width:100%;height:100%;object-fit:cover;"></div>'
      : (posLogo !== 'oculto'
        ? '<div style="width:52px;height:52px;border-radius:14px;background:' + hexToRgba(cfg.colorAcento, 0.18) + ';border:1.5px solid ' + hexToRgba(cfg.colorAcento, 0.55) + ';flex-shrink:0;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:1.25rem;color:' + escapeHtml(cfg.colorAcento) + ';">' + escapeHtml(restaurante.charAt(0).toUpperCase()) + '</div>'
        : '');

    var restTitleBlock = '<div style="min-width:0;">' +
      '<div style="font-size:1.08rem;font-weight:800;letter-spacing:0.2px;line-height:1.2;color:' + escapeHtml(cfg.colorTexto) + ';word-break:break-word;">' + escapeHtml(restaurante) + '</div>' +
      '<div style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:1.1px;color:' + escapeHtml(cfg.colorAcento) + ';margin-top:3px;">' + escapeHtml(cfg.tituloTarjeta) + '</div>' +
    '</div>';

    var headerHtml = '';
    if (posRest === 'arriba') {
      headerHtml += '<div style="text-align:center;margin-bottom:10px;">' + restTitleBlock + '</div>';
    }

    var flexAlign = posLogo === 'arriba-centro' ? 'center' : (posLogo === 'arriba-derecha' ? 'flex-end' : 'flex-start');
    var flexDir = posLogo === 'arriba-derecha' ? 'row-reverse' : (posLogo === 'arriba-centro' ? 'column' : 'row');
    var textAlignHeader = posLogo === 'arriba-centro' ? 'center' : (posLogo === 'arriba-derecha' ? 'right' : 'left');

    if (posLogo !== 'oculto' || posRest === 'junto-logo' || posRest === 'centro') {
      headerHtml += '<div style="display:flex;flex-direction:' + flexDir + ';align-items:center;justify-content:' + flexAlign + ';gap:12px;text-align:' + textAlignHeader + ';">' +
        logoEl +
        (posRest === 'junto-logo' ? restTitleBlock : '') +
      '</div>';
    }

    if (posRest === 'centro') {
      headerHtml += '<div style="text-align:center;margin-top:8px;">' + restTitleBlock + '</div>';
    }

    var clienteBlock = '<div style="padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.08);border:1px solid ' + hexToRgba(cfg.colorTexto, 0.14) + ';display:flex;justify-content:space-between;align-items:center;gap:10px;">' +
      '<div style="min-width:0;text-align:left;">' +
        '<div style="font-size:0.66rem;text-transform:uppercase;letter-spacing:0.9px;opacity:0.75;">Titular</div>' +
        '<div style="font-size:0.98rem;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(clienteNombre) + '</div>' +
      '</div>' +
      '<div style="text-align:right;flex-shrink:0;">' +
        '<div style="font-size:0.66rem;text-transform:uppercase;letter-spacing:0.9px;opacity:0.75;">Código</div>' +
        '<div style="font-size:0.84rem;font-weight:800;font-family:monospace;color:' + escapeHtml(cfg.colorAcento) + ';">' + escapeHtml(codigoUnico) + '</div>' +
      '</div>' +
    '</div>';

    var cols = total <= 5 ? total : (total <= 8 ? 4 : (total <= 12 ? 5 : 5));
    var stampsHtml = '';
    for (var i = 0; i < total; i++) {
      var filled = i < marcados;
      stampsHtml += '<div style="aspect-ratio:1/1;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:' + (total > 12 ? '0.95rem' : '1.15rem') + ';font-weight:800;' +
        (filled
          ? 'background:' + hexToRgba(cfg.colorAcento, 0.95) + ';color:' + escapeHtml(cfg.colorSecundario) + ';box-shadow:0 4px 12px ' + hexToRgba(cfg.colorAcento, 0.45) + ';border:2px solid rgba(255,255,255,0.45);'
          : 'background:rgba(255,255,255,0.06);color:' + hexToRgba(cfg.colorTexto, 0.42) + ';border:1.5px dashed ' + hexToRgba(cfg.colorTexto, 0.3) + ';') +
      '">' + (filled ? escapeHtml(cfg.iconoSello) : (i + 1)) + '</div>';
    }

    var progresoHtml = cfg.mostrarProgresoBarra
      ? '<div style="margin-top:10px;">' +
          '<div style="display:flex;justify-content:space-between;font-size:0.75rem;font-weight:700;margin-bottom:5px;">' +
            '<span>' + marcados + ' de ' + total + ' sellos</span>' +
            '<span style="color:' + escapeHtml(cfg.colorAcento) + ';">' + (faltantes === 0 ? '🎁 ¡Premio listo!' : 'Faltan ' + faltantes) + '</span>' +
          '</div>' +
          '<div style="height:7px;border-radius:999px;background:rgba(255,255,255,0.14);overflow:hidden;">' +
            '<div style="height:100%;width:' + pct + '%;border-radius:999px;background:linear-gradient(90deg,' + escapeHtml(cfg.colorAcento) + ',#fff3b0);transition:width 0.35s ease;"></div>' +
          '</div>' +
        '</div>'
      : '<div style="margin-top:10px;display:flex;justify-content:space-between;font-size:0.78rem;font-weight:700;">' +
          '<span>' + marcados + ' / ' + total + ' sellos</span>' +
          '<span style="color:' + escapeHtml(cfg.colorAcento) + ';">' + (faltantes === 0 ? '🎁 ¡Premio listo!' : 'Faltan ' + faltantes) + '</span>' +
        '</div>';

    var stampsSection = '<div style="margin-top:12px;padding:12px;border-radius:14px;background:rgba(0,0,0,0.18);border:1px solid ' + hexToRgba(cfg.colorTexto, 0.1) + ';">' +
      (cfg.subtitulo ? '<div style="font-size:0.75rem;opacity:0.85;margin-bottom:10px;text-align:center;">' + escapeHtml(cfg.subtitulo) + '</div>' : '') +
      '<div style="display:grid;grid-template-columns:repeat(' + cols + ',minmax(0,1fr));gap:8px;max-width:300px;margin:0 auto;">' +
        stampsHtml +
      '</div>' +
      progresoHtml +
    '</div>';

    var rewardSection = '<div style="margin-top:12px;padding:10px 12px;border-radius:12px;background:' + hexToRgba(cfg.colorAcento, 0.14) + ';border:1px solid ' + hexToRgba(cfg.colorAcento, 0.4) + ';display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;">' +
      '<div style="min-width:0;">' +
        '<div style="font-size:0.66rem;text-transform:uppercase;letter-spacing:0.9px;color:' + escapeHtml(cfg.colorAcento) + ';font-weight:800;">Premio al completar</div>' +
        '<div style="font-size:0.84rem;font-weight:700;line-height:1.3;">' + escapeHtml(cfg.premioTexto) + '</div>' +
        (premiosCanjeados > 0 ? '<div style="font-size:0.7rem;opacity:0.8;margin-top:2px;">Premios canjeados: ' + premiosCanjeados + '</div>' : '') +
      '</div>' +
      (qrId ? '<div id="' + escapeHtml(qrId) + '" style="background:#fff;padding:5px;border-radius:8px;flex-shrink:0;line-height:0;"></div>' : '') +
    '</div>';

    var abajoRest = (posRest === 'abajo')
      ? '<div style="margin-top:10px;text-align:center;font-size:0.82rem;font-weight:800;letter-spacing:0.6px;opacity:0.9;">' + escapeHtml(restaurante) + '</div>'
      : '';

    var bodyParts = [];
    if (posCliente === 'superior') bodyParts.push(clienteBlock);
    bodyParts.push(stampsSection);
    if (posCliente === 'medio') bodyParts.push('<div style="margin-top:12px;">' + clienteBlock + '</div>');
    bodyParts.push(rewardSection);
    if (posCliente === 'inferior') bodyParts.push('<div style="margin-top:12px;">' + clienteBlock + '</div>');
    if (abajoRest) bodyParts.push(abajoRest);

    return '<div class="jc-loyalty-card" style="position:relative;overflow:hidden;border-radius:20px;padding:18px;color:' + escapeHtml(cfg.colorTexto) + ';background:linear-gradient(145deg,' + escapeHtml(cfg.colorFondo) + ' 0%,' + escapeHtml(cfg.colorSecundario) + ' 100%);border:1.5px solid ' + hexToRgba(cfg.colorAcento, 0.45) + ';box-shadow:0 18px 40px rgba(0,0,0,0.22);font-family:Inter,system-ui,-apple-system,sans-serif;max-width:410px;margin:0 auto;">' +
      '<div style="position:absolute;top:-40px;right:-40px;width:130px;height:130px;border-radius:50%;background:radial-gradient(circle,' + hexToRgba(cfg.colorAcento, 0.22) + ' 0%,transparent 70%);pointer-events:none;"></div>' +
      '<div style="position:relative;z-index:1;">' +
        headerHtml +
        (posCliente === 'superior' ? '<div style="margin-top:12px;"></div>' : '') +
        bodyParts.join('') +
      '</div>' +
    '</div>';
  }

  async function renderCardInto(containerEl, opts) {
    if (!containerEl) return;
    var qrId = opts.qrElementId || ('jc-loyalty-qr-' + Math.random().toString(36).slice(2, 8));
    var merged = Object.assign({}, opts, { qrElementId: opts.qrValue ? qrId : '' });
    containerEl.innerHTML = renderCardHtml(merged);

    if (opts.qrValue) {
      var ok = await ensureQrLibrary();
      var qrBox = document.getElementById(qrId);
      if (ok && qrBox && window.QRCode) {
        qrBox.innerHTML = '';
        new window.QRCode(qrBox, {
          text: opts.qrValue,
          width: 64,
          height: 64,
          colorDark: '#111827',
          colorLight: '#ffffff',
          correctLevel: window.QRCode.CorrectLevel.M
        });
      }
    }
  }

  function loadImageSafe(src) {
    return new Promise(function (resolve) {
      if (!src) { resolve(null); return; }
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  async function downloadCardPng(opts) {
    var cfg = normalizeConfig(opts && opts.config);
    var restaurante = (opts && opts.restaurante) || 'Tu Restaurante';
    var clienteNombre = (opts && opts.clienteNombre) || 'Cliente Fiel';
    var codigoUnico = (opts && opts.codigoUnico) || 'CF-000000';
    var sellosActuales = Math.min(cfg.totalSellos, Math.max(0, Number((opts && opts.sellosActuales) || 0)));
    var faltantes = Math.max(0, cfg.totalSellos - sellosActuales);

    var W = 840;
    var H = 1120;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');

    var grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, cfg.colorFondo);
    grad.addColorStop(1, cfg.colorSecundario);
    roundRect(ctx, 20, 20, W - 40, H - 40, 40);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = cfg.colorAcento;
    ctx.stroke();

    // Header: Logo + Restaurante
    var logoImg = (cfg.posicionLogo !== 'oculto' && opts && opts.logoUrl)
      ? await loadImageSafe(opts.logoUrl)
      : null;

    var headerY = 72;
    if (logoImg && cfg.posicionLogo !== 'oculto') {
      var lx = cfg.posicionLogo === 'arriba-centro' ? (W / 2 - 52) : (cfg.posicionLogo === 'arriba-derecha' ? W - 164 : 64);
      ctx.save();
      roundRect(ctx, lx, headerY, 104, 104, 22);
      ctx.clip();
      ctx.drawImage(logoImg, lx, headerY, 104, 104);
      ctx.restore();
    }

    ctx.fillStyle = cfg.colorTexto;
    ctx.font = 'bold 40px Inter, Arial, sans-serif';
    ctx.textAlign = cfg.posicionLogo === 'arriba-centro' || cfg.posicionNombreRestaurante === 'centro' ? 'center' : 'left';
    var tx = ctx.textAlign === 'center' ? W / 2 : (logoImg && cfg.posicionLogo === 'arriba-izquierda' ? 190 : 64);
    var ty = cfg.posicionLogo === 'arriba-centro' && logoImg ? 225 : 122;
    ctx.fillText(restaurante.slice(0, 28), tx, ty);

    ctx.fillStyle = cfg.colorAcento;
    ctx.font = 'bold 22px Inter, Arial, sans-serif';
    ctx.fillText(cfg.tituloTarjeta.toUpperCase(), tx, ty + 36);

    // Client box
    roundRect(ctx, 58, 290, W - 116, 118, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.fillStyle = cfg.colorTexto;
    ctx.textAlign = 'left';
    ctx.font = '20px Inter, Arial, sans-serif';
    ctx.fillText('TITULAR', 84, 330);
    ctx.font = 'bold 34px Inter, Arial, sans-serif';
    ctx.fillText(clienteNombre.slice(0, 26), 84, 376);

    ctx.textAlign = 'right';
    ctx.fillStyle = cfg.colorAcento;
    ctx.font = 'bold 30px monospace';
    ctx.fillText(codigoUnico, W - 84, 370);

    // Stamps grid
    roundRect(ctx, 58, 438, W - 116, 400, 24);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fill();

    var cols = cfg.totalSellos <= 5 ? cfg.totalSellos : (cfg.totalSellos <= 8 ? 4 : 5);
    var rows = Math.ceil(cfg.totalSellos / cols);
    var areaW = W - 176;
    var cellW = areaW / cols;
    var radius = Math.min(44, Math.floor((cellW - 18) / 2));
    var startY = 480 + radius + (rows === 1 ? 75 : (rows === 2 ? 40 : 12));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var s = 0; s < cfg.totalSellos; s++) {
      var col = s % cols;
      var row = Math.floor(s / cols);
      var cx = 88 + col * cellW + cellW / 2;
      var cy = startY + row * (radius * 2 + 24);
      var isFilled = s < sellosActuales;

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      if (isFilled) {
        ctx.fillStyle = cfg.colorAcento;
        ctx.fill();
        ctx.fillStyle = cfg.colorSecundario;
        ctx.font = 'bold ' + Math.round(radius * 0.95) + 'px Arial';
        ctx.fillText(cfg.iconoSello, cx, cy + 2);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = 'bold 24px Inter, Arial, sans-serif';
        ctx.fillText(String(s + 1), cx, cy + 2);
      }
    }

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = cfg.colorTexto;
    ctx.font = 'bold 24px Inter, Arial, sans-serif';
    ctx.fillText(sellosActuales + ' de ' + cfg.totalSellos + ' sellos', 84, 810);
    ctx.textAlign = 'right';
    ctx.fillStyle = cfg.colorAcento;
    ctx.fillText(faltantes === 0 ? '¡Premio listo!' : 'Faltan ' + faltantes, W - 84, 810);

    // Reward + QR footer
    roundRect(ctx, 58, 864, W - 116, 178, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = cfg.colorAcento;
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.fillText('PREMIO AL COMPLETAR', 84, 912);
    ctx.fillStyle = cfg.colorTexto;
    ctx.font = 'bold 26px Inter, Arial, sans-serif';
    ctx.fillText(String(cfg.premioTexto || '').slice(0, 34), 84, 956);
    if (String(cfg.premioTexto || '').length > 34) {
      ctx.fillText(String(cfg.premioTexto || '').slice(34, 68), 84, 990);
    }

    if (opts && opts.qrElementId) {
      var qrSource = document.querySelector('#' + opts.qrElementId + ' canvas, #' + opts.qrElementId + ' img');
      if (qrSource) {
        roundRect(ctx, W - 210, 886, 134, 134, 14);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.drawImage(qrSource, W - 200, 896, 114, 114);
      }
    }

    var safeSlug = restaurante.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    var link = document.createElement('a');
    link.download = 'tarjeta-fidelidad-' + safeSlug + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  window.jcFidelidadCard = {
    normalizeConfig: normalizeConfig,
    renderCardHtml: renderCardHtml,
    renderCardInto: renderCardInto,
    downloadCardPng: downloadCardPng,
    ensureQrLibrary: ensureQrLibrary
  };
})();

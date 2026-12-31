/* ============================================================
   CAJOMA - Módulo compartido de Factura Electrónica UI
   - Solicita datos del cliente (incluyendo nombre para FE)
   - Renderiza e imprime la Factura Electrónica con el diseño CAJOMA,
     el logo guardado en Ajustes y el nombre junto a la cédula.
   ============================================================ */
(function () {
    'use strict';

    var STYLE_ID = 'jc-factura-ui-styles';
    var MODAL_ID = 'jcFacturaModalOverlay';
    var currentInvoicePayload = null;
    var currentPrintHandler = null;

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function safeUrl(value) {
        if (!value) return '';
        try {
            var url = new URL(String(value), window.location.href);
            return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : '';
        } catch (e) {
            return '';
        }
    }

    function getStoredUser() {
        try {
            return JSON.parse(localStorage.getItem('usuario') || sessionStorage.getItem('usuario') || 'null') || {};
        } catch (e) {
            return {};
        }
    }

    function getLogoScopeKey(user) {
        if (!user) return 'default';
        return String(user._id || user.id || user.nitRestaurante || user.nombreRestaurante || 'default');
    }

    function resolveLogoUrl(emisor) {
        if (emisor && typeof emisor.logoUrl === 'string' && emisor.logoUrl.trim()) {
            return emisor.logoUrl.trim();
        }
        var user = getStoredUser();
        var fromUser = (user && ((user.matiasConfig && user.matiasConfig.logoUrl) || user.logoUrl)) || '';
        if (fromUser && typeof fromUser === 'string' && fromUser.trim()) {
            return fromUser.trim();
        }
        try {
            var fromStorage = localStorage.getItem('jc_restaurant_logo_' + getLogoScopeKey(user));
            if (fromStorage && fromStorage.trim()) {
                return fromStorage.trim();
            }
        } catch (e) {}
        return '/logo.svg';
    }

    function formatMoney(value) {
        return '$' + Number(value || 0).toLocaleString('es-CO');
    }

    function formatDateParts(value) {
        if (!value) return { fecha: '–', hora: '' };
        var date = new Date(value);
        if (Number.isNaN(date.getTime())) return { fecha: '–', hora: '' };
        return {
            fecha: date.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }),
            hora: date.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
        };
    }

    function formatMetodoPago(metodo) {
        if (!metodo) return '';
        var map = {
            efectivo: 'Efectivo',
            transferencia: 'Transferencia',
            mixto: 'Mixto'
        };
        return map[String(metodo).toLowerCase()] || String(metodo);
    }

    function iconSvg(name) {
        if (window.jcIcon && typeof window.jcIcon.get === 'function') {
            return window.jcIcon.get(name);
        }
        return '';
    }

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = [
            '/* SweetAlert2 CAJOMA Form */',
            '.jc-fe-swal-popup { border-radius: 20px !important; border: 1px solid var(--border, #D8CDB3) !important; box-shadow: var(--shadow-lg, 0 12px 40px rgba(43, 33, 24, 0.18)) !important; font-family: "Montserrat", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; }',
            '.jc-fe-swal-title { font-size: 20px !important; font-weight: 800 !important; color: var(--text, #2B2118) !important; }',
            '.jc-fe-form { display: flex; flex-direction: column; gap: 12px; margin-top: 8px; text-align: left; }',
            '.jc-fe-field { display: flex; flex-direction: column; gap: 6px; }',
            '.jc-fe-label { font-size: 12px; font-weight: 700; color: var(--text-muted, #6B614F); text-transform: uppercase; letter-spacing: 0.4px; }',
            '.jc-fe-input { width: 100%; padding: 11px 14px; border: 1px solid var(--border, #D8CDB3); border-radius: 12px; background: var(--card-2, #FBF7EE); color: var(--text, #2B2118); font-family: inherit; font-size: 14px; font-weight: 600; outline: none; box-sizing: border-box; transition: border-color 0.2s ease, box-shadow 0.2s ease, background-color 0.2s ease; }',
            '.jc-fe-input:focus { border-color: var(--accent, #C9A227); background: var(--card, #FFFFFF); box-shadow: 0 0 0 4px var(--accent-soft, rgba(201, 162, 39, 0.16)); }',
            '.jc-fe-input::placeholder { color: var(--text-soft, #8A7F6B); font-weight: 500; }',
            '.jc-fe-swal-btn-confirm { border-radius: 12px !important; font-weight: 700 !important; padding: 11px 22px !important; }',
            '.jc-fe-swal-btn-cancel { border-radius: 12px !important; font-weight: 700 !important; padding: 11px 20px !important; }',

            '/* Modal de Factura Electrónica CAJOMA */',
            '.jc-fe-overlay { position: fixed; inset: 0; background: rgba(43, 33, 24, 0.62); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); z-index: 10030; display: none; align-items: center; justify-content: center; padding: 18px; overflow-y: auto; font-family: "Montserrat", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }',
            '.jc-fe-overlay.open { display: flex; animation: jcFeFadeIn 0.2s ease both; }',
            '.jc-fe-modal { width: 100%; max-width: 740px; max-height: calc(100vh - 36px); display: flex; flex-direction: column; background: var(--card, #FFFFFF); border: 1px solid var(--border, #D8CDB3); border-radius: 20px; box-shadow: 0 24px 60px rgba(43, 33, 24, 0.28); overflow: hidden; color: var(--text, #2B2118); }',
            '.jc-fe-scroll { overflow-y: auto; flex: 1; }',
            '.jc-fe-header { background: linear-gradient(135deg, #183A37 0%, #2B2118 100%); color: #F5EFE1; padding: 22px 24px; border-bottom: 3px solid #C9A227; display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; }',
            '.jc-fe-emisor { display: flex; align-items: center; gap: 14px; min-width: 0; flex: 1; }',
            '.jc-fe-logo-wrap { width: 66px; height: 66px; border-radius: 14px; background: #FFFFFF; border: 2px solid rgba(201, 162, 39, 0.65); padding: 4px; display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22); }',
            '.jc-fe-logo { width: 100%; height: 100%; object-fit: contain; display: block; border-radius: 10px; }',
            '.jc-fe-emisor-text { min-width: 0; }',
            '.jc-fe-emisor-name { font-size: 18px; font-weight: 800; color: #FFFFFF; line-height: 1.2; margin-bottom: 4px; word-break: break-word; }',
            '.jc-fe-emisor-meta { font-size: 12px; color: rgba(245, 239, 225, 0.82); line-height: 1.45; }',
            '.jc-fe-doc-col { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; flex-shrink: 0; }',
            '.jc-fe-doc-kicker { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: rgba(201, 162, 39, 0.2); border: 1px solid rgba(201, 162, 39, 0.5); color: #F5EFE1; font-size: 10px; font-weight: 800; letter-spacing: 0.7px; text-transform: uppercase; }',
            '.jc-fe-doc-number { font-size: 22px; font-weight: 800; color: #F5EFE1; letter-spacing: 0.4px; }',
            '.jc-fe-status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; }',
            '.jc-fe-status-pill.procesada { background: rgba(46, 125, 91, 0.26); color: #A7F3D0; border: 1px solid rgba(167, 243, 208, 0.35); }',
            '.jc-fe-status-pill.pos { background: rgba(245, 239, 225, 0.14); color: #F5EFE1; border: 1px solid rgba(245, 239, 225, 0.35); }',
            '.jc-fe-status-pill.pendiente { background: rgba(183, 121, 31, 0.25); color: #FDE68A; border: 1px solid rgba(253, 230, 138, 0.35); }',
            '.jc-fe-status-pill.error { background: rgba(192, 57, 43, 0.28); color: #FECACA; border: 1px solid rgba(254, 202, 202, 0.35); }',

            '.jc-fe-body { padding: 20px 24px; background: var(--bg, #F5EFE1); display: flex; flex-direction: column; gap: 16px; }',
            '.jc-fe-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 11px 14px; border-radius: 12px; background: rgba(46, 125, 91, 0.12); border: 1px solid rgba(46, 125, 91, 0.28); color: #23644A; font-size: 12px; font-weight: 700; }',
            '.jc-fe-grid { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 14px; }',
            '.jc-fe-card { background: var(--card, #FFFFFF); border: 1px solid var(--border, #D8CDB3); border-radius: 16px; padding: 15px 16px; box-shadow: var(--shadow-sm, 0 1px 3px rgba(43, 33, 24, 0.08)); }',
            '.jc-fe-card-title { font-size: 11px; font-weight: 800; color: var(--text-muted, #6B614F); text-transform: uppercase; letter-spacing: 0.7px; margin-bottom: 8px; }',
            '.jc-fe-client-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 6px; }',
            '.jc-fe-client-name { font-size: 16px; font-weight: 800; color: var(--text, #2B2118); }',
            '.jc-fe-client-cc { display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 999px; background: var(--accent-soft, rgba(201, 162, 39, 0.16)); border: 1px solid rgba(201, 162, 39, 0.35); color: var(--accent-2, #A9881D); font-size: 12px; font-weight: 800; }',
            '.jc-fe-meta-line { font-size: 12px; color: var(--text-muted, #6B614F); font-weight: 600; margin-top: 4px; word-break: break-word; }',
            '.jc-fe-meta-line strong { color: var(--text, #2B2118); }',

            '.jc-fe-table-card { background: var(--card, #FFFFFF); border: 1px solid var(--border, #D8CDB3); border-radius: 16px; overflow: hidden; box-shadow: var(--shadow-sm, 0 1px 3px rgba(43, 33, 24, 0.08)); }',
            '.jc-fe-table-wrap { overflow-x: auto; }',
            '.jc-fe-table { width: 100%; border-collapse: collapse; font-size: 13px; }',
            '.jc-fe-table thead th { padding: 12px 14px; text-align: left; background: var(--bg-strong, #E4D8BC); color: var(--text, #2B2118); font-size: 11px; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase; border-bottom: 1px solid var(--border, #D8CDB3); white-space: nowrap; }',
            '.jc-fe-table thead th.num, .jc-fe-table tbody td.num { text-align: right; }',
            '.jc-fe-table thead th.center, .jc-fe-table tbody td.center { text-align: center; }',
            '.jc-fe-table tbody td { padding: 11px 14px; border-bottom: 1px solid var(--border-soft, #E6DDC8); color: var(--text, #2B2118); font-weight: 600; }',
            '.jc-fe-table tbody tr:last-child td { border-bottom: none; }',
            '.jc-fe-table tbody tr:nth-child(even) td { background: var(--card-2, #FBF7EE); }',

            '.jc-fe-bottom-grid { display: grid; grid-template-columns: 1fr auto; gap: 14px; align-items: stretch; }',
            '.jc-fe-cufe-box { background: var(--card, #FFFFFF); border: 1px solid var(--border, #D8CDB3); border-radius: 16px; padding: 14px 16px; display: flex; flex-direction: column; justify-content: center; gap: 6px; min-width: 0; }',
            '.jc-fe-cufe-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
            '.jc-fe-cufe-val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--text-muted, #6B614F); word-break: break-all; line-height: 1.45; }',
            '.jc-fe-copy-btn { border: 1px solid rgba(201, 162, 39, 0.35); background: var(--accent-soft, rgba(201, 162, 39, 0.16)); color: var(--accent-2, #A9881D); border-radius: 8px; padding: 4px 10px; font-family: inherit; font-size: 11px; font-weight: 800; cursor: pointer; }',
            '.jc-fe-total-box { background: var(--card, #FFFFFF); border: 2px solid #183A37; border-radius: 16px; padding: 14px 20px; display: flex; flex-direction: column; justify-content: center; align-items: flex-end; min-width: 190px; }',
            '.jc-fe-total-label { font-size: 11px; font-weight: 800; color: var(--text-muted, #6B614F); text-transform: uppercase; letter-spacing: 0.7px; margin-bottom: 4px; }',
            '.jc-fe-total-amount { font-size: 24px; font-weight: 800; color: var(--primary, #183A37); white-space: nowrap; }',

            '.jc-fe-footer { padding: 16px 24px; background: var(--card, #FFFFFF); border-top: 1px solid var(--border, #D8CDB3); display: flex; align-items: center; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }',
            '.jc-fe-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 11px 16px; border-radius: 12px; font-family: inherit; font-size: 13px; font-weight: 700; cursor: pointer; text-decoration: none; border: none; transition: transform 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease; }',
            '.jc-fe-btn:hover { transform: translateY(-1px); }',
            '.jc-fe-btn-primary { background: linear-gradient(135deg, #183A37 0%, #2B2118 100%); color: #F5EFE1; box-shadow: 0 4px 14px rgba(24, 58, 55, 0.3); }',
            '.jc-fe-btn-dian { background: rgba(46, 125, 91, 0.14); color: #2E7D5B; border: 1px solid rgba(46, 125, 91, 0.3); }',
            '.jc-fe-btn-qr { background: rgba(201, 162, 39, 0.16); color: #A9881D; border: 1px solid rgba(201, 162, 39, 0.35); }',
            '.jc-fe-btn-close { background: var(--bg-soft, #EDE3CD); color: var(--text, #2B2118); border: 1px solid var(--border, #D8CDB3); }',

            '@keyframes jcFeFadeIn { from { opacity: 0; } to { opacity: 1; } }',
            '@media (max-width: 640px) {',
            '  .jc-fe-header { padding: 18px; }',
            '  .jc-fe-doc-col { align-items: flex-start; }',
            '  .jc-fe-body { padding: 16px; }',
            '  .jc-fe-grid, .jc-fe-bottom-grid { grid-template-columns: 1fr; }',
            '  .jc-fe-total-box { align-items: flex-start; }',
            '  .jc-fe-footer { padding: 14px 16px; justify-content: stretch; }',
            '  .jc-fe-footer .jc-fe-btn { flex: 1 1 auto; }',
            '}'
        ].join('\n');
        document.head.appendChild(style);
    }

    async function promptDatosFactura(tipo, defaults) {
        ensureStyles();
        var d = defaults || {};
        var isElectronica = tipo === 'electronica';
        var title = isElectronica ? 'Factura Electrónica' : 'Factura POS';
        var initialNombre = (typeof d.nombre === 'string' ? d.nombre : '').trim();
        var initialCc = (typeof d.cc === 'string' ? d.cc : '').trim();
        var initialEmail = (typeof d.email === 'string' ? d.email : '').trim();

        var html = isElectronica
            ? '<div class="jc-fe-form">' +
                '<div class="jc-fe-field">' +
                    '<label class="jc-fe-label" for="jcFeNombre">Nombre del cliente</label>' +
                    '<input id="jcFeNombre" type="text" class="jc-fe-input" placeholder="Ej: Juan Pérez" value="' + escapeHtml(initialNombre) + '" autocomplete="name">' +
                '</div>' +
                '<div class="jc-fe-field">' +
                    '<label class="jc-fe-label" for="jcFeCc">Cédula / NIT</label>' +
                    '<input id="jcFeCc" type="text" class="jc-fe-input" placeholder="Ej: 123456789" value="' + escapeHtml(initialCc) + '">' +
                '</div>' +
                '<div class="jc-fe-field">' +
                    '<label class="jc-fe-label" for="jcFeEmail">Correo electrónico</label>' +
                    '<input id="jcFeEmail" type="email" class="jc-fe-input" placeholder="cliente@correo.com" value="' + escapeHtml(initialEmail) + '" autocomplete="email">' +
                '</div>' +
              '</div>'
            : '<div class="jc-fe-form">' +
                '<div class="jc-fe-field">' +
                    '<label class="jc-fe-label" for="jcFeCc">Cédula / NIT</label>' +
                    '<input id="jcFeCc" type="text" class="jc-fe-input" placeholder="Ej: 123456789" value="' + escapeHtml(initialCc) + '">' +
                '</div>' +
                '<div class="jc-fe-field">' +
                    '<label class="jc-fe-label" for="jcFeNombre">Nombre del cliente</label>' +
                    '<input id="jcFeNombre" type="text" class="jc-fe-input" placeholder="Ej: Juan Pérez" value="' + escapeHtml(initialNombre) + '" autocomplete="name">' +
                '</div>' +
              '</div>';

        var res = await Swal.fire({
            title: title,
            html: html,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonColor: '#183A37',
            cancelButtonColor: '#C0392B',
            confirmButtonText: isElectronica ? 'Emitir Factura' : 'Generar POS',
            cancelButtonText: 'Cancelar',
            padding: '1.75rem 1.5rem',
            background: '#FFFFFF',
            color: '#2B2118',
            backdrop: 'rgba(43, 33, 24, 0.58)',
            customClass: {
                popup: 'jc-fe-swal-popup',
                title: 'jc-fe-swal-title',
                confirmButton: 'jc-fe-swal-btn-confirm',
                cancelButton: 'jc-fe-swal-btn-cancel'
            },
            didOpen: function () {
                var container = Swal.getContainer();
                if (container) container.style.zIndex = '10025';
                var firstInput = document.getElementById(isElectronica ? 'jcFeNombre' : 'jcFeCc');
                if (firstInput) firstInput.focus();
            },
            preConfirm: function () {
                var nombre = (document.getElementById('jcFeNombre') ? document.getElementById('jcFeNombre').value : '').trim();
                var cc = (document.getElementById('jcFeCc') ? document.getElementById('jcFeCc').value : '').trim();
                var email = (document.getElementById('jcFeEmail') ? document.getElementById('jcFeEmail').value : '').trim();

                if (isElectronica) {
                    if (!nombre || !cc || !email) {
                        Swal.showValidationMessage('Por favor ingrese nombre, cédula/NIT y correo electrónico');
                        return false;
                    }
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                        Swal.showValidationMessage('Por favor ingrese un correo electrónico válido');
                        return false;
                    }
                    return { nombre: nombre, cc: cc, email: email };
                }

                if (!cc || !nombre) {
                    Swal.showValidationMessage('Por favor complete todos los campos');
                    return false;
                }
                return { nombre: nombre, cc: cc, email: '' };
            }
        });

        return res.value || null;
    }

    function isElectronicDocument(fe, p) {
        var feObj = fe || {};
        var pay = p || {};
        var tipo = String(pay.tipo || feObj.tipo || '').toLowerCase();
        if (tipo === 'pos') return false;
        var estado = String(pay.estado || feObj.estado || '').toUpperCase();
        if (estado !== 'PROCESADA') return false;
        var numero = String(pay.numero || feObj.numero || '').trim();
        if (!numero || numero.toLowerCase() === 'sin número' || numero.toLowerCase() === 'sin numero') return false;
        var cufe = String(pay.cufe || feObj.cufe || '').trim();
        var uuid = String(feObj.uuid || '').trim();
        return Boolean(cufe || uuid || pay.justEmitted || tipo === 'electronica');
    }

    function normalizeInvoiceData(payload) {
        var p = payload || {};
        var order = p.order || {};
        var fe = p.facturaElectronica || order.facturaElectronica || p.factura || {};
        var emisor = p.emisor || {};
        var storedUser = getStoredUser();

        var logoUrl = resolveLogoUrl(emisor);
        var nombreEmpresa = emisor.nombreEmpresa || emisor.nombreRestaurante || storedUser.nombreRestaurante || 'RESTAURANTE';
        var nitRaw = emisor.nit || storedUser.nitRestaurante || '';
        var nitFormatted = nitRaw ? ('NIT: ' + nitRaw + (emisor.dv ? '-' + emisor.dv : '')) : '';

        var clienteNombre = p.clienteNombre || order.clienteNombre || 'Consumidor Final';
        var clienteCcNit = p.clienteCcNit || order.clienteCcNit || '222222222222';
        var clienteEmail = p.clienteEmail || order.clienteEmail || '';

        var esElectronica = isElectronicDocument(fe, p);
        var rawNumero = String(p.numero || fe.numero || '').trim();
        var shortId = String(order._id || order.id || p._id || p.id || '').slice(-6).toUpperCase();
        var numero = rawNumero && rawNumero !== 'Sin número' ? rawNumero : (esElectronica ? 'Sin número' : (shortId ? '#' + shortId : 'POS'));
        var estado = String(p.estado || fe.estado || (esElectronica ? 'PROCESADA' : '')).toUpperCase();
        var fechaEmision = p.fechaEmision || fe.fechaEmision || order.createdAt || new Date().toISOString();
        var cufe = p.cufe || fe.cufe || '';
        var dianUrl = safeUrl(p.dianUrl || fe.dianUrl || '');
        var qrUrl = safeUrl(p.qrUrl || fe.qrUrl || '');

        var itemsSource = Array.isArray(p.items) ? p.items : (Array.isArray(order.items) ? order.items : []);
        var items = itemsSource.map(function (item) {
            var qty = Number(item.cantidad || 1);
            var price = Number(item.precio || 0);
            var name = (item.productoInfo && item.productoInfo.nombre) ||
                (item.producto && item.producto.nombre) ||
                item.nombreProducto ||
                item.nombre ||
                'Producto';
            return {
                nombre: name,
                cantidad: qty,
                precio: price,
                subtotal: qty * price
            };
        });

        var total = Number(p.total !== undefined ? p.total : (order.total || 0));
        if (!total && items.length) {
            total = items.reduce(function (sum, it) { return sum + it.subtotal; }, 0);
        }

        return {
            logoUrl: logoUrl,
            nombreEmpresa: nombreEmpresa,
            nitFormatted: nitFormatted,
            direccion: emisor.direccion || '',
            telefono: emisor.telefono || '',
            resolutionNumber: emisor.resolutionNumber || '',
            numero: numero,
            estado: estado,
            esElectronica: esElectronica,
            fechaEmision: fechaEmision,
            mesa: p.mesa || order.mesa || '',
            metodoPago: formatMetodoPago(p.metodoPago || order.metodoPago || ''),
            clienteNombre: clienteNombre,
            clienteCcNit: clienteCcNit,
            clienteEmail: clienteEmail,
            cufe: esElectronica ? cufe : '',
            dianUrl: esElectronica ? dianUrl : '',
            qrUrl: esElectronica ? qrUrl : '',
            items: items,
            total: total,
            alreadyEmitted: Boolean(p.alreadyEmitted),
            justEmitted: Boolean(p.justEmitted)
        };
    }

    function buildInvoiceContentHtml(data) {
        var dateParts = formatDateParts(data.fechaEmision);
        var esElectronica = Boolean(data.esElectronica);
        var docKicker = esElectronica ? 'Factura Electrónica' : 'Factura POS';
        var statusClass = esElectronica ? (data.estado === 'PROCESADA' ? 'procesada' : (data.estado === 'ERROR' ? 'error' : 'pendiente')) : 'pos';
        var statusLabel = esElectronica ? (data.estado === 'PROCESADA' ? 'Validada DIAN' : (data.estado === 'ERROR' ? 'Error' : 'Pendiente')) : 'Comprobante POS';

        var emisorLines = [];
        if (data.nitFormatted) emisorLines.push(escapeHtml(data.nitFormatted));
        if (data.direccion) emisorLines.push(escapeHtml(data.direccion));
        if (data.telefono) emisorLines.push('Tel: ' + escapeHtml(data.telefono));

        var bannerHtml = '';
        if (data.justEmitted) {
            var bannerText;
            if (esElectronica) {
                bannerText = data.alreadyEmitted
                    ? 'Esta orden ya contaba con la factura ' + escapeHtml(data.numero) + ' validada.'
                    : 'Factura electrónica emitida y validada ante la DIAN.' + (data.clienteEmail ? ' Enviada a ' + escapeHtml(data.clienteEmail) : '');
            } else {
                bannerText = data.alreadyEmitted
                    ? 'Esta orden ya contaba con el comprobante POS ' + escapeHtml(data.numero) + '.'
                    : 'Comprobante Factura POS generado.';
            }
            bannerHtml = '<div class="jc-fe-banner"><span>' + bannerText + '</span></div>';
        }

        var itemsRowsHtml = data.items.length
            ? data.items.map(function (it) {
                return '<tr>' +
                    '<td>' + escapeHtml(it.nombre) + '</td>' +
                    '<td class="center">' + escapeHtml(it.cantidad) + '</td>' +
                    '<td class="num">' + escapeHtml(formatMoney(it.precio)) + '</td>' +
                    '<td class="num">' + escapeHtml(formatMoney(it.subtotal)) + '</td>' +
                '</tr>';
            }).join('')
            : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted,#6B614F);">Consumo en restaurante</td></tr>';

        var metaLines = [
            '<div class="jc-fe-meta-line"><strong>Fecha:</strong> ' + escapeHtml(dateParts.fecha) + (dateParts.hora ? ' · ' + escapeHtml(dateParts.hora) : '') + '</div>'
        ];
        if (data.mesa) metaLines.push('<div class="jc-fe-meta-line"><strong>Mesa:</strong> ' + escapeHtml(data.mesa) + '</div>');
        if (data.metodoPago) metaLines.push('<div class="jc-fe-meta-line"><strong>Método de pago:</strong> ' + escapeHtml(data.metodoPago) + '</div>');
        if (esElectronica && data.resolutionNumber) metaLines.push('<div class="jc-fe-meta-line"><strong>Resolución DIAN:</strong> ' + escapeHtml(data.resolutionNumber) + '</div>');

        var cufeHtml = (esElectronica && data.cufe)
            ? '<div class="jc-fe-cufe-box">' +
                '<div class="jc-fe-cufe-head">' +
                    '<span class="jc-fe-card-title" style="margin:0;">CUFE</span>' +
                    '<button type="button" class="jc-fe-copy-btn" data-jc-fe-copy="' + escapeHtml(data.cufe) + '">Copiar CUFE</button>' +
                '</div>' +
                '<div class="jc-fe-cufe-val">' + escapeHtml(data.cufe) + '</div>' +
              '</div>'
            : (esElectronica
                ? '<div class="jc-fe-cufe-box"><span class="jc-fe-card-title" style="margin:0;">CUFE</span><div class="jc-fe-cufe-val">Factura electrónica validada ante la DIAN</div></div>'
                : '<div class="jc-fe-cufe-box"><span class="jc-fe-card-title" style="margin:0;">Factura POS</span><div class="jc-fe-cufe-val" style="font-family: inherit; font-size: 12px;">Comprobante de venta en punto de venta · Sin validación electrónica en la DIAN</div></div>');

        return '' +
            '<div class="jc-fe-header">' +
                '<div class="jc-fe-emisor">' +
                    '<div class="jc-fe-logo-wrap">' +
                        '<img class="jc-fe-logo" src="' + escapeHtml(data.logoUrl) + '" alt="Logo" onerror="this.onerror=null;this.src=\'/logo.svg\';">' +
                    '</div>' +
                    '<div class="jc-fe-emisor-text">' +
                        '<div class="jc-fe-emisor-name">' + escapeHtml(data.nombreEmpresa) + '</div>' +
                        (emisorLines.length ? '<div class="jc-fe-emisor-meta">' + emisorLines.join(' · ') + '</div>' : '') +
                    '</div>' +
                '</div>' +
                '<div class="jc-fe-doc-col">' +
                    '<span class="jc-fe-doc-kicker">' + docKicker + '</span>' +
                    '<div class="jc-fe-doc-number">' + escapeHtml(data.numero) + '</div>' +
                    '<span class="jc-fe-status-pill ' + statusClass + '">' + escapeHtml(statusLabel) + '</span>' +
                '</div>' +
            '</div>' +
            '<div class="jc-fe-body">' +
                bannerHtml +
                '<div class="jc-fe-grid">' +
                    '<div class="jc-fe-card">' +
                        '<div class="jc-fe-card-title">Cliente</div>' +
                        '<div class="jc-fe-client-row">' +
                            '<span class="jc-fe-client-name">' + escapeHtml(data.clienteNombre) + '</span>' +
                            '<span class="jc-fe-client-cc">CC / NIT: ' + escapeHtml(data.clienteCcNit) + '</span>' +
                        '</div>' +
                        (data.clienteEmail ? '<div class="jc-fe-meta-line"><strong>Correo:</strong> ' + escapeHtml(data.clienteEmail) + '</div>' : '') +
                    '</div>' +
                    '<div class="jc-fe-card">' +
                        '<div class="jc-fe-card-title">' + (esElectronica ? 'Detalles de Emisión' : 'Detalles de la Factura POS') + '</div>' +
                        metaLines.join('') +
                    '</div>' +
                '</div>' +
                '<div class="jc-fe-table-card">' +
                    '<div class="jc-fe-table-wrap">' +
                        '<table class="jc-fe-table">' +
                            '<thead><tr><th>Producto</th><th class="center">Cant.</th><th class="num">Unitario</th><th class="num">Subtotal</th></tr></thead>' +
                            '<tbody>' + itemsRowsHtml + '</tbody>' +
                        '</table>' +
                    '</div>' +
                '</div>' +
                '<div class="jc-fe-bottom-grid">' +
                    cufeHtml +
                    '<div class="jc-fe-total-box">' +
                        '<div class="jc-fe-total-label">Total Factura</div>' +
                        '<div class="jc-fe-total-amount">' + escapeHtml(formatMoney(data.total)) + '</div>' +
                    '</div>' +
                '</div>' +
            '</div>';
    }

    function ensureModalElement() {
        ensureStyles();
        var existing = document.getElementById(MODAL_ID);
        if (existing) return existing;

        var overlay = document.createElement('div');
        overlay.id = MODAL_ID;
        overlay.className = 'jc-fe-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Factura Electrónica');
        overlay.innerHTML = '<div class="jc-fe-modal"><div class="jc-fe-scroll" id="jcFacturaModalBody"></div><div class="jc-fe-footer" id="jcFacturaModalFooter"></div></div>';

        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) {
                closeInvoiceModal();
                return;
            }
            var copyBtn = e.target.closest('[data-jc-fe-copy]');
            if (copyBtn) {
                copyText(copyBtn.getAttribute('data-jc-fe-copy'), copyBtn);
            }
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && overlay.classList.contains('open')) {
                closeInvoiceModal();
            }
        });

        document.body.appendChild(overlay);
        return overlay;
    }

    async function copyText(text, btn) {
        if (!text) return;
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
            } else {
                var ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
            }
            if (btn) {
                var prev = btn.textContent;
                btn.textContent = '¡Copiado!';
                setTimeout(function () { btn.textContent = prev; }, 1600);
            }
        } catch (e) {}
    }

    function openInvoiceModal(payload) {
        var overlay = ensureModalElement();
        var data = normalizeInvoiceData(payload);
        currentInvoicePayload = data;
        currentPrintHandler = payload && typeof payload.onPrint === 'function' ? payload.onPrint : null;
        overlay.setAttribute('aria-label', data.esElectronica ? 'Factura Electrónica' : 'Factura POS');

        var bodyEl = document.getElementById('jcFacturaModalBody');
        var footerEl = document.getElementById('jcFacturaModalFooter');
        bodyEl.innerHTML = buildInvoiceContentHtml(data);

        var footerBtns = [];
        var printLabel = currentPrintHandler ? 'Imprimir POS / PDF' : 'Imprimir / PDF';
        footerBtns.push('<button type="button" class="jc-fe-btn jc-fe-btn-primary" id="jcFePrintBtn">' + iconSvg('imprimir') + '<span>' + printLabel + '</span></button>');
        if (data.esElectronica && data.dianUrl) {
            footerBtns.push('<a class="jc-fe-btn jc-fe-btn-dian" href="' + escapeHtml(data.dianUrl) + '" target="_blank" rel="noopener">' + iconSvg('externo') + '<span>Verificar en DIAN</span></a>');
        }
        if (data.esElectronica && data.qrUrl) {
            footerBtns.push('<a class="jc-fe-btn jc-fe-btn-qr" href="' + escapeHtml(data.qrUrl) + '" target="_blank" rel="noopener">' + iconSvg('qr') + '<span>Ver QR</span></a>');
        }
        footerBtns.push('<button type="button" class="jc-fe-btn jc-fe-btn-close" id="jcFeCloseBtn">Cerrar</button>');
        footerEl.innerHTML = footerBtns.join('');

        document.getElementById('jcFePrintBtn').addEventListener('click', function () {
            if (currentPrintHandler) {
                currentPrintHandler();
                return;
            }
            printInvoice(currentInvoicePayload);
        });
        document.getElementById('jcFeCloseBtn').addEventListener('click', closeInvoiceModal);

        overlay.classList.add('open');
    }

    function closeInvoiceModal() {
        var overlay = document.getElementById(MODAL_ID);
        if (overlay) overlay.classList.remove('open');
    }

    function buildPrintableHtml(data) {
        var sharedCss = (document.getElementById(STYLE_ID) ? document.getElementById(STYLE_ID).textContent : '');
        var absoluteLogo = data.logoUrl;
        try {
            absoluteLogo = new URL(data.logoUrl, window.location.href).href;
        } catch (e) {}
        var printableData = Object.assign({}, data, { logoUrl: absoluteLogo, justEmitted: false });

        return '<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>' + (printableData.esElectronica ? 'Factura Electrónica ' : 'Factura POS ') + escapeHtml(data.numero) + '</title>' +
            '<link rel="preconnect" href="https://fonts.googleapis.com">' +
            '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
            '<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap" rel="stylesheet">' +
            '<style>' +
                ':root { --bg:#F5EFE1; --bg-soft:#EDE3CD; --bg-strong:#E4D8BC; --card:#FFFFFF; --card-2:#FBF7EE; --text:#2B2118; --text-muted:#6B614F; --text-soft:#8A7F6B; --border:#D8CDB3; --border-soft:#E6DDC8; --primary:#183A37; --accent:#C9A227; --accent-2:#A9881D; --accent-soft:rgba(201,162,39,0.16); }' +
                '* { box-sizing: border-box; margin: 0; padding: 0; }' +
                'body { font-family: "Montserrat", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #F5EFE1; color: #2B2118; padding: 20px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }' +
                '.jc-fe-print-sheet { max-width: 740px; margin: 0 auto; background: #FFFFFF; border: 1px solid #D8CDB3; border-radius: 20px; overflow: hidden; box-shadow: 0 12px 32px rgba(43, 33, 24, 0.12); }' +
                sharedCss +
                '.jc-fe-copy-btn { display: none !important; }' +
                '@page { size: auto; margin: 12mm; }' +
                '@media print { body { background: #FFFFFF; padding: 0; } .jc-fe-print-sheet { box-shadow: none; max-width: none; } }' +
            '</style></head>' +
            '<body><div class="jc-fe-print-sheet">' + buildInvoiceContentHtml(printableData) + '</div></body></html>';
    }

    function printInvoice(dataOrPayload) {
        var data = dataOrPayload && dataOrPayload.nitFormatted !== undefined ? dataOrPayload : normalizeInvoiceData(dataOrPayload);
        var html = buildPrintableHtml(data);

        function triggerPrint(targetWin, onDone) {
            var printed = false;
            function doPrint() {
                if (printed) return;
                printed = true;
                try {
                    targetWin.focus();
                    targetWin.print();
                } catch (e) {}
                if (onDone) onDone();
            }
            try {
                targetWin.addEventListener('load', function () {
                    setTimeout(doPrint, 200);
                });
            } catch (e) {}
            setTimeout(doPrint, 1500);
        }

        var win = window.open('', '_blank', 'width=880,height=920,menubar=no,toolbar=no,location=no,status=no');
        if (win) {
            win.document.open();
            win.document.write(html);
            win.document.close();
            triggerPrint(win);
            return;
        }

        // Fallback con iframe oculto si el navegador bloquea ventanas emergentes
        var iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        var doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
        if (!doc) return;
        doc.open();
        doc.write(html);
        doc.close();

        triggerPrint(iframe.contentWindow, function () {
            setTimeout(function () { iframe.remove(); }, 2000);
        });
    }

    window.jcFacturaUI = {
        promptDatosFactura: promptDatosFactura,
        openInvoiceModal: openInvoiceModal,
        closeInvoiceModal: closeInvoiceModal,
        printInvoice: printInvoice
    };
})();

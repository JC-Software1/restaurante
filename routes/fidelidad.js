const express = require('express');
const router = express.Router();
const User = require('../models/User');
const AdminMesero = require('../models/AdminMesero');
const ClienteFiel = require('../models/ClienteFiel');
const { protect } = require('../middleware/auth');
const { isGoogleWalletConfigured, buildGoogleWalletSaveUrl } = require('../services/googleWallet');

const DEFAULT_FIDELIDAD_CONFIG = {
  activa: true,
  tituloTarjeta: 'Tarjeta de Fidelidad',
  subtitulo: 'Acumula sellos en cada visita y reclama tu premio',
  premioTexto: '¡Premio especial por completar tus sellos!',
  totalSellos: 10,
  iconoSello: '⭐',
  colorFondo: '#183A37',
  colorSecundario: '#0F2523',
  colorAcento: '#C9A227',
  colorTexto: '#F5EFE1',
  posicionLogo: 'arriba-izquierda',
  posicionNombreRestaurante: 'junto-logo',
  posicionNombreCliente: 'medio',
  mostrarProgresoBarra: true
};

const POSICIONES_LOGO = new Set(['arriba-izquierda', 'arriba-centro', 'arriba-derecha', 'oculto']);
const POSICIONES_RESTAURANTE = new Set(['junto-logo', 'centro', 'arriba', 'abajo']);
const POSICIONES_CLIENTE = new Set(['superior', 'medio', 'inferior']);

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizarFidelidadConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const hexOr = (val, fallback) => /^#[0-9A-Fa-f]{6}$/.test(String(val || '').trim()) ? String(val).trim() : fallback;
  const total = Math.max(3, Math.min(20, parseInt(src.totalSellos, 10) || DEFAULT_FIDELIDAD_CONFIG.totalSellos));
  return {
    activa: src.activa !== undefined ? Boolean(src.activa) : DEFAULT_FIDELIDAD_CONFIG.activa,
    tituloTarjeta: String(src.tituloTarjeta || DEFAULT_FIDELIDAD_CONFIG.tituloTarjeta).trim().slice(0, 80) || DEFAULT_FIDELIDAD_CONFIG.tituloTarjeta,
    subtitulo: String(src.subtitulo !== undefined ? src.subtitulo : DEFAULT_FIDELIDAD_CONFIG.subtitulo).trim().slice(0, 140),
    premioTexto: String(src.premioTexto || DEFAULT_FIDELIDAD_CONFIG.premioTexto).trim().slice(0, 140) || DEFAULT_FIDELIDAD_CONFIG.premioTexto,
    totalSellos: total,
    iconoSello: String(src.iconoSello || DEFAULT_FIDELIDAD_CONFIG.iconoSello).trim().slice(0, 12) || DEFAULT_FIDELIDAD_CONFIG.iconoSello,
    colorFondo: hexOr(src.colorFondo, DEFAULT_FIDELIDAD_CONFIG.colorFondo),
    colorSecundario: hexOr(src.colorSecundario, DEFAULT_FIDELIDAD_CONFIG.colorSecundario),
    colorAcento: hexOr(src.colorAcento, DEFAULT_FIDELIDAD_CONFIG.colorAcento),
    colorTexto: hexOr(src.colorTexto, DEFAULT_FIDELIDAD_CONFIG.colorTexto),
    posicionLogo: POSICIONES_LOGO.has(src.posicionLogo) ? src.posicionLogo : DEFAULT_FIDELIDAD_CONFIG.posicionLogo,
    posicionNombreRestaurante: POSICIONES_RESTAURANTE.has(src.posicionNombreRestaurante) ? src.posicionNombreRestaurante : DEFAULT_FIDELIDAD_CONFIG.posicionNombreRestaurante,
    posicionNombreCliente: POSICIONES_CLIENTE.has(src.posicionNombreCliente) ? src.posicionNombreCliente : DEFAULT_FIDELIDAD_CONFIG.posicionNombreCliente,
    mostrarProgresoBarra: src.mostrarProgresoBarra !== undefined ? Boolean(src.mostrarProgresoBarra) : true
  };
}

async function buscarAdminRestaurante(nombreRestaurante, sede = '') {
  const nombre = String(nombreRestaurante || '').trim();
  if (!nombre) return null;
  const nombreRegex = new RegExp(`^${escapeRegex(nombre)}$`, 'i');
  const sedeLimpia = String(sede || '').trim();

  let admin = null;
  if (sedeLimpia) {
    const sedeRegex = new RegExp(`^${escapeRegex(sedeLimpia)}$`, 'i');
    admin = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin', sede: sedeRegex }).sort({ createdAt: 1 });
    if (!admin) {
      admin = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin', $or: [{ sede: '' }, { sede: null }] }).sort({ createdAt: 1 });
    }
  }
  if (!admin) {
    admin = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin' }).sort({ createdAt: 1 });
  }
  return admin;
}

async function resolverAccesoStaff(req, requireAdminOnly = false) {
  const user = req.user;
  if (!user) return { status: 401, message: 'No autorizado' };

  if (user.rol === 'admin') {
    return { ok: true, adminUser: user, staffUser: user };
  }

  if (requireAdminOnly) {
    return { status: 403, message: 'Solo el administrador puede modificar esta configuración' };
  }

  if (user.rol === 'cajero') {
    const rel = await AdminMesero.findOne({ meseroId: user._id, activo: true });
    if (!rel || !rel.permisos || rel.permisos.sumarSellos !== true) {
      return { status: 403, message: 'No tienes permiso para gestionar clientes fieles o sumar sellos' };
    }
    const adminUser = await User.findById(rel.adminId);
    if (!adminUser) {
      return { status: 404, message: 'Administrador del restaurante no encontrado' };
    }
    return { ok: true, adminUser, staffUser: user };
  }

  return { status: 403, message: 'No tienes permisos para acceder a Clientes Fieles' };
}

function buildPublicCardPayload(cliente, adminUser, baseUrl) {
  const config = normalizarFidelidadConfig(adminUser.fidelidadConfig);
  const logoUrl = (adminUser.matiasConfig && adminUser.matiasConfig.logoUrl) || '';
  const totalSellos = config.totalSellos;
  const sellosActuales = Number(cliente.sellosActuales || 0);
  const sellosFaltantes = Math.max(0, totalSellos - sellosActuales);
  const cardUrl = `${baseUrl}/tarjeta-fidelidad.html?codigo=${encodeURIComponent(cliente.codigoUnico)}`;
  const wallet = buildGoogleWalletSaveUrl({
    cliente,
    config,
    restauranteNombre: adminUser.nombreRestaurante,
    logoUrl,
    cardUrl
  });

  return {
    cliente: {
      _id: cliente._id,
      nombre: cliente.nombre,
      telefono: cliente.telefono || '',
      fechaNacimiento: cliente.fechaNacimiento || '',
      codigoUnico: cliente.codigoUnico,
      sellosActuales,
      sellosTotalesTarjeta: totalSellos,
      sellosFaltantes,
      listoParaPremio: sellosActuales >= totalSellos,
      sellosAcumuladosHistorico: Number(cliente.sellosAcumuladosHistorico || 0),
      premiosCanjeados: Number(cliente.premiosCanjeados || 0),
      fechaFiel: cliente.fechaFiel || cliente.createdAt,
      ultimoSelloAt: cliente.ultimoSelloAt || null
    },
    restaurante: {
      nombreRestaurante: adminUser.nombreRestaurante,
      sede: adminUser.sede || '',
      logoUrl
    },
    config,
    cardUrl,
    googleWallet: wallet
  };
}

function getRequestBaseUrl(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = req.get('host') || 'restaurante-1-1bo2.onrender.com';
  return `${proto}://${host}`;
}

// ==================== RUTAS PÚBLICAS (MENÚ QR / BILLETERA) ====================

// Registrar o recuperar tarjeta de fidelidad de un cliente desde el QR
router.post('/publico/registrar', async (req, res) => {
  try {
    const { restaurante, sede, nombre, telefono, fechaNacimiento, codigoUnico } = req.body || {};
    if (!restaurante) {
      return res.status(400).json({ success: false, message: 'Restaurante es requerido' });
    }

    const adminUser = await buscarAdminRestaurante(restaurante, sede);
    if (!adminUser) {
      return res.status(404).json({ success: false, message: 'Restaurante no encontrado' });
    }

    const config = normalizarFidelidadConfig(adminUser.fidelidadConfig);
    if (!config.activa) {
      return res.status(400).json({ success: false, message: 'La tarjeta de fidelidad está desactivada en este restaurante' });
    }

    const telefonoLimpio = String(telefono || '').replace(/[^\d+]/g, '').trim();
    const fechaNacLimpia = String(fechaNacimiento || '').trim();
    if (fechaNacLimpia && !/^\d{4}-\d{2}-\d{2}$/.test(fechaNacLimpia)) {
      return res.status(400).json({ success: false, message: 'La fecha de nacimiento debe tener formato válido (AAAA-MM-DD)' });
    }

    let cliente = null;

    // 1. Buscar por código único si ya lo tenía guardado
    if (codigoUnico && String(codigoUnico).trim()) {
      cliente = await ClienteFiel.findOne({
        adminId: adminUser._id,
        codigoUnico: String(codigoUnico).trim().toUpperCase()
      });
    }

    // 2. Evitar duplicados por teléfono si ingresó uno válido
    if (!cliente && telefonoLimpio.length >= 7) {
      const ultimosDigitos = telefonoLimpio.replace(/\D/g, '').slice(-10);
      cliente = await ClienteFiel.findOne({
        adminId: adminUser._id,
        telefono: new RegExp(`${escapeRegex(ultimosDigitos)}$`)
      });
    }

    if (cliente) {
      if (nombre && String(nombre).trim().length >= 2) {
        cliente.nombre = String(nombre).trim().slice(0, 80);
      }
      if (telefonoLimpio && !cliente.telefono) {
        cliente.telefono = telefonoLimpio;
      }
      if (fechaNacLimpia && !cliente.fechaNacimiento) {
        cliente.fechaNacimiento = fechaNacLimpia;
      }
      await cliente.save();
    } else {
      const nombreLimpio = String(nombre || '').trim();
      if (nombreLimpio.length < 2) {
        return res.status(400).json({ success: false, message: 'Ingresa tu nombre (mínimo 2 caracteres)' });
      }

      cliente = await ClienteFiel.create({
        adminId: adminUser._id,
        restaurante: adminUser.nombreRestaurante,
        sede: String(sede || adminUser.sede || '').trim(),
        nombre: nombreLimpio.slice(0, 80),
        telefono: telefonoLimpio,
        fechaNacimiento: fechaNacLimpia,
        fechaFiel: new Date()
      });
    }

    res.json({
      success: true,
      data: buildPublicCardPayload(cliente, adminUser, getRequestBaseUrl(req))
    });
  } catch (error) {
    console.error('❌ Error registrando cliente fiel:', error);
    res.status(500).json({ success: false, message: 'No se pudo generar la tarjeta de fidelidad' });
  }
});

// Consultar tarjeta en vivo por código único
router.get('/publico/tarjeta/:codigoUnico', async (req, res) => {
  try {
    const codigo = String(req.params.codigoUnico || '').trim().toUpperCase();
    if (!codigo) {
      return res.status(400).json({ success: false, message: 'Código requerido' });
    }

    const cliente = await ClienteFiel.findOne({ codigoUnico: codigo });
    if (!cliente) {
      return res.status(404).json({ success: false, message: 'Tarjeta no encontrada' });
    }

    const adminUser = await User.findById(cliente.adminId);
    if (!adminUser) {
      return res.status(404).json({ success: false, message: 'Restaurante no encontrado' });
    }

    res.json({
      success: true,
      data: buildPublicCardPayload(cliente, adminUser, getRequestBaseUrl(req))
    });
  } catch (error) {
    console.error('❌ Error consultando tarjeta de fidelidad:', error);
    res.status(500).json({ success: false, message: 'Error consultando tarjeta' });
  }
});

// ==================== RUTAS PROTEGIDAS (ADMIN / CAJERO CON PERMISO) ====================

// Obtener configuración del diseño de la tarjeta
router.get('/config', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) {
      return res.status(acceso.status).json({ success: false, message: acceso.message });
    }

    const admin = acceso.adminUser;
    res.json({
      success: true,
      data: {
        config: normalizarFidelidadConfig(admin.fidelidadConfig),
        nombreRestaurante: admin.nombreRestaurante,
        sede: admin.sede || '',
        logoUrl: (admin.matiasConfig && admin.matiasConfig.logoUrl) || '',
        googleWalletConfigured: isGoogleWalletConfigured()
      }
    });
  } catch (error) {
    console.error('❌ Error cargando config fidelidad:', error);
    res.status(500).json({ success: false, message: 'Error al cargar configuración de fidelidad' });
  }
});

// Guardar configuración del diseño de la tarjeta (solo Admin)
router.put('/config', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, true);
    if (!acceso.ok) {
      return res.status(acceso.status).json({ success: false, message: acceso.message });
    }

    const admin = acceso.adminUser;
    admin.fidelidadConfig = normalizarFidelidadConfig(req.body);
    await admin.save();

    res.json({
      success: true,
      message: 'Diseño de tarjeta de fidelidad guardado',
      data: {
        config: normalizarFidelidadConfig(admin.fidelidadConfig),
        googleWalletConfigured: isGoogleWalletConfigured()
      }
    });
  } catch (error) {
    console.error('❌ Error guardando config fidelidad:', error);
    res.status(500).json({ success: false, message: 'Error al guardar diseño de fidelidad' });
  }
});

// Listar clientes fieles del restaurante
router.get('/clientes', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) {
      return res.status(acceso.status).json({ success: false, message: acceso.message });
    }

    const admin = acceso.adminUser;
    const config = normalizarFidelidadConfig(admin.fidelidadConfig);
    const totalSellos = config.totalSellos;

    const query = { adminId: admin._id };
    const q = String(req.query.q || '').trim();
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      query.$or = [{ nombre: rx }, { telefono: rx }, { codigoUnico: rx }];
    }

    const clientes = await ClienteFiel.find(query).sort({ createdAt: -1 }).lean();

    const hoy = new Date();
    const mmHoy = String(hoy.getMonth() + 1).padStart(2, '0');
    const ddHoy = String(hoy.getDate()).padStart(2, '0');
    const mmddHoy = `-${mmHoy}-${ddHoy}`;

    const enriquecidos = clientes.map(c => {
      const sellosActuales = Number(c.sellosActuales || 0);
      const faltan = Math.max(0, totalSellos - sellosActuales);
      const esCumpleHoy = Boolean(c.fechaNacimiento && c.fechaNacimiento.endsWith(mmddHoy));
      const esCumpleMes = Boolean(c.fechaNacimiento && c.fechaNacimiento.slice(5, 7) === mmHoy);
      return {
        ...c,
        sellosActuales,
        totalSellos,
        sellosFaltantes: faltan,
        listoParaPremio: sellosActuales >= totalSellos,
        esCumpleHoy,
        esCumpleMes
      };
    });

    res.json({
      success: true,
      data: enriquecidos,
      config,
      resumen: {
        totalClientes: enriquecidos.length,
        listosParaPremio: enriquecidos.filter(c => c.listoParaPremio).length,
        cumpleanosMes: enriquecidos.filter(c => c.esCumpleMes).length,
        sellosOtorgados: enriquecidos.reduce((s, c) => s + Number(c.sellosAcumuladosHistorico || 0), 0)
      }
    });
  } catch (error) {
    console.error('❌ Error listando clientes fieles:', error);
    res.status(500).json({ success: false, message: 'Error al cargar clientes fieles' });
  }
});

// Registrar cliente fiel manualmente desde Admin / Caja
router.post('/clientes', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) {
      return res.status(acceso.status).json({ success: false, message: acceso.message });
    }

    const admin = acceso.adminUser;
    const { nombre, telefono, fechaNacimiento, sellosIniciales } = req.body || {};
    const nombreLimpio = String(nombre || '').trim();
    if (nombreLimpio.length < 2) {
      return res.status(400).json({ success: false, message: 'El nombre debe tener al menos 2 caracteres' });
    }

    const telefonoLimpio = String(telefono || '').replace(/[^\d+]/g, '').trim();
    const fechaNacLimpia = String(fechaNacimiento || '').trim();
    if (fechaNacLimpia && !/^\d{4}-\d{2}-\d{2}$/.test(fechaNacLimpia)) {
      return res.status(400).json({ success: false, message: 'Fecha de nacimiento inválida' });
    }

    if (telefonoLimpio.length >= 7) {
      const ultimos = telefonoLimpio.replace(/\D/g, '').slice(-10);
      const existente = await ClienteFiel.findOne({
        adminId: admin._id,
        telefono: new RegExp(`${escapeRegex(ultimos)}$`)
      });
      if (existente) {
        return res.status(400).json({
          success: false,
          message: `Ya existe un cliente fiel con ese teléfono (${existente.nombre} · ${existente.codigoUnico})`
        });
      }
    }

    const config = normalizarFidelidadConfig(admin.fidelidadConfig);
    const iniciales = Math.max(0, Math.min(config.totalSellos, parseInt(sellosIniciales, 10) || 0));

    const nuevo = await ClienteFiel.create({
      adminId: admin._id,
      restaurante: admin.nombreRestaurante,
      sede: admin.sede || '',
      nombre: nombreLimpio.slice(0, 80),
      telefono: telefonoLimpio,
      fechaNacimiento: fechaNacLimpia,
      sellosActuales: iniciales,
      sellosAcumuladosHistorico: iniciales,
      fechaFiel: new Date(),
      ultimoSelloAt: iniciales > 0 ? new Date() : null,
      historial: iniciales > 0 ? [{
        tipo: 'sello',
        cantidad: iniciales,
        nota: 'Registro inicial con sellos',
        usuarioId: acceso.staffUser._id,
        usuarioNombre: acceso.staffUser.nombre || 'Staff'
      }] : []
    });

    res.status(201).json({ success: true, message: 'Cliente fiel registrado', data: nuevo });
  } catch (error) {
    console.error('❌ Error creando cliente fiel:', error);
    res.status(500).json({ success: false, message: 'No se pudo registrar el cliente fiel' });
  }
});

// Sumar o ajustar sello a un cliente fiel
router.post('/clientes/:id/sello', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) {
      return res.status(acceso.status).json({ success: false, message: acceso.message });
    }

    const cliente = await ClienteFiel.findOne({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!cliente) {
      return res.status(404).json({ success: false, message: 'Cliente fiel no encontrado' });
    }

    const config = normalizarFidelidadConfig(acceso.adminUser.fidelidadConfig);
    const delta = req.body && req.body.delta !== undefined ? parseInt(req.body.delta, 10) : 1;
    if (!delta || Number.isNaN(delta) || Math.abs(delta) > 20) {
      return res.status(400).json({ success: false, message: 'Cantidad de sellos inválida' });
    }

    if (delta > 0 && cliente.sellosActuales >= config.totalSellos) {
      return res.status(400).json({
        success: false,
        message: 'Este cliente ya completó sus sellos. Canjea su premio para iniciar una nueva ronda.'
      });
    }

    const nuevoTotal = Math.max(0, Math.min(config.totalSellos, cliente.sellosActuales + delta));
    const cambioReal = nuevoTotal - cliente.sellosActuales;
    cliente.sellosActuales = nuevoTotal;
    if (cambioReal > 0) {
      cliente.sellosAcumuladosHistorico = Number(cliente.sellosAcumuladosHistorico || 0) + cambioReal;
      cliente.ultimoSelloAt = new Date();
    }

    cliente.historial.unshift({
      tipo: delta > 0 ? 'sello' : 'ajuste',
      cantidad: cambioReal,
      nota: String(req.body?.nota || (delta > 0 ? 'Sello marcado' : 'Ajuste manual')).slice(0, 120),
      usuarioId: acceso.staffUser._id,
      usuarioNombre: acceso.staffUser.nombre || 'Staff',
      fecha: new Date()
    });
    if (cliente.historial.length > 50) cliente.historial = cliente.historial.slice(0, 50);

    await cliente.save();

    res.json({
      success: true,
      message: cambioReal > 0
        ? (nuevoTotal >= config.totalSellos ? '¡Sello marcado! El cliente completó su tarjeta para reclamar premio.' : 'Sello marcado correctamente')
        : 'Sello ajustado correctamente',
      data: cliente
    });
  } catch (error) {
    console.error('❌ Error actualizando sellos:', error);
    res.status(500).json({ success: false, message: 'No se pudo actualizar los sellos' });
  }
});

// Canjear premio al completar los sellos
router.post('/clientes/:id/canjear', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) {
      return res.status(acceso.status).json({ success: false, message: acceso.message });
    }

    const cliente = await ClienteFiel.findOne({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!cliente) {
      return res.status(404).json({ success: false, message: 'Cliente fiel no encontrado' });
    }

    const config = normalizarFidelidadConfig(acceso.adminUser.fidelidadConfig);
    if (cliente.sellosActuales < config.totalSellos) {
      return res.status(400).json({
        success: false,
        message: `Aún le faltan ${config.totalSellos - cliente.sellosActuales} sello(s) para canjear el premio`
      });
    }

    cliente.sellosActuales = 0;
    cliente.premiosCanjeados = Number(cliente.premiosCanjeados || 0) + 1;
    cliente.historial.unshift({
      tipo: 'canje',
      cantidad: config.totalSellos,
      nota: `Premio canjeado: ${config.premioTexto}`,
      usuarioId: acceso.staffUser._id,
      usuarioNombre: acceso.staffUser.nombre || 'Staff',
      fecha: new Date()
    });
    if (cliente.historial.length > 50) cliente.historial = cliente.historial.slice(0, 50);

    await cliente.save();

    res.json({
      success: true,
      message: '🎁 Premio canjeado y tarjeta reiniciada para nueva ronda de sellos',
      data: cliente
    });
  } catch (error) {
    console.error('❌ Error canjeando premio:', error);
    res.status(500).json({ success: false, message: 'No se pudo canjear el premio' });
  }
});

// Eliminar cliente fiel (solo Admin)
router.delete('/clientes/:id', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, true);
    if (!acceso.ok) {
      return res.status(acceso.status).json({ success: false, message: acceso.message });
    }

    const eliminado = await ClienteFiel.findOneAndDelete({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!eliminado) {
      return res.status(404).json({ success: false, message: 'Cliente no encontrado' });
    }

    res.json({ success: true, message: 'Cliente eliminado' });
  } catch (error) {
    console.error('❌ Error eliminando cliente fiel:', error);
    res.status(500).json({ success: false, message: 'No se pudo eliminar el cliente' });
  }
});

module.exports = router;
module.exports.normalizarFidelidadConfig = normalizarFidelidadConfig;

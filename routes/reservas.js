const express = require('express');
const router = express.Router();
const User = require('../models/User');
const AdminMesero = require('../models/AdminMesero');
const Reserva = require('../models/Reserva');
const { protect } = require('../middleware/auth');
const { notificarNuevaReservaStaff } = require('../services/pushNotification');

const DEFAULT_RESERVAS_CONFIG = {
  activa: true,
  titulo: 'Reserva tu mesa',
  mensajeBienvenida: 'Elige la fecha, la hora y el número de personas. Te esperamos con gusto.',
  politicaTexto: 'Guardamos tu mesa por 15 minutos después de la hora reservada. Si necesitas cancelar o cambiar la hora, avísanos con anticipación.',
  diasAbiertos: [0, 1, 2, 3, 4, 5, 6],
  horarios: ['12:00', '12:30', '13:00', '13:30', '14:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00'],
  maxPersonasPorReserva: 12,
  maxReservasPorHorario: 5,
  anticipacionMinimaHoras: 1,
  maxDiasAdelante: 30,
  zonas: ['Salón principal', 'Terraza'],
  colorFondo: '#171512',
  colorSecundario: '#2A241C',
  colorAcento: '#C9A227',
  colorTexto: '#F6F2EA'
};

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizarHora(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function normalizarReservasConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const dias = Array.isArray(src.diasAbiertos)
    ? Array.from(new Set(src.diasAbiertos.map(d => parseInt(d, 10)).filter(d => d >= 0 && d <= 6))).sort((a, b) => a - b)
    : DEFAULT_RESERVAS_CONFIG.diasAbiertos.slice();

  const horarios = Array.isArray(src.horarios)
    ? Array.from(new Set(src.horarios.map(normalizarHora).filter(Boolean))).sort()
    : DEFAULT_RESERVAS_CONFIG.horarios.slice();

  const zonas = Array.isArray(src.zonas)
    ? Array.from(new Set(src.zonas.map(z => String(z || '').trim().slice(0, 60)).filter(Boolean)))
    : DEFAULT_RESERVAS_CONFIG.zonas.slice();

  const hexOr = (val, fallback) => /^#[0-9A-Fa-f]{6}$/.test(String(val || '').trim()) ? String(val).trim() : fallback;

  return {
    activa: src.activa !== undefined ? Boolean(src.activa) : DEFAULT_RESERVAS_CONFIG.activa,
    titulo: String(src.titulo || DEFAULT_RESERVAS_CONFIG.titulo).trim().slice(0, 80) || DEFAULT_RESERVAS_CONFIG.titulo,
    mensajeBienvenida: String(src.mensajeBienvenida !== undefined ? src.mensajeBienvenida : DEFAULT_RESERVAS_CONFIG.mensajeBienvenida).trim().slice(0, 260),
    politicaTexto: String(src.politicaTexto !== undefined ? src.politicaTexto : DEFAULT_RESERVAS_CONFIG.politicaTexto).trim().slice(0, 300),
    diasAbiertos: dias,
    horarios: horarios.length > 0 ? horarios : DEFAULT_RESERVAS_CONFIG.horarios.slice(),
    maxPersonasPorReserva: Math.max(1, Math.min(50, parseInt(src.maxPersonasPorReserva, 10) || DEFAULT_RESERVAS_CONFIG.maxPersonasPorReserva)),
    maxReservasPorHorario: Math.max(1, Math.min(50, parseInt(src.maxReservasPorHorario, 10) || DEFAULT_RESERVAS_CONFIG.maxReservasPorHorario)),
    anticipacionMinimaHoras: Math.max(0, Math.min(72, src.anticipacionMinimaHoras !== undefined && src.anticipacionMinimaHoras !== '' ? parseInt(src.anticipacionMinimaHoras, 10) || 0 : DEFAULT_RESERVAS_CONFIG.anticipacionMinimaHoras)),
    maxDiasAdelante: Math.max(1, Math.min(180, parseInt(src.maxDiasAdelante, 10) || DEFAULT_RESERVAS_CONFIG.maxDiasAdelante)),
    zonas,
    colorFondo: hexOr(src.colorFondo, DEFAULT_RESERVAS_CONFIG.colorFondo),
    colorSecundario: hexOr(src.colorSecundario, DEFAULT_RESERVAS_CONFIG.colorSecundario),
    colorAcento: hexOr(src.colorAcento, DEFAULT_RESERVAS_CONFIG.colorAcento),
    colorTexto: hexOr(src.colorTexto, DEFAULT_RESERVAS_CONFIG.colorTexto)
  };
}

function getLocalTodayString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
    return { status: 403, message: 'Solo el administrador puede modificar la configuración de reservas' };
  }

  if (user.rol === 'cajero') {
    const rel = await AdminMesero.findOne({ meseroId: user._id, activo: true });
    if (rel && rel.adminId) {
      const adminUser = await User.findById(rel.adminId);
      if (adminUser) return { ok: true, adminUser, staffUser: user };
    }
    const adminByRest = await buscarAdminRestaurante(user.nombreRestaurante, user.sede);
    if (adminByRest) return { ok: true, adminUser: adminByRest, staffUser: user };
    return { status: 404, message: 'Administrador del restaurante no encontrado' };
  }

  return { status: 403, message: 'Solo administradores y cajeros pueden gestionar reservas' };
}

// ==================== RUTAS PÚBLICAS (CLIENTE) ====================

router.get('/publico/config', async (req, res) => {
  try {
    const { restaurante, sede } = req.query;
    const adminUser = await buscarAdminRestaurante(restaurante, sede);
    if (!adminUser) {
      return res.status(404).json({ success: false, message: 'Restaurante no encontrado' });
    }
    const cfg = adminUser.configuracionCliente || {};
    res.json({
      success: true,
      data: {
        nombreRestaurante: adminUser.nombreRestaurante,
        sede: adminUser.sede || '',
        logoUrl: (adminUser.matiasConfig && adminUser.matiasConfig.logoUrl) || '',
        whatsappPublico: String(cfg.whatsappPublico || '').replace(/\D/g, ''),
        config: normalizarReservasConfig(adminUser.reservasConfig)
      }
    });
  } catch (error) {
    console.error('❌ Error obteniendo config pública de reservas:', error);
    res.status(500).json({ success: false, message: 'Error cargando configuración' });
  }
});

router.get('/publico/disponibilidad', async (req, res) => {
  try {
    const { restaurante, sede, fecha } = req.query;
    if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) {
      return res.status(400).json({ success: false, message: 'Fecha inválida (YYYY-MM-DD)' });
    }

    const adminUser = await buscarAdminRestaurante(restaurante, sede);
    if (!adminUser) {
      return res.status(404).json({ success: false, message: 'Restaurante no encontrado' });
    }

    const config = normalizarReservasConfig(adminUser.reservasConfig);
    if (!config.activa) {
      return res.json({ success: true, data: { abierto: false, motivo: 'Las reservas están desactivadas temporalmente.', horarios: [] } });
    }

    const [y, m, d] = fecha.split('-').map(Number);
    const fechaObj = new Date(y, m - 1, d);
    const diaSemana = fechaObj.getDay();

    if (!config.diasAbiertos.includes(diaSemana)) {
      return res.json({ success: true, data: { abierto: false, motivo: 'El restaurante no recibe reservas este día.', horarios: [] } });
    }

    const existentes = await Reserva.find({
      adminId: adminUser._id,
      fecha,
      estado: { $in: ['pendiente', 'confirmada', 'en_mesa'] },
      pagada: { $ne: true }
    }).select('hora personas estado');

    const conteoPorHora = {};
    const bloqueadaPorConfirmada = {};
    existentes.forEach(r => {
      conteoPorHora[r.hora] = (conteoPorHora[r.hora] || 0) + 1;
      if (r.estado === 'confirmada' || r.estado === 'en_mesa') {
        bloqueadaPorConfirmada[r.hora] = true;
      }
    });

    const ahora = new Date();
    const minMs = ahora.getTime() + config.anticipacionMinimaHoras * 3600 * 1000;

    const slots = config.horarios.map(hora => {
      const [hh, mm] = hora.split(':').map(Number);
      const slotDate = new Date(y, m - 1, d, hh, mm, 0);
      const ocupadas = conteoPorHora[hora] || 0;
      const cuposRestantes = Math.max(0, config.maxReservasPorHorario - ocupadas);
      const pasoAnticipacion = slotDate.getTime() >= minMs;
      const reservadaConfirmada = Boolean(bloqueadaPorConfirmada[hora]);
      return {
        hora,
        ocupadas,
        cuposRestantes: reservadaConfirmada ? 0 : cuposRestantes,
        disponible: !reservadaConfirmada && cuposRestantes > 0 && pasoAnticipacion,
        motivo: !pasoAnticipacion ? 'Muy pronto' : (reservadaConfirmada ? 'Reservado' : (cuposRestantes <= 0 ? 'Lleno' : ''))
      };
    });

    res.json({
      success: true,
      data: {
        abierto: true,
        fecha,
        horarios: slots
      }
    });
  } catch (error) {
    console.error('❌ Error consultando disponibilidad:', error);
    res.status(500).json({ success: false, message: 'Error consultando disponibilidad' });
  }
});

router.post('/publico/crear', async (req, res) => {
  try {
    const { restaurante, sede, nombre, telefono, fecha, hora, personas, zona, ocasion, notas } = req.body || {};

    if (!restaurante || !nombre || !telefono || !fecha || !hora) {
      return res.status(400).json({
        success: false,
        message: 'Nombre, teléfono/WhatsApp, fecha y hora son obligatorios'
      });
    }

    const adminUser = await buscarAdminRestaurante(restaurante, sede);
    if (!adminUser) {
      return res.status(404).json({ success: false, message: 'Restaurante no encontrado' });
    }

    const config = normalizarReservasConfig(adminUser.reservasConfig);
    if (!config.activa) {
      return res.status(400).json({ success: false, message: 'Las reservas en línea están desactivadas en este momento' });
    }

    const horaNorm = normalizarHora(hora);
    if (!horaNorm || !config.horarios.includes(horaNorm)) {
      return res.status(400).json({ success: false, message: 'La hora seleccionada no está disponible' });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) {
      return res.status(400).json({ success: false, message: 'Formato de fecha inválido' });
    }

    const numPersonas = Math.max(1, parseInt(personas, 10) || 1);
    if (numPersonas > config.maxPersonasPorReserva) {
      return res.status(400).json({
        success: false,
        message: `El máximo por reserva en línea es ${config.maxPersonasPorReserva} persona(s). Contáctanos por WhatsApp para grupos más grandes.`
      });
    }

    const bloqueadaConfirmada = await Reserva.findOne({
      adminId: adminUser._id,
      fecha,
      hora: horaNorm,
      estado: { $in: ['confirmada', 'en_mesa'] },
      pagada: { $ne: true }
    }).select('_id');
    if (bloqueadaConfirmada) {
      return res.status(400).json({
        success: false,
        message: 'Esa hora ya fue reservada y está temporalmente deshabilitada. Por favor elige otra hora.'
      });
    }

    const ocupadas = await Reserva.countDocuments({
      adminId: adminUser._id,
      fecha,
      hora: horaNorm,
      estado: { $in: ['pendiente', 'confirmada', 'en_mesa'] },
      pagada: { $ne: true }
    });
    if (ocupadas >= config.maxReservasPorHorario) {
      return res.status(400).json({
        success: false,
        message: 'Ese horario ya completó sus cupos. Por favor elige otra hora.'
      });
    }

    const nueva = await Reserva.create({
      adminId: adminUser._id,
      restaurante: adminUser.nombreRestaurante,
      sede: String(sede || adminUser.sede || '').trim(),
      nombre: String(nombre).trim().slice(0, 80),
      telefono: String(telefono).trim().slice(0, 25),
      fecha: String(fecha).trim(),
      hora: horaNorm,
      personas: numPersonas,
      zona: String(zona || '').trim().slice(0, 60),
      ocasion: String(ocasion || '').trim().slice(0, 60),
      notas: String(notas || '').trim().slice(0, 300),
      estado: 'pendiente'
    });

    // Notificar push FCM a admin y cajeros (sin bloquear si falla push)
    notificarNuevaReservaStaff(nueva).catch(err => {
      console.error('❌ Error enviando push nueva reserva:', err.message);
    });

    res.status(201).json({
      success: true,
      message: '¡Reserva enviada! Te confirmaremos pronto.',
      data: nueva
    });
  } catch (error) {
    console.error('❌ Error creando reserva:', error);
    res.status(500).json({ success: false, message: 'No se pudo registrar la reserva' });
  }
});

router.get('/publico/:codigo', async (req, res) => {
  try {
    const codigo = String(req.params.codigo || '').trim().toUpperCase();
    const reserva = await Reserva.findOne({ codigo });
    if (!reserva) {
      return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
    }
    res.json({ success: true, data: reserva });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error consultando reserva' });
  }
});

router.post('/publico/:codigo/cancelar', async (req, res) => {
  try {
    const codigo = String(req.params.codigo || '').trim().toUpperCase();
    const reserva = await Reserva.findOne({ codigo });
    if (!reserva) {
      return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
    }
    if (!['pendiente', 'confirmada'].includes(reserva.estado)) {
      return res.status(400).json({ success: false, message: 'Esta reserva ya no puede cancelarse en línea' });
    }
    reserva.estado = 'cancelada';
    await reserva.save();
    res.json({ success: true, message: 'Reserva cancelada correctamente', data: reserva });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error cancelando reserva' });
  }
});

// ==================== RUTAS PROTEGIDAS (ADMIN / CAJERO) ====================

router.get('/config', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });
    const admin = acceso.adminUser;
    res.json({
      success: true,
      data: {
        config: normalizarReservasConfig(admin.reservasConfig),
        nombreRestaurante: admin.nombreRestaurante,
        sede: admin.sede || '',
        logoUrl: (admin.matiasConfig && admin.matiasConfig.logoUrl) || ''
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error cargando configuración de reservas' });
  }
});

router.put('/config', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, true);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });
    const admin = acceso.adminUser;
    admin.reservasConfig = normalizarReservasConfig(req.body);
    await admin.save();
    res.json({
      success: true,
      message: 'Configuración de reservas guardada',
      data: { config: normalizarReservasConfig(admin.reservasConfig) }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error guardando configuración de reservas' });
  }
});

router.get('/', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });

    const admin = acceso.adminUser;
    const hoy = getLocalTodayString();
    const { vista, fecha, estado, q } = req.query;

    const query = { adminId: admin._id };
    if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) {
      query.fecha = String(fecha);
    } else if (vista === 'hoy') {
      query.fecha = hoy;
    } else if (vista === 'historial') {
      query.estado = { $in: ['en_mesa', 'finalizada', 'cancelada', 'no_show'] };
    } else if (vista === 'proximas') {
      query.estado = { $in: ['pendiente', 'confirmada'] };
    }

    if (estado && estado !== 'todas') {
      query.estado = String(estado);
    }

    if (q && String(q).trim()) {
      const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
      query.$or = [{ nombre: rx }, { telefono: rx }, { codigo: rx }, { mesaAsignada: rx }];
    }

    const [reservas, todasHoy, totalPendientes, totalConfirmadas, totalEnMesa] = await Promise.all([
      Reserva.find(query).sort({ fecha: 1, hora: 1, createdAt: -1 }).lean(),
      Reserva.countDocuments({ adminId: admin._id, fecha: hoy, estado: { $in: ['pendiente', 'confirmada', 'en_mesa'] } }),
      Reserva.countDocuments({ adminId: admin._id, estado: 'pendiente' }),
      Reserva.countDocuments({ adminId: admin._id, estado: 'confirmada' }),
      Reserva.countDocuments({ adminId: admin._id, estado: 'en_mesa', fecha: hoy })
    ]);

    res.json({
      success: true,
      data: reservas,
      resumen: {
        hoy: todasHoy,
        pendientes: totalPendientes,
        confirmadas: totalConfirmadas,
        enMesaHoy: totalEnMesa
      }
    });
  } catch (error) {
    console.error('❌ Error listando reservas:', error);
    res.status(500).json({ success: false, message: 'Error cargando reservas' });
  }
});

router.patch('/:id/estado', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });

    const { estado } = req.body || {};
    const permitidos = ['pendiente', 'confirmada', 'cancelada', 'no_show'];
    if (!permitidos.includes(estado)) {
      return res.status(400).json({ success: false, message: 'Estado inválido' });
    }

    const reserva = await Reserva.findOne({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!reserva) return res.status(404).json({ success: false, message: 'Reserva no encontrada' });

    reserva.estado = estado;
    reserva.atendidoPor = acceso.staffUser.nombre || '';
    await reserva.save();

    res.json({ success: true, message: `Reserva marcada como ${estado.replace('_', ' ')}`, data: reserva });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error actualizando reserva' });
  }
});

// Reservas activas con mesa asignada (para estela dorada en pedidos.html)
router.get('/activas-mesas', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });

    const reservas = await Reserva.find({
      adminId: acceso.adminUser._id,
      mesaAsignada: { $exists: true, $ne: '' },
      estado: { $in: ['pendiente', 'confirmada', 'en_mesa'] },
      pagada: { $ne: true }
    }).select('_id codigo nombre telefono fecha hora personas zona ocasion notas mesaAsignada estado orderId').lean();

    res.json({ success: true, data: reservas });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error cargando mesas reservadas' });
  }
});

// Asignar mesa a una reserva (muestra estela dorada en pedidos.html sin quitarla de activas)
router.post('/:id/asignar-mesa', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });

    const reserva = await Reserva.findOne({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!reserva) return res.status(404).json({ success: false, message: 'Reserva no encontrada' });

    const mesaAsignada = String(req.body?.mesa || '').trim();
    if (!mesaAsignada) {
      return res.status(400).json({ success: false, message: 'Selecciona una mesa' });
    }

    reserva.mesaAsignada = mesaAsignada;
    reserva.atendidoPor = acceso.staffUser.nombre || '';
    await reserva.save();

    res.json({
      success: true,
      message: `Mesa ${mesaAsignada} asignada a la reserva de ${reserva.nombre}. Aparecerá con borde dorado en Pedidos.`,
      data: reserva
    });
  } catch (error) {
    console.error('❌ Error asignando mesa a reserva:', error);
    res.status(500).json({ success: false, message: 'No se pudo asignar la mesa' });
  }
});

// "Ya llegó" -> NO pide mesa; la mueve al historial y mantiene la hora bloqueada hasta que se pague la cuenta
router.post('/:id/ya-llego', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });

    const reserva = await Reserva.findOne({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!reserva) return res.status(404).json({ success: false, message: 'Reserva no encontrada' });

    reserva.estado = 'en_mesa';
    reserva.sentadoAt = new Date();
    reserva.atendidoPor = acceso.staffUser.nombre || '';
    await reserva.save();

    res.json({
      success: true,
      message: `Llegada registrada para ${reserva.nombre}. La reserva pasó al historial.`,
      data: reserva
    });
  } catch (error) {
    console.error('❌ Error marcando llegada:', error);
    res.status(500).json({ success: false, message: 'No se pudo registrar la llegada' });
  }
});

// "Ya llegó / Pasar a mesa" (compatibilidad)
router.post('/:id/sentar', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, false);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });

    const reserva = await Reserva.findOne({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!reserva) return res.status(404).json({ success: false, message: 'Reserva no encontrada' });

    const mesaAsignada = String(req.body?.mesa || '').trim();
    if (mesaAsignada) reserva.mesaAsignada = mesaAsignada;

    reserva.estado = 'en_mesa';
    reserva.sentadoAt = new Date();
    reserva.atendidoPor = acceso.staffUser.nombre || '';
    await reserva.save();

    res.json({
      success: true,
      message: mesaAsignada ? `Cliente sentado en ${mesaAsignada}.` : 'Llegada registrada.',
      data: reserva
    });
  } catch (error) {
    console.error('❌ Error pasando reserva a mesa:', error);
    res.status(500).json({ success: false, message: 'No se pudo asignar la mesa' });
  }
});

router.delete('/:id', protect, async (req, res) => {
  try {
    const acceso = await resolverAccesoStaff(req, true);
    if (!acceso.ok) return res.status(acceso.status).json({ success: false, message: acceso.message });

    const eliminado = await Reserva.findOneAndDelete({ _id: req.params.id, adminId: acceso.adminUser._id });
    if (!eliminado) return res.status(404).json({ success: false, message: 'Reserva no encontrada' });

    res.json({ success: true, message: 'Reserva eliminada' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'No se pudo eliminar la reserva' });
  }
});

module.exports = router;
module.exports.normalizarReservasConfig = normalizarReservasConfig;

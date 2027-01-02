const express = require('express');
const jwt = require('jsonwebtoken');
const ApiRouting = require('../models/ApiRouting');
const User = require('../models/User');

const router = express.Router();

const PRIMARY_ORIGIN = ApiRouting.PRIMARY_ORIGIN;
const SECONDARY_ORIGIN = ApiRouting.SECONDARY_ORIGIN;
const CACHE_TTL_MS = 10000;

let memoryCache = { value: null, expiresAt: 0 };

function normalizeOrigin(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\/+$/, '');
  if (trimmed === PRIMARY_ORIGIN || trimmed === SECONDARY_ORIGIN) return trimmed;
  return undefined;
}

async function leerConfigGlobal(forzarLectura = false) {
  const now = Date.now();
  if (!forzarLectura && memoryCache.value && memoryCache.expiresAt > now) {
    return memoryCache.value;
  }
  try {
    const doc = await ApiRouting.findOne({ key: 'global' }).lean();
    const forcedOrigin = doc ? normalizeOrigin(doc.forcedOrigin) || null : null;
    const value = {
      forcedOrigin,
      updatedAt: doc && doc.updatedAt ? doc.updatedAt : null,
      updatedBy: doc && doc.updatedBy ? doc.updatedBy : null,
    };
    memoryCache = { value, expiresAt: now + CACHE_TTL_MS };
    return value;
  } catch (error) {
    if (memoryCache.value) return memoryCache.value;
    return { forcedOrigin: null, updatedAt: null, updatedBy: null };
  }
}

function toPublicPayload(config, req) {
  return {
    forcedOrigin: config.forcedOrigin,
    mode: config.forcedOrigin ? 'forzado' : 'automatico',
    primaryOrigin: PRIMARY_ORIGIN,
    secondaryOrigin: SECONDARY_ORIGIN,
    updatedAt: config.updatedAt,
    serverHost: req && req.get ? req.get('host') || null : null,
  };
}

async function obtenerSuperadmin(req) {
  const token = req.headers.authorization && req.headers.authorization.split(' ')[1];
  if (!token) return { error: { status: 401, message: 'No autorizado' } };
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
    const usuarioActual = await User.findById(decoded.id).select('rol _id');
    if (!usuarioActual || usuarioActual.rol !== 'superadmin') {
      return { error: { status: 403, message: 'No tiene permisos de superadmin' } };
    }
    return { usuarioActual };
  } catch (e) {
    return { error: { status: 401, message: 'Token inválido' } };
  }
}

router.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const config = await leerConfigGlobal(false);
  res.json({ success: true, data: toPublicPayload(config, req) });
});

router.put('/', async (req, res) => {
  const { error, usuarioActual } = await obtenerSuperadmin(req);
  if (error) {
    return res.status(error.status).json({ success: false, message: error.message });
  }

  if (!Object.prototype.hasOwnProperty.call(req.body || {}, 'forcedOrigin')) {
    return res.status(400).json({ success: false, message: 'Envía forcedOrigin (null o una URL de Render)' });
  }

  const forcedOrigin = normalizeOrigin(req.body.forcedOrigin);
  if (forcedOrigin === undefined) {
    return res.status(400).json({
      success: false,
      message: `URL no permitida. Usa null (automático), ${PRIMARY_ORIGIN} o ${SECONDARY_ORIGIN}`,
    });
  }

  try {
    const doc = await ApiRouting.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          forcedOrigin,
          updatedBy: String(usuarioActual._id),
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    const config = {
      forcedOrigin: normalizeOrigin(doc.forcedOrigin) || null,
      updatedAt: doc.updatedAt || new Date(),
      updatedBy: String(usuarioActual._id),
    };
    memoryCache = { value: config, expiresAt: Date.now() + CACHE_TTL_MS };

    res.json({
      success: true,
      message: forcedOrigin
        ? `Modo forzado guardado: todos los dispositivos usarán ${forcedOrigin}`
        : 'Modo automático guardado: Principal al inicio del mes y Respaldo solo si la Principal falla',
      data: toPublicPayload(config, req),
    });
  } catch (err) {
    console.error('Error guardando ApiRouting:', err);
    res.status(500).json({ success: false, message: 'No se pudo guardar la configuración' });
  }
});

module.exports = router;
module.exports._normalizeOrigin = normalizeOrigin;
module.exports._leerConfigGlobal = leerConfigGlobal;

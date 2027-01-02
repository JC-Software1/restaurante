const jwt = require('jsonwebtoken');
const User = require('../models/User');

const MENSAJE_LIMITE_DEMO = 'Para seguir utilizando CAJOMA - RESTOBAR debes adquirir la membresía.';
const MAXIMO_ACCIONES_DEMO = 3;
const usoDemoPorIP = new Map();

function obtenerIP(req) {
  const reenvio = req.headers && req.headers['x-forwarded-for'];
  const ip = typeof reenvio === 'string' && reenvio
    ? reenvio.split(',')[0].trim()
    : (req.ip || (req.socket && req.socket.remoteAddress) || 'desconocida');
  return ip.replace(/^::ffff:/, '');
}

function esUsuarioDemo(usuario) {
  return !!(usuario && (usuario.esDemo === true || usuario.email === 'demo@jcrt.demo'));
}

function responderLimite(res) {
  return res.status(403).json({
    success: false,
    code: 'DEMO_LIMIT',
    message: MENSAJE_LIMITE_DEMO
  });
}

async function usuarioDelToken(req) {
  const autorizacion = req.headers && req.headers.authorization;
  if (!autorizacion || !autorizacion.startsWith('Bearer ')) return null;

  try {
    const token = autorizacion.split(' ')[1];
    const decodificado = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );
    if (!decodificado || !decodificado.id) return null;
    return await User.findById(decodificado.id).select('esDemo email');
  } catch (error) {
    return null;
  }
}

async function resolverUsuarioDemo(req, usarCuerpo) {
  if (esUsuarioDemo(req.user)) return req.user;

  const delToken = await usuarioDelToken(req);
  if (esUsuarioDemo(delToken)) return delToken;

  if (usarCuerpo && req.body && req.body.userId) {
    const delCuerpo = await User.findById(req.body.userId).select('esDemo email');
    if (esUsuarioDemo(delCuerpo)) return delCuerpo;
  }

  return null;
}

function middlewareDemo({ usarCuerpo = false } = {}) {
  return async (req, res, next) => {
    if (req.__demoLimitContado) return next();

    try {
      const usuario = await resolverUsuarioDemo(req, usarCuerpo);
      if (!esUsuarioDemo(usuario)) return next();

      const ip = obtenerIP(req);
      const usos = usoDemoPorIP.get(ip) || 0;

      if (usos >= MAXIMO_ACCIONES_DEMO) return responderLimite(res);

      usoDemoPorIP.set(ip, usos + 1);
      req.__demoLimitContado = true;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

const middlewareDemoGlobal = middlewareDemo({ usarCuerpo: true });

function middlewareRutasDemo(req, res, next) {
  const metodo = String(req.method || 'GET').toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(metodo)) return next();
  if (/\/api\/auth\//.test(String(req.originalUrl || req.path || ''))) return next();
  if (/\/api\/push\/notificar-(usuario|todos)\/?$/.test(String(req.originalUrl || req.path || ''))) return next();
  return middlewareDemoGlobal(req, res, next);
}

module.exports = {
  MENSAJE_LIMITE_DEMO,
  MAXIMO_ACCIONES_DEMO,
  esUsuarioDemo,
  middlewareDemo,
  middlewareRutasDemo
};

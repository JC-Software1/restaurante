const express = require('express');
const router = express.Router();
const Product = require('../models/Product');
const { protect } = require('../middleware/auth');
const { checkPermission } = require('../middleware/permissions');
const { leerCarta } = require('../services/iaMenu');

const DATA_URL_IMAGEN = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i;
const LIMITE_IMAGEN = 6 * 1024 * 1024;
const MAXIMO_FOTOS = 5;
const MAXIMO_PLATOS = 200;
const MENSAJE_DEMO = 'Esta función solo está disponible adquiriendo CAJOMA - RESTOBAR.';

const OBtenerIP = () => req.ip || req.socket.remoteAddress;

function esUsuarioDemo(usuario) {
  return !!(usuario && (usuario.esDemo === true || usuario.email === 'demo@jcrt.demo'));
}

function bloquearDemo(req, res, next) {
  if (req.user && req.user.esDemo) {
    const ip = OBtenerIP();
    if (demoUsage[ip] >= 3) {
      return res.status(403).json({ success: false, message: MENSAJE_DEMO });
    }
    demoUsage[ip] = (demoUsage[ip] || 0) + 1;
    req.user.save().then(() => next()).catch(() => next());
  } else {
    return next();
  }
}

function mimeTypeDeImagen(dataUrl) {
  const tipo = dataUrl.slice(5, dataUrl.indexOf(';')).toLowerCase();
  if (tipo === 'image/png') return 'image/png';
  if (tipo === 'image/webp') return 'image/webp';
  return 'image/jpeg';
}

function claveNombre(nombre) {
  return String(nombre || '')
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function limpiarTexto(valor, limite) {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/\s+/g, ' ').trim().slice(0, limite);
}

function sanitizarProducto(plato) {
  const nombre = limpiarTexto(plato && plato.nombre, 100);
  const categoria = limpiarTexto(plato && plato.categoria, 50) || 'Sin categoría';
  const precio = Number(plato && plato.precio);

  if (!nombre || !Number.isFinite(precio) || precio < 0) return null;

  return {
    nombre,
    categoria,
    precio: Math.round(precio * 100) / 100,
    descripcion: limpiarTexto(plato && plato.descripcion, 500),
    imagen: null,
    disponible: true
  };
}

router.post('/leer-carta', protect, bloquearDemo, checkPermission('crearProductos'), async (req, res) => {
  const cuerpo = req.body || {};
  const imagenesRecibidas = Array.isArray(cuerpo.imagenes)
    ? cuerpo.imagenes
    : cuerpo.imagen ? [cuerpo.imagen] : [];

  if (imagenesRecibidas.length === 0) {
    return res.status(400).json({ success: false, message: 'Debes enviar al menos una imagen de la carta' });
  }
  if (imagenesRecibidas.length > MAXIMO_FOTOS) {
    return res.status(400).json({ success: false, message: 'Máximo 5 fotos por importación' });
  }

  const imagenes = [];
  let tamañoTotal = 0;
  for (const imagen of imagenesRecibidas) {
    if (typeof imagen !== 'string') {
      return res.status(400).json({ success: false, message: 'Formato de imagen no válido' });
    }
    const coincidencia = imagen.match(DATA_URL_IMAGEN);
    if (!coincidencia) {
      return res.status(400).json({ success: false, message: 'Formato de imagen no válido (usa JPG, PNG o WebP)' });
    }
    const data = coincidencia[1].replace(/\s/g, '');
    tamañoTotal += Buffer.byteLength(data, 'utf8');
    if (!data || tamañoTotal > LIMITE_IMAGEN * 1.4) {
      return res.status(400).json({ success: false, message: 'Las fotos son demasiado grandes. Usa hasta 5 fotos de 6 MB' });
    }
    imagenes.push({ data, mimeType: mimeTypeDeImagen(imagen) });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const enviar = (evento, datos) => {
    if (res.writableEnded) return;
    res.write(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`);
  };

  try {
    const resultado = await leerCarta(imagenes, progreso => enviar('progreso', progreso));
    enviar('resultado', {
      success: true,
      count: resultado.platos.length,
      parcial: resultado.parcial,
      claveUsada: resultado.claveUsada,
      clavesUsadas: resultado.clavesUsadas,
      totalClaves: resultado.totalClaves,
      fotos: resultado.fotos,
      modelo: resultado.modelo,
      data: resultado.platos
    });
  } catch (error) {
    console.error('❌ Error al leer carta con IA:', error.message, '| status:', error.status, '| detalle:', error.detalle);
    enviar('resultado', {
      success: false,
      message: error.message || 'No se pudo leer la carta con IA',
      detalle: error.detalle ? String(error.detalle).slice(0, 300) : null
    });
  }

  res.end();
});

router.post('/guardar-productos', protect, bloquearDemo, checkPermission('crearProductos'), async (req, res) => {
  const productos = req.body && req.body.productos;

  if (!Array.isArray(productos) || productos.length === 0) {
    return res.status(400).json({ success: false, message: 'No hay platos para guardar' });
  }
  if (productos.length > MAXIMO_PLATOS) {
    return res.status(400).json({ success: false, message: `Máximo ${MAXIMO_PLATOS} platos por importación` });
  }

  const validos = productos.map(sanitizarProducto).filter(Boolean);
  if (validos.length === 0) {
    return res.status(400).json({ success: false, message: 'Ningún plato tiene nombre y precio válidos' });
  }

  try {
    const nombres = validos.map(plato => claveNombre(plato.nombre));
    const propietarios = (req.userIdsRestaurante && req.userIdsRestaurante.length > 0)
      ? { $in: req.userIdsRestaurante }
      : req.user._id;

    const existentes = await Product.find({ userId: propietarios, nombre: { $in: validos.map(plato => plato.nombre) } })
      .select('nombre')
      .lean();
    const yaExisten = new Set(existentes.map(producto => claveNombre(producto.nombre)));

    const ultimo = await Product.findOne({ userId: req.user._id }).sort({ orden: -1 }).select('orden').lean();
    let orden = ultimo && typeof ultimo.orden === 'number' ? ultimo.orden : 0;

    const aCrear = [];
    const omitidos = [];
    for (let indice = 0; indice < validos.length; indice++) {
      const plato = validos[indice];
      const clave = nombres[indice];
      if (yaExisten.has(clave)) {
        omitidos.push(plato.nombre);
        continue;
      }
      yaExisten.add(clave);
      aCrear.push({ ...plato, orden: ++orden, userId: req.user._id });
    }

    if (aCrear.length === 0) {
      return res.json({ success: true, creados: 0, omitidos, message: 'Todos los platos ya existían' });
    }

    const creados = await Product.insertMany(aCrear, { ordered: false });
    res.status(201).json({
      success: true,
      creados: creados.length,
      omitidos,
      message: `${creados.length} plato${creados.length === 1 ? '' : 's'} agregado${creados.length === 1 ? '' : 's'} desde la carta`
    });
  } catch (error) {
    console.error('❌ Error al guardar platos de carta:', error.message);
    res.status(500).json({ success: false, message: 'No se pudieron guardar los platos', error: error.message });
  }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const SolicitudMesa = require('../models/SolicitudMesa');
const Order = require('../models/order');
const User = require('../models/User');
const PushToken = require('../models/PushToken');
const { sendPushNotification, notificarSolicitudMesa } = require('../services/pushNotification');

function normalizarTexto(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escapeRegex(texto) {
  return String(texto || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ✅ Ruta pública para crear solicitud desde cliente (QR pages)
router.post('/', async (req, res) => {
  try {
    const { tipo, restaurante, sede, mesa, ordenId, totalCuenta, totalPagado, itemsCuenta } = req.body || {};

    if (!tipo || !restaurante || !mesa) {
      return res.status(400).json({
        success: false,
        message: 'tipo, restaurante y mesa son obligatorios'
      });
    }

    const restauranteLimpio = String(restaurante).trim();
    const restauranteRegex = new RegExp(`^${escapeRegex(restauranteLimpio)}$`, 'i');

    // Buscar usuarios del restaurante (propietario admin)
    const usuarios = await User.find({
      nombreRestaurante: restauranteRegex,
      ...(sede && { sede })
    }).select('_id nombreRestaurante rol');

    if (!usuarios || usuarios.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Restaurante no encontrado'
      });
    }

    if (tipo === 'pedir_cuenta') {
      // Verificar que hay un pedido activo para esta mesa
      const mesaNormalizada = normalizarTexto(mesa);
      const query = {
        mesaNormalizada,
        $or: [
          { userId: { $in: usuarios.map(u => u._id) } },
          { meseroHubId: { $in: usuarios.map(u => u._id) } }
        ],
        estado: { $in: ['pendiente', 'preparando', 'listo'] }
      };

      const order = await Order.findOne(query)
        .sort({ createdAt: -1 })
        .limit(1);

      if (!order) {
        return res.status(400).json({
          success: false,
          message: 'No tienes un pedido activo para pedir la cuenta. Haz un pedido primero.'
        });
      }
    }

    // Buscar si ya existe una solicitud activa para esta mesa/tipo
    const existente = await SolicitudMesa.findOne({
      tipo,
      mesaNormalizada: normalizarTexto(mesa),
      restaurante: restauranteRegex,
      estado: 'activa'
    });

    if (existente) {
      // Reutilizar existente, actualizar fecha y reenviar notificación push
      existente.createdAt = new Date();
      if (ordenId) existente.ordenId = ordenId;
      if (totalCuenta !== undefined) existente.totalCuenta = totalCuenta;
      if (totalPagado !== undefined) existente.totalPagado = totalPagado;
      if (Array.isArray(itemsCuenta)) existente.itemsCuenta = itemsCuenta;
      await existente.save();

      try {
        await notificarSolicitudMesa({
          tipo,
          mesa,
          restaurante: restauranteLimpio,
          sede: sede || ''
        });
      } catch (pushError) {
        console.error('❌ Error reenviando push a staff:', pushError);
      }

      return res.json({
        success: true,
        message: 'Solicitud ya activa, se reutilizó la existente',
        data: existente
      });
    }

    // Crear nueva solicitud
    const nuevaSolicitud = new SolicitudMesa({
      tipo,
      mesa: mesa,
      mesaNormalizada: normalizarTexto(mesa),
      restaurante: restauranteLimpio,
      ...(sede && { sede }),
      ...(ordenId && { ordenId }),
      ...(totalCuenta !== undefined && { totalCuenta }),
      ...(totalPagado !== undefined && { totalPagado }),
      ...(Array.isArray(itemsCuenta) && { itemsCuenta }),
      userId: usuarios[0]._id,
      estado: 'activa'
    });

    await nuevaSolicitud.save();

    // Enviar notificación push al personal
    try {
      const resultadoPush = await notificarSolicitudMesa({
        tipo,
        mesa,
        restaurante: restauranteLimpio,
        sede: sede || ''
      });

      console.log('📤 Resultado push notificación staff:', resultadoPush);
    } catch (pushError) {
      console.error('❌ Error enviando push a staff:', pushError);
      // No fallamos la solicitud principal por error de push
    }

    res.json({
      success: true,
      message: 'Solicitud creada exitosamente',
      data: nuevaSolicitud
    });
  } catch (error) {
    console.error('❌ Error creando solicitud:', error);
    res.status(500).json({
      success: false,
      message: 'Error al crear la solicitud',
      error: error.message
    });
  }
});

// ✅ Ruta pública para consultar solicitudes activas por mesa/restaurante
router.get('/', async (req, res) => {
  try {
    const { restaurante, mesa, sede } = req.query;

    if (!restaurante) {
      return res.status(400).json({
        success: false,
        message: 'Restaurante es obligatorio'
      });
    }

    const restauranteRegex = new RegExp(`^${escapeRegex(String(restaurante).trim())}$`, 'i');

    // Si se especifica mesa, buscar solo esa
    let query = {
      tipo: { $in: ['llamar_mesero', 'pedir_cuenta'] },
      restaurante: restauranteRegex,
      estado: 'activa'
    };

    if (mesa) query.mesaNormalizada = normalizarTexto(mesa);
    if (sede) query.sede = sede;

    const solicitudes = await SolicitudMesa.find(query)
      .sort({ createdAt: -1 })
      .limit(50);

    res.json({
      success: true,
      data: solicitudes
    });
  } catch (error) {
    console.error('❌ Error consultando solicitudes:', error);
    res.status(500).json({
      success: false,
      message: 'Error al consultar solicitudes',
      error: error.message
    });
  }
});

// ✅ Ruta para marcar solicitud como atendida
router.patch('/:id/atender', async (req, res) => {
  try {
    const { id } = req.params;

    const solicitud = await SolicitudMesa.findByIdAndUpdate(
      id,
      {
        estado: 'atendida',
        atendidaPor: req.user ? req.user._id : null,
        atendidaEn: new Date()
      },
      { new: true, runValidators: true }
    );

    if (!solicitud) {
      return res.status(404).json({
        success: false,
        message: 'Solicitud no encontrada'
      });
    }

    res.json({
      success: true,
      message: 'Solicitud atendida exitosamente',
      data: solicitud
    });
  } catch (error) {
    console.error('❌ Error atendiendo solicitud:', error);
    res.status(500).json({
      success: false,
      message: 'Error al atender la solicitud',
      error: error.message
    });
  }
});

// ✅ Ruta para desregistrar token (existente, mantener compatibilidad)
router.post('/unregister', async (req, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'Token es requerido'
      });
    }

    await PushToken.findOneAndUpdate(
      { token },
      { active: false }
    );

    res.json({
      success: true,
      message: 'Token desregistrado exitosamente'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al desregistrar token',
      error: error.message
    });
  }
});

module.exports = router;
const express = require('express');
const router = express.Router();
const User = require('../models/User');
const AdminMesero = require('../models/AdminMesero');
const mongoose = require('mongoose');

// Crear trabajador (mesero/cajero) desde el panel admin
router.post('/crear-trabajador', async (req, res) => {
  try {
    const { nombre, password, rol } = req.body;
    const admin = req.user;

    if (!admin || admin.rol !== 'admin') {
      return res.status(403).json({ success: false, message: 'No tiene permisos de administrador' });
    }

    const nombreLimpio = String(nombre || '').trim();
    const passwordLimpia = String(password || '');
    const rolLimpio = String(rol || '').trim().toLowerCase();

    if (!nombreLimpio || nombreLimpio.length < 2) {
      return res.status(400).json({ success: false, message: 'El nombre debe tener al menos 2 caracteres' });
    }
    if (passwordLimpia.length < 6) {
      return res.status(400).json({ success: false, message: 'La contraseña debe tener al menos 6 caracteres' });
    }
    if (!['mesero', 'cajero'].includes(rolLimpio)) {
      return res.status(400).json({ success: false, message: 'El rol debe ser mesero o cajero' });
    }

    // generar usuario único basado en nombre + restaurante (sin pedir campos extra)
    const base = nombreLimpio.toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 18) || 'trabajador';
    let email = base;
    let n = 1;
    while (await User.findOne({ email })) {
      n += 1;
      email = `${base}${n}`;
      if (n > 5000) return res.status(500).json({ success: false, message: 'No se pudo generar usuario único' });
    }

    const trabajador = await User.create({
      nombre: nombreLimpio,
      email,
      password: passwordLimpia,
      rol: rolLimpio,
      nombreRestaurante: admin.nombreRestaurante,
      nitRestaurante: admin.nitRestaurante || '',
      sede: admin.sede || '',
      activo: true,
      solicitudPendiente: false,
      fechaPago: admin.fechaPago || null,
      fechaUltimoPago: admin.fechaUltimoPago || null
    });

    await AdminMesero.create({ adminId: admin._id, meseroId: trabajador._id, activo: true });

    return res.status(201).json({
      success: true,
      message: 'Trabajador registrado exitosamente',
      data: {
        _id: trabajador._id,
        nombre: trabajador.nombre,
        usuario: trabajador.email,
        rol: trabajador.rol,
        nombreRestaurante: trabajador.nombreRestaurante,
        sede: trabajador.sede || ''
      }
    });
  } catch (error) {
    console.error('Error al crear trabajador:', error);
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'El usuario generado ya existe, intenta de nuevo' });
    }
    return res.status(500).json({ success: false, message: 'Error al crear trabajador', error: error.message });
  }
});

// Buscar y agregar mesero
router.post('/agregar', async (req, res) => {
  try {
    const { adminId, meseroId } = req.body;

    if (!adminId || !meseroId) {
      return res.status(400).json({
        success: false,
        message: 'adminId y meseroId son requeridos'
      });
    }

    // Validar que el meseroId sea un ObjectId válido
    if (!mongoose.Types.ObjectId.isValid(meseroId)) {
      return res.status(400).json({
        success: false,
        message: 'ID de mesero inválido'
      });
    }

    // Verificar que el admin existe
    const admin = await User.findById(adminId);
    if (!admin || admin.rol !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'No tiene permisos de administrador'
      });
    }

    // Verificar que el mesero existe
    const mesero = await User.findById(meseroId);
    if (!mesero) {
      return res.status(404).json({
        success: false,
        message: 'Mesero no encontrado'
      });
    }

    // No permitir que se agregue a sí mismo
    if (adminId === meseroId) {
      return res.status(400).json({
        success: false,
        message: 'No puedes agregarte a ti mismo'
      });
    }

    // Verificar si ya existe la relación
    let relacion = await AdminMesero.findOne({ adminId, meseroId });

    if (relacion) {
      // Si existe pero está inactiva, reactivarla
      if (!relacion.activo) {
        relacion.activo = true;
        await relacion.save();
        return res.json({
          success: true,
          message: 'Mesero reactivado exitosamente',
          data: relacion
        });
      }
      return res.status(400).json({
        success: false,
        message: 'Este mesero ya está agregado'
      });
    }

    // Crear nueva relación
    relacion = await AdminMesero.create({
      adminId,
      meseroId
    });

    res.status(201).json({
      success: true,
      message: 'Mesero agregado exitosamente',
      data: relacion
    });

  } catch (error) {
    console.error('Error al agregar mesero:', error);
    res.status(500).json({
      success: false,
      message: 'Error al agregar mesero',
      error: error.message
    });
  }
});

// NUEVA RUTA: Obtener meseros del mismo restaurante/sede
router.get('/meseros-restaurante/:adminId', async (req, res) => {
  try {
    const { adminId } = req.params;

    // Obtener información del admin
    const admin = await User.findById(adminId);
    if (!admin || admin.rol !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'No tiene permisos de administrador'
      });
    }

    // Buscar todos los meseros/cajeros con el mismo restaurante y sede
    const criterio = {
      nombreRestaurante: admin.nombreRestaurante,
      rol: { $in: ['mesero', 'cajero'] },
      activo: true,
      _id: { $ne: adminId } // Excluir al admin mismo
    };

    // Si el admin tiene sede, filtrar por sede también
    if (admin.sede && admin.sede.trim() !== '') {
      criterio.sede = admin.sede;
    }

    const meseros = await User.find(criterio)
      .select('nombre email rol nombreRestaurante sede createdAt')
      .sort({ createdAt: -1 });

    // Obtener las relaciones existentes para marcar cuáles ya están agregados
    const relaciones = await AdminMesero.find({ 
      adminId,
      activo: true 
    }).select('meseroId');

    const meserosAgregadosIds = relaciones.map(rel => rel.meseroId.toString());

    const meserosConEstado = meseros.map(mesero => ({
      _id: mesero._id,
      nombre: mesero.nombre,
      email: mesero.email,
      rol: mesero.rol,
      nombreRestaurante: mesero.nombreRestaurante,
      sede: mesero.sede,
      createdAt: mesero.createdAt,
      yaAgregado: meserosAgregadosIds.includes(mesero._id.toString())
    }));

    res.json({
      success: true,
      count: meserosConEstado.length,
      restaurante: admin.nombreRestaurante,
      sede: admin.sede || 'Sin sede',
      data: meserosConEstado
    });

  } catch (error) {
    console.error('Error al obtener meseros del restaurante:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener meseros del restaurante',
      error: error.message
    });
  }
});

// Obtener meseros agregados de un admin
router.get('/meseros/:adminId', async (req, res) => {
  try {
    const { adminId } = req.params;

    const relaciones = await AdminMesero.find({ 
      adminId,
      activo: true 
    }).populate('meseroId', 'nombre email rol nombreRestaurante sede createdAt');

    const meseros = relaciones.map(rel => ({
      relacionId: rel._id,
      mesero: rel.meseroId,
      permisos: rel.permisos,
      agregadoEl: rel.createdAt
    }));

    res.json({
      success: true,
      count: meseros.length,
      data: meseros
    });

  } catch (error) {
    console.error('Error al obtener meseros:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener meseros',
      error: error.message
    });
  }
});

// Buscar usuario por ID
router.get('/buscar/:userId', async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: 'ID inválido'
      });
    }

    const usuario = await User.findById(userId).select('-password');

    if (!usuario) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    res.json({
      success: true,
      data: usuario
    });

  } catch (error) {
    console.error('Error al buscar usuario:', error);
    res.status(500).json({
      success: false,
      message: 'Error al buscar usuario',
      error: error.message
    });
  }
});

// Actualizar permisos
router.put('/permisos/:relacionId', async (req, res) => {
  try {
    const { relacionId } = req.params;
    const { permisos } = req.body;

    const relacion = await AdminMesero.findById(relacionId);

    if (!relacion) {
      return res.status(404).json({
        success: false,
        message: 'Relación no encontrada'
      });
    }

    relacion.permisos = { ...relacion.permisos, ...permisos };
    await relacion.save();

    res.json({
      success: true,
      message: 'Permisos actualizados exitosamente',
      data: relacion
    });

  } catch (error) {
    console.error('Error al actualizar permisos:', error);
    res.status(500).json({
      success: false,
      message: 'Error al actualizar permisos',
      error: error.message
    });
  }
});

// Eliminar mesero (desactivar)
router.delete('/:relacionId', async (req, res) => {
  try {
    const { relacionId } = req.params;

    const relacion = await AdminMesero.findById(relacionId);

    if (!relacion) {
      return res.status(404).json({
        success: false,
        message: 'Relación no encontrada'
      });
    }

    relacion.activo = false;
    await relacion.save();

    res.json({
      success: true,
      message: 'Mesero eliminado exitosamente'
    });

  } catch (error) {
    console.error('Error al eliminar mesero:', error);
    res.status(500).json({
      success: false,
      message: 'Error al eliminar mesero',
      error: error.message
    });
  }
});

module.exports = router;
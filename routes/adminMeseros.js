const express = require('express');
const router = express.Router();
const User = require('../models/User');
const AdminMesero = require('../models/AdminMesero');
const mongoose = require('mongoose');

function normName(v){ return String(v||'').trim().replace(/\s+/g,' '); }
function sameRest(a,b){ return normName(a).toLowerCase() === normName(b).toLowerCase(); }

async function getSedesForAdmin(admin) {
  // sedes = todos los admins del mismo restaurante (por nombreRestaurante) visibles para este admin
  const admins = await User.find({
    rol: 'admin',
    esDemo: { $ne: true },
    nombreRestaurante: { $regex: new RegExp(`^${normName(admin.nombreRestaurante).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`, 'i') }
  }).select('_id nombre nombreRestaurante sede nitRestaurante activo solicitudPendiente createdAt').sort({ createdAt: 1 });

  // asegurar que la sede actual exista en la lista
  const hasCurrent = admins.some(a => String(a._id) === String(admin._id));
  const list = hasCurrent ? admins : [admin, ...admins];
  // dedupe por _id
  const seen = new Set();
  return list.filter(a => { const k=String(a._id); if(seen.has(k)) return false; seen.add(k); return true; })
    .map(a => ({
      id: String(a._id),
      nombreRestaurante: a.nombreRestaurante,
      sede: (a.sede || '').trim(),
      label: (a.sede || '').trim() || 'Principal',
      nitRestaurante: a.nitRestaurante || '',
      activo: a.activo !== false
    }));
}

// Listar sedes del restaurante del admin actual
router.get('/sedes', async (req, res) => {
  try {
    const admin = req.user;
    if (!admin || admin.rol !== 'admin') return res.status(403).json({ success:false, message:'No autorizado' });
    const sedes = await getSedesForAdmin(admin);
    return res.json({ success:true, data:{ actualId:String(admin._id), actualSede:(admin.sede||'').trim(), actualLabel:(admin.sede||'').trim()||'Principal', sedesHabilitadas: !!admin.sedesHabilitadas, sedes } });
  } catch (error) {
    console.error('Error listando sedes:', error);
    return res.status(500).json({ success:false, message:'Error al listar sedes' });
  }
});

// Cambiar a otra sede (misma cuenta admin dueña, mismo restaurante)
router.post('/sedes/switch', async (req, res) => {
  try {
    const admin = req.user;
    if (!admin || admin.rol !== 'admin') return res.status(403).json({ success:false, message:'No autorizado' });
    const { sedeId } = req.body || {};
    if (!sedeId || !mongoose.Types.ObjectId.isValid(sedeId)) {
      return res.status(400).json({ success:false, message:'Sede inválida' });
    }
    const target = await User.findById(sedeId);
    if (!target || target.rol !== 'admin') return res.status(404).json({ success:false, message:'Sede no encontrada' });
    if (!sameRest(target.nombreRestaurante, admin.nombreRestaurante)) {
      return res.status(403).json({ success:false, message:'No puedes cambiar a una sede de otro restaurante' });
    }
    // solo permitir si el admin actual es el admin "dueño" (mismo restaurante) - ya validado; permitir incluso si target es el mismo
    const jwt = require('jsonwebtoken');
    const token = jwt.sign({ id: target._id }, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion', { expiresIn: '7d' });
    return res.json({
      success:true,
      message:`Sede cambiada a ${ (target.sede||'').trim() || 'Principal' }`,
      token,
      usuario: target.obtenerDatosPublicos ? target.obtenerDatosPublicos() : { _id:target._id, nombre:target.nombre, email:target.email, rol:target.rol, nombreRestaurante:target.nombreRestaurante, sede:target.sede||'', nitRestaurante:target.nitRestaurante||'' }
    });
  } catch (error) {
    console.error('Error cambiando sede:', error);
    return res.status(500).json({ success:false, message:'Error al cambiar de sede' });
  }
});

// Crear trabajador (mesero/cajero) o nueva sede+trabajador desde el panel admin
router.post('/crear-trabajador', async (req, res) => {
  try {
    const { nombre, password, rol, crearSede, sedeNombre, nombreRestaurante, nitRestaurante, sedeDestinoId } = req.body;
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

    let adminDestino = admin;
    let sedeCreada = null;

    // Si se seleccionó una sede existente, crear el trabajador allí
    if (!crearSede && sedeDestinoId) {
      if (!mongoose.Types.ObjectId.isValid(sedeDestinoId)) {
        return res.status(400).json({ success:false, message:'Sede destino inválida' });
      }
      const target = await User.findById(sedeDestinoId);
      if (!target || target.rol !== 'admin') return res.status(404).json({ success:false, message:'Sede no encontrada' });
      if (!sameRest(target.nombreRestaurante, admin.nombreRestaurante)) {
        return res.status(403).json({ success:false, message:'No puedes registrar trabajadores en otro restaurante' });
      }
      adminDestino = target;
    }

    if (crearSede) {
      if (!admin.sedesHabilitadas) {
        return res.status(403).json({ success:false, message:'El superadmin no ha habilitado la creación de sedes para este administrador' });
      }
      const sedeLimpia = normName(sedeNombre);
      const nombreRestLimpio = normName(nombreRestaurante) || normName(admin.nombreRestaurante);
      const nitLimpio = normName(nitRestaurante);
      if (!sedeLimpia) return res.status(400).json({ success:false, message:'El nombre de la sede es obligatorio' });
      if (nombreRestLimpio.length < 3) return res.status(400).json({ success:false, message:'El nombre del restaurante debe tener al menos 3 caracteres' });

      // evitar duplicar sede dentro del mismo restaurante
      const sedeExiste = await User.findOne({
        rol: 'admin',
        nombreRestaurante: { $regex: new RegExp(`^${nombreRestLimpio.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`, 'i') },
        sede: { $regex: new RegExp(`^${sedeLimpia.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`, 'i') }
      });
      if (sedeExiste) {
        adminDestino = sedeExiste;
      } else {
        adminDestino = await User.create({
          nombre: admin.nombre,
          email: `sede.${Date.now()}.${Math.random().toString(36).slice(2,8)}@jcrt.local`,
          password: `Sede_${Date.now()}_${Math.random().toString(36).slice(2,10)}`,
          rol: 'admin',
          nombreRestaurante: nombreRestLimpio,
          nitRestaurante: nitLimpio,
          sede: sedeLimpia,
          activo: true,
          solicitudPendiente: false,
          fechaPago: admin.fechaPago || null,
          fechaUltimoPago: admin.fechaUltimoPago || null,
          whatsapp: admin.whatsapp || '',
          sedesHabilitadas: !!admin.sedesHabilitadas,
          esDemo: false
        });
        sedeCreada = { id: String(adminDestino._id), sede: adminDestino.sede, label: adminDestino.sede || 'Principal', nombreRestaurante: adminDestino.nombreRestaurante };
      }
    }

    const trabajador = await User.create({
      nombre: nombreLimpio,
      email,
      password: passwordLimpia,
      rol: rolLimpio,
      nombreRestaurante: adminDestino.nombreRestaurante,
      nitRestaurante: adminDestino.nitRestaurante || '',
      sede: adminDestino.sede || '',
      activo: true,
      solicitudPendiente: false,
      fechaPago: adminDestino.fechaPago || admin.fechaPago || null,
      fechaUltimoPago: adminDestino.fechaUltimoPago || admin.fechaUltimoPago || null
    });

    await AdminMesero.create({ adminId: adminDestino._id, meseroId: trabajador._id, activo: true });

    // si se creó sede, devolver token para cambiar a esa sede
    let switchData = null;
    if (crearSede) {
      const jwt = require('jsonwebtoken');
      const token = jwt.sign({ id: adminDestino._id }, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion', { expiresIn: '7d' });
      switchData = { token, usuario: adminDestino.obtenerDatosPublicos ? adminDestino.obtenerDatosPublicos() : { _id:adminDestino._id, nombre:adminDestino.nombre, email:adminDestino.email, rol:adminDestino.rol, nombreRestaurante:adminDestino.nombreRestaurante, sede:adminDestino.sede||'', nitRestaurante:adminDestino.nitRestaurante||'' } };
    }

    return res.status(201).json({
      success: true,
      message: crearSede ? 'Sede y trabajador registrados exitosamente' : 'Trabajador registrado exitosamente',
      data: {
        _id: trabajador._id,
        nombre: trabajador.nombre,
        usuario: trabajador.email,
        rol: trabajador.rol,
        nombreRestaurante: trabajador.nombreRestaurante,
        sede: trabajador.sede || '',
        sedeCreada,
        switch: switchData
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
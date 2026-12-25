const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Product = require('../models/Product');
const Alimento = require('../models/Alimento');
const AdminMesero = require('../models/AdminMesero');
const Order = require('../models/order');
const Expense = require('../models/Expense');
const Mesa = require('../models/Mesa');
const Liquidacion = require('../models/liquidacion');
const PushToken = require('../models/PushToken');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { loginToMandao } = require('../services/mandaoIntegration');
const { startSession, endSession, updateActivity } = require('../services/keepAlive');
const { logoUpload } = require('../config/cloudinary');
const { protect } = require('../middleware/auth');

// Generar JWT Token
const generarToken = (userId) => {
  return jwt.sign(
    { id: userId },
    process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion',
    { expiresIn: '7d' }
  );
};

async function asegurarCodigoReferido(usuario) {
  if (usuario.esDemo) {
    usuario.codigoReferido = undefined;
    return null;
  }
  if (!usuario.codigoReferido) {
    await usuario.save();
  }
  return usuario.codigoReferido;
}

async function aplicarRecompensaReferido(codigoReferido, usuarioReferido) {
  if (!codigoReferido || !usuarioReferido || usuarioReferido.recompensaReferidoAplicada) {
    return null;
  }

  const referidor = await User.findOne({ codigoReferido });
  if (!referidor) return null;
  if (referidor._id.toString() === usuarioReferido._id.toString()) return null;

  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const fechaActual = referidor.fechaPago ? new Date(referidor.fechaPago) : new Date(hoy);
  const base = fechaActual < hoy ? new Date(hoy) : new Date(fechaActual);
  base.setMonth(base.getMonth() + 1);

  const filtro = referidor.nombreRestaurante
    ? { nombreRestaurante: referidor.nombreRestaurante }
    : { _id: referidor._id };

  await User.updateMany(filtro, {
    fechaPago: base,
    fechaUltimoPago: new Date(),
    bloqueado: false,
    motivoBloqueo: '',
    fechaBloqueo: null
  });

  usuarioReferido.recompensaReferidoAplicada = true;
  usuarioReferido.recompensaReferidoAplicadaEn = new Date();
  await usuarioReferido.save();

  return base;
}

// --- FUNCIÓN DE SINCRONIZACIÓN AUTOMÁTICA ---
async function syncMandaoData(jcrtUserId, mandaoProducts, mandaoAlimentos) {
  try {
    console.log(`🔄 Iniciando sincronización de datos para usuario ${jcrtUserId}...`);

    // Validar que sean arrays
    mandaoProducts = Array.isArray(mandaoProducts) ? mandaoProducts : [];
    mandaoAlimentos = Array.isArray(mandaoAlimentos) ? mandaoAlimentos : [];

    console.log(`📦 Datos recibidos: ${mandaoProducts.length} productos, ${mandaoAlimentos.length} alimentos.`);

    // 2. Sincronizar Productos
    const productMap = new Map(); // Mapa para vincular ID Mandao -> ID CAJOMA (si fuera necesario, aquí usaremos nombre como clave simple)

    for (const mProduct of mandaoProducts) {
      // Buscar si el producto ya existe por nombre (para no duplicar)
      let product = await Product.findOne({
        userId: jcrtUserId,
        nombre: mProduct.nombre // Asumiendo que el nombre es único por usuario
      });

      if (!product) {
        // Crear nuevo producto
        product = await Product.create({
          userId: jcrtUserId,
          nombre: mProduct.nombre,
          precio: mProduct.precio,
          categoria: mProduct.categoria || 'General',
          descripcion: mProduct.descripcion || '',
          disponible: true
        });
        console.log(`   ✨ Producto creado: ${product.nombre}`);
      } else {
        // Actualizar precio si cambió (opcional, o dejarlo como está en CAJOMA)
        // product.precio = mProduct.precio;
        // await product.save();
        console.log(`   ⏩ Producto existente: ${product.nombre}`);
      }

      // Guardar referencia para los alimentos
      productMap.set(mProduct._id, product._id);
      // NOTA: mProduct._id es el ID en Mandao. Si Mandao envía el ID en el objeto json, úsalo.
      // Si el endpoint de productos devuelve {_id, nombre...}, esto funciona.
    }

    // 3. Sincronizar Alimentos (Ingredientes)
    for (const mAlimento of mandaoAlimentos) {
      let alimento = await Alimento.findOne({
        userId: jcrtUserId,
        nombre: mAlimento.nombre
      });

      if (!alimento) {
        // Si el alimento tiene productos vinculados en Mandao, intentar vincularlos aquí
        // Esto es complejo si los IDs no coinciden. 
        // Estrategia simple: Importar el alimento como ingrediente base sin vinculos complejos por ahora, 
        // O intentar vincular por nombre de producto si Mandao envía nombres de productos en el array.

        // Supongamos que mAlimento.productos es un array de { productoId, cantidadRequerida }
        // Necesitamos mapear esos productoId de Mandao a los nuevos productoId de CAJOMA que acabamos de crear/encontrar.

        const productosVinculados = [];
        if (mAlimento.productos && Array.isArray(mAlimento.productos)) {
          for (const pLink of mAlimento.productos) {
            const jcrtProdId = productMap.get(pLink.productoId);
            if (jcrtProdId) {
              productosVinculados.push({
                productoId: jcrtProdId,
                cantidadRequerida: pLink.cantidadRequerida
              });
            }
          }
        }

        alimento = await Alimento.create({
          userId: jcrtUserId,
          nombre: mAlimento.nombre,
          stock: mAlimento.stock || 0,
          stockInicial: mAlimento.stockInicial ?? mAlimento.stock ?? 0,
          usado: mAlimento.usado || 0,
          valor: mAlimento.costo || mAlimento.valor || 0, // Mandao podría usar 'costo'
          productos: productosVinculados
        });
        console.log(`   🥕 Alimento creado: ${alimento.nombre} con ${productosVinculados.length} vinculos`);
      } else {
        console.log(`   ⏩ Alimento existente: ${alimento.nombre}`);
      }
    }

    console.log('✅ Sincronización completada con éxito.');

  } catch (error) {
    console.error('❌ Error en sincronización de datos:', error);
    // No lanzamos error para no interrumpir el login, solo logueamos
  }
}


// Login con Mandao
router.post('/login-mandao', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Faltan credenciales' });
    }

    // 1. Autenticar con Mandao
    const mandaoAuth = await loginToMandao(email, password);

    // Asumimos que mandaoAuth devuelve { success: true, token, usuario: { email, nombre, nombreRestaurante... } }
    // Si la estructura es diferente, ajustar aquí.

    if (!mandaoAuth.success || !mandaoAuth.token) {
      return res.status(401).json({ success: false, message: 'Credenciales de Mandao inválidas' });
    }

    const mandaoUser = mandaoAuth.usuario || mandaoAuth.user; // Ajustar según respuesta real
    if (!mandaoUser) {
      return res.status(500).json({ success: false, message: 'Error recuperando datos de usuario de Mandao' });
    }

    // 2. Buscar o Crear Usuario en CAJOMA
    let user = await User.findOne({ email: email.toLowerCase() });
    let isNewUser = false;

    if (!user) {
      isNewUser = true;

      // VALIDACIÓN DE NOMBRE: Asegurar mínimo 2 caracteres
      let nombreUsuario = mandaoUser.nombre || 'Usuario Mandao';
      if (nombreUsuario.length < 2) {
        // Si es muy corto, usar el nombre + apellido si existe, o el email
        if (mandaoUser.apellido) {
          nombreUsuario = `${nombreUsuario} ${mandaoUser.apellido}`;
        } else {
          // Si sigue siendo corto, usar parte del email o rellenar
          const emailName = email.split('@')[0];
          nombreUsuario = emailName.length >= 2 ? emailName : `${nombreUsuario} Mandao`;
        }
      }

      // Fecha de pago = Hoy + 30 días (Prueba Gratis)
      const fechaPago = new Date();
      fechaPago.setDate(fechaPago.getDate() + 30);

      user = await User.create({
        nombre: nombreUsuario,
        email: email.toLowerCase(),
        password: await require('bcryptjs').hash(password, 10), // Guardamos la misma pass (hash) para que funcione el login tradicional también
        nombreRestaurante: mandaoUser.nombre, // SE USA EL NOMBRE DEL USUARIO DE MANDAO
        sede: mandaoUser.sede || 'Principal',
        rol: 'admin', // Probablemente sea dueño si viene de Mandao
        activo: true,
        fechaPago: fechaPago,
        fechaUltimoPago: new Date()
      });

      console.log(`🎉 Nuevo usuario creado desde Mandao: ${user.email} (Nombre: ${user.nombre})`);
    }

    // Verificar bloqueos
    if (!user.activo) return res.status(401).json({ success: false, message: 'Usuario inactivo' });
    if (user.bloqueado) return res.status(403).json({ success: false, message: 'Cuenta suspendida', bloqueado: true, motivo: user.motivoBloqueo });

    // Actualizar último acceso
    user.ultimoAcceso = new Date();
    await user.save();

    // 3. Sincronizar datos (Extraemos del usuario Mandao)
    const mProducts = mandaoUser.menu || [];
    const mAlimentos = mandaoUser.alimentos || [];

    if (isNewUser) {
      await syncMandaoData(user._id, mProducts, mAlimentos);
    } else {
      // Si ya existe, sincronizamos en segundo plano para actualizar
      syncMandaoData(user._id, mProducts, mAlimentos).catch(err => console.error(err));
    }

    // 4. Generar Token CAJOMA
    const token = generarToken(user._id);

    // Iniciar sesión de keep-alive para los renders
    startSession(user._id.toString());

    res.json({
      success: true,
      message: 'Login con Mandao exitoso',
      token,
      usuario: user.obtenerDatosPublicos(),
      welcomeMessage: isNewUser // Flag para mostrar el mensaje de bienvenida en el frontend
    });

  } catch (error) {
    console.error('Error en /login-mandao:', error);
    const errorMessage = error.message || 'Error interno';
    const statusCode = errorMessage.includes('Mandao') ? 503 : 500;
    res.status(statusCode).json({ success: false, message: errorMessage, detail: error.stack });
  }
});


// Registro de usuario
router.post('/register', async (req, res) => {
  try {
    console.log('Solicitud de registro recibida:', req.body);

    const { nombre, email, password, rol, nombreRestaurante, nitRestaurante, sede, codigoReferido, whatsapp } = req.body;
    const codigoReferidoUsado = typeof codigoReferido === 'string' ? codigoReferido.trim().toUpperCase() : '';
    const whatsappLimpio = typeof whatsapp === 'string' ? whatsapp.replace(/\D/g, '').trim() : '';
    const DESCUENTO_REFERIDO = 25;

    if (codigoReferidoUsado && !/^[A-Z0-9]{6}$/.test(codigoReferidoUsado)) {
      return res.status(400).json({
        success: false,
        message: 'El código de referido debe tener 6 caracteres'
      });
    }

    let referidorEncontrado = null;
    if (codigoReferidoUsado) {
      referidorEncontrado = await User.findOne({ codigoReferido: codigoReferidoUsado, esDemo: { $ne: true } });
      if (!referidorEncontrado) {
        return res.status(400).json({
          success: false,
          message: 'El código de referido no existe. Verifícalo o quítalo para poder crear tu cuenta.'
        });
      }
    }

    // Validar que todos los campos obligatorios estén presentes
    if (!nombre || !email || !password || !nombreRestaurante || !whatsappLimpio) {
      return res.status(400).json({
        success: false,
        message: 'Por favor complete todos los campos obligatorios'
      });
    }

    if (!/^\d{10}$/.test(whatsappLimpio)) {
      return res.status(400).json({
        success: false,
        message: 'El WhatsApp debe tener 10 dígitos (sin el 57)'
      });
    }

    // Validar longitud del nombre
    if (nombre.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'El nombre debe tener al menos 2 caracteres'
      });
    }

    // Validar longitud del usuario
    if (email.length < 3) {
      return res.status(400).json({
        success: false,
        message: 'El usuario debe tener al menos 3 caracteres'
      });
    }

    // Validar longitud de la contraseña
    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'La contraseña debe tener al menos 6 caracteres'
      });
    }

    // Validar longitud del nombre del restaurante
    if (nombreRestaurante.length < 3) {
      return res.status(400).json({
        success: false,
        message: 'El nombre del restaurante debe tener al menos 3 caracteres'
      });
    }

    // Registro público: solo crea administradores (trabajadores se crean desde Panel Admin)
    const adminExistente = await User.findOne({
      nombreRestaurante: { $regex: new RegExp(`^${nombreRestaurante.trim()}$`, 'i') },
      sede: { $regex: new RegExp(`^${sede?.trim() || ''}$`, 'i') },
      rol: 'admin'
    });

    let usuarioNuevo;
    const descuentoAplicado = codigoReferidoUsado && referidorEncontrado ? DESCUENTO_REFERIDO : 0;

    // TODOS quedan pendientes de aprobación por superadmin antes de poder iniciar sesión.
    usuarioNuevo = await User.create({
      nombre,
      email: email.toLowerCase(),
      password,
      nombreRestaurante: adminExistente ? adminExistente.nombreRestaurante : nombreRestaurante.trim(),
      sede: sede ? sede.trim() : '',
      rol: 'admin',
      activo: false,
      solicitudPendiente: true,
      fechaPago: adminExistente ? adminExistente.fechaPago : null,
      fechaUltimoPago: adminExistente ? adminExistente.fechaUltimoPago : null,
      nitRestaurante: adminExistente ? adminExistente.nitRestaurante : (nitRestaurante ? nitRestaurante.trim() : ''),
      whatsapp: whatsappLimpio,
      referidoPorCodigo: codigoReferidoUsado,
      descuentoPrimerMesPorcentaje: descuentoAplicado
    });

    console.log(`Solicitud de registro creada (${usuarioNuevo.rol}): ${email} para ${usuarioNuevo.nombreRestaurante}${codigoReferidoUsado ? ` (ref: ${codigoReferidoUsado})` : ''}`);

    return res.status(201).json({
      success: true,
      message: 'Solicitud enviada. Tu cuenta está en espera de aprobación.',
      requiereAprobacion: true,
      descuentoPrimerMesPorcentaje: descuentoAplicado,
      usuario: {
        nombre: usuarioNuevo.nombre,
        nombreRestaurante: usuarioNuevo.nombreRestaurante,
        whatsapp: usuarioNuevo.whatsapp
      }
    });

  } catch (error) {
    console.error('Error en registro:', error);

    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'El usuario ya está registrado'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Error al registrar usuario',
      error: error.message
    });
  }
});


// Validar código de referido (público, para registro)
router.get('/validar-codigo-referido/:codigo', async (req, res) => {
  try {
    const codigo = String(req.params.codigo || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(codigo)) {
      return res.status(400).json({ success: false, valid: false, message: 'Código inválido' });
    }
    const referidor = await User.findOne({ codigoReferido: codigo }).select('nombre nombreRestaurante codigoReferido');
    if (!referidor) {
      return res.status(404).json({ success: false, valid: false, message: 'El código no existe' });
    }
    return res.json({
      success: true,
      valid: true,
      data: {
        codigo: referidor.codigoReferido,
        nombre: referidor.nombre || '',
        nombreRestaurante: referidor.nombreRestaurante || ''
      }
    });
  } catch (error) {
    console.error('Error al validar código de referido:', error);
    res.status(500).json({ success: false, valid: false, message: 'Error al validar código' });
  }
});
const DEMO_EMAIL = 'demo@jcrt.demo';
const DEMO_PASSWORD = 'DemoJCRT2026!';

async function asegurarUsuarioDemo() {
  let demo = await User.findOne({ email: DEMO_EMAIL }).select('+password');
  const ahora = new Date();

  if (!demo) {
    demo = await User.create({
      nombre: 'Cuenta Demo',
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      nombreRestaurante: 'Restaurante Demo CAJOMA',
      sede: 'Demo',
      rol: 'admin',
      activo: true,
      bloqueado: false,
      solicitudPendiente: false,
      fechaPago: new Date('2099-12-31T00:00:00.000Z'),
      nitRestaurante: 'DEMO',
      whatsapp: '3000000000',
      esDemo: true,
      demoLastResetAt: ahora
    });
    demo.codigoReferido = undefined;
    await demo.save();
    return demo;
  }

  // Asegurar estado correcto de la demo (sin borrar sus datos)
  demo.nombre = 'Cuenta Demo';
  demo.nombreRestaurante = 'Restaurante Demo CAJOMA';
  demo.sede = 'Demo';
  demo.rol = 'admin';
  demo.activo = true;
  demo.bloqueado = false;
  demo.motivoBloqueo = '';
  demo.solicitudPendiente = false;
  demo.fechaPago = new Date('2099-12-31T00:00:00.000Z');
  demo.codigoReferido = undefined;
  demo.referidoPorCodigo = '';
  demo.descuentoPrimerMesPorcentaje = 0;
  demo.esDemo = true;
  if (!demo.demoLastResetAt) demo.demoLastResetAt = ahora;

  // Garantizar password conocida
  demo.password = DEMO_PASSWORD;
  await demo.save();
  return demo;
}

// Login demo (público)
router.post('/demo-login', async (req, res) => {
  try {
    const demo = await asegurarUsuarioDemo();
    const token = generarToken(demo._id);
    startSession(demo._id.toString());
    const usuario = demo.obtenerDatosPublicos();
    usuario.esDemo = true;
    usuario.codigoReferido = null;
    return res.json({
      success: true,
      message: 'Demo iniciada',
      token,
      usuario
    });
  } catch (error) {
    console.error('Error en /demo-login:', error);
    return res.status(500).json({ success: false, message: 'No se pudo iniciar la cuenta demo' });
  }
});

// Login de usuario
router.post('/login', async (req, res) => {
  try {
    console.log('Solicitud de login recibida:', req.body.email);

    const { email, password } = req.body;

    // Validar campos
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Por favor ingrese usuario y contraseña'
      });
    }

    // Buscar usuario e incluir password
    const usuario = await User.findOne({ email: email.toLowerCase() }).select('+password');

    if (!usuario) {
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas'
      });
    }

    // Verificar si el usuario está activo
    // Verificar si el usuario está activo
    if (!usuario.activo) {
      const mensaje = usuario.solicitudPendiente
        ? 'Tu solicitud está pendiente de aprobación por el administrador.'
        : 'Usuario inactivo. Contacte al administrador.';

      return res.status(401).json({
        success: false,
        message: mensaje
      });
    }

    // Verificación de Vencimiento de Suscripción (Solo para admins o dueños)
    // Si el usuario es admin y su fecha ha vencido, bloqueamos TODO el restaurante
    if (usuario.rol === 'admin' && usuario.fechaPago && new Date(usuario.fechaPago) < new Date() && !usuario.bloqueado) {
      console.log(`⚠️ Suscripción vencida para ${usuario.nombreRestaurante}. Bloqueando...`);

      const motivo = 'Su plan ha vencido. Por favor realice el pago para continuar disfrutando del servicio.';

      // Bloquear al admin y a todos los empleados de este restaurante
      await User.updateMany(
        { nombreRestaurante: usuario.nombreRestaurante },
        {
          bloqueado: true,
          motivoBloqueo: motivo,
          fechaBloqueo: new Date()
        }
      );

      // Actualizar el objeto usuario actual para reflejar el bloqueo inmediato
      usuario.bloqueado = true;
      usuario.motivoBloqueo = motivo;
    }

    // Verificar si el usuario está bloqueado (Checkeo posterior a la validación de fecha)
    if (usuario.bloqueado) {
      return res.status(403).json({
        success: false,
        message: 'Cuenta suspendida',
        bloqueado: true,
        motivoBloqueo: usuario.motivoBloqueo || 'Su cuenta ha sido suspendida. Para más información contacte al equipo de soporte al número 3016726199'
      });
    }

    // Verificar password
    const passwordCorrecto = await usuario.compararPassword(password);

    if (!passwordCorrecto) {
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas'
      });
    }

    // Actualizar último acceso
    usuario.ultimoAcceso = new Date();
    await usuario.save();

    // Generar token
    const token = generarToken(usuario._id);

    // Iniciar sesión de keep-alive para los renders
    startSession(usuario._id.toString());

    console.log('Login exitoso:', usuario.email);

    res.json({
      success: true,
      message: 'Login exitoso',
      token,
      usuario: usuario.obtenerDatosPublicos()
    });

  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({
      success: false,
      message: 'Error al iniciar sesión',
      error: error.message
    });
  }
});

// Verificar token
router.get('/verify', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Token no proporcionado'
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );

    const usuario = await User.findById(decoded.id);

    if (!usuario) {
      return res.status(401).json({
        success: false,
        message: 'Token inválido o usuario inactivo'
      });
    }

    // Los superadmins pueden acceder aunque no estén activos
    if (!usuario.activo && usuario.rol !== 'superadmin') {
      return res.status(401).json({
        success: false,
        message: 'Token inválido o usuario inactivo'
      });
    }

    res.json({
      success: true,
      usuario: usuario.obtenerDatosPublicos()
    });

  } catch (error) {
    res.status(401).json({
      success: false,
      message: 'Token inválido o expirado'
    });
  }
});

// Obtener perfil del usuario actual
router.get('/me', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No autorizado'
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );

    const usuario = await User.findById(decoded.userId || decoded.id);

    if (!usuario) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    await asegurarCodigoReferido(usuario);

    let permisos = null;
    if (usuario.rol !== 'admin' && usuario.rol !== 'superadmin') {
      const rel = await AdminMesero.findOne({ meseroId: usuario._id, activo: true }).select('permisos');
      permisos = rel ? rel.permisos : {};
    }

    let logoUrl = (usuario.matiasConfig && usuario.matiasConfig.logoUrl) ? usuario.matiasConfig.logoUrl : '';
    if (!logoUrl && usuario.rol !== 'admin' && usuario.nombreRestaurante) {
      const adminRest = await User.findOne({
        nombreRestaurante: usuario.nombreRestaurante,
        rol: 'admin',
        'matiasConfig.logoUrl': { $exists: true, $ne: '' }
      }).select('matiasConfig.logoUrl');
      if (adminRest && adminRest.matiasConfig && adminRest.matiasConfig.logoUrl) {
        logoUrl = adminRest.matiasConfig.logoUrl;
      }
    }

    res.json({
      success: true,
      data: {
        _id: usuario._id,
        id: usuario._id,
        nombre: usuario.nombre,
        email: usuario.email,
        rol: usuario.rol,
        permisos,
        nombreRestaurante: usuario.nombreRestaurante,
        nitRestaurante: usuario.nitRestaurante,
        sede: usuario.sede,
        sedesHabilitadas: !!usuario.sedesHabilitadas,
        codigoReferido: usuario.esDemo ? null : (usuario.codigoReferido || null),
        whatsapp: usuario.whatsapp || '',
        descuentoPrimerMesPorcentaje: usuario.descuentoPrimerMesPorcentaje || 0,
        esDemo: !!usuario.esDemo,
        logoUrl
      }
    });

  } catch (error) {
    console.error('Error en /me:', error);
    res.status(401).json({
      success: false,
      message: 'Token inválido'
    });
  }
});

// Información de referidos del usuario actual
router.get('/referidos/mios', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ success: false, message: 'No autorizado' });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );

    const usuario = await User.findById(decoded.userId || decoded.id);
    if (!usuario) {
      return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
    }

    await asegurarCodigoReferido(usuario);

    const referidos = await User.find({ referidoPorCodigo: usuario.codigoReferido })
      .select('nombre email nombreRestaurante sede rol activo solicitudPendiente createdAt fechaPago referidoPorCodigo recompensaReferidoAplicada')
      .sort({ createdAt: -1 });

    const referidosInfo = referidos.map(r => ({
      nombre: r.nombre,
      email: r.email,
      nombreRestaurante: r.nombreRestaurante,
      sede: r.sede,
      rol: r.rol,
      activo: r.activo,
      solicitudPendiente: r.solicitudPendiente,
      fechaRegistro: r.createdAt,
      recompensaAplicada: Boolean(r.recompensaReferidoAplicada),
      estado: r.activo ? 'Activo' : (r.solicitudPendiente ? 'Pendiente de aprobación' : 'Inactivo')
    }));

    const referidosActivos = referidosInfo.filter(r => r.activo).length;

    res.json({
      success: true,
      data: {
        codigoReferido: usuario.codigoReferido,
        totalReferidos: referidosInfo.length,
        referidosActivos,
        referidosPendientes: referidosInfo.length - referidosActivos,
        mesesGanados: referidosActivos,
        recompensaPorReferido: '1 mes gratis de CAJOMA',
        referidos: referidosInfo
      }
    });
  } catch (error) {
    console.error('Error en /referidos/mios:', error);
    res.status(401).json({ success: false, message: 'Token inválido' });
  }
});


// RUTAS DE SUPERADMIN

async function obtenerSuperadmin(req) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return { error: { status: 401, message: 'No autorizado' } };
  const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
  const usuarioActual = await User.findById(decoded.id);
  if (!usuarioActual || usuarioActual.rol !== 'superadmin') {
    return { error: { status: 403, message: 'No tiene permisos de superadmin' } };
  }
  return { usuarioActual };
}

// Obtener todos los usuarios (solo superadmin)
router.get('/superadmin/usuarios', async (req, res) => {
  try {
    const { error } = await obtenerSuperadmin(req);
    if (error) return res.status(error.status).json({ success: false, message: error.message });

    // Obtener todos los usuarios ordenados por fecha de creación
    const usuarios = await User.find({ esDemo: { $ne: true } })
      .select('-password')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: usuarios
    });

  } catch (error) {
    console.error('Error al obtener usuarios:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener usuarios'
    });
  }
});

// Solicitudes de creación de cuenta pendientes (solo superadmin)
router.get('/superadmin/solicitudes', async (req, res) => {
  try {
    const { error } = await obtenerSuperadmin(req);
    if (error) return res.status(error.status).json({ success: false, message: error.message });

    const solicitudes = await User.find({ solicitudPendiente: true, activo: false })
      .select('nombre email nombreRestaurante nitRestaurante sede rol whatsapp referidoPorCodigo descuentoPrimerMesPorcentaje createdAt')
      .sort({ createdAt: -1 });

    const codigos = [...new Set(solicitudes.map(s => s.referidoPorCodigo).filter(Boolean))];
    const referidores = codigos.length
      ? await User.find({ codigoReferido: { $in: codigos } }).select('nombre nombreRestaurante codigoReferido whatsapp')
      : [];
    const mapaReferidores = new Map(referidores.map(r => [r.codigoReferido, r]));

    const data = solicitudes.map(s => {
      const ref = s.referidoPorCodigo ? mapaReferidores.get(s.referidoPorCodigo) : null;
      return {
        _id: s._id,
        nombre: s.nombre,
        email: s.email,
        nombreRestaurante: s.nombreRestaurante,
        nitRestaurante: s.nitRestaurante || '',
        sede: s.sede || '',
        rol: s.rol,
        whatsapp: s.whatsapp || '',
        referidoPorCodigo: s.referidoPorCodigo || '',
        descuentoPrimerMesPorcentaje: s.descuentoPrimerMesPorcentaje || 0,
        createdAt: s.createdAt,
        referidor: ref ? {
          nombre: ref.nombre,
          nombreRestaurante: ref.nombreRestaurante,
          codigoReferido: ref.codigoReferido,
          whatsapp: ref.whatsapp || ''
        } : null
      };
    });

    res.json({ success: true, data });
  } catch (error) {
    console.error('Error al obtener solicitudes superadmin:', error);
    res.status(500).json({ success: false, message: 'Error al obtener solicitudes' });
  }
});

// Aprobar solicitud de cuenta (solo superadmin)
router.patch('/superadmin/solicitudes/:userId/aprobar', async (req, res) => {
  try {
    const { error } = await obtenerSuperadmin(req);
    if (error) return res.status(error.status).json({ success: false, message: error.message });

    const solicitante = await User.findById(req.params.userId);
    if (!solicitante) return res.status(404).json({ success: false, message: 'Solicitud no encontrada' });
    if (!solicitante.solicitudPendiente) return res.status(400).json({ success: false, message: 'Esta solicitud ya fue procesada' });

    solicitante.activo = true;
    solicitante.solicitudPendiente = false;
    if (!solicitante.fechaPago) {
      const fechaPago = new Date();
      fechaPago.setDate(fechaPago.getDate() + 30);
      solicitante.fechaPago = fechaPago;
      solicitante.fechaUltimoPago = new Date();
    }
    await solicitante.save();

    let recompensaAplicada = false;
    if (solicitante.referidoPorCodigo) {
      const r = await aplicarRecompensaReferido(solicitante.referidoPorCodigo, solicitante);
      recompensaAplicada = Boolean(r);
    }

    res.json({
      success: true,
      message: recompensaAplicada
        ? 'Cuenta aprobada y mes gratis aplicado al referidor.'
        : 'Cuenta aprobada exitosamente.',
      recompensaAplicada
    });
  } catch (error) {
    console.error('Error al aprobar solicitud superadmin:', error);
    res.status(500).json({ success: false, message: 'Error al aprobar la solicitud' });
  }
});

// Rechazar solicitud de cuenta (solo superadmin)
router.delete('/superadmin/solicitudes/:userId/rechazar', async (req, res) => {
  try {
    const { error } = await obtenerSuperadmin(req);
    if (error) return res.status(error.status).json({ success: false, message: error.message });

    const solicitante = await User.findById(req.params.userId);
    if (!solicitante) return res.status(404).json({ success: false, message: 'Solicitud no encontrada' });
    if (!solicitante.solicitudPendiente) return res.status(400).json({ success: false, message: 'Esta solicitud ya fue procesada' });

    await User.findByIdAndDelete(req.params.userId);
    res.json({ success: true, message: 'Solicitud rechazada y eliminada.' });
  } catch (error) {
    console.error('Error al rechazar solicitud superadmin:', error);
    res.status(500).json({ success: false, message: 'Error al rechazar la solicitud' });
  }
});

// Habilitar/Deshabilitar sedes para un admin (solo superadmin)
router.patch('/superadmin/toggle-sedes/:userId', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
    const usuarioActual = await User.findById(decoded.id);
    if (!usuarioActual || usuarioActual.rol !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'No tiene permisos de superadmin' });
    }

    const usuario = await User.findById(req.params.userId);
    if (!usuario) return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
    if (usuario.rol !== 'admin') return res.status(400).json({ success: false, message: 'Solo se puede habilitar sedes a administradores' });

    const nuevoEstado = !usuario.sedesHabilitadas;
    const filtro = {
      rol: 'admin',
      nombreRestaurante: { $regex: new RegExp(`^${String(usuario.nombreRestaurante||'').trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`, 'i') }
    };
    await User.updateMany(filtro, { sedesHabilitadas: nuevoEstado });

    return res.json({
      success: true,
      message: nuevoEstado ? 'Sedes habilitadas para este administrador' : 'Sedes deshabilitadas para este administrador',
      sedesHabilitadas: nuevoEstado
    });
  } catch (error) {
    console.error('Error al cambiar estado de sedes:', error);
    return res.status(500).json({ success: false, message: 'Error al actualizar sedes' });
  }
});

// Bloquear/Desbloquear usuario y su restaurante
router.patch('/superadmin/toggle-bloqueo/:userId', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No autorizado'
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );

    const usuarioActual = await User.findById(decoded.id);

    if (!usuarioActual || usuarioActual.rol !== 'superadmin') {
      return res.status(403).json({
        success: false,
        message: 'No tiene permisos de superadmin'
      });
    }

    const usuario = await User.findById(req.params.userId);

    if (!usuario) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    // Cambiar estado de bloqueo
    const nuevoEstado = !usuario.bloqueado;

    // Actualizar todos los usuarios del mismo restaurante
    await User.updateMany(
      { nombreRestaurante: usuario.nombreRestaurante },
      {
        bloqueado: nuevoEstado,
        motivoBloqueo: nuevoEstado ? 'Su cuenta ha sido suspendida. Para más información contacte al equipo de soporte al número 3016726199' : '',
        fechaBloqueo: nuevoEstado ? new Date() : null
      }
    );

    res.json({
      success: true,
      message: `Restaurante "${usuario.nombreRestaurante}" ${nuevoEstado ? 'bloqueado' : 'desbloqueado'} exitosamente`,
      bloqueado: nuevoEstado
    });

  } catch (error) {
    console.error('Error al cambiar estado de bloqueo:', error);
    res.status(500).json({
      success: false,
      message: 'Error al cambiar estado de bloqueo'
    });
  }
});

// Actualizar fecha de pago para un restaurante (solo superadmin)
router.patch('/superadmin/fecha-pago/:userId', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No autorizado'
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );

    const usuarioActual = await User.findById(decoded.id);

    if (!usuarioActual || usuarioActual.rol !== 'superadmin') {
      return res.status(403).json({
        success: false,
        message: 'No tiene permisos de superadmin'
      });
    }

    const usuario = await User.findById(req.params.userId);

    if (!usuario) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    const { fechaPago } = req.body;

    if (!fechaPago) {
      return res.status(400).json({
        success: false,
        message: 'Debe proporcionar una fecha de pago'
      });
    }

    // Actualizar todos los usuarios del mismo restaurante
    await User.updateMany(
      { nombreRestaurante: usuario.nombreRestaurante },
      {
        fechaPago: new Date(fechaPago),
        fechaUltimoPago: new Date()
      }
    );

    res.json({
      success: true,
      message: `Fecha de pago actualizada para el restaurante "${usuario.nombreRestaurante}"`,
      fechaPago: fechaPago
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al actualizar fecha de pago'
    });
  }
});

// Confirmar pago (extender fecha 1 mes) - solo superadmin
router.patch('/superadmin/confirmar-pago/:userId', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No autorizado'
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );

    const usuarioActual = await User.findById(decoded.id);

    if (!usuarioActual || usuarioActual.rol !== 'superadmin') {
      return res.status(403).json({
        success: false,
        message: 'No tiene permisos de superadmin'
      });
    }

    const usuario = await User.findById(req.params.userId);

    if (!usuario) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    // Calcular nueva fecha
    let nuevaFecha;
    const fechaActual = usuario.fechaPago ? new Date(usuario.fechaPago) : new Date();

    // Si la fecha actual es anterior a hoy, usar hoy como base, si no, usar la fecha actual (para extender desde la fecha de vencimiento)
    // El usuario pidió: "que no le aparezca ese mensaje hasta la proxima fecha de pago"
    // Lo lógico es sumar 1 mes a la fecha existente si es futura, o 1 mes a hoy si ya pasó.
    // PERO la lógica más robusta para suscripciones es: si no está vencido, sumar al vencimiento. Si está vencido, sumar a hoy.

    const hoy = new Date();
    // Resetear horas para comparar solo fechas
    hoy.setHours(0, 0, 0, 0);

    if (fechaActual < hoy) {
      // Si ya venció, la nueva fecha es 1 mes desde hoy
      nuevaFecha = new Date();
    } else {
      // Si no ha vencido, extender 1 mes desde la fecha actual
      nuevaFecha = new Date(fechaActual);
    }

    nuevaFecha.setMonth(nuevaFecha.getMonth() + 1);

    // Actualizar todos los usuarios del mismo restaurante
    await User.updateMany(
      { nombreRestaurante: usuario.nombreRestaurante },
      {
        fechaPago: nuevaFecha,
        fechaUltimoPago: new Date()
      }
    );

    res.json({
      success: true,
      message: `Pago confirmado para "${usuario.nombreRestaurante}". Nueva fecha: ${nuevaFecha.toLocaleDateString('es-ES')}`
    });

  } catch (error) {
    console.error('Error al confirmar pago:', error);
    res.status(500).json({
      success: false,
      message: 'Error al confirmar pago'
    });
  }
});

// Impersonar usuario (solo superadmin)
router.post('/superadmin/impersonate/:userId', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    const { password } = req.body;

    if (!token) {
      return res.status(401).json({ success: false, message: 'No autorizado' });
    }

    if (!password) {
      return res.status(400).json({ success: false, message: 'Se requiere la contraseña de SuperAdmin' });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );

    const superAdmin = await User.findById(decoded.id).select('+password');

    if (!superAdmin || superAdmin.rol !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'No tiene permisos de superadmin' });
    }

    // Verificar contraseña del SuperAdmin
    const passwordCorrecto = await superAdmin.compararPassword(password);
    if (!passwordCorrecto) {
      return res.status(401).json({ success: false, message: 'Contraseña de SuperAdmin incorrecta' });
    }

    const targetUser = await User.findById(req.params.userId);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
    }

    // Generar token para el usuario destino
    const nuevoToken = generarToken(targetUser._id);

    // Iniciar sesión keep-alive para el nuevo usuario
    startSession(targetUser._id.toString());

    res.json({
      success: true,
      message: `Sesión iniciada como ${targetUser.nombre}`,
      token: nuevoToken,
      usuario: targetUser.obtenerDatosPublicos()
    });

  } catch (error) {
    console.error('Error al impersonar usuario:', error);
    res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});



// --- GESTIÓN DE SOLICITUDES DE INGRESO (Para Admins) ---

// Obtener solicitudes pendientes
router.get('/solicitudes', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
    const admin = await User.findById(decoded.id);

    if (!admin || admin.rol !== 'admin') {
      return res.status(403).json({ success: false, message: 'Requiere rol de administrador' });
    }

    const solicitudes = await User.find({
      nombreRestaurante: admin.nombreRestaurante,
      sede: admin.sede, // FILTRAR POR SEDE
      solicitudPendiente: true,
      activo: false
    }).select('nombre email rol fechaBloqueo createdAt');

    console.log(`🔍 Consultando solicitudes para restaurante: "${admin.nombreRestaurante}" - Encontradas: ${solicitudes.length}`);

    res.json({ success: true, solicitudes });

  } catch (error) {
    console.error('Error al obtener solicitudes:', error);
    res.status(500).json({ success: false, message: 'Error del servidor' });
  }
});

// Aprobar o Rechazar solicitud
router.post('/gestionar-solicitud', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    const { userId, accion } = req.body; // accion: 'aprobar' | 'rechazar'

    if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
    const admin = await User.findById(decoded.id);

    if (!admin || admin.rol !== 'admin') {
      return res.status(403).json({ success: false, message: 'Requiere rol de administrador' });
    }

    const solicitante = await User.findById(userId);
    if (!solicitante) return res.status(404).json({ success: false, message: 'Usuario no encontrado' });

    // Seguridad: Verificar que sea del mismo restaurante Y LA MISMA SEDE
    if (solicitante.nombreRestaurante !== admin.nombreRestaurante || solicitante.sede !== admin.sede) {
      return res.status(403).json({ success: false, message: 'No puedes gestionar usuarios ajenos o de otras sedes' });
    }

    if (accion === 'aprobar') {
      solicitante.activo = true;
      solicitante.solicitudPendiente = false;
      await solicitante.save();

      if (solicitante.referidoPorCodigo) {
        await aplicarRecompensaReferido(solicitante.referidoPorCodigo, solicitante);
      }

      // VINCULACIÓN AUTOMÁTICA: Crear relación AdminMesero si no existe
      if (['mesero', 'cajero'].includes(solicitante.rol)) {
        await AdminMesero.findOneAndUpdate(
          { adminId: admin._id, meseroId: solicitante._id },
          { adminId: admin._id, meseroId: solicitante._id, activo: true },
          { upsert: true, new: true }
        );
        console.log(`🔗 Vínculo automático creado entre Admin ${admin.email} y ${solicitante.rol} ${solicitante.email}`);
      }

      res.json({ success: true, message: 'Usuario aprobado y vinculado exitosamente' });
    } else if (accion === 'rechazar') {
      await User.findByIdAndDelete(userId); // O marcar como bloqueado permanentemente
      res.json({ success: true, message: 'Solicitud rechazada y usuario eliminado' });
    } else {
      res.status(400).json({ success: false, message: 'Acción no válida' });
    }

  } catch (error) {
    console.error('Error gestionando solicitud:', error);
    res.status(500).json({ success: false, message: 'Error del servidor' });
  }
});

// Logout - terminar sesión de keep-alive
router.post('/logout', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    
    if (token) {
      const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
      );
      endSession(decoded.id.toString());
    }

    res.json({ success: true, message: 'Logout exitoso' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error en logout' });
  }
});

// Heartbeat para mantener activa la sesión
router.post('/heartbeat', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    
    if (token) {
      const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
      );
      startSession(decoded.id.toString());
    }

    res.json({ success: true });
  } catch (error) {
    res.status(401).json({ success: false, message: 'Token inválido' });
  }
});

// Reportar actividad del usuario (para detectar inactividad)
router.post('/activity', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    
    if (token) {
      const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
      );
      updateActivity(decoded.id.toString());
    }

    res.json({ success: true });
  } catch (error) {
    res.status(401).json({ success: false, message: 'Token inválido' });
  }
});

// --- ENDPOINTS PARA CAMBIADOR DE RESTAURANTES (SWITCHER) ---

// Obtener todas las sedes relacionadas por nombre de restaurante
router.get('/sedes-relacionadas', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
    const usuarioActual = await User.findById(decoded.id);

    if (!usuarioActual) return res.status(404).json({ success: false, message: 'Usuario no encontrado' });

    // Buscar todos los usuarios con el mismo nombre de restaurante (Insensible a mayúsculas)
    // También filtramos por nit si existe para mayor precisión
    const query = {
      nombreRestaurante: { $regex: new RegExp(`^${usuarioActual.nombreRestaurante}$`, 'i') },
      activo: true
    };

    if (usuarioActual.nitRestaurante) {
      query.nitRestaurante = usuarioActual.nitRestaurante;
    }

    const sedes = await User.find(query)
      .select('_id sede nombre email rol')
      .sort({ sede: 1 });

    res.json({
      success: true,
      data: sedes
    });

  } catch (error) {
    console.error('Error al obtener sedes relacionadas:', error);
    res.status(500).json({ success: false, message: 'Error al obtener sedes' });
  }
});

// Cambiar a otra cuenta de la misma organización
router.post('/switch-account', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
    const usuarioActual = await User.findById(decoded.id);

    if (!usuarioActual) return res.status(404).json({ success: false, message: 'Usuario origen no encontrado' });

    const { targetUserId } = req.body;
    if (!targetUserId) return res.status(400).json({ success: false, message: 'ID de destino no proporcionado' });

    const targetUser = await User.findById(targetUserId);
    if (!targetUser || !targetUser.activo) {
      return res.status(404).json({ success: false, message: 'Usuario de destino no encontrado o inactivo' });
    }

    // VALIDACIÓN DE SEGURIDAD:
    // Solo permitir el cambio si pertenecen al mismo restaurante/nit
    const mismoRestaurante = targetUser.nombreRestaurante.toLowerCase() === usuarioActual.nombreRestaurante.toLowerCase();
    
    // Si tienen NIT, deben coincidir. Si no, solo confiamos en el nombre (según solicitud del usuario)
    const mismoNit = (usuarioActual.nitRestaurante && targetUser.nitRestaurante) 
                     ? usuarioActual.nitRestaurante === targetUser.nitRestaurante 
                     : true;

    if (!mismoRestaurante || !mismoNit) {
      return res.status(403).json({ success: false, message: 'No tiene permiso para acceder a esta sede' });
    }

    // Generar nuevo token para el usuario destino
    const nuevoToken = generarToken(targetUser._id);
    
    // Actualizar último acceso del destino
    targetUser.ultimoAcceso = new Date();
    await targetUser.save();

    // Iniciar sesión keep-alive para el nuevo usuario
    startSession(targetUser._id.toString());

    res.json({
      success: true,
      token: nuevoToken,
      usuario: targetUser.obtenerDatosPublicos()
    });

  } catch (error) {
    console.error('Error al cambiar de cuenta:', error);
    res.status(500).json({ success: false, message: 'Error interno al cambiar de cuenta' });
  }
});

// ==========================================
// CONFIGURACIÓN DE MATIAS API
// ==========================================

// Obtener configuración MATIAS
router.get('/matias-config', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
        const user = await User.findById(decoded.id);

        if (!user || user.rol !== 'admin') {
            return res.status(403).json({ success: false, message: 'Requiere rol de administrador' });
        }

        // Return config without the token (for security) or just a masked token
        const config = user.matiasConfig || {};
        const maskedToken = config.token ? '********' : '';
        
        res.json({
            success: true,
            data: {
                ...config,
                token: maskedToken // Never send real token to frontend
            }
        });
    } catch (error) {
        console.error('Error al obtener config MATIAS:', error);
        res.status(500).json({ success: false, message: 'Error al obtener configuración' });
    }
});

// Actualizar configuración MATIAS
router.put('/matias-config', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
        const user = await User.findById(decoded.id);

        if (!user || user.rol !== 'admin') {
            return res.status(403).json({ success: false, message: 'Requiere rol de administrador' });
        }

        const updates = req.body;
        
        // Ensure matiasConfig exists
        if (!user.matiasConfig) {
            user.matiasConfig = {};
        }

        // Apply updates
        const fields = ['nit', 'dv', 'nombreEmpresa', 'direccion', 'telefono', 'email', 'municipioId', 
                       'resolutionNumber', 'prefix', 'from', 'to', 'currentNumber', 'resolutionDate', 
                       'resolutionEndDate', 'softwareId', 'softwarePin', 'environment', 'activo'];
                       
        fields.forEach(field => {
            if (updates[field] !== undefined) {
                user.matiasConfig[field] = updates[field];
            }
        });

        // Only update token if a new one is provided (not the masked string)
        if (updates.token && updates.token !== '********') {
            user.matiasConfig.token = updates.token; // Pre-save hook will encrypt it
        }

        await user.save();

        res.json({ success: true, message: 'Configuración MATIAS guardada exitosamente' });
    } catch (error) {
        console.error('Error al guardar config MATIAS:', error);
        res.status(500).json({ success: false, message: 'Error al guardar configuración' });
    }
});

router.post('/matias-config/logo', protect, logoUpload.single('logo'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'No se subió ninguna imagen' });
        }
        const logoUrl = req.file.path; // URL de Cloudinary
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
        const user = await User.findById(decoded.id);
        if (!user) return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
        user.matiasConfig.logoUrl = logoUrl;
        await user.save();
        res.json({ success: true, logoUrl });
    } catch (error) {
        console.error('Error al guardar logo:', error);
        res.status(500).json({ success: false, message: 'Error al guardar el logo' });
    }
});

const normalizarEnlacePublico = (valor) => {
    const limpio = String(valor || '').trim();
    if (!limpio) return '';
    if (/^https?:\/\//i.test(limpio)) return limpio;
    return `https://${limpio}`;
};

router.get('/configuracion-cliente', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
        const user = await User.findById(decoded.id);

        if (!user || user.rol !== 'admin') {
            return res.status(403).json({ success: false, message: 'Requiere rol de administrador' });
        }

        res.json({
            success: true,
            data: {
                instagram: normalizarEnlacePublico(user.configuracionCliente?.instagram),
                facebook: normalizarEnlacePublico(user.configuracionCliente?.facebook),
                tiktok: normalizarEnlacePublico(user.configuracionCliente?.tiktok),
                whatsappPublico: String(user.configuracionCliente?.whatsappPublico || '').replace(/\D/g, ''),
                googleResenas: normalizarEnlacePublico(user.configuracionCliente?.googleResenas),
                logoUrl: (user.matiasConfig && user.matiasConfig.logoUrl) || ''
            }
        });
    } catch (error) {
        console.error('Error al obtener configuración de cliente:', error);
        res.status(500).json({ success: false, message: 'Error al obtener configuración' });
    }
});

router.put('/configuracion-cliente', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ success: false, message: 'No autorizado' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion');
        const user = await User.findById(decoded.id);

        if (!user || user.rol !== 'admin') {
            return res.status(403).json({ success: false, message: 'Requiere rol de administrador' });
        }

        const { instagram, facebook, tiktok, whatsappPublico, googleResenas } = req.body || {};
        const whatsappDigitos = String(whatsappPublico || '').replace(/\D/g, '');

        if (whatsappDigitos && (whatsappDigitos.length < 8 || whatsappDigitos.length > 15)) {
            return res.status(400).json({ success: false, message: 'El número de WhatsApp debe tener entre 8 y 15 dígitos (con código de país)' });
        }

        user.configuracionCliente = {
            instagram: normalizarEnlacePublico(instagram),
            facebook: normalizarEnlacePublico(facebook),
            tiktok: normalizarEnlacePublico(tiktok),
            whatsappPublico: whatsappDigitos,
            googleResenas: normalizarEnlacePublico(googleResenas)
        };

        await user.save();

        res.json({
            success: true,
            message: 'Configuración de redes y contacto guardada exitosamente',
            data: user.configuracionCliente
        });
    } catch (error) {
        console.error('Error al guardar configuración de cliente:', error);
        res.status(500).json({ success: false, message: 'Error al guardar configuración' });
    }
});

router.get('/publico', async (req, res) => {
    try {
        const nombre = String(req.query.restaurante || '').trim();
        if (!nombre) {
            return res.status(400).json({ success: false, message: 'Restaurante requerido' });
        }

        const sede = String(req.query.sede || '').trim();
        const escapado = nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const nombreRegex = new RegExp(`^${escapado}$`, 'i');
        const sedeEscapada = sede.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const sedeRegex = sede ? new RegExp(`^${sedeEscapada}$`, 'i') : null;

        let user = null;
        if (sedeRegex) {
            user = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin', sede: sedeRegex }).sort({ createdAt: 1 });
            if (!user) {
                user = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin', $or: [{ sede: '' }, { sede: null }] }).sort({ createdAt: 1 });
            }
        }
        if (!user) {
            user = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin' }).sort({ createdAt: 1 });
        }
        if (!user) {
            return res.status(404).json({ success: false, message: 'Restaurante no encontrado' });
        }

        const cfg = user.configuracionCliente || {};
        const { normalizarFidelidadConfig } = require('./fidelidad');
        const { normalizarReservasConfig } = require('./reservas');
        res.json({
            success: true,
            data: {
                nombreRestaurante: user.nombreRestaurante,
                sede: user.sede || '',
                logoUrl: (user.matiasConfig && user.matiasConfig.logoUrl) || '',
                instagram: normalizarEnlacePublico(cfg.instagram),
                facebook: normalizarEnlacePublico(cfg.facebook),
                tiktok: normalizarEnlacePublico(cfg.tiktok),
                whatsappPublico: String(cfg.whatsappPublico || '').replace(/\D/g, ''),
                googleResenas: normalizarEnlacePublico(cfg.googleResenas),
                fidelidadConfig: normalizarFidelidadConfig(user.fidelidadConfig),
                reservasConfig: normalizarReservasConfig(user.reservasConfig)
            }
        });
    } catch (error) {
        console.error('Error al obtener datos públicos del restaurante:', error);
        res.status(500).json({ success: false, message: 'Error al obtener datos del restaurante' });
    }
});

// Manifest PWA dinámico (real HTTP URL para que WebAPK / Android e iOS usen el logo del restaurante)
router.get('/manifest', async (req, res) => {
    try {
        const nombre = String(req.query.restaurante || '').trim();
        const sede = String(req.query.sede || '').trim();
        const mesa = String(req.query.mesa || '').trim();
        const codigo = String(req.query.codigo || '').trim().toUpperCase();

        let logoUrl = '';
        let displayName = nombre || 'CAJOMA';
        if (nombre) {
            const escapado = nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const nombreRegex = new RegExp(`^${escapado}$`, 'i');
            let user = null;
            if (sede) {
                const sedeRegex = new RegExp(`^${sede.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
                user = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin', sede: sedeRegex }).sort({ createdAt: 1 });
            }
            if (!user) {
                user = await User.findOne({ nombreRestaurante: nombreRegex, rol: 'admin' }).sort({ createdAt: 1 });
            }
            if (user) {
                displayName = user.nombreRestaurante || displayName;
                logoUrl = (user.matiasConfig && user.matiasConfig.logoUrl) || '';
            }
        }

        const toPngSized = (url, size) => {
            if (!url) return `/icon-${size}.png`;
            if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
                return url.replace('/upload/', `/upload/w_${size},h_${size},c_pad,b_white,f_png/`);
            }
            return url;
        };

        const qStart = new URLSearchParams();
        if (nombre) qStart.append('restaurante', nombre);
        if (sede) qStart.append('sede', sede);
        if (mesa) qStart.append('mesa', mesa);
        else qStart.append('tipo', 'general');
        const startUrl = codigo
            ? `/tarjeta-fidelidad.html?codigo=${encodeURIComponent(codigo)}`
            : `/menu-cliente.html?${qStart.toString()}`;

        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.json({
            id: startUrl,
            name: codigo ? `${displayName} · Tarjeta` : (mesa ? `${displayName} · Mesa ${mesa}` : displayName),
            short_name: displayName.slice(0, 30),
            description: `Menú digital, reservas y tarjeta de fidelidad de ${displayName}`,
            start_url: startUrl,
            scope: '/',
            display: 'standalone',
            background_color: '#F6F2EA',
            theme_color: '#171512',
            icons: [
                { src: toPngSized(logoUrl, 192), sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
                { src: toPngSized(logoUrl, 512), sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
            ]
        });
    } catch (error) {
        console.error('Error generando manifest dinámico:', error);
        res.status(500).json({ name: 'CAJOMA', short_name: 'CAJOMA', start_url: '/', display: 'standalone' });
    }
});

// Eliminar usuarios masivamente + toda la información de sus restaurantes (solo superadmin)
router.post('/superadmin/eliminar-usuarios', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];

        if (!token) {
            return res.status(401).json({ success: false, message: 'No autorizado' });
        }

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
        );

        const usuarioActual = await User.findById(decoded.id);

        if (!usuarioActual || usuarioActual.rol !== 'superadmin') {
            return res.status(403).json({ success: false, message: 'No tiene permisos de superadmin' });
        }

        const { userIds } = req.body;

        if (!Array.isArray(userIds) || userIds.length === 0) {
            return res.status(400).json({ success: false, message: 'Debe seleccionar al menos un usuario' });
        }

        // Validar IDs
        const idsValidos = userIds.filter(id => mongoose.Types.ObjectId.isValid(id));

        if (idsValidos.length === 0) {
            return res.status(400).json({ success: false, message: 'IDs de usuario inválidos' });
        }

        // Cargar usuarios seleccionados
        const usuarios = await User.find({ _id: { $in: idsValidos } });

        if (usuarios.length === 0) {
            return res.status(404).json({ success: false, message: 'Usuarios no encontrados' });
        }

        // Prohibir eliminar cuentas superadmin (incluyendo la propia)
        const superadmins = usuarios.filter(u => u.rol === 'superadmin');

        if (superadmins.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'No se pueden eliminar cuentas de superadmin'
            });
        }

        // Restaurantes afectados
        const restaurantes = [...new Set(usuarios.map(u => u.nombreRestaurante))];

        // TODOS los usuarios de esos restaurantes (para borrar toda su información,
        // no solo los seleccionados — la data pertenece al restaurante)
        const todosUsuariosRestaurante = await User.find({
            nombreRestaurante: { $in: restaurantes }
        }).select('_id');

        const todosUserIds = todosUsuariosRestaurante.map(u => u._id);
        const idsSeleccionados = usuarios.map(u => u._id);

        // Borrar TODA la información registrada por esos restaurantes
        const [
            usuariosEliminados,
            pedidos,
            productos,
            gastos,
            mesas,
            alimentos,
            liquidaciones,
            tokens,
            relaciones
        ] = await Promise.all([
            User.deleteMany({ _id: { $in: idsSeleccionados } }),
            Order.deleteMany({
                $or: [
                    { userId: { $in: todosUserIds } },
                    { meseroHubId: { $in: todosUserIds } }
                ]
            }),
            Product.deleteMany({ userId: { $in: todosUserIds } }),
            Expense.deleteMany({ userId: { $in: todosUserIds } }),
            Mesa.deleteMany({ userId: { $in: todosUserIds } }),
            Alimento.deleteMany({ userId: { $in: todosUserIds } }),
            Liquidacion.deleteMany({ userId: { $in: todosUserIds } }),
            PushToken.deleteMany({ restaurante: { $in: restaurantes } }),
            AdminMesero.deleteMany({
                $or: [
                    { adminId: { $in: todosUserIds } },
                    { meseroId: { $in: todosUserIds } }
                ]
            })
        ]);

        res.json({
            success: true,
            message: `Se eliminaron ${usuariosEliminados.deletedCount} usuario(s) y toda la información de ${restaurantes.length} restaurante(s)`,
            data: {
                usuariosEliminados: usuariosEliminados.deletedCount,
                restaurantes,
                datosEliminados: {
                    pedidos: pedidos.deletedCount,
                    productos: productos.deletedCount,
                    gastos: gastos.deletedCount,
                    mesas: mesas.deletedCount,
                    alimentos: alimentos.deletedCount,
                    liquidaciones: liquidaciones.deletedCount,
                    tokens: tokens.deletedCount,
                    relaciones: relaciones.deletedCount
                }
            }
        });

    } catch (error) {
        console.error('Error al eliminar usuarios masivamente:', error);
        res.status(500).json({ success: false, message: 'Error al eliminar los usuarios' });
    }
});

module.exports = router;
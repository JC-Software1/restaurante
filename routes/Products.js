const express = require('express');
const router = express.Router();
const Product = require('../models/Product');
const { protect } = require('../middleware/auth');
const { checkPermission } = require('../middleware/permissions');
const { upload } = require('../config/cloudinary');
const { middlewareDemo } = require('../middleware/demoLimit');

const bloquearDemo = middlewareDemo();

router.get('/public/restaurante', async (req, res) => {
  try {
    const { restaurante, sede } = req.query;

    if (!restaurante) {
      return res.status(400).json({
        success: false,
        message: 'Nombre del restaurante es requerido'
      });
    }

    const User = require('../models/User');
    const query = { nombreRestaurante: restaurante };
    if (sede) query.sede = sede;

    // ✅ CAMBIO 1: Buscar TODOS los usuarios del restaurante
    const usuarios = await User.find(query);

    if (!usuarios || usuarios.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Restaurante no encontrado'
      });
    }

    // ✅ CAMBIO 2: Extraer todos los IDs
    let userIds = usuarios.map(u => u._id.toString());

    // --- MULTI-LOCAL HUB: Buscar admins vinculados si el usuario es un mesero/cajero hub ---
    const AdminMesero = require('../models/AdminMesero');
    for (const usuario of usuarios) {
      if (['mesero', 'cajero'].includes(usuario.rol)) {
        const relaciones = await AdminMesero.find({
          meseroId: usuario._id,
          activo: true
        }).select('adminId');

        if (relaciones.length > 0) {
          console.log(`🔗 Hub Mesero Detectado en ruta pública (${usuario.nombre}): Encontrados ${relaciones.length} locales asociados.`);
          for (const rel of relaciones) {
            const adminIdStr = rel.adminId.toString();
            if (!userIds.includes(adminIdStr)) {
              userIds.push(adminIdStr);
            }
          }
        }
      }
    }

    // ✅ CAMBIO 3: Buscar productos de TODOS esos usuarios
    const products = await Product.find({
      userId: { $in: userIds }
    }).sort({ orden: 1, nombre: 1 });

    console.log('✅ Productos encontrados:', products.length);

    res.json({
      success: true,
      count: products.length,
      data: products,
      userId: usuarios[0]._id,
      userName: usuarios[0].nombre
    });
  } catch (error) {
    console.error('❌ Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener productos',
      error: error.message
    });
  }
});

// ⭐ RUTAS PROTEGIDAS

// Obtener todos los productos del restaurante
router.get('/', protect, checkPermission('verProductos'), async (req, res) => {
  try {
    const { categoria, disponible, search, page = 1, limit = 1000 } = req.query;

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 1000;

    const skip = (pageNum - 1) * limitNum;

    let query = { userId: { $in: req.userIdsRestaurante } };

    if (categoria) query.categoria = categoria;
    if (disponible !== undefined) query.disponible = disponible === 'true';
    if (search) {
      query.nombre = { $regex: search, $options: 'i' };
    }

    const [products, total] = await Promise.all([
      Product.find(query).sort({ orden: 1, nombre: 1 }).skip(skip).limit(limitNum).lean(),
      Product.countDocuments(query)
    ]);

    res.json({
      success: true,
      count: products.length,
      total,
      page: pageNum,
      pages: Math.ceil(total / limitNum),
      data: products
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al obtener los productos',
      error: error.message
    });
  }
});

// Obtener un producto por ID
router.get('/:id', protect, async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Producto no encontrado'
      });
    }
    res.json({
      success: true,
      data: product
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al obtener el producto',
      error: error.message
    });
  }
});

// Crear un nuevo producto
router.post('/', protect, bloquearDemo, checkPermission('crearProductos'), async (req, res) => {
  try {
    let orden = req.body.orden;
    if (orden === undefined || orden === null) {
      const last = await Product.findOne({ userId: req.user._id }).sort({ orden: -1 }).select('orden').lean();
      orden = (last && typeof last.orden === 'number' ? last.orden : 0) + 1;
    }

    // Asignar el userId del usuario actual
    const productData = {
      ...req.body,
      orden,
      userId: req.user._id
    };

    const product = await Product.create(productData);
    res.status(201).json({
      success: true,
      message: 'Producto creado exitosamente',
      data: product
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: 'Error al crear el producto',
      error: error.message
    });
  }
});

// Actualizar un producto
router.put('/:id', protect, checkPermission('editarProductos'), async (req, res) => {
  try {
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Producto no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Producto actualizado exitosamente',
      data: product
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: 'Error al actualizar el producto',
      error: error.message
    });
  }
});

// Eliminar un producto
router.delete('/:id', protect, checkPermission('eliminarProductos'), async (req, res) => {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Producto no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Producto eliminado exitosamente',
      data: product
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al eliminar el producto',
      error: error.message
    });
  }
});

// Actualizar disponibilidad de un producto
router.patch('/:id/disponibilidad', protect, checkPermission('editarProductos'), async (req, res) => {
  try {
    const { disponible } = req.body;
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { disponible },
      { new: true }
    );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Producto no encontrado'
      });
    }

    res.json({
      success: true,
      message: `Producto ${disponible ? 'activado' : 'desactivado'} exitosamente`,
      data: product
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: 'Error al actualizar disponibilidad',
      error: error.message
    });
  }
});

// ⭐ SUBIR IMAGEN DE PRODUCTO
router.post('/upload', protect, upload.single('imagen'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No se subió ninguna imagen'
      });
    }

    res.json({
      success: true,
      message: 'Imagen subida exitosamente',
      imageUrl: req.file.path // URL de Cloudinary
    });
  } catch (error) {
    console.error('❌ Error detallado en subida:', error);
    res.status(500).json({
      success: false,
      message: 'Error al procesar la imagen',
      error: error.message,
      stack: error.stack
    });
  }
});

// Reordenar productos
router.post('/reorder', protect, async (req, res) => {
  try {
    const { order } = req.body; // array de IDs en el nuevo orden
    if (!Array.isArray(order)) {
      return res.status(400).json({ success: false, message: 'El cuerpo debe ser un array de IDs' });
    }
    const validIds = order.filter(Boolean);
    if (validIds.length === 0) {
      return res.json({ success: true, message: 'Orden actualizado correctamente' });
    }
    const ownerFilter = (req.userIdsRestaurante && req.userIdsRestaurante.length > 0)
      ? { userId: { $in: req.userIdsRestaurante } }
      : { userId: req.user._id };

    const ops = validIds.map((id, index) => ({
      updateOne: {
        filter: { _id: id, ...ownerFilter },
        update: { $set: { orden: index + 1 } }
      }
    }));

    await Product.bulkWrite(ops);
    res.json({ success: true, message: 'Orden actualizado correctamente' });
  } catch (error) {
    console.error('Error al reordenar productos:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
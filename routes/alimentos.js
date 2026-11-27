const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Alimento = require('../models/Alimento');
const Product = require('../models/Product');
const { protect } = require('../middleware/auth');

// Evita errores de regex con nombres que contengan caracteres especiales
const escapeRegex = str => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');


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

    const usuarios = await User.find(query);

    if (!usuarios || usuarios.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Restaurante no encontrado'
      });
    }

    const userIds = usuarios.map(u => u._id);

    const alimentos = await Alimento.find({ 
      userId: { $in: userIds }
    })
    .populate('productos.productoId', 'nombre precio categoria')
    .sort({ nombre: 1 });
    
    res.json({
      success: true,
      count: alimentos.length,
      data: alimentos
    });
  } catch (error) {
    console.error('❌ Error al obtener alimentos públicos:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener alimentos',
      error: error.message
    });
  }
});

// Obtener todos los alimentos del restaurante
router.get('/', protect, async (req, res) => {
  try {
    // ✅ FIX MULTI-TENANT: Filtrar SOLO por el admin principal del restaurante actual
    // NO usar req.userIdsRestaurante porque para Hub Meseros incluye admins de OTROS restaurantes
    const ownerId = req.mainAdminId || req.user._id;
    const alimentos = await Alimento.find({ 
      userId: ownerId 
    })
    .populate('productos.productoId', 'nombre categoria precio')
    .sort({ nombre: 1 });

    const alimentosLimpios = alimentos.map(alimento => {
      const obj = alimento.toObject();
      // ✅ ASEGURAR que stock y valor siempre existan
      obj.stock = typeof obj.stock === 'number' ? obj.stock : 0;
      obj.stockInicial = typeof obj.stockInicial === 'number' ? obj.stockInicial : obj.stock;
      obj.usado = typeof obj.usado === 'number'
        ? Math.max(0, obj.usado)
        : Math.max(0, obj.stockInicial - obj.stock);
      obj.valor = typeof obj.valor === 'number' ? obj.valor : 0;
      return obj;
    });

    res.json({
      success: true,
      count: alimentosLimpios.length,
      data: alimentosLimpios
    });
  } catch (error) {
    console.error('❌ Error al obtener alimentos:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener los alimentos',
      error: error.message
    });
  }
});

// Obtener un alimento por ID
router.get('/:id', protect, async (req, res) => {
  try {
    const alimento = await Alimento.findById(req.params.id)
      .populate('productos.productoId', 'nombre categoria');
    
    if (!alimento) {
      return res.status(404).json({
        success: false,
        message: 'Alimento no encontrado'
      });
    }

    // ✅ ASEGURAR que stock y valor existan
    const alimentoObj = alimento.toObject();
    alimentoObj.stock = typeof alimentoObj.stock === 'number' ? alimentoObj.stock : 0;
    alimentoObj.stockInicial = typeof alimentoObj.stockInicial === 'number' ? alimentoObj.stockInicial : alimentoObj.stock;
    alimentoObj.usado = typeof alimentoObj.usado === 'number'
      ? Math.max(0, alimentoObj.usado)
      : Math.max(0, alimentoObj.stockInicial - alimentoObj.stock);
    alimentoObj.valor = typeof alimentoObj.valor === 'number' ? alimentoObj.valor : 0;

    res.json({
      success: true,
      data: alimentoObj
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al obtener el alimento',
      error: error.message
    });
  }
});

// Crear un nuevo alimento (o vincular a uno existente si el nombre coincide)
router.post('/', protect, async (req, res) => {
  try {
    const { nombre, stock, valor, productos, medida } = req.body;

    // ✅ VALIDAR que stock y valor sean números válidos
    const stockNumero = Number(stock);
    const valorNumero = Number(valor);

    if (isNaN(stockNumero) || isNaN(valorNumero)) {
      return res.status(400).json({
        success: false,
        message: 'Stock y valor deben ser números válidos'
      });
    }

    // Validar campos obligatorios (productos ahora es opcional: permite crear
    // insumos de inventario que todavía no están asignados a ningún plato)
    if (!nombre) {
      return res.status(400).json({
        success: false,
        message: 'Faltan campos obligatorios. El nombre del insumo es requerido.'
      });
    }

    const productosList = Array.isArray(productos) ? productos : [];
    for (const p of productosList) {
      const cant = Number(p.cantidadRequerida);
      if (!p.productoId || isNaN(cant) || cant <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Cada plato necesita un insumo válido y una cantidad mayor a 0'
        });
      }
    }

    const nombreNorm = nombre.trim();
    const medidaNorm = (typeof medida === 'string' ? medida.trim() : '') || 'porcion';
    // ✅ USAR req.mainAdminId para centralizar propiedad del restaurante
    const ownerId = req.mainAdminId || req.user._id;

    // --- LÓGICA DE COMPARTIR INGREDIENTE ---
    // Buscar si ya existe un alimento con el mismo nombre para este restaurante
    let alimento = await Alimento.findOne({
      userId: ownerId,
      nombre: { $regex: new RegExp(`^${escapeRegex(nombreNorm)}$`, 'i') }
    });

    if (alimento) {
      // SI YA EXISTE: Vincular los nuevos productos al ingrediente existente
      for (const prod of productosList) {
        // Verificar si el producto ya está vinculado
        const prodExistente = alimento.productos.find(p => p.productoId.toString() === prod.productoId.toString());
        
        if (prodExistente) {
          // Si ya existe, actualizamos la cantidad requerida
          prodExistente.cantidadRequerida = Number(prod.cantidadRequerida);
        } else {
          // Si no existe, lo añadimos
          alimento.productos.push({
            productoId: prod.productoId,
            cantidadRequerida: Number(prod.cantidadRequerida)
          });
        }
      }
      
      // Opcionalmente actualizar stock y medida si se proporcionaron (prevalece lo último enviado)
      if (stock !== undefined) {
        alimento.stock = stockNumero;
        alimento.stockInicial = stockNumero;
        alimento.usado = 0;
      }
      if (medida) alimento.medida = medidaNorm;
      if (valor !== undefined) alimento.valor = valorNumero;

      await alimento.save();
      
      const alimentoCompleto = await Alimento.findById(alimento._id)
        .populate('productos.productoId', 'nombre categoria');

      return res.status(200).json({
        success: true,
        message: productosList.length ? 'Producto vinculado al ingrediente existente' : 'Insumo actualizado',
        data: alimentoCompleto
      });
    }

    // SI NO EXISTE: Crear nuevo alimento con el owner centralizado
    const alimentoData = {
      nombre: nombreNorm,
      stock: stockNumero,
      stockInicial: stockNumero,
      usado: 0,
      valor: valorNumero || 0,
      medida: medidaNorm,
      productos: productosList.map(p => ({
        productoId: p.productoId,
        cantidadRequerida: Number(p.cantidadRequerida)
      })),
      userId: ownerId
    };

    alimento = await Alimento.create(alimentoData);
    
    const alimentoCompleto = await Alimento.findById(alimento._id)
      .populate('productos.productoId', 'nombre categoria');

    res.status(201).json({
      success: true,
      message: 'Alimento creado exitosamente',
      data: alimentoCompleto
    });
  } catch (error) {
    console.error('❌ Error completo al crear alimento:', error);
    res.status(500).json({
      success: false,
      message: 'Error al crear el alimento',
      error: error.message
    });
  }
});

// Actualizar un alimento
router.put('/:id', protect, async (req, res) => {
  try {
    const { nombre, stock, valor, productos, medida } = req.body;

    // ✅ VALIDAR números si vienen en el body
    const updateData = {
      nombre: nombre ? nombre.trim() : undefined,
      stock: stock !== undefined ? Number(stock) : undefined,
      stockInicial: stock !== undefined ? Number(stock) : undefined,
      usado: stock !== undefined ? 0 : undefined,
      valor: valor !== undefined ? Number(valor) : undefined,
      medida: typeof medida === 'string' ? (medida.trim() || 'porcion') : undefined,
      productos: Array.isArray(productos) ? productos.map(p => ({
        productoId: p.productoId,
        cantidadRequerida: Number(p.cantidadRequerida)
      })) : undefined
    };

    // Remover undefined
    Object.keys(updateData).forEach(key => {
      if (updateData[key] === undefined) {
        delete updateData[key];
      }
    });

    // ✅ PREVENIR DUPLICADOS POR NOMBRE (ignore case) al actualizar
    if (updateData.nombre) {
      const ownerId = req.mainAdminId || req.user._id;
      const existeRecienRenombrado = await Alimento.findOne({
        userId: ownerId,
        nombre: { $regex: new RegExp(`^${escapeRegex(updateData.nombre)}$`, 'i') },
        _id: { $ne: req.params.id }
      });

      if (existeRecienRenombrado) {
        return res.status(400).json({
          success: false,
          message: 'Ya existe un ingrediente con ese nombre (posible duplicado por mayúsculas/minúsculas)'
        });
      }
    }

    const alimento = await Alimento.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true, runValidators: true }
    ).populate('productos.productoId', 'nombre categoria');

    if (!alimento) {
      return res.status(404).json({
        success: false,
        message: 'Alimento no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Alimento actualizado exitosamente',
      data: alimento
    });
  } catch (error) {
    console.error('❌ Error al actualizar:', error);
    res.status(400).json({
      success: false,
      message: 'Error al actualizar el alimento',
      error: error.message
    });
  }
});

// Eliminar un alimento
router.delete('/:id', protect, async (req, res) => {
  try {
    const alimento = await Alimento.findByIdAndDelete(req.params.id);

    if (!alimento) {
      return res.status(404).json({
        success: false,
        message: 'Alimento no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Alimento eliminado exitosamente',
      data: alimento
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al eliminar el alimento',
      error: error.message
    });
  }
});

// ✅ ASIGNAR INSUMOS A UN PLATO (reemplaza por completo las asignaciones previas)
router.post('/asignar', protect, async (req, res) => {
  try {
    const { productoId, items } = req.body;
    const ownerId = req.mainAdminId || req.user._id;
    const restaurantIds = req.userIdsRestaurante && req.userIdsRestaurante.length
      ? req.userIdsRestaurante
      : [ownerId];

    if (!productoId || !mongoose.isValidObjectId(productoId)) {
      return res.status(400).json({ success: false, message: 'El plato seleccionado no es válido' });
    }

    if (!Array.isArray(items)) {
      return res.status(400).json({ success: false, message: 'La lista de insumos debe ser un arreglo' });
    }

    // Validar que el plato pertenezca al restaurante
    const productoExiste = await Product.countDocuments({ _id: productoId, userId: { $in: restaurantIds } });
    if (!productoExiste) {
      return res.status(404).json({ success: false, message: 'El plato seleccionado no existe' });
    }

    // Normalizar y validar cada insumo
    const limpios = [];
    const vistos = new Set();
    for (const item of items) {
      const alimentoId = item && item.alimentoId;
      const cantidad = Number(item && item.cantidadRequerida);

      if (!alimentoId || !mongoose.isValidObjectId(alimentoId)) {
        return res.status(400).json({ success: false, message: 'Insumo inválido en la selección' });
      }
      if (isNaN(cantidad) || cantidad <= 0) {
        return res.status(400).json({ success: false, message: 'Cada cantidad debe ser un número mayor a 0' });
      }
      if (vistos.has(String(alimentoId))) continue;
      vistos.add(String(alimentoId));
      limpios.push({ alimentoId, cantidadRequerida: cantidad });
    }

    // Todos los insumos deben pertenecer a este restaurante
    if (limpios.length) {
      const ids = limpios.map(i => i.alimentoId);
      const encontrados = await Alimento.countDocuments({ _id: { $in: ids }, userId: ownerId });
      if (encontrados !== ids.length) {
        return res.status(404).json({ success: false, message: 'Algunos insumos ya no existen en el inventario' });
      }
    }

    // 1) Quitar este plato de TODOS los insumos (desasigna los no marcados)
    await Alimento.updateMany(
      { userId: ownerId, 'productos.productoId': productoId },
      { $pull: { productos: { productoId } } }
    );

    // 2) Registrar los insumos seleccionados con su cantidad
    if (limpios.length) {
      await Promise.all(limpios.map(i => Alimento.updateOne(
        { _id: i.alimentoId, userId: ownerId },
        { $push: { productos: { productoId, cantidadRequerida: i.cantidadRequerida } } }
      )));
    }

    res.json({
      success: true,
      message: limpios.length
        ? `${limpios.length} insumo(s) asignados al plato`
        : 'Se retiraron todos los insumos del plato',
      data: { asignados: limpios.length }
    });
  } catch (error) {
    console.error('❌ Error al asignar insumos:', error);
    res.status(500).json({
      success: false,
      message: 'Error al asignar los insumos',
      error: error.message
    });
  }
});

// ✅ RUTA PARA SINCRONIZAR/FUSIONAR DUPLICADOS
router.post('/sync-duplicates', protect, async (req, res) => {
  try {
    const ownerId = req.mainAdminId || req.user._id;

    // 1. Obtener todos los alimentos de este restaurante (SOLO del admin principal)
    const alimentos = await Alimento.find({ userId: ownerId });

    // 2. Agrupar por nombre (normalizado)
    const grupos = {};
    alimentos.forEach(a => {
      const nombreNorm = a.nombre.trim().toLowerCase();
      if (!grupos[nombreNorm]) grupos[nombreNorm] = [];
      grupos[nombreNorm].push(a);
    });

    let fusionados = 0;
    let documentosEliminados = 0;

    for (const nombre in grupos) {
      const docs = grupos[nombre];
      if (docs.length <= 1) continue;

      // Ordenar por fecha de actualización (el más reciente es el máster)
      docs.sort((a, b) => b.updatedAt - a.updatedAt);
      
      const master = docs[0];
      const duplicados = docs.slice(1);

      for (const dup of duplicados) {
        // Mover productos vinculados al máster si no están ya
        for (const pDup of dup.productos) {
          const productoIdDup = pDup.productoId?._id || pDup.productoId;
          if (!productoIdDup) continue;

          const existeEnMaster = master.productos.find(
            pm => {
              const productoIdMaster = pm.productoId?._id || pm.productoId;
              return productoIdMaster && productoIdMaster.toString() === productoIdDup.toString();
            }
          );
          
          if (!existeEnMaster) {
            master.productos.push(pDup);
          }
        }
        
        // Conservar el stock más alto o el del máster? 
        // El usuario quiere que "queden con el mismo stock", unificamos en el máster.
        
        await Alimento.findByIdAndDelete(dup._id);
        documentosEliminados++;
      }

      // Asegurar que el máster tenga el owner correcto (el admin principal)
      master.userId = ownerId;
      await master.save();
      fusionados++;
    }

    res.json({
      success: true,
      message: `Sincronización completada: ${fusionados} ingredientes unificados, ${documentosEliminados} duplicados eliminados.`,
      data: { fusionados, documentosEliminados }
    });
  } catch (error) {
    console.error('❌ Error en sincronización:', error);
    res.status(500).json({
      success: false,
      message: 'Error al sincronizar duplicados',
      error: error.message
    });
  }
});

module.exports = router;
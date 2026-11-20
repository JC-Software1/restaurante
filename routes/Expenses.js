const express = require('express');
const router = express.Router();
const Expense = require('../models/Expense');
const { protect } = require('../middleware/auth');
const { checkPermission } = require('../middleware/permissions');


// Obtener todos los gastos del restaurante
router.get('/', protect, checkPermission('verGastos'), async (req, res) => {
  try {
    const { month, page = 1, limit = 50, fechaDesde, fechaHasta } = req.query;
    
    const pageNum = parseInt(page) || 1;
    const limitNum = Math.min(parseInt(limit) || 50, 100);
    const skip = (pageNum - 1) * limitNum;

    let query = { userId: { $in: req.userIdsRestaurante } };

    // ✅ Reportes: rango de fechas explícito (prevalece sobre el atajo month)
    if (fechaDesde || fechaHasta) {
      const rango = {};
      if (fechaDesde) {
        const d = new Date(fechaDesde);
        if (!isNaN(d.getTime())) rango.$gte = d;
      }
      if (fechaHasta) {
        const d = new Date(fechaHasta);
        if (!isNaN(d.getTime())) rango.$lte = d;
      }
      if (rango.$gte || rango.$lte) query.fecha = rango;
    } else if (month) {
      const [year, monthNum] = month.split('-');
      const startDate = new Date(year, monthNum - 1, 1);
      const endDate = new Date(year, monthNum, 0, 23, 59, 59);
      
      query.fecha = {
        $gte: startDate,
        $lte: endDate
      };
    }

    const [expenses, total] = await Promise.all([
      Expense.find(query).sort({ fecha: -1 }).skip(skip).limit(limitNum).lean(),
      Expense.countDocuments(query)
    ]);
    
    res.json({
      success: true,
      count: expenses.length,
      total,
      page: pageNum,
      pages: Math.ceil(total / limitNum),
      data: expenses
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al obtener los gastos',
      error: error.message
    });
  }
});

// Obtener un gasto por ID
router.get('/:id', protect, async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    
    if (!expense) {
      return res.status(404).json({
        success: false,
        message: 'Gasto no encontrado'
      });
    }
    
    res.json({
      success: true,
      data: expense
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al obtener el gasto',
      error: error.message
    });
  }
});

// Crear un nuevo registro de gastos
// Crear un nuevo registro de gastos
router.post('/', protect, checkPermission('crearGastos'), async (req, res) => {
  try {
    // Parsear la fecha correctamente sin afectar la zona horaria
    const fechaParts = req.body.fecha.split('-');
    const fecha = new Date(fechaParts[0], fechaParts[1] - 1, fechaParts[2], 12, 0, 0);
    
    const expenseData = {
      ...req.body,
      fecha: fecha,
      userId: req.user._id
    };
    
    const expense = await Expense.create(expenseData);
    
    res.status(201).json({
      success: true,
      message: 'Gastos registrados exitosamente',
      data: expense
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: 'Error al crear el registro de gastos',
      error: error.message
    });
  }
});


// Actualizar un registro de gastos
// Actualizar un registro de gastos
router.put('/:id', protect, checkPermission('editarGastos'), async (req, res) => {
  try {
    // Parsear la fecha correctamente sin afectar la zona horaria
    let updateData = { ...req.body };
    
    if (req.body.fecha) {
      const fechaParts = req.body.fecha.split('-');
      updateData.fecha = new Date(fechaParts[0], fechaParts[1] - 1, fechaParts[2], 12, 0, 0);
    }
    
    const expense = await Expense.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true, runValidators: true }
    );
    
    if (!expense) {
      return res.status(404).json({
        success: false,
        message: 'Gasto no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Gastos actualizados exitosamente',
      data: expense
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: 'Error al actualizar los gastos',
      error: error.message
    });
  }
});

// Eliminar un registro de gastos
router.delete('/:id', protect, checkPermission('eliminarGastos'), async (req, res) => {
  try {
    const expense = await Expense.findByIdAndDelete(req.params.id);
    
    if (!expense) {
      return res.status(404).json({
        success: false,
        message: 'Gasto no encontrado'
      });
    }

    res.json({
      success: true,
      message: 'Gastos eliminados exitosamente',
      data: expense
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al eliminar los gastos',
      error: error.message
    });
  }
});

router.get('/stats/summary', protect, async (req, res) => {
  try {
    // Acepta startDate/endDate o fechaDesde/fechaHasta (mismos nombres que GET /)
    const { startDate, endDate, fechaDesde, fechaHasta } = req.query;
    const desde = startDate || fechaDesde;
    const fin = endDate || fechaHasta;
    
    const query = { userId: { $in: req.userIdsRestaurante } };
    
    if (desde || fin) {
      const rango = {};
      if (desde) {
        const d = new Date(desde);
        if (!isNaN(d.getTime())) rango.$gte = d;
      }
      if (fin) {
        const d = new Date(fin);
        if (!isNaN(d.getTime())) rango.$lte = d;
      }
      if (rango.$gte || rango.$lte) query.fecha = rango;
    }

    // Dos facetas: registros (sin unwind, para montos por registro) y
    // detalle gasto a gasto (para sumas de montos/método de pago)
    const result = await Expense.aggregate([
      { $match: query },
      {
        $facet: {
          registros: [
            {
              $group: {
                _id: null,
                totalRegistros: { $sum: 1 },
                montoTotal: { $sum: '$total' }
              }
            }
          ],
          detalle: [
            { $unwind: { path: '$gastos', preserveNullAndEmptyArrays: true } },
            {
              $group: {
                _id: null,
                totalGastos: { $sum: { $ifNull: ['$gastos.monto', 0] } },
                cantidadGastos: { $sum: { $cond: [{ $ifNull: ['$gastos', false] }, 1, 0] } },
                totalTransferencias: {
                  $sum: {
                    $cond: [
                      { $eq: ['$gastos.metodoPago', 'transferencia'] },
                      { $ifNull: ['$gastos.monto', 0] },
                      0
                    ]
                  }
                },
                cantidadTransferencias: {
                  $sum: { $cond: [{ $eq: ['$gastos.metodoPago', 'transferencia'] }, 1, 0] }
                }
              }
            }
          ]
        }
      }
    ]);

    const registros = (result[0] && result[0].registros && result[0].registros[0]) ||
      { totalRegistros: 0, montoTotal: 0 };
    const detalle = (result[0] && result[0].detalle && result[0].detalle[0]) ||
      { totalGastos: 0, cantidadGastos: 0, totalTransferencias: 0, cantidadTransferencias: 0 };

    const totalRegistros = registros.totalRegistros || 0;
    const montoTotal = registros.montoTotal || 0;
    const totalGastos = detalle.totalGastos || 0;
    const cantidadGastos = detalle.cantidadGastos || 0;

    res.json({
      success: true,
      data: {
        // Campos nuevos (los consume la página de gastos)
        totalRegistros,
        totalGastosCount: cantidadGastos,
        montoTotal,
        totalTransferencias: detalle.totalTransferencias || 0,
        totalTransferenciasCount: detalle.cantidadTransferencias || 0,
        // Campos originales (compatibilidad con consumidores existentes)
        totalGastos,
        cantidadRegistros: totalRegistros,
        cantidadGastos,
        promedioporRegistro: totalRegistros > 0 ? totalGastos / totalRegistros : 0
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error al obtener el resumen',
      error: error.message
    });
  }
});

module.exports = router;
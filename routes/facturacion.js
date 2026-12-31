const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const Order = require('../models/order');
const Product = require('../models/Product');
const User = require('../models/User');
const { emitirFactura, emitirPos } = require('../services/matiasApi');
const axios = require('axios'); // For downloading files

const EMISOR_SELECT = 'nombreRestaurante nitRestaurante matiasConfig.activo matiasConfig.nombreEmpresa matiasConfig.nit matiasConfig.dv matiasConfig.direccion matiasConfig.telefono matiasConfig.email matiasConfig.resolutionNumber matiasConfig.prefix matiasConfig.logoUrl';

function buildEmisorInfo(admin) {
    if (!admin) return {};
    const mc = admin.matiasConfig || {};
    return {
        nombreEmpresa: mc.nombreEmpresa || admin.nombreRestaurante || 'RESTAURANTE',
        nombreRestaurante: admin.nombreRestaurante || mc.nombreEmpresa || 'RESTAURANTE',
        nit: mc.nit || admin.nitRestaurante || '',
        dv: mc.dv || '',
        direccion: mc.direccion || '',
        telefono: mc.telefono || '',
        email: mc.email || '',
        resolutionNumber: mc.resolutionNumber || '',
        prefix: mc.prefix || '',
        logoUrl: mc.logoUrl || ''
    };
}

function buildOrderSnapshot(order, metodoPagoOverride) {
    return {
        _id: order._id,
        mesa: order.mesa || '',
        total: Number(order.total || 0),
        metodoPago: metodoPagoOverride || order.metodoPago || '',
        createdAt: order.createdAt,
        clienteNombre: order.clienteNombre || '',
        clienteCcNit: order.clienteCcNit || '',
        clienteEmail: order.clienteEmail || '',
        items: Array.isArray(order.items) ? order.items.map(item => ({
            nombreProducto: (item.producto && item.producto.nombre) || item.nombreProducto || 'Producto',
            cantidad: Number(item.cantidad || 1),
            precio: Number(item.precio || 0)
        })) : [],
        facturaElectronica: order.facturaElectronica || null
    };
}

// 1. Emitir factura (Electrónica o POS)
router.post('/emitir', protect, async (req, res) => {
    try {
        const { orderId, tipo, clienteNombre, clienteCcNit, clienteEmail, metodoPago } = req.body; // tipo: 'electronica' o 'pos'
        
        const query = { _id: orderId };
        if (req.userIdsRestaurante && req.userIdsRestaurante.length > 0) {
            query.userId = { $in: req.userIdsRestaurante };
        } else {
            query.userId = req.user._id;
        }

        const order = await Order.findOne(query).populate('items.producto');
        if (!order) {
            return res.status(404).json({ success: false, message: 'Pedido no encontrado' });
        }

        const adminId = req.mainAdminId || req.user._id;
        const admin = await User.findById(adminId).select(EMISOR_SELECT).lean();
        const emisor = buildEmisorInfo(admin);

        // ── GUARDIA DE IDEMPOTENCIA ──────────────────────────────────────
        // Si la factura ya fue procesada, devolver la data guardada sin
        // volver a llamar a la API (evita error "ya se encuentra validado")
        if (order.facturaElectronica && order.facturaElectronica.estado === 'PROCESADA') {
            const fe = order.facturaElectronica;
            console.log(`ℹ️  Factura ${fe.numero} ya estaba procesada para orden ${orderId}, retornando datos guardados.`);
            return res.json({
                success: true,
                alreadyEmitted: true,
                message: `La factura ${fe.numero} ya fue emitida y validada anteriormente.`,
                numero: fe.numero,
                tipo: fe.tipo || null,
                cufe: fe.cufe,
                dianUrl: fe.dianUrl,
                qrUrl: fe.qrUrl,
                fechaEmision: fe.fechaEmision,
                clienteNombre: order.clienteNombre || null,
                clienteCcNit: order.clienteCcNit || null,
                clienteEmail: order.clienteEmail || null,
                emisor,
                order: buildOrderSnapshot(order)
            });
        }
        // ────────────────────────────────────────────────────────────────

        // Actualizar datos del cliente si se enviaron
        if (clienteNombre) order.clienteNombre = clienteNombre.trim();
        if (clienteCcNit) order.clienteCcNit = clienteCcNit.trim();
        if (clienteEmail) order.clienteEmail = clienteEmail.trim();
        await order.save();

        const metodoPagoFactura = ['efectivo', 'transferencia', 'mixto'].includes(metodoPago)
            ? metodoPago
            : order.metodoPago;
        const orderParaEmitir = Object.assign(order.toObject(), { metodoPago: metodoPagoFactura });

        let result;
        if (tipo === 'electronica') {
            result = await emitirFactura(orderParaEmitir, adminId);
        } else if (tipo === 'pos') {
            result = await emitirPos(orderParaEmitir, adminId);
        } else {
            return res.status(400).json({ success: false, message: 'Tipo de documento no válido' });
        }


        if (result.success) {
            // Guardar info de factura en el pedido
            const resData = result.data || {};
            const docData = resData.document || resData.data || resData || {};
            const qrObj = resData.qr || docData.qr || {};
            let qrDian = qrObj.qrDian || docData.qrDian || '';
            let cufe = docData.cufe || docData.XmlDocumentKey || docData.document_key || docData.cude || null;
            if (!cufe && qrDian && qrDian.includes('documentkey=')) {
                cufe = qrDian.split('documentkey=')[1].split('&')[0];
            }
            if (!qrDian && cufe) {
                qrDian = `https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=${cufe}`;
            }

            const fechaEmision = new Date();
            order.facturaElectronica = {
                uuid: docData.uuid || docData.id || null, 
                cufe: cufe,
                numero: result.numero,
                tipo: tipo === 'pos' ? 'pos' : 'electronica',
                estado: 'PROCESADA',
                fechaEmision,
                qrUrl: qrObj.url || null,
                dianUrl: qrDian || null
            };
            await order.save();

            res.json({
                success: true,
                message: 'Documento emitido con éxito',
                numero: result.numero,
                tipo: order.facturaElectronica.tipo,
                cufe: cufe,
                dianUrl: qrDian || null,
                qrUrl: qrObj.url || null,
                fechaEmision,
                clienteNombre: order.clienteNombre || null,
                clienteCcNit: order.clienteCcNit || null,
                clienteEmail: order.clienteEmail || null,
                emisor,
                order: buildOrderSnapshot(order, metodoPagoFactura),
                data: result.data
            });
        }
    } catch (error) {
        console.error('Error al emitir factura:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error al emitir la factura'
        });
    }
});

// 2. Estado de facturación electrónica (para mostrar/ocultar opciones en frontend)
router.get('/status', protect, async (req, res) => {
    try {
        const adminId = req.mainAdminId || req.user._id;
        const admin = await User.findById(adminId).select(EMISOR_SELECT).lean();
        const activo = !!(admin && admin.matiasConfig && admin.matiasConfig.activo);
        res.json({
            success: true,
            data: {
                facturacionElectronicaActiva: activo,
                emisor: buildEmisorInfo(admin)
            }
        });
    } catch (error) {
        console.error('Error al obtener estado de facturación:', error);
        // Ante error, asumimos desactivada (solo se muestra POS)
        res.json({ success: true, data: { facturacionElectronicaActiva: false, emisor: {} } });
    }
});

// 3. Historial de facturas emitidas
router.get('/historial', protect, async (req, res) => {
    try {
        const query = { 'facturaElectronica.estado': { $ne: null } };
        if (req.userIdsRestaurante && req.userIdsRestaurante.length > 0) {
            query.userId = { $in: req.userIdsRestaurante };
        } else {
            query.userId = req.user._id;
        }

        const facturas = await Order.find(query)
            .select('mesa total clienteNombre clienteCcNit clienteEmail facturaElectronica createdAt metodoPago')
            .sort({ 'facturaElectronica.fechaEmision': -1 })
            .limit(200);

        res.json({ success: true, facturas });
    } catch (error) {
        console.error('Error al obtener historial de facturas:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// 4. Editar fecha de la factura (solo afecta el historial y la reimpresión POS; no altera createdAt ni el XML DIAN)
router.patch('/:orderId/fecha', protect, async (req, res) => {
    try {
        const { orderId } = req.params;
        const mongoose = require('mongoose');
        if (!mongoose.Types.ObjectId.isValid(orderId)) {
            return res.status(400).json({ success: false, message: 'ID de factura inválido' });
        }

        const query = { _id: orderId };
        if (req.user && req.user.rol === 'superadmin') {
            // Superadmin puede editar cualquier factura
        } else if (req.userIdsRestaurante && req.userIdsRestaurante.length > 0) {
            query.userId = { $in: req.userIdsRestaurante };
        } else {
            query.userId = req.user._id;
        }

        const order = await Order.findOne(query);
        if (!order) {
            return res.status(404).json({ success: false, message: 'Factura no encontrada' });
        }

        const { fecha } = req.body || {};
        if (fecha === null || fecha === undefined || fecha === '') {
            order.fechaFactura = null;
        } else {
            const nuevaFecha = new Date(fecha);
            if (Number.isNaN(nuevaFecha.getTime())) {
                return res.status(400).json({ success: false, message: 'La fecha enviada no es válida' });
            }
            const anio = nuevaFecha.getUTCFullYear();
            if (anio < 2000 || anio > 2100) {
                return res.status(400).json({ success: false, message: 'La fecha debe estar entre los años 2000 y 2100' });
            }
            order.fechaFactura = nuevaFecha;
        }

        await order.save();

        const fechaOriginal = order.facturaElectronica && order.facturaElectronica.fechaEmision
            ? order.facturaElectronica.fechaEmision
            : order.createdAt;

        res.json({
            success: true,
            message: order.fechaFactura ? 'Fecha de la factura actualizada' : 'Se restableció la fecha original',
            data: {
                _id: order._id,
                fechaFactura: order.fechaFactura,
                fechaEfectiva: order.fechaFactura || fechaOriginal
            }
        });
    } catch (error) {
        console.error('Error al editar fecha de factura:', error);
        res.status(500).json({ success: false, message: error.message || 'Error al actualizar la fecha' });
    }
});

module.exports = router;


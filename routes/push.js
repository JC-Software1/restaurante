const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const PushToken = require('../models/PushToken');
const User = require('../models/User');

// Registrar token push (clientes con mesa o personal autenticado)
router.post('/register', async (req, res) => {
    try {
        const { token, mesa, restaurante, sede, userId, rol, pagina } = req.body;
        const tieneMesa = !!(mesa && String(mesa).trim());
        const tieneUsuario = !!(userId && String(userId).trim());

        if (!token || !restaurante || (!tieneMesa && !tieneUsuario)) {
            return res.status(400).json({
                success: false,
                message: 'Token, restaurante y mesa o userId son requeridos'
            });
        }

        const rolesPermitidos = ['cliente', 'mesero', 'cajero', 'cocina', 'admin', 'superadmin'];
        const rolFinal = rolesPermitidos.includes(rol) ? rol : (tieneUsuario ? 'mesero' : 'cliente');
        const mesaFinal = tieneMesa ? String(mesa).trim() : '';
        const paginaFinal = pagina ? String(pagina).trim() : (tieneUsuario ? 'pedidos.html' : 'seguimiento.html');

        // Buscar si el token ya existe
        let pushToken = await PushToken.findOne({ token });

        if (pushToken) {
            pushToken.mesa = mesaFinal;
            pushToken.userId = tieneUsuario ? userId : null;
            pushToken.rol = rolFinal;
            pushToken.pagina = paginaFinal;
            pushToken.restaurante = String(restaurante).trim();
            pushToken.sede = sede || null;
            pushToken.active = true;
            pushToken.lastUsed = new Date();
            if (!mesaFinal) pushToken.mesaNormalizada = '';
            await pushToken.save();

            console.log('✅ Token actualizado:', tieneUsuario ? `usuario ${userId} (${rolFinal})` : `mesa ${mesaFinal}`);
        } else {
            pushToken = await PushToken.create({
                token,
                mesa: mesaFinal,
                userId: tieneUsuario ? userId : null,
                rol: rolFinal,
                pagina: paginaFinal,
                restaurante: String(restaurante).trim(),
                sede: sede || null
            });

            console.log('✅ Nuevo token registrado:', tieneUsuario ? `usuario ${userId} (${rolFinal})` : `mesa ${mesaFinal}`);
        }

        res.json({
            success: true,
            message: 'Token registrado exitosamente',
            data: {
                id: pushToken._id,
                mesa: pushToken.mesa,
                userId: pushToken.userId,
                rol: pushToken.rol,
                restaurante: pushToken.restaurante
            }
        });
    } catch (error) {
        console.error('❌ Error registrando token:', error);
        res.status(500).json({
            success: false,
            message: 'Error al registrar token',
            error: error.message
        });
    }
});

// Prueba de notificación (para verificar que llegan)
router.post('/test', async (req, res) => {
    try {
        const { token } = req.body;
        const { sendPushNotification } = require('../services/pushNotification');

        if (!token) {
            return res.status(400).json({
                success: false,
                message: 'Token es requerido'
            });
        }

        const result = await sendPushNotification(
            token,
            '🔔 Prueba de Notificación',
            'Si ves esto, las notificaciones funcionan correctamente.',
            { emoji: '🚀' }
        );

        res.json({
            success: result.success,
            message: result.success ? 'Notificación de prueba enviada' : 'Error enviando notificación',
            details: result
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error en prueba de notificación',
            error: error.message
        });
    }
});

// Eliminar token (cuando el usuario revoca permisos o cierra sesión)
async function unregisterHandler(req, res) {
    try {
        const { token } = req.body || {};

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
}

router.delete('/unregister', unregisterHandler);
router.post('/unregister', unregisterHandler);

router.post('/notificar-usuario', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ success: false, message: 'No autorizado' });
        }

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
        );
        const superadmin = await User.findById(decoded.id || decoded.userId);
        if (!superadmin || superadmin.rol !== 'superadmin') {
            return res.status(403).json({ success: false, message: 'Solo el superadministrador puede enviar notificaciones' });
        }

        const { userId, titulo, mensaje } = req.body || {};
        const tituloLimpio = typeof titulo === 'string' ? titulo.trim() : '';
        const mensajeLimpio = typeof mensaje === 'string' ? mensaje.trim() : '';

        if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ success: false, message: 'Usuario inválido' });
        }
        if (!tituloLimpio || !mensajeLimpio) {
            return res.status(400).json({ success: false, message: 'El título y el mensaje son obligatorios' });
        }
        if (tituloLimpio.length > 100 || mensajeLimpio.length > 1000) {
            return res.status(400).json({ success: false, message: 'El título o el mensaje exceden el límite permitido' });
        }

        const destinatario = await User.findById(userId).select('_id nombre email');
        if (!destinatario) {
            return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
        }

        const tokens = await PushToken.find({ userId: destinatario._id, active: true });
        if (tokens.length === 0) {
            return res.json({
                success: false,
                enviados: 0,
                total: 0,
                message: `${destinatario.nombre || 'El usuario'} no tiene dispositivos con notificaciones activadas`
            });
        }

        const { sendPushNotification } = require('../services/pushNotification');
        let enviados = 0;

        for (const tokenDoc of tokens) {
            const pagina = tokenDoc.pagina ? String(tokenDoc.pagina).trim() : '';
            const clickAction = pagina
                ? (pagina.startsWith('/') ? pagina : `/${pagina}`)
                : '/pedidos.html';

            const result = await sendPushNotification(
                tokenDoc.token,
                tituloLimpio,
                mensajeLimpio,
                {
                    emoji: '📢',
                    estado: 'notificacion_admin',
                    notificacionId: tokenDoc._id ? String(tokenDoc._id) : '',
                    click_action: clickAction
                }
            );

            if (result.success) enviados++;
            tokenDoc.lastUsed = new Date();
            await tokenDoc.save();
        }

        return res.json({
            success: enviados > 0,
            enviados,
            total: tokens.length,
            message: enviados > 0
                ? `Notificación enviada a ${enviados} de ${tokens.length} dispositivo${tokens.length === 1 ? '' : 's'} de ${destinatario.nombre || 'el usuario'}`
                : 'No se pudo entregar la notificación a ningún dispositivo'
        });
    } catch (error) {
        console.error('❌ Error enviando notificación a usuario:', error);
        return res.status(error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError' ? 401 : 500).json({
            success: false,
            message: error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError'
                ? 'Token inválido'
                : 'Error al enviar la notificación'
        });
    }
});

module.exports = router;

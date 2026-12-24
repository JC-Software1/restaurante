const express = require('express');
const router = express.Router();
const PushToken = require('../models/PushToken');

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

module.exports = router;

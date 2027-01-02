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

async function verificarSuperadmin(req) {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return { status: 401, message: 'No autorizado' };

    const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET || 'secreto-super-seguro-cambiar-en-produccion'
    );
    const superadmin = await User.findById(decoded.id || decoded.userId);
    if (!superadmin || superadmin.rol !== 'superadmin') {
        return { status: 403, message: 'Solo el superadministrador puede enviar notificaciones' };
    }
    return { superadmin };
}

function validarContenidoNotificacion(body) {
    const titulo = typeof body?.titulo === 'string' ? body.titulo.trim() : '';
    const mensaje = typeof body?.mensaje === 'string' ? body.mensaje.trim() : '';
    if (!titulo || !mensaje) {
        return { error: 'El título y el mensaje son obligatorios' };
    }
    if (titulo.length > 100 || mensaje.length > 1000) {
        return { error: 'El título o el mensaje exceden el límite permitido' };
    }
    return { titulo, mensaje };
}

async function enviarNotificacionATokens(tokens, titulo, mensaje) {
    const { sendPushNotification } = require('../services/pushNotification');
    let enviados = 0;

    for (const tokenDoc of tokens) {
        const pagina = tokenDoc.pagina ? String(tokenDoc.pagina).trim() : '';
        const clickAction = pagina
            ? (pagina.startsWith('/') ? pagina : `/${pagina}`)
            : '/pedidos.html';

        const result = await sendPushNotification(
            tokenDoc.token,
            titulo,
            mensaje,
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

    return enviados;
}

function responderErrorNotificacion(res, error, etiqueta) {
    console.error(`❌ Error ${etiqueta}:`, error);
    const tokenInvalido = error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError';
    return res.status(tokenInvalido ? 401 : 500).json({
        success: false,
        message: tokenInvalido ? 'Token inválido' : 'Error al enviar la notificación'
    });
}

router.post('/notificar-usuario', async (req, res) => {
    try {
        const auth = await verificarSuperadmin(req);
        if (auth.message) return res.status(auth.status).json({ success: false, message: auth.message });

        const { userId } = req.body || {};
        if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ success: false, message: 'Usuario inválido' });
        }

        const contenido = validarContenidoNotificacion(req.body);
        if (contenido.error) return res.status(400).json({ success: false, message: contenido.error });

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

        const enviados = await enviarNotificacionATokens(tokens, contenido.titulo, contenido.mensaje);

        return res.json({
            success: enviados > 0,
            enviados,
            total: tokens.length,
            message: enviados > 0
                ? `Notificación enviada a ${enviados} de ${tokens.length} dispositivo${tokens.length === 1 ? '' : 's'} de ${destinatario.nombre || 'el usuario'}`
                : 'No se pudo entregar la notificación a ningún dispositivo'
        });
    } catch (error) {
        return responderErrorNotificacion(res, error, 'enviando notificación a usuario');
    }
});

router.post('/notificar-todos', async (req, res) => {
    try {
        const auth = await verificarSuperadmin(req);
        if (auth.message) return res.status(auth.status).json({ success: false, message: auth.message });

        const contenido = validarContenidoNotificacion(req.body);
        if (contenido.error) return res.status(400).json({ success: false, message: contenido.error });

        const usuarios = await User.find({ esDemo: { $ne: true } }).select('_id');
        const userIds = usuarios.map(u => u._id);
        const tokens = userIds.length
            ? await PushToken.find({ userId: { $in: userIds }, active: true })
            : [];

        if (tokens.length === 0) {
            return res.json({
                success: false,
                enviados: 0,
                total: 0,
                usuariosAlcanzados: 0,
                message: 'No hay usuarios con dispositivos y notificaciones activadas'
            });
        }

        const enviados = await enviarNotificacionATokens(tokens, contenido.titulo, contenido.mensaje);
        const usuariosAlcanzados = new Set(
            tokens.filter(t => t.userId).map(t => String(t.userId))
        ).size;

        return res.json({
            success: enviados > 0,
            enviados,
            total: tokens.length,
            usuariosAlcanzados,
            message: enviados > 0
                ? `Notificación enviada a ${enviados} de ${tokens.length} dispositivo${tokens.length === 1 ? '' : 's'} (${usuariosAlcanzados} usuario${usuariosAlcanzados === 1 ? '' : 's'})`
                : 'No se pudo entregar la notificación a ningún dispositivo'
        });
    } catch (error) {
        return responderErrorNotificacion(res, error, 'enviando notificación a todos');
    }
});

module.exports = router;

const admin = require('firebase-admin');

// Inicializar Firebase Admin (solo una vez)
let firebaseInitialized = false;

function initializeFirebase() {
    if (firebaseInitialized) return;

    try {
        // 1️⃣ Intentar cargar desde archivo JSON (más fácil)
        try {
            const serviceAccount = require('../service-account.json');
            admin.initializeApp({
                credential: admin.credential.cert(serviceAccount)
            });
            firebaseInitialized = true;
            console.log('✅ Firebase Admin inicializado desde service-account.json');
            return;
        } catch (e) {
            console.log('ℹ️ No se encontró service-account.json, intentando variables de entorno...');
        }

        // 2️⃣ Intentar cargar desde variables de entorno
        if (process.env.FIREBASE_PRIVATE_KEY) {
            let privateKey = process.env.FIREBASE_PRIVATE_KEY;

            // 🛠️ 1. Reemplazar \n literales por saltos de línea reales
            privateKey = privateKey.replace(/\\n/g, '\n');

            // 🛠️ 2. Eliminar comillas dobles al inicio y final (común en Render/enviromments)
            if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
                privateKey = privateKey.slice(1, -1);
            }

            // 🛠️ 3. Eliminar comillas simples
            if (privateKey.startsWith("'") && privateKey.endsWith("'")) {
                privateKey = privateKey.slice(1, -1);
            }

            const serviceAccount = {
                projectId: process.env.FIREBASE_PROJECT_ID,
                clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
                privateKey: privateKey
            };

            admin.initializeApp({
                credential: admin.credential.cert(serviceAccount)
            });

            firebaseInitialized = true;
            console.log('✅ Firebase Admin inicializado desde .env');
        } else {
            console.error('❌ No se encontraron credenciales de Firebase (ni JSON ni .env)');
        }
    } catch (error) {
        console.error('❌ Error inicializando Firebase Admin:', error);
    }
}

/**
 * Envía una notificación push a un token específico
 * ✅ Usa DATA-ONLY messages para máxima compatibilidad con Android heads-up
 * @param {string} token - Token FCM del dispositivo
 * @param {string} titulo - Título de la notificación
 * @param {string} mensaje - Cuerpo de la notificación
 * @param {object} data - Datos adicionales
 */
async function sendPushNotification(token, titulo, mensaje, data = {}) {
    if (!firebaseInitialized) {
        initializeFirebase();
    }

    if (!token) {
        console.log('⚠️ No hay token para enviar notificación');
        return { success: false, error: 'No token provided' };
    }

    if (!firebaseInitialized) {
        initializeFirebase();
    }
    if (!firebaseInitialized) {
        console.warn('⚠️ Firebase Admin no configurado; no se envía push');
        return { success: false, error: 'Firebase Admin no configurado' };
    }

    const clickAction = data.click_action || '/seguimiento.html';
    const ttlSegundos = Math.max(1, Math.min(3600, Math.round((data.ttl || 60000) / 1000)));
    const datosLimpios = {};
    Object.entries(data).forEach(([clave, valor]) => {
        if (valor !== undefined && valor !== null) datosLimpios[clave] = String(valor);
    });

    // ✅ DATA-ONLY MESSAGE - El service worker siempre lo maneja
    const message = {
        token: token,
        data: {
            ...datosLimpios,
            title: titulo,
            body: mensaje,
            emoji: data.emoji || '📋',
            estado: data.estado || '',
            mesa: data.mesa || '',
            restaurante: data.restaurante || '',
            timestamp: Date.now().toString(),
            click_action: clickAction
        },
        android: {
            priority: 'high',
            ttl: ttlSegundos * 1000
        },
        webpush: {
            headers: {
                'Urgency': 'high',
                'TTL': String(ttlSegundos)
            },
            fcmOptions: {
                link: clickAction
            }
        }
    };

    try {
        const response = await admin.messaging().send(message);
        console.log('✅ Push DATA-ONLY enviado:', response);
        return { success: true, messageId: response };
    } catch (error) {
        console.error('❌ Error enviando push:', error);

        // Si el token es inválido, marcarlo como inactivo
        if (error.code === 'messaging/registration-token-not-registered' ||
            error.code === 'messaging/invalid-registration-token') {
            const PushToken = require('../models/PushToken');
            await PushToken.findOneAndUpdate({ token }, { active: false });
            console.log('🗑️ Token inválido marcado como inactivo');
        }

        return { success: false, error: error.message };
    }
}

/**
 * Envía notificación a todos los dispositivos de una mesa
 * @param {string} mesa - Número de mesa
 * @param {string} restaurante - Nombre del restaurante
 * @param {string} estado - Nuevo estado del pedido
 */
async function notifyOrderStatusChange(mesa, restaurante, estado) {
    const PushToken = require('../models/PushToken');

    // Normalizar mesa para búsqueda
    const mesaNormalizada = mesa
        .toString()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

    // Buscar tokens activos para esta mesa y restaurante
    const tokens = await PushToken.find({
        mesaNormalizada: mesaNormalizada,
        restaurante: restaurante,
        active: true
    });

    if (tokens.length === 0) {
        console.log('⚠️ No hay tokens registrados para mesa:', mesa, 'restaurante:', restaurante);
        return { success: true, sent: 0 };
    }

    // Mapeo de estados a mensajes con emoji
    const estadoInfo = {
        'pendiente': { emoji: '⏳', titulo: 'Pedido Recibido', mensaje: 'Tu pedido ha sido recibido y será procesado pronto' },
        'preparando': { emoji: '👨‍🍳', titulo: '¡Preparando tu Pedido!', mensaje: 'Nuestro chef está preparando tu orden con mucho cariño' },
        'listo': { emoji: '✅', titulo: '¡Pedido Listo!', mensaje: '¡Tu pedido está listo para ser servido!' },
        'entregado': { emoji: '🎉', titulo: '¡Buen Provecho!', mensaje: 'Disfruta tu comida. ¡Gracias por preferirnos!' }
    };

    const info = estadoInfo[estado] || { emoji: '📋', titulo: 'Actualización', mensaje: `Estado: ${estado}` };

    // Enviar a todos los tokens
    let sent = 0;
    for (const tokenDoc of tokens) {
        const result = await sendPushNotification(
            tokenDoc.token,
            info.titulo,
            info.mensaje,
            { estado, mesa, restaurante, emoji: info.emoji }
        );

        if (result.success) sent++;

        // Actualizar última vez usado
        tokenDoc.lastUsed = new Date();
        await tokenDoc.save();
    }

    console.log(`✅ Notificaciones DATA-ONLY enviadas: ${sent}/${tokens.length} para mesa ${mesa}`);
    return { success: true, sent, total: tokens.length };
}

function escapeRegex(value) {
    return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Envía notificación de solicitud de mesa al personal (admin, mesero, cajero, cocina)
 * @param {object} solicitud - Objeto con tipo, mesa, restaurante, sede, etc.
 */
async function notificarSolicitudMesa(solicitud) {
    if (!solicitud || !solicitud.restaurante || !solicitud.mesa || !solicitud.tipo) {
        console.error('❌ Parámetros inválidos para notificarSolicitudMesa');
        return { success: false, error: 'Parámetros inválidos' };
    }

    const User = require('../models/User');
    const PushToken = require('../models/PushToken');
    const restauranteLimpio = String(solicitud.restaurante).trim();
    const tipo = solicitud.tipo;

    // Buscar usuarios del restaurante según el tipo de solicitud
    const filter = {
        nombreRestaurante: new RegExp(`^${escapeRegex(restauranteLimpio)}$`, 'i'),
        activo: true
    };
    if (solicitud.sede) filter.sede = solicitud.sede;

    const rolesDestino = tipo === 'pedir_cuenta'
        ? ['cajero', 'admin']
        : ['mesero', 'cajero', 'admin'];

    const usuariosDestino = await User.find({
        ...filter,
        rol: { $in: rolesDestino }
    }).select('_id rol nombre');

    let tokens = [];
    if (usuariosDestino.length > 0) {
        const usuarioIds = usuariosDestino.map(u => u._id);
        tokens = await PushToken.find({
            userId: { $in: usuarioIds },
            active: true
        });
    }

    // En pedir_cuenta, incluir también dispositivos registrados en cocina.html del mismo restaurante
    if (tipo === 'pedir_cuenta') {
        const todosRest = await User.find(filter).select('_id');
        const todosIds = todosRest.map(u => u._id);
        if (todosIds.length > 0) {
            const cocinaTokens = await PushToken.find({
                userId: { $in: todosIds },
                active: true,
                pagina: 'cocina.html'
            });
            const seen = new Set(tokens.map(t => t.token));
            cocinaTokens.forEach(ct => {
                if (!seen.has(ct.token)) {
                    tokens.push(ct);
                    seen.add(ct.token);
                }
            });
        }
    }

    if (!tokens || tokens.length === 0) {
        console.log('⚠️ No hay tokens de push activos para personal');
        return { success: false, error: 'No hay tokens de push activos' };
    }

    // Construir payload de notificación según tipo
    let emoji, titulo, cuerpo, defaultClick;

    if (tipo === 'llamar_mesero') {
        emoji = '🔔';
        titulo = `Mesa ${solicitud.mesa} te está necesitando`;
        cuerpo = `La mesa ${solicitud.mesa} te está necesitando`;
        defaultClick = '/pedidos.html';
    } else if (tipo === 'pedir_cuenta') {
        emoji = '🧾';
        titulo = `Mesa ${solicitud.mesa} pide la cuenta`;
        cuerpo = `La mesa ${solicitud.mesa} está pidiendo la cuenta`;
        defaultClick = '/pedidos.html';
    } else {
        console.error('❌ Tipo de solicitud no soportado:', tipo);
        return { success: false, error: 'Tipo de solicitud no soportado' };
    }

    // Enviar a todos los tokens encontrados
    let sent = 0;
    for (const tokenDoc of tokens) {
        const clickAccion = (tipo === 'pedir_cuenta' && tokenDoc.pagina === 'cocina.html')
            ? '/cocina.html'
            : defaultClick;

        const result = await sendPushNotification(tokenDoc.token, titulo, cuerpo, {
            ...solicitud,
            solicitudId: solicitud.solicitudId ? String(solicitud.solicitudId) : '',
            emoji,
            estado: 'solicitud_mesa',
            tipo_solicitud: tipo,
            click_action: clickAccion
        });

        if (result.success) sent++;
        if (tokenDoc.token) {
            tokenDoc.lastUsed = new Date();
            await tokenDoc.save();
        }
    }

    console.log(`✅ Notificaciones de solicitud de mesa enviadas: ${sent}/${tokens.length} para mesa ${solicitud.mesa} (${tipo})`);
    return { success: true, sent, total: tokens.length };
}

/**
 * Envía notificación push FCM al personal del restaurante cuando llega un nuevo pedido
 * @param {object} order - Pedido recién creado
 * @param {string|null} excludeUserId - Opcional: ID del usuario que creó el pedido (para no auto-notificarle)
 */
async function notificarNuevoPedidoStaff(order, excludeUserId = null) {
    if (!order || !order.userId) return { success: false, sent: 0 };

    const User = require('../models/User');
    const PushToken = require('../models/PushToken');

    const owner = await User.findById(order.userId).select('nombreRestaurante sede');
    if (!owner || !owner.nombreRestaurante) return { success: false, sent: 0 };

    const userFilter = {
        nombreRestaurante: owner.nombreRestaurante,
        rol: { $in: ['admin', 'mesero', 'cajero', 'cocina'] },
        activo: true
    };
    if (owner.sede) userFilter.sede = owner.sede;

    const staffUsers = await User.find(userFilter).select('_id');
    const staffIds = staffUsers
        .map(u => u._id)
        .filter(id => !excludeUserId || id.toString() !== excludeUserId.toString());

    if (staffIds.length === 0) return { success: true, sent: 0 };

    const tokens = await PushToken.find({
        userId: { $in: staffIds },
        active: true
    });

    if (!tokens || tokens.length === 0) return { success: true, sent: 0 };

    const esParaLlevar = order.tipoEntrega === 'domicilio';
    const itemsCount = Array.isArray(order.items)
        ? order.items.reduce((sum, it) => sum + Number(it.cantidad || 1), 0)
        : 0;
    const totalFmt = `$${Number(order.total || 0).toLocaleString('es-CO')}`;
    const titulo = esParaLlevar
        ? `Nuevo pedido Para llevar · ${order.mesa}`
        : `Nuevo pedido · Mesa ${order.mesa}`;
    const cuerpo = `${itemsCount} producto(s) · ${totalFmt}${esParaLlevar && order.direccion ? ` · ${order.direccion}` : ''}`;

    let sent = 0;
    for (const tokenDoc of tokens) {
        const result = await sendPushNotification(tokenDoc.token, titulo, cuerpo, {
            emoji: esParaLlevar ? '🛵' : '🍽️',
            estado: 'nuevo_pedido',
            mesa: order.mesa || '',
            restaurante: owner.nombreRestaurante,
            orderId: order._id ? String(order._id) : '',
            click_action: tokenDoc.pagina && tokenDoc.pagina.includes('cocina') ? '/cocina.html' : '/pedidos.html'
        });
        if (result.success) sent++;
        tokenDoc.lastUsed = new Date();
        await tokenDoc.save();
    }

    return { success: true, sent, total: tokens.length };
}

module.exports = {
    initializeFirebase,
    sendPushNotification,
    notifyOrderStatusChange,
    notificarSolicitudMesa,
    notificarNuevoPedidoStaff
};

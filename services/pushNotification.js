const admin = require('firebase-admin');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Inicializar Firebase Admin (solo una vez)
let firebaseInitialized = false;

function normalizePrivateKey(rawKey) {
    if (!rawKey) return '';
    let key = String(rawKey).trim();

    // Soportar si pegaron la línea del JSON ("private_key": "...")
    key = key.replace(/^["']?private_key["']?\s*:\s*/i, '').trim();
    if (key.endsWith(',')) key = key.slice(0, -1).trim();

    // Quitar comillas envolventes simples o dobles (tras hacer trim)
    if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
        key = key.slice(1, -1).trim();
    }

    // Convertir secuencias escapadas y retornos de carro en saltos de línea reales
    key = key
        .replace(/\\\\r\\\\n/g, '\n')
        .replace(/\\\\n/g, '\n')
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .trim();

    // Reconstruir bloque PEM en líneas de 64 chars (evita error:1E08010C:DECODER routines::unsupported en OpenSSL 3)
    const pemMatch = key.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/);
    if (pemMatch) {
        const label = pemMatch[1];
        const base64Body = pemMatch[2].replace(/[^A-Za-z0-9+/=]/g, '');
        const lines = base64Body.match(/.{1,64}/g) || [];
        key = `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
    }

    return key;
}

function normalizeEnvField(rawValue, fieldName) {
    if (!rawValue) return '';
    let val = String(rawValue).trim();
    const prefixRegex = new RegExp(`^["']?${fieldName}["']?\\s*:\\s*`, 'i');
    val = val.replace(prefixRegex, '').trim();
    if (val.endsWith(',')) val = val.slice(0, -1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1).trim();
    }
    return val;
}

function findServiceAccountJson() {
    const candidates = [
        path.join(__dirname, '..', 'service-account.json'),
        '/etc/secrets/service-account.json'
    ];

    try {
        const rootDir = path.join(__dirname, '..');
        const rootMatches = fs.readdirSync(rootDir)
            .filter(f => f.endsWith('.json') && f.includes('firebase-adminsdk'))
            .map(f => path.join(rootDir, f));
        candidates.push(...rootMatches);
    } catch (_) {}

    for (const filePath of candidates) {
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
    }
    return null;
}

function initializeFirebase() {
    if (firebaseInitialized) return;
    if (admin.apps && admin.apps.length > 0) {
        firebaseInitialized = true;
        return;
    }

    try {
        // 1️⃣ Intentar cargar desde archivo JSON local o /etc/secrets
        const serviceAccountFile = findServiceAccountJson();
        if (serviceAccountFile && serviceAccountFile.private_key) {
            serviceAccountFile.private_key = normalizePrivateKey(serviceAccountFile.private_key);
            admin.initializeApp({
                credential: admin.credential.cert(serviceAccountFile)
            });
            firebaseInitialized = true;
            console.log(`✅ Firebase Admin inicializado desde JSON (projectId: ${serviceAccountFile.project_id})`);
            return;
        }

        // 2️⃣ Intentar JSON completo en variable de entorno (opcional)
        const jsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        if (jsonEnv) {
            const parsed = JSON.parse(jsonEnv);
            if (parsed.private_key) parsed.private_key = normalizePrivateKey(parsed.private_key);
            admin.initializeApp({
                credential: admin.credential.cert(parsed)
            });
            firebaseInitialized = true;
            console.log(`✅ Firebase Admin inicializado desde FIREBASE_SERVICE_ACCOUNT (projectId: ${parsed.project_id})`);
            return;
        }

        // 3️⃣ Cargar desde variables de entorno individuales (Render)
        if (process.env.FIREBASE_PRIVATE_KEY) {
            const projectId = normalizeEnvField(process.env.FIREBASE_PROJECT_ID, 'project_id');
            const clientEmail = normalizeEnvField(process.env.FIREBASE_CLIENT_EMAIL, 'client_email');
            const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

            try {
                crypto.createPrivateKey(privateKey);
            } catch (pemError) {
                console.error(
                    `❌ FIREBASE_PRIVATE_KEY inválida (len=${privateKey.length}, hasBegin=${privateKey.includes('BEGIN PRIVATE KEY')}, hasEnd=${privateKey.includes('END PRIVATE KEY')}):`,
                    pemError.message
                );
                return;
            }

            if (!projectId || !clientEmail) {
                console.error(`❌ Faltan variables Firebase: FIREBASE_PROJECT_ID=${Boolean(projectId)}, FIREBASE_CLIENT_EMAIL=${Boolean(clientEmail)}`);
                return;
            }

            admin.initializeApp({
                credential: admin.credential.cert({
                    projectId,
                    clientEmail,
                    privateKey
                })
            });

            firebaseInitialized = true;
            console.log(`✅ Firebase Admin inicializado desde .env (projectId: ${projectId}, clientEmail: ${clientEmail})`);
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

    const owner = await User.findById(order.userId).select('nombreRestaurante sede rol');
    if (!owner || !owner.nombreRestaurante) return { success: false, sent: 0 };

    const restRegex = new RegExp(`^${escapeRegex(String(owner.nombreRestaurante).trim())}$`, 'i');
    const userFilter = {
        nombreRestaurante: restRegex,
        rol: { $in: ['admin', 'mesero', 'cajero', 'cocina'] },
        activo: true
    };
    if (owner.sede && String(owner.sede).trim()) {
        const sedeRegex = new RegExp(`^${escapeRegex(String(owner.sede).trim())}$`, 'i');
        userFilter.$or = [
            { sede: sedeRegex },
            { rol: 'admin', sede: { $in: ['', null] } }
        ];
    }

    const staffUsers = await User.find(userFilter).select('_id rol');
    const staffIds = staffUsers
        .map(u => u._id)
        .filter(id => !excludeUserId || id.toString() !== excludeUserId.toString());

    if (staffIds.length === 0) {
        console.log(`⚠️ Sin destinatarios staff para push de nuevo pedido (${owner.nombreRestaurante})`);
        return { success: true, sent: 0, total: 0 };
    }

    const tokens = await PushToken.find({
        userId: { $in: staffIds },
        active: true
    });

    if (!tokens || tokens.length === 0) {
        console.log(`⚠️ Sin tokens push activos para nuevo pedido (${owner.nombreRestaurante})`);
        return { success: true, sent: 0, total: 0 };
    }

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

    console.log(`✅ Push nuevo pedido enviados: ${sent}/${tokens.length} (${owner.nombreRestaurante} · ${order.mesa || ''})`);
    return { success: true, sent, total: tokens.length };
}

function getServiceAccountCredentials() {
    const serviceAccountFile = findServiceAccountJson();
    if (serviceAccountFile && serviceAccountFile.private_key) {
        return {
            projectId: serviceAccountFile.project_id,
            clientEmail: serviceAccountFile.client_email,
            privateKey: normalizePrivateKey(serviceAccountFile.private_key)
        };
    }

    const jsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (jsonEnv) {
        const parsed = JSON.parse(jsonEnv);
        return {
            projectId: parsed.project_id,
            clientEmail: parsed.client_email,
            privateKey: normalizePrivateKey(parsed.private_key)
        };
    }

    if (process.env.FIREBASE_PRIVATE_KEY) {
        const projectId = normalizeEnvField(process.env.FIREBASE_PROJECT_ID, 'project_id');
        const clientEmail = normalizeEnvField(process.env.FIREBASE_CLIENT_EMAIL, 'client_email');
        const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
        if (projectId && clientEmail && privateKey) {
            return { projectId, clientEmail, privateKey };
        }
    }

    return null;
}

async function notificarNuevaReservaStaff(reserva) {
    if (!reserva || !reserva.restaurante) return { success: false, sent: 0 };

    const User = require('../models/User');
    const PushToken = require('../models/PushToken');
    const restauranteLimpio = String(reserva.restaurante).trim();

    const filter = {
        nombreRestaurante: new RegExp(`^${escapeRegex(restauranteLimpio)}$`, 'i'),
        rol: { $in: ['admin', 'cajero'] },
        activo: true
    };
    if (reserva.sede && String(reserva.sede).trim()) {
        const sedeRegex = new RegExp(`^${escapeRegex(String(reserva.sede).trim())}$`, 'i');
        filter.$or = [
            { sede: sedeRegex },
            { rol: 'admin', sede: { $in: ['', null] } }
        ];
    }

    const usuarios = await User.find(filter).select('_id');
    const userIdsSet = new Set(usuarios.map(u => String(u._id)));
    if (reserva.adminId) {
        userIdsSet.add(String(reserva.adminId));
    }

    const userIds = Array.from(userIdsSet);
    if (userIds.length === 0) return { success: true, sent: 0, total: 0 };

    const tokens = await PushToken.find({
        userId: { $in: userIds },
        active: true
    });
    if (!tokens || tokens.length === 0) {
        console.log(`⚠️ Sin tokens push activos para nueva reserva (${restauranteLimpio})`);
        return { success: true, sent: 0, total: 0 };
    }

    const titulo = `Nueva reserva · ${reserva.personas} persona(s)`;
    const cuerpo = `${reserva.nombre} · ${reserva.fecha} a las ${reserva.hora}${reserva.zona ? ` · ${reserva.zona}` : ''}`;

    let sent = 0;
    for (const tokenDoc of tokens) {
        const result = await sendPushNotification(tokenDoc.token, titulo, cuerpo, {
            emoji: '📅',
            estado: 'nueva_reserva',
            reservaId: reserva._id ? String(reserva._id) : '',
            codigo: reserva.codigo || '',
            restaurante: restauranteLimpio,
            click_action: '/reservas.html'
        });
        if (result.success) sent++;
        tokenDoc.lastUsed = new Date();
        await tokenDoc.save();
    }

    console.log(`✅ Push nueva reserva enviados: ${sent}/${tokens.length} (${reserva.codigo})`);
    return { success: true, sent, total: tokens.length };
}

module.exports = {
    initializeFirebase,
    sendPushNotification,
    notifyOrderStatusChange,
    notificarSolicitudMesa,
    notificarNuevoPedidoStaff,
    notificarNuevaReservaStaff,
    getServiceAccountCredentials
};

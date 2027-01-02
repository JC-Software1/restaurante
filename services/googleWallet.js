const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { getServiceAccountCredentials } = require('./pushNotification');

function isValidHexColor(color) {
  return /^#[0-9A-Fa-f]{6}$/.test(String(color || '').trim());
}

function getIssuerId() {
  return String(process.env.GOOGLE_WALLET_ISSUER_ID || '').trim();
}

function isGoogleWalletConfigured() {
  if (!getIssuerId()) return false;
  try {
    const creds = getServiceAccountCredentials();
    if (!creds || !creds.clientEmail || !creds.privateKey) return false;
    crypto.createPrivateKey(creds.privateKey);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Genera el enlace oficial "Save to Google Wallet" (JWT RS256) para la tarjeta de fidelidad.
 * @param {object} params
 * @param {object} params.cliente - Documento ClienteFiel
 * @param {object} params.config - Configuracion fidelidad del restaurante
 * @param {string} params.restauranteNombre - Nombre visible del restaurante
 * @param {string} params.logoUrl - URL HTTPS del logo del restaurante
 * @param {string} params.cardUrl - URL pública de la tarjeta digital / QR
 */
function buildGoogleWalletSaveUrl({ cliente, config, restauranteNombre, logoUrl, cardUrl }) {
  const issuerId = getIssuerId();
  if (!issuerId) {
    return { available: false, reason: 'GOOGLE_WALLET_ISSUER_ID no configurado en el servidor' };
  }

  let creds;
  try {
    creds = getServiceAccountCredentials();
    if (!creds || !creds.clientEmail || !creds.privateKey) {
      return { available: false, reason: 'Credenciales Google Cloud Service Account no disponibles' };
    }
    crypto.createPrivateKey(creds.privateKey);
  } catch (err) {
    return { available: false, reason: `Llave privada inválida: ${err.message}` };
  }

  const totalSellos = Math.max(3, Math.min(20, Number(config?.totalSellos || 10)));
  const sellosActuales = Math.max(0, Number(cliente.sellosActuales || 0));
  const faltantes = Math.max(0, totalSellos - sellosActuales);
  const adminSuffix = String(cliente.adminId).replace(/[^a-zA-Z0-9_.-]/g, '_');
  const classId = `${issuerId}.cajoma_fidelidad_${adminSuffix}`;
  const objectSuffix = String(cliente.codigoUnico || cliente._id).replace(/[^a-zA-Z0-9_.-]/g, '_');
  const objectId = `${issuerId}.${objectSuffix}`;

  const hexBg = isValidHexColor(config?.colorFondo) ? config.colorFondo : '#183A37';
  const logoRaw = String(logoUrl || '').trim();
  const safeLogoUrl = (/^https:\/\//i.test(logoRaw) && !/\.svg(\?|$)/i.test(logoRaw))
    ? logoRaw
    : 'https://restaurante-1-1bo2.onrender.com/icon-192.png';

  const loyaltyClass = {
    id: classId,
    issuerName: restauranteNombre || 'Restaurante',
    programName: (config && config.tituloTarjeta) ? config.tituloTarjeta : 'Tarjeta de Fidelidad',
    programLogo: {
      sourceUri: { uri: safeLogoUrl },
      contentDescription: {
        defaultValue: { language: 'es', value: restauranteNombre || 'Logo del restaurante' }
      }
    },
    hexBackgroundColor: hexBg,
    reviewStatus: 'UNDER_REVIEW'
  };

  const loyaltyObject = {
    id: objectId,
    classId: classId,
    state: 'ACTIVE',
    accountName: cliente.nombre,
    accountId: cliente.codigoUnico,
    barcode: {
      type: 'QR_CODE',
      value: cardUrl || cliente.codigoUnico,
      alternateText: cliente.codigoUnico
    },
    loyaltyPoints: {
      label: 'Sellos',
      balance: {
        string: `${sellosActuales} / ${totalSellos}`
      }
    },
    secondaryLoyaltyPoints: {
      label: faltantes === 0 ? 'Estado' : 'Faltan',
      balance: {
        string: faltantes === 0 ? '¡Premio listo!' : `${faltantes} sellos`
      }
    },
    textModulesData: [
      {
        header: 'Premio',
        body: (config && config.premioTexto) || '¡Premio especial al completar tus sellos!',
        id: 'premio'
      },
      {
        header: 'Premios canjeados',
        body: String(Number(cliente.premiosCanjeados || 0)),
        id: 'canjes'
      }
    ]
  };

  const claims = {
    iss: creds.clientEmail,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    payload: {
      loyaltyClasses: [loyaltyClass],
      loyaltyObjects: [loyaltyObject]
    },
    origins: [
      'https://restaurante-1-1bo2.onrender.com',
      'https://restaurante-8cji.onrender.com',
      'http://localhost:3000',
      'http://127.0.0.1:3000'
    ]
  };

  const token = jwt.sign(claims, creds.privateKey, { algorithm: 'RS256' });
  return {
    available: true,
    saveUrl: `https://pay.google.com/gp/v/save/${token}`
  };
}

module.exports = {
  isGoogleWalletConfigured,
  buildGoogleWalletSaveUrl
};

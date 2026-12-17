const axios = require('axios');

const MODELO = process.env.IA_MODEL || 'gemini-2.5-flash';
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIEMPO_ESPERA_CLAVE = 60 * 1000;
const clavesAgotadas = new Map();

const PROMPT = `Analiza la imagen de una carta o menú de restaurante y extrae TODOS los platos que aparezcan.
Devuelve únicamente un objeto JSON con esta estructura:
{"platos":[{"nombre":"...","categoria":"...","precio":25000,"descripcion":"..."}]}

Reglas estrictas:
- Lee el nombre exacto de cada plato tal como aparece en la carta.
- Deduce la categoría del plato a partir de su nombre y descripción (por ejemplo: Entradas, Platos principales, Postres, Bebidas, Especiales, Combos, Ensaladas, Sopas). Usa nombres de categoría claros y en español.
- El precio debe ser un número entero en pesos colombianos. Interpreta formatos como "$ 25.000", "25.000 COP", "25.000$" o "25.000" como 25000. Si el precio no es legible, usa 0.
- La descripción debe ser un resumen breve y fiel de lo que dice la carta (máximo 250 caracteres). Si no hay descripción, usa texto vacío.
- Ignora encabezados del restaurante, direcciones, teléfonos,QR, impuestos, notas y números de sección que no sean platos.
- No inventes platos, precios ni descripciones que no estén en la imagen.
- Si la imagen no corresponde a una carta de restaurante, devuelve {"platos":[]}.`;

const ESQUEMA = {
  type: 'OBJECT',
  properties: {
    platos: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nombre: { type: 'STRING' },
          categoria: { type: 'STRING' },
          precio: { type: 'NUMBER' },
          descripcion: { type: 'STRING' }
        },
        required: ['nombre', 'categoria', 'precio', 'descripcion']
      }
    }
  },
  required: ['platos']
};

class ErrorIA extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ErrorIA';
    this.status = status;
  }
}

function obtenerClaves() {
  const valor = process.env.IA || process.env.ia || '';
  return valor.split(',').map(clave => clave.trim()).filter(Boolean);
}

function textoPlano(valor, limite) {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/\s+/g, ' ').trim().slice(0, limite);
}

function parsearPrecio(valor) {
  if (valor === null || valor === undefined || valor === '') return 0;
  if (typeof valor === 'number') return Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) / 100 : 0;

  const limpio = String(valor).replace(/[^\d.,]/g, '');
  if (!limpio) return 0;

  let normalizado = limpio;
  if (limpio.includes('.') && limpio.includes(',')) {
    normalizado = limpio.replace(/\./g, '').replace(',', '.');
  } else if (limpio.includes(',')) {
    normalizado = /,\d{3}$/.test(limpio) ? limpio.replace(',', '') : limpio.replace(',', '.');
  } else if ((limpio.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(limpio)) {
    normalizado = limpio.replace(/\./g, '');
  }

  const numero = Number(normalizado);
  return Number.isFinite(numero) && numero >= 0 ? Math.round(numero * 100) / 100 : 0;
}

function normalizarPlatos(respuesta) {
  let lista = respuesta;
  if (!Array.isArray(lista) && respuesta && typeof respuesta === 'object') {
    lista = respuesta.platos;
  }
  if (!Array.isArray(lista)) {
    throw new ErrorIA('La IA no devolvió una lista de platos válida', 502);
  }

  const vistos = new Set();
  return lista
    .map(plato => ({
      nombre: textoPlano(plato && plato.nombre, 100),
      categoria: textoPlano(plato && plato.categoria, 50),
      precio: parsearPrecio(plato && plato.precio),
      descripcion: textoPlano(plato && plato.descripcion, 500)
    }))
    .filter(plato => {
      if (!plato.nombre) return false;
      const clave = plato.nombre.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    })
    .slice(0, 200);
}

function esErrorDeCuota(error) {
  const status = error.status;
  const mensaje = String(error.message || '').toLowerCase();
  return status === 429 || status === 503 ||
    ((status === 403 || status === 401 || status === 400) &&
      /(quota|rate limit|resource_exhausted|api key not valid|api_key_invalid|exhausted|limited)/.test(mensaje));
}

async function llamarGemini(clave, imagenBase64, mimeType) {
  let respuesta;
  try {
    respuesta = await axios.post(
      `${BASE_URL}/${encodeURIComponent(MODELO)}:generateContent`,
      {
        contents: [{
          parts: [
            { text: PROMPT },
            { inlineData: { mimeType, data: imagenBase64 } }
          ]
        }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
          responseSchema: ESQUEMA
        }
      },
      {
        params: { key: clave },
        timeout: 90000
      }
    );
  } catch (error) {
    const status = error.response && error.response.status;
    const datos = error.response && error.response.data;
    const mensaje = datos && (datos.error && datos.error.message || datos.message) || error.message;
    throw new ErrorIA(`Gemini respondió con error: ${mensaje}`, status || 500);
  }

  const candidatos = respuesta.data && respuesta.data.candidates;
  if (!candidatos || candidatos.length === 0) {
    const motivo = respuesta.data && respuesta.data.promptFeedback && respuesta.data.promptFeedback.blockReason;
    throw new ErrorIA(`La IA no pudo analizar la imagen${motivo ? `: ${motivo}` : ''}`, 422);
  }

  const texto = (candidatos[0].content && candidatos[0].content.parts || [])
    .map(parte => parte.text || '')
    .join('')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  if (!texto) {
    throw new ErrorIA('La IA devolvió una respuesta vacía', 502);
  }

  try {
    return JSON.parse(texto);
  } catch (error) {
    throw new ErrorIA('No se pudo interpretar la respuesta de la IA', 502);
  }
}

async function leerCarta(imagenBase64, mimeType) {
  const claves = obtenerClaves();
  if (claves.length === 0) {
    throw new ErrorIA('No hay claves de IA configuradas. Agrega IA=clave1,clave2 al archivo .env', 503);
  }

  let ultimoError = null;
  for (let indice = 0; indice < claves.length; indice++) {
    const clave = claves[indice];
    const disponibleHasta = clavesAgotadas.get(clave) || 0;
    if (Date.now() < disponibleHasta) continue;

    try {
      const respuesta = await llamarGemini(clave, imagenBase64, mimeType);
      return {
        platos: normalizarPlatos(respuesta),
        claveUsada: indice + 1,
        totalClaves: claves.length
      };
    } catch (error) {
      ultimoError = error;
      if (esErrorDeCuota(error)) {
        clavesAgotadas.set(clave, Date.now() + TIEMPO_ESPERA_CLAVE);
        console.warn(`⚠️ Clave de IA #${indice + 1} sin capacidad, probando la siguiente...`);
        continue;
      }
      throw error;
    }
  }

  throw new ErrorIA(
    `Ninguna de las ${claves.length} claves de IA está disponible en este momento${ultimoError ? `: ${ultimoError.message}` : ''}`,
    503
  );
}

module.exports = { leerCarta, normalizarPlatos, parsearPrecio, obtenerClaves, MODELO };

const axios = require('axios');

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MODELOS = [process.env.IA_MODEL || 'gemini-3.5-flash-lite', 'gemini-3-flash'];
const TIEMPO_ESPERA_CLAVE = 15 * 1000;
let modeloPreferido = MODELOS[0];
const clavesAgotadas = new Map();

const INSTRUCCIONES = `Analiza la imagen de una carta o menú de restaurante y extrae TODOS los platos que aparezcan.
Devuelve exactamente un plato por línea, cada línea un objeto JSON válido, sin corchetes, sin texto adicional y sin comillas envolventes:
{"nombre":"...","categoria":"...","precio":25000,"descripcion":"..."}

Reglas estrictas:
- Lee el nombre exacto de cada plato tal como aparece en la carta.
- Deduce la categoría del plato a partir de su nombre y descripción (por ejemplo: Entradas, Platos principales, Postres, Bebidas, Especiales, Combos, Ensaladas, Sopas). Usa nombres de categoría claros y en español.
- El precio debe ser un número entero en pesos colombianos. Interpreta formatos como "$ 25.000", "25.000 COP", "25.000$" o "25.000" como 25000. Si el precio no es legible, usa 0.
- La descripción debe ser un resumen breve y fiel de lo que dice la carta (máximo 250 caracteres). Si no hay descripción, usa texto vacío.
- Ignora encabezados del restaurante, direcciones, teléfonos, QR, impuestos, notas y números de sección que no sean platos.
- No inventes platos, precios ni descripciones que no estén en la imagen.
- Escribe una línea por plato, de arriba abajo tal como aparecen en la carta.
- Si la imagen no corresponde a una carta de restaurante, no escribas ninguna línea.`;

class ErrorIA extends Error {
  constructor(message, status, detalle) {
    super(message);
    this.name = 'ErrorIA';
    this.status = status;
    this.detalle = detalle || message;
  }
}

function obtenerClaves() {
  const valor = process.env.IA || process.env.ia || '';
  return valor.split(',').map(clave => clave.trim()).filter(Boolean);
}

function modelosEnOrden() {
  const indice = MODELOS.indexOf(modeloPreferido);
  if (indice <= 0) return MODELOS.slice();
  return [modeloPreferido, ...MODELOS.filter((modelo, posicion) => posicion !== indice)];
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

function clavePlato(nombre) {
  return String(nombre || '')
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function normalizarPlato(plato) {
  const nombre = textoPlano(plato && plato.nombre, 100);
  if (!nombre) return null;
  return {
    nombre,
    categoria: textoPlano(plato && plato.categoria, 50),
    precio: parsearPrecio(plato && plato.precio),
    descripcion: textoPlano(plato && plato.descripcion, 500)
  };
}

function agregarUnico(platos, plato) {
  if (!plato) return false;
  const clave = clavePlato(plato.nombre);
  if (!clave || platos.some(existente => clavePlato(existente.nombre) === clave)) return false;
  platos.push(plato);
  return true;
}

function procesarLinea(linea, platos) {
  let limpia = String(linea || '')
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .replace(/,$/, '')
    .trim();
  if (!limpia.startsWith('{')) return;
  try {
    agregarUnico(platos, normalizarPlato(JSON.parse(limpia)));
  } catch (error) {
    return;
  }
}

function crearColector(platos, alAgregar) {
  let pendiente = '';
  return {
    agregar(fragmento) {
      pendiente += fragmento;
      const lineas = pendiente.split('\n');
      pendiente = lineas.pop() || '';
      for (const linea of lineas) {
        const antes = platos.length;
        procesarLinea(linea, platos);
        if (platos.length > antes && alAgregar) alAgregar(platos.length);
      }
    },
    finalizar() {
      if (pendiente.trim()) procesarLinea(pendiente, platos);
      pendiente = '';
    }
  };
}

function parsearRespuestaCompleta(texto) {
  const limpio = String(texto || '').replace(/```(?:json)?/gi, '').trim();
  try {
    const objeto = JSON.parse(limpio);
    if (Array.isArray(objeto)) return objeto;
    if (objeto && Array.isArray(objeto.platos)) return objeto.platos;
  } catch (error) {
    return [];
  }
  return [];
}

function normalizarPlatos(respuesta) {
  const platos = [];
  const lista = Array.isArray(respuesta) ? respuesta : (respuesta && respuesta.platos);
  if (!Array.isArray(lista)) {
    throw new ErrorIA('La IA no devolvió una lista de platos válida', 502);
  }
  lista.forEach(plato => agregarUnico(platos, normalizarPlato(plato)));
  return platos.slice(0, 200);
}

function construirPrompt(yaLeidos, cantidadImagenes) {
  const contexto = cantidadImagenes > 1
    ? `\n\nLas ${cantidadImagenes} imágenes son fragmentos de LA MISMA carta. Léelas en orden y no repitas platos que aparezcan en más de una imagen.`
    : '';
  if (!yaLeidos.length) return INSTRUCCIONES + contexto;
  const resumen = yaLeidos
    .slice(-60)
    .map(plato => ({ nombre: plato.nombre, categoria: plato.categoria, precio: plato.precio }));
  return `${INSTRUCCIONES}${contexto}\n\nYa se leyeron estos platos de la misma carta: ${JSON.stringify(resumen)}.\nNO los repitas. Continúa exactamente en el siguiente plato de las imágenes después del último de la lista.`;
}

function normalizarImagenes(imagenes, mimeType) {
  if (Array.isArray(imagenes)) {
    return imagenes
      .map(imagen => typeof imagen === 'string'
        ? { data: imagen, mimeType }
        : { data: imagen && (imagen.data || imagen.base64), mimeType: imagen && imagen.mimeType || mimeType })
      .filter(imagen => imagen.data);
  }
  if (typeof imagenes === 'string') return [{ data: imagenes, mimeType }];
  return [];
}

function esErrorDeModelo(detalle) {
  return /no longer available|not found|does not exist|unsupported model|model.*unavailable/i.test(String(detalle || ''));
}

function pausa(milisegundos) {
  return new Promise(resolver => setTimeout(resolver, milisegundos));
}

async function llamarGeminiStream(clave, imagenes, modelo, yaLeidos, alRecibirFragmento) {
  let respuesta;
  const señal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined;
  try {
    respuesta = await axios.post(
      `${BASE_URL}/${encodeURIComponent(modelo)}:streamGenerateContent`,
      {
        contents: [{
          parts: [
            { text: construirPrompt(yaLeidos, imagenes.length) },
            ...imagenes.map(imagen => ({ inlineData: { mimeType: imagen.mimeType, data: imagen.data } }))
          ]
        }],
        generationConfig: {
          maxOutputTokens: 2048
        }
      },
      {
        params: { key: clave, alt: 'sse' },
        responseType: 'stream',
        timeout: 45000,
        signal: señal
      }
    );
  } catch (error) {
    const status = error.response && error.response.status;
    const datos = error.response && error.response.data;
    const detalle = datos && (datos.error && datos.error.message || datos.message) || error.message;
    throw new ErrorIA('No se pudo consultar la IA con esta clave', status || 500, detalle);
  }

  return new Promise((resolver, rechazar) => {
    const flujo = respuesta.data;
    let buffer = '';
    let texto = '';
    let finishReason = null;
    let errorApi = null;

    flujo.on('data', fragmento => {
      buffer += fragmento.toString();
      let indice;
      while ((indice = buffer.indexOf('\n')) >= 0) {
        const linea = buffer.slice(0, indice).trim();
        buffer = buffer.slice(indice + 1);
        if (!linea.startsWith('data:')) continue;

        const carga = linea.slice(5).trim();
        if (!carga || carga === '[DONE]') continue;

        let evento;
        try {
          evento = JSON.parse(carga);
        } catch (error) {
          continue;
        }
        if (evento.error) {
          errorApi = evento.error;
          continue;
        }

        const candidato = evento.candidates && evento.candidates[0];
        if (!candidato) continue;
        if (candidato.finishReason) finishReason = candidato.finishReason;

        const partes = (candidato.content && candidato.content.parts) || [];
        for (const parte of partes) {
          if (parte.text) {
            texto += parte.text;
            if (alRecibirFragmento) alRecibirFragmento(parte.text);
          }
        }
      }
    });

    flujo.on('error', error => {
      rechazar(new ErrorIA('Se interrumpió la lectura de la carta', 500, error.message));
    });

    flujo.on('end', () => {
      if (errorApi) {
        rechazar(new ErrorIA('No se pudo consultar la IA con esta clave', 500, errorApi.message || JSON.stringify(errorApi)));
        return;
      }
      resolver({ texto, finishReason });
    });
  });
}

async function leerCarta(imagenesValor, mimeType, alProgresar = () => {}) {
  if (typeof mimeType === 'function') {
    alProgresar = mimeType;
    mimeType = undefined;
  }
  const imagenes = normalizarImagenes(imagenesValor, mimeType);
  if (imagenes.length === 0) {
    throw new ErrorIA('No se recibió ninguna imagen de la carta', 400);
  }
  if (imagenes.length > 5) {
    throw new ErrorIA('Máximo 5 fotos por importación', 400);
  }

  const claves = obtenerClaves();
  if (claves.length === 0) {
    throw new ErrorIA('No hay claves de IA configuradas. Agrega IA=clave1,clave2 al archivo .env', 503);
  }
  if (claves.every(clave => Date.now() < (clavesAgotadas.get(clave) || 0))) {
    clavesAgotadas.clear();
  }

  const platos = [];
  const clavesUsadas = [];
  let ultimoError = null;
  let modelo = modelosEnOrden()[0];

  for (let indice = 0; indice < claves.length; indice++) {
    const clave = claves[indice];
    if (Date.now() < (clavesAgotadas.get(clave) || 0)) continue;

    const colector = crearColector(platos, cantidad => alProgresar({
      platos: cantidad,
      clave: indice + 1,
      total: claves.length,
      fotos: imagenes.length
    }));

    alProgresar({ platos: platos.length, clave: indice + 1, total: claves.length, fotos: imagenes.length });

    for (const modeloActual of modelosEnOrden()) {
      modelo = modeloActual;
      try {
        const resultado = await llamarGeminiStream(
          clave,
          imagenes,
          modeloActual,
          platos,
          fragmento => colector.agregar(fragmento)
        );
        colector.finalizar();

        if (platos.length === 0) {
          parsearRespuestaCompleta(resultado.texto)
            .forEach(plato => agregarUnico(platos, normalizarPlato(plato)));
        }

        if (!clavesUsadas.includes(indice + 1)) clavesUsadas.push(indice + 1);
        modeloPreferido = modeloActual;

        if (resultado.finishReason !== 'MAX_TOKENS') {
          return {
            platos,
            parcial: false,
            claveUsada: indice + 1,
            clavesUsadas,
            totalClaves: claves.length,
            fotos: imagenes.length,
            modelo
          };
        }

        alProgresar({
          platos: platos.length,
          clave: indice + 1,
          total: claves.length,
          fotos: imagenes.length,
          mensaje: 'cambiando'
        });
        break;
      } catch (error) {
        ultimoError = error;
        colector.finalizar();

        if (esErrorDeModelo(error.detalle)) {
          modeloPreferido = modelosEnOrden().find(modelo => modelo !== modeloActual) || modeloActual;
          console.warn(`⚠️ Modelo ${modeloActual} no disponible (${error.detalle}), usando ${modeloPreferido}...`);
          continue;
        }
        clavesAgotadas.set(clave, Date.now() + TIEMPO_ESPERA_CLAVE);
        if (!clavesUsadas.includes(indice + 1)) clavesUsadas.push(indice + 1);
        alProgresar({
          platos: platos.length,
          clave: indice + 1,
          total: claves.length,
          fotos: imagenes.length,
          mensaje: 'cambiando'
        });
        console.warn(`⚠️ Clave de IA #${indice + 1} falló (${error.status || 'red'}: ${error.detalle}). Siguiendo con la siguiente...`);
        break;
      }
    }
  }

  if (platos.length > 0) {
    return {
      platos,
      parcial: true,
      claveUsada: clavesUsadas[clavesUsadas.length - 1] || 1,
      clavesUsadas,
      totalClaves: claves.length,
      fotos: imagenes.length,
      modelo
    };
  }

  const detalleFinal = String((ultimoError && ultimoError.detalle) || '').toLowerCase();
  const porCapacidad = !ultimoError ||
    /(quota|rate limit|resource_exhausted|exhausted|limited|capacity|timeout|abort|econn|network|socket|overloaded)/.test(detalleFinal);
  throw new ErrorIA(
    porCapacidad
      ? 'Todas las claves de IA están temporalmente sin capacidad. Intenta de nuevo en unos segundos.'
      : 'No se pudo leer la carta con IA. Prueba con otra imagen más clara.',
    503,
    ultimoError && ultimoError.detalle
  );
}

module.exports = { leerCarta, normalizarPlatos, normalizarPlato, parsearPrecio, obtenerClaves, modelosEnOrden };

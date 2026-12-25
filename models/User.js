const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { encrypt, decrypt } = require('../utils/cryptoUtils');

const CODIGO_REFERIDO_ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generarCodigoReferido() {
  let codigo = '';
  for (let i = 0; i < 6; i++) {
    codigo += CODIGO_REFERIDO_ALFABETO[crypto.randomInt(0, CODIGO_REFERIDO_ALFABETO.length)];
  }
  return codigo;
}

const userSchema = new mongoose.Schema({
  nombre: {
    type: String,
    required: [true, 'El nombre es obligatorio'],
    trim: true,
    minlength: [2, 'El nombre debe tener al menos 2 caracteres'],
    maxlength: [50, 'El nombre no puede exceder 50 caracteres']
  },
  email: {
    type: String,
    required: [true, 'El usuario/email es obligatorio'],
    unique: true,
    lowercase: true,
    trim: true,
    minlength: [3, 'El usuario debe tener al menos 3 caracteres']
  },
  password: {
    type: String,
    required: [true, 'La contraseña es obligatoria'],
    minlength: [6, 'La contraseña debe tener al menos 6 caracteres'],
    select: false
  },
  // NUEVOS CAMPOS
  nombreRestaurante: {
    type: String,
    required: [true, 'El nombre del restaurante es obligatorio'],
    trim: true,
    minlength: [3, 'El nombre del restaurante debe tener al menos 3 caracteres'],
    maxlength: [100, 'El nombre del restaurante no puede exceder 100 caracteres']
  },
  sede: {
    type: String,
    trim: true,
    default: '',
    maxlength: [50, 'La sede no puede exceder 50 caracteres']
  },
  codigoReferido: {
    type: String,
    unique: true,
    sparse: true,
    uppercase: true,
    trim: true,
    match: [/^[A-Z0-9]{6}$/, 'El código de referido debe tener 6 caracteres alfanuméricos']
  },
  referidoPorCodigo: {
    type: String,
    uppercase: true,
    trim: true,
    default: '',
    match: [/^$|^[A-Z0-9]{6}$/, 'El código de referido usado debe tener 6 caracteres alfanuméricos']
  },
  recompensaReferidoAplicada: {
    type: Boolean,
    default: false
  },
  recompensaReferidoAplicadaEn: {
    type: Date
  },
  rol: {
    type: String,
    enum: ['admin', 'mesero', 'cajero', 'superadmin'],
    default: 'mesero'
  },
  activo: {
    type: Boolean,
    default: true
  },
  solicitudPendiente: {
    type: Boolean,
    default: false
  },
  sedesHabilitadas: {
    type: Boolean,
    default: false
  },

  // En userSchema, después del campo 'activo':
  bloqueado: {
    type: Boolean,
    default: false
  },
  motivoBloqueo: {
    type: String,
    default: ''
  },
  fechaBloqueo: {
    type: Date,
    default: null
  },

  fechaPago: {
    type: Date,
    default: null
  },
  fechaUltimoPago: {
    type: Date,
    default: null
  },

  ultimoAcceso: {
    type: Date,
    default: null
  },
  nitRestaurante: {
    type: String,
    trim: true,
    default: ''
  },
  whatsapp: {
    type: String,
    trim: true,
    default: '',
    match: [/^$|^\d{10}$/, 'El WhatsApp debe tener 10 dígitos']
  },
  descuentoPrimerMesPorcentaje: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  esDemo: {
    type: Boolean,
    default: false
  },
  demoLastResetAt: {
    type: Date,
    default: null
  },
  
  // CONFIGURACIÓN MATIAS API
  matiasConfig: {
    token: { type: String, default: '' },           // PAT de MATIAS (Se guardará cifrado)
    nit: { type: String, default: '' },              // NIT del restaurante
    dv: { type: String, default: '' },               // Dígito de verificación
    nombreEmpresa: { type: String, default: '' },     // Razón social
    direccion: { type: String, default: '' },         // Dirección fiscal
    telefono: { type: String, default: '' },          // Teléfono
    email: { type: String, default: '' },             // Email para facturas
    municipioId: { type: Number, default: 1006 },     // ID municipio DIAN
    resolutionNumber: { type: String, default: '' },  // Resolución DIAN
    prefix: { type: String, default: '' },            // Prefijo de factura
    from: { type: Number, default: 1 },               // Desde
    to: { type: Number, default: 1000 },              // Hasta
    currentNumber: { type: Number, default: 0 },      // Consecutivo actual
    resolutionDate: { type: String, default: '' },     // Fecha resolución
    resolutionEndDate: { type: String, default: '' },  // Vencimiento resolución
    softwareId: { type: String, default: '' },         // ID software DIAN
    softwarePin: { type: String, default: '' },        // PIN software
    environment: { type: String, enum: ['sandbox', 'production'], default: 'sandbox' },
    activo: { type: Boolean, default: false },          // ¿Facturación activada?
    logoUrl: { type: String, default: '' }            // URL del logo del restaurante
  },

  configuracionCliente: {
    instagram: { type: String, default: '' },
    facebook: { type: String, default: '' },
    tiktok: { type: String, default: '' },
    whatsappPublico: { type: String, default: '' },
    googleResenas: { type: String, default: '' }
  },

  fidelidadConfig: {
    activa: { type: Boolean, default: true },
    tituloTarjeta: { type: String, default: 'Tarjeta de Fidelidad', trim: true, maxlength: 80 },
    subtitulo: { type: String, default: 'Acumula sellos en cada visita y reclama tu premio', trim: true, maxlength: 140 },
    premioTexto: { type: String, default: '¡Premio especial por completar tus sellos!', trim: true, maxlength: 140 },
    totalSellos: { type: Number, default: 10, min: 3, max: 20 },
    iconoSello: { type: String, default: '⭐', maxlength: 12 },
    colorFondo: { type: String, default: '#183A37', maxlength: 20 },
    colorSecundario: { type: String, default: '#0F2523', maxlength: 20 },
    colorAcento: { type: String, default: '#C9A227', maxlength: 20 },
    colorTexto: { type: String, default: '#F5EFE1', maxlength: 20 },
    posicionLogo: {
      type: String,
      enum: ['arriba-izquierda', 'arriba-centro', 'arriba-derecha', 'oculto'],
      default: 'arriba-izquierda'
    },
    posicionNombreRestaurante: {
      type: String,
      enum: ['junto-logo', 'centro', 'arriba', 'abajo'],
      default: 'junto-logo'
    },
    posicionNombreCliente: {
      type: String,
      enum: ['superior', 'medio', 'inferior'],
      default: 'medio'
    },
    mostrarProgresoBarra: { type: Boolean, default: true }
  },

  reservasConfig: {
    activa: { type: Boolean, default: true },
    titulo: { type: String, default: 'Reserva tu mesa', trim: true, maxlength: 80 },
    mensajeBienvenida: {
      type: String,
      default: 'Elige la fecha, la hora y el número de personas. Te esperamos con gusto.',
      trim: true,
      maxlength: 260
    },
    politicaTexto: {
      type: String,
      default: 'Guardamos tu mesa por 15 minutos después de la hora reservada. Si necesitas cancelar o cambiar la hora, avísanos con anticipación.',
      trim: true,
      maxlength: 300
    },
    diasAbiertos: {
      type: [Number],
      default: [0, 1, 2, 3, 4, 5, 6]
    },
    horarios: {
      type: [String],
      default: ['12:00', '12:30', '13:00', '13:30', '14:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00']
    },
    maxPersonasPorReserva: { type: Number, default: 12, min: 1, max: 50 },
    maxReservasPorHorario: { type: Number, default: 5, min: 1, max: 50 },
    anticipacionMinimaHoras: { type: Number, default: 1, min: 0, max: 72 },
    maxDiasAdelante: { type: Number, default: 30, min: 1, max: 180 },
    zonas: {
      type: [String],
      default: ['Salón principal', 'Terraza']
    },
    colorFondo: { type: String, default: '#171512', maxlength: 20 },
    colorSecundario: { type: String, default: '#2A241C', maxlength: 20 },
    colorAcento: { type: String, default: '#C9A227', maxlength: 20 },
    colorTexto: { type: String, default: '#F6F2EA', maxlength: 20 }
  }
}, {
  timestamps: true,
  versionKey: false
});

// Índices
userSchema.index({ email: 1 });
userSchema.index({ activo: 1 });
userSchema.index({ nombreRestaurante: 1, sede: 1, bloqueado: 1 });
userSchema.index({ codigoReferido: 1 }, { unique: true, sparse: true });
userSchema.index({ referidoPorCodigo: 1 });

userSchema.pre('validate', async function (next) {
  if (this.esDemo) {
    this.codigoReferido = undefined;
    return next();
  }
  if (this.codigoReferido) return next();

  try {
    for (let i = 0; i < 10; i++) {
      const codigo = generarCodigoReferido();
      const existe = await this.constructor.exists({ codigoReferido: codigo, _id: { $ne: this._id } });
      if (!existe) {
        this.codigoReferido = codigo;
        return next();
      }
    }
    return next(new Error('No se pudo generar un código de referido único'));
  } catch (error) {
    return next(error);
  }
});
// Encriptar password antes de guardar
userSchema.pre('save', async function (next) {
  // Encrypt MATIAS token if it was modified and is not empty
  if (this.isModified('matiasConfig.token') && this.matiasConfig.token && !this.matiasConfig.token.includes(':')) {
      this.matiasConfig.token = encrypt(this.matiasConfig.token);
  }

  if (!this.isModified('password')) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Método para obtener el token de MATIAS desencriptado
userSchema.methods.getMatiasToken = function () {
    if (!this.matiasConfig || !this.matiasConfig.token) return null;
    return decrypt(this.matiasConfig.token);
};

// Método para comparar passwords
userSchema.methods.compararPassword = async function (passwordIngresado) {
  return await bcrypt.compare(passwordIngresado, this.password);
};

userSchema.methods.obtenerDatosPublicos = function () {
  return {
    id: this._id,
    nombre: this.nombre,
    email: this.email,
    rol: this.rol,
    activo: this.activo,
    nombreRestaurante: this.nombreRestaurante,
    sede: this.sede,
    nitRestaurante: this.nitRestaurante || '',
    sedesHabilitadas: !!this.sedesHabilitadas,
    codigoReferido: this.esDemo ? null : (this.codigoReferido || null),
    esDemo: !!this.esDemo,
    createdAt: this.createdAt,
    bloqueado: this.bloqueado,
    motivoBloqueo: this.motivoBloqueo,
    fechaPago: this.fechaPago,
    fechaUltimoPago: this.fechaUltimoPago,
    logoUrl: (this.matiasConfig && this.matiasConfig.logoUrl) ? this.matiasConfig.logoUrl : ''
  };
};

module.exports = mongoose.model('User', userSchema);
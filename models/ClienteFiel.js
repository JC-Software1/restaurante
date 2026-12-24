const mongoose = require('mongoose');
const crypto = require('crypto');

const ALFABETO_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generarCodigoUnico() {
  let code = 'CF-';
  for (let i = 0; i < 6; i++) {
    code += ALFABETO_CODIGO[crypto.randomInt(0, ALFABETO_CODIGO.length)];
  }
  return code;
}

const historialSelloSchema = new mongoose.Schema({
  tipo: {
    type: String,
    enum: ['sello', 'ajuste', 'canje'],
    required: true
  },
  cantidad: {
    type: Number,
    default: 1
  },
  nota: {
    type: String,
    default: ''
  },
  usuarioId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  usuarioNombre: {
    type: String,
    default: ''
  },
  fecha: {
    type: Date,
    default: Date.now
  }
}, { _id: false });

const clienteFielSchema = new mongoose.Schema({
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  restaurante: {
    type: String,
    required: true,
    trim: true
  },
  restauranteNormalizado: {
    type: String,
    lowercase: true,
    trim: true
  },
  sede: {
    type: String,
    trim: true,
    default: ''
  },
  nombre: {
    type: String,
    required: [true, 'El nombre del cliente es obligatorio'],
    trim: true,
    minlength: [2, 'El nombre debe tener al menos 2 caracteres'],
    maxlength: [80, 'El nombre no puede exceder 80 caracteres']
  },
  telefono: {
    type: String,
    trim: true,
    default: '',
    maxlength: [25, 'El teléfono no puede exceder 25 caracteres']
  },
  fechaNacimiento: {
    type: String,
    trim: true,
    default: '',
    match: [/^$|^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha de nacimiento inválido (YYYY-MM-DD)']
  },
  codigoUnico: {
    type: String,
    unique: true,
    uppercase: true,
    trim: true
  },
  sellosActuales: {
    type: Number,
    default: 0,
    min: 0
  },
  sellosAcumuladosHistorico: {
    type: Number,
    default: 0,
    min: 0
  },
  premiosCanjeados: {
    type: Number,
    default: 0,
    min: 0
  },
  fechaFiel: {
    type: Date,
    default: Date.now
  },
  ultimoSelloAt: {
    type: Date,
    default: null
  },
  historial: {
    type: [historialSelloSchema],
    default: []
  }
}, {
  timestamps: true,
  versionKey: false
});

clienteFielSchema.index({ adminId: 1, createdAt: -1 });
clienteFielSchema.index({ restauranteNormalizado: 1, sede: 1 });
clienteFielSchema.index({ adminId: 1, telefono: 1 });
clienteFielSchema.index({ codigoUnico: 1 }, { unique: true });

clienteFielSchema.pre('validate', async function (next) {
  if (this.restaurante) {
    this.restauranteNormalizado = this.restaurante
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  if (this.codigoUnico) return next();

  try {
    for (let i = 0; i < 12; i++) {
      const candidate = generarCodigoUnico();
      const exists = await this.constructor.exists({ codigoUnico: candidate, _id: { $ne: this._id } });
      if (!exists) {
        this.codigoUnico = candidate;
        return next();
      }
    }
    return next(new Error('No se pudo generar un código único para el cliente'));
  } catch (err) {
    return next(err);
  }
});

module.exports = mongoose.model('ClienteFiel', clienteFielSchema);

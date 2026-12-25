const mongoose = require('mongoose');
const crypto = require('crypto');

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generarCodigoReserva() {
  let code = 'RES-';
  for (let i = 0; i < 6; i++) {
    code += ALFABETO[crypto.randomInt(0, ALFABETO.length)];
  }
  return code;
}

const reservaSchema = new mongoose.Schema({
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
  sede: {
    type: String,
    trim: true,
    default: ''
  },
  codigo: {
    type: String,
    unique: true,
    uppercase: true,
    trim: true
  },
  nombre: {
    type: String,
    required: [true, 'El nombre es obligatorio'],
    trim: true,
    minlength: [2, 'El nombre debe tener al menos 2 caracteres'],
    maxlength: [80, 'El nombre no puede exceder 80 caracteres']
  },
  telefono: {
    type: String,
    required: [true, 'El teléfono/WhatsApp es obligatorio'],
    trim: true,
    maxlength: [25, 'El teléfono no puede exceder 25 caracteres']
  },
  fecha: {
    type: String,
    required: [true, 'La fecha es obligatoria'],
    match: [/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha inválido (YYYY-MM-DD)']
  },
  hora: {
    type: String,
    required: [true, 'La hora es obligatoria'],
    match: [/^\d{2}:\d{2}$/, 'Formato de hora inválido (HH:mm)']
  },
  personas: {
    type: Number,
    required: true,
    min: [1, 'Mínimo 1 persona'],
    max: [50, 'Máximo 50 personas']
  },
  zona: {
    type: String,
    trim: true,
    default: '',
    maxlength: 60
  },
  ocasion: {
    type: String,
    trim: true,
    default: '',
    maxlength: 60
  },
  notas: {
    type: String,
    trim: true,
    default: '',
    maxlength: 300
  },
  estado: {
    type: String,
    enum: ['pendiente', 'confirmada', 'en_mesa', 'finalizada', 'cancelada', 'no_show'],
    default: 'pendiente'
  },
  pagada: {
    type: Boolean,
    default: false
  },
  liberadaAt: {
    type: Date,
    default: null
  },
  mesaAsignada: {
    type: String,
    trim: true,
    default: ''
  },
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    default: null
  },
  atendidoPor: {
    type: String,
    default: ''
  },
  sentadoAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true,
  versionKey: false
});

reservaSchema.index({ adminId: 1, fecha: 1, hora: 1 });
reservaSchema.index({ adminId: 1, estado: 1, fecha: 1 });
reservaSchema.index({ codigo: 1 }, { unique: true });

reservaSchema.pre('validate', async function (next) {
  if (this.codigo) return next();
  try {
    for (let i = 0; i < 12; i++) {
      const candidate = generarCodigoReserva();
      const exists = await this.constructor.exists({ codigo: candidate, _id: { $ne: this._id } });
      if (!exists) {
        this.codigo = candidate;
        return next();
      }
    }
    return next(new Error('No se pudo generar un código único para la reserva'));
  } catch (err) {
    return next(err);
  }
});

module.exports = mongoose.model('Reserva', reservaSchema);

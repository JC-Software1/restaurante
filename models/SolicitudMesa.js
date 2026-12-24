const mongoose = require('mongoose');

function normalizarTexto(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const solicitudMesaSchema = new mongoose.Schema({
  tipo: {
    type: String,
    enum: ['llamar_mesero', 'pedir_cuenta'],
    required: true
  },
  mesa: {
    type: String,
    required: true,
    trim: true,
    maxlength: 60
  },
  mesaNormalizada: {
    type: String,
    required: true,
    lowercase: true,
    trim: true
  },
  restaurante: {
    type: String,
    required: true,
    trim: true
  },
  sede: {
    type: String,
    default: ''
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  ordenId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    default: null
  },
  totalCuenta: {
    type: Number,
    default: null
  },
  totalPagado: {
    type: Number,
    default: 0
  },
  itemsCuenta: {
    type: Array,
    default: []
  },
  estado: {
    type: String,
    enum: ['activa', 'atendida'],
    default: 'activa'
  },
  atendidaPor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  atendidaEn: {
    type: Date,
    default: null
  }
}, {
  timestamps: true,
  versionKey: false
});

solicitudMesaSchema.pre('validate', function (next) {
  if (this.mesa) this.mesaNormalizada = normalizarTexto(this.mesa);
  next();
});

solicitudMesaSchema.index({ restaurante: 1, mesaNormalizada: 1, tipo: 1, estado: 1 });
solicitudMesaSchema.index({ estado: 1, createdAt: -1 });

module.exports = mongoose.model('SolicitudMesa', solicitudMesaSchema);

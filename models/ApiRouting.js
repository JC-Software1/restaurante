const mongoose = require('mongoose');

const PRIMARY_ORIGIN = 'https://restaurante-1-1bo2.onrender.com';
const SECONDARY_ORIGIN = 'https://restaurante-8cji.onrender.com';

const apiRoutingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true, index: true },
    forcedOrigin: {
      type: String,
      default: null,
      validate: {
        validator(value) {
          return value === null || value === PRIMARY_ORIGIN || value === SECONDARY_ORIGIN;
        },
        message: 'forcedOrigin debe ser null o una de las URLs oficiales de Render',
      },
    },
    updatedBy: { type: String, default: null },
  },
  { timestamps: true }
);

apiRoutingSchema.statics.PRIMARY_ORIGIN = PRIMARY_ORIGIN;
apiRoutingSchema.statics.SECONDARY_ORIGIN = SECONDARY_ORIGIN;

module.exports = mongoose.model('ApiRouting', apiRoutingSchema);

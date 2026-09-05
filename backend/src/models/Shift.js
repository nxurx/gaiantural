const mongoose = require('mongoose');

const breakSchema = new mongoose.Schema({
  startedAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0 },
}, { _id: true });

const sessionSchema = new mongoose.Schema({
  startedAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0 },
  csvListId: { type: mongoose.Schema.Types.ObjectId, ref: 'CsvList', default: null },
  csvCount: { type: Number, default: 0 },
  leadCount: { type: Number, default: 0 },
  source: { type: String, default: 'call_queue' },
}, { _id: true });

const eventSchema = new mongoose.Schema({
  type: { type: String, required: true },
  at: { type: Date, required: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { _id: false });

const shiftSchema = new mongoose.Schema({
  agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  status: { type: String, enum: ['active', 'completed'], default: 'active', index: true },
  startedAt: { type: Date, required: true, default: Date.now },
  endedAt: { type: Date, default: null },
  breaks: { type: [breakSchema], default: [] },
  queueSessions: { type: [sessionSchema], default: [] },
  events: { type: [eventSchema], default: [] },
  summary: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

// One active shift per agent is enforced by MongoDB, including concurrent requests.
shiftSchema.index({ agent: 1, status: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
shiftSchema.index({ agent: 1, startedAt: -1 });
shiftSchema.index({ status: 1, startedAt: -1 });

module.exports = mongoose.model('Shift', shiftSchema);

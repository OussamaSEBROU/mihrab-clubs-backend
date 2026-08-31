const mongoose = require('mongoose');

/**
 * @typedef Quote
 */
const quoteSchema = new mongoose.Schema({
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
  stageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Stage' },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true },
  quoteText: { type: String, required: true, maxlength: 2000 },
  pageReference: { type: Number },
  reflection: { type: String, maxlength: 1000 },
  visibility: { type: String, enum: ['visible', 'hidden'], default: 'visible' }
}, {
  timestamps: true
});

quoteSchema.index({ groupId: 1, createdAt: -1 });

module.exports = mongoose.model('Quote', quoteSchema);

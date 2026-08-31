const mongoose = require('mongoose');

/**
 * @typedef Stage
 */
const stageSchema = new mongoose.Schema({
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
  orderIndex: { type: Number, required: true },
  title: { type: String, required: true, maxlength: 200 },
  description: { type: String, maxlength: 500 },
  pageStart: { type: Number },
  pageEnd: { type: Number },
  chapterReference: { type: String },
  startsAt: { type: Date },
  endsAt: { type: Date },
  status: { type: String, enum: ['upcoming', 'active', 'completed', 'archived'], default: 'upcoming' },
  spoilerLevel: { type: Number, default: 1 },
  discussionQuestion: { type: String, maxlength: 500 },
  discussionOpen: { type: Boolean, default: false }
}, {
  timestamps: true
});

stageSchema.index({ groupId: 1, orderIndex: 1 });

module.exports = mongoose.model('Stage', stageSchema);

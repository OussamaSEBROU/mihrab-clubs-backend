const mongoose = require('mongoose');

/**
 * @typedef JoinRequest
 */
const joinRequestSchema = new mongoose.Schema({
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser' },
  reviewedAt: { type: Date },
  message: { type: String, maxlength: 200 }
}, {
  timestamps: true
});

joinRequestSchema.index({ groupId: 1, status: 1 });
joinRequestSchema.index({ groupId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('JoinRequest', joinRequestSchema);

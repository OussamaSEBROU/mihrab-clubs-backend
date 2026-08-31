const mongoose = require('mongoose');

/**
 * @typedef Invite
 */
const inviteSchema = new mongoose.Schema({
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
  tokenHash: { type: String, required: true, unique: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true },
  status: { type: String, enum: ['active', 'revoked', 'expired'], default: 'active' },
  expiresAt: { type: Date },
  maxUses: { type: Number, default: 0 },
  usesCount: { type: Number, default: 0 }
}, {
  timestamps: true
});

inviteSchema.index({ tokenHash: 1 }, { unique: true });
inviteSchema.index({ groupId: 1, status: 1 });

module.exports = mongoose.model('Invite', inviteSchema);

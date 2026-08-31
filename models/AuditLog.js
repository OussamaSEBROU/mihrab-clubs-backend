const mongoose = require('mongoose');

/**
 * @typedef AuditLog
 */
const auditLogSchema = new mongoose.Schema({
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true },
  actorRole: { type: String },
  action: { type: String, required: true },
  targetType: { type: String },
  targetId: { type: String },
  previousValue: { type: mongoose.Schema.Types.Mixed },
  newValue: { type: mongoose.Schema.Types.Mixed },
  reason: { type: String, maxlength: 300 },
  metadata: { type: mongoose.Schema.Types.Mixed }
}, {
  timestamps: { createdAt: true, updatedAt: false },
  strict: false
});

auditLogSchema.index({ groupId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);

const mongoose = require('mongoose');

/**
 * @typedef Group
 */
const groupSchema = new mongoose.Schema({
  name: { type: String, required: true, minlength: 2, maxlength: 100 },
  description: { type: String, maxlength: 500 },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true },
  privacy: { type: String, enum: ['private', 'public', 'personal'], default: 'private' },
  status: { type: String, enum: ['active', 'archived', 'deleted'], default: 'active' },
  maxMembers: { type: Number, default: 70, max: 70 },
  joinApprovalRequired: { type: Boolean, default: true },
  welcomeMessage: { type: String, maxlength: 300 },
  avatarUrl: { type: String },
  currentBookId: { type: String },
  currentBookTitle: { type: String },
  currentBookAuthor: { type: String },
  bookVisibleToMembers: { type: Boolean, default: false },
  bookReadableByMembers: { type: Boolean, default: false },
  sharedQuotesEnabled: { type: Boolean, default: true },
  stagesEnabled: { type: Boolean, default: false },
  pinnedMessageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
  memberCount: { type: Number, default: 1 },
  inviteVersion: { type: Number, default: 1 },
  notificationSettings: {
    newMessage: { type: Boolean, default: true },
    newMember: { type: Boolean, default: true },
    stageChange: { type: Boolean, default: true }
  }
}, {
  timestamps: true
});

groupSchema.index({ ownerId: 1 });
groupSchema.index({ status: 1, privacy: 1 });

module.exports = mongoose.model('Group', groupSchema);

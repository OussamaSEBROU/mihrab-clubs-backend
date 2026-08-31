const mongoose = require('mongoose');

/**
 * @typedef Message
 */
const messageSchema = new mongoose.Schema({
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
  stageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Stage' },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true },
  type: { type: String, enum: ['thought', 'question', 'review', 'quote', 'announcement', 'reply'], default: 'thought' },
  body: { type: String, required: true, maxlength: 5000 },
  pageReference: { type: Number },
  chapterReference: { type: String },
  spoilerLevel: { type: Number, default: 0 },
  replyToMessageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
  isPinned: { type: Boolean, default: false },
  pinnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser' },
  pinnedAt: { type: Date },
  isEdited: { type: Boolean, default: false },
  editedAt: { type: Date },
  reactions: { type: Map, of: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser' }] },
  visibility: { type: String, enum: ['visible', 'hidden', 'deleted'], default: 'visible' },
  deletedAt: { type: Date },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser' },
  clientOperationId: { type: String, unique: true, sparse: true },
  version: { type: Number, default: 1 }
}, {
  timestamps: true
});

messageSchema.index({ groupId: 1, createdAt: -1 });
messageSchema.index({ groupId: 1, stageId: 1 });
messageSchema.index({ clientOperationId: 1 }, { sparse: true, unique: true });
messageSchema.index({ authorId: 1 });

module.exports = mongoose.model('Message', messageSchema);

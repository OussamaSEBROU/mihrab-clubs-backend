const mongoose = require('mongoose');

/**
 * @typedef Member
 */
const memberSchema = new mongoose.Schema({
  groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true },
  role: { type: String, enum: ['owner', 'full_admin', 'content_admin', 'member_admin', 'discussion_mod', 'member', 'readonly'], default: 'member' },
  permissions: {
    manage_group_info: { type: Boolean, default: false },
    manage_members: { type: Boolean, default: false },
    manage_admins: { type: Boolean, default: false },
    manage_invite_links: { type: Boolean, default: false },
    post_messages: { type: Boolean, default: true },
    delete_messages: { type: Boolean, default: false },
    edit_others_messages: { type: Boolean, default: false },
    pin_messages: { type: Boolean, default: false },
    manage_discussions: { type: Boolean, default: false },
    manage_stages: { type: Boolean, default: false },
    manage_spoilers: { type: Boolean, default: false },
    manage_shared_book: { type: Boolean, default: false },
    manage_book_access: { type: Boolean, default: false },
    manage_quotes: { type: Boolean, default: false },
    manage_notifications: { type: Boolean, default: false },
    view_member_list: { type: Boolean, default: true },
    view_member_reading_status: { type: Boolean, default: false },
    archive_group: { type: Boolean, default: false },
    delete_group: { type: Boolean, default: false }
  },
  status: { type: String, enum: ['active', 'muted', 'banned', 'left', 'removed'], default: 'active' },
  mutedUntil: { type: Date },
  joinedAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date }
}, {
  timestamps: true
});

memberSchema.index({ groupId: 1, userId: 1 }, { unique: true });
memberSchema.index({ groupId: 1, role: 1 });
memberSchema.index({ userId: 1 });

module.exports = mongoose.model('Member', memberSchema);

const mongoose = require('mongoose');

/**
 * @typedef ClubUser
 * @property {string} deviceId
 * @property {string} nickname
 * @property {number} avatarIndex
 * @property {string} recoveryCode
 * @property {boolean} isActive
 * @property {Date} lastSeenAt
 */

const clubUserSchema = new mongoose.Schema({
  deviceId: { type: String, unique: true, required: true, index: true },
  nickname: { type: String, required: true, minlength: 2, maxlength: 30 },
  avatarIndex: { type: Number, default: 0, min: 0, max: 11 },
  recoveryCode: { type: String },
  isActive: { type: Boolean, default: true },
  lastSeenAt: { type: Date }
}, {
  timestamps: true
});

module.exports = mongoose.model('ClubUser', clubUserSchema);

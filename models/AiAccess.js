const mongoose = require('mongoose');

// طلبات/صلاحيات الترجمة الذكية (قائمة الانتظار) + عدّاد الاستعمال اليومي لكل مستخدم
const aiAccessSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClubUser', required: true, unique: true },
  nickname: { type: String },
  name: { type: String, maxlength: 80 },
  email: { type: String, maxlength: 120 },
  note: { type: String, maxlength: 300 },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'later', 'suspended'], default: 'pending' },
  emailVerified: { type: Boolean, default: false },
  suspendedUntil: { type: Date },            // فارغ مع status=suspended يعني إيقافاً دائماً
  suspendReason: { type: String, default: '' },
  requestedAt: { type: Date, default: Date.now },
  decidedAt: { type: Date },
  dayKey: { type: String, default: '' },
  dayCount: { type: Number, default: 0 },
  totalCount: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('AiAccess', aiAccessSchema);


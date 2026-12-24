const mongoose = require('mongoose');

// ترجمات الصفحات (مشتركة بين المستخدمين: نفس الكتاب + الصفحة + اللغة تُترجم مرة واحدة) + ملف الكتاب (الحقل المعرفي والمصطلحات)
const pageSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },   // bookKey|page|lang
  text: { type: String, required: true },
  marks: [{ _id: false, tgt: String, src: String }],   // المصطلحات المحورية: المترجَم + الأصل
  checked: Boolean,   // فُحصت أنها مترجمة فعلاً
  createdAt: { type: Date, default: Date.now, expires: 60 * 86400 },
});
const dossierSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },   // bookKey|lang
  title: String,
  field: String,        // الحقل البحثي
  register: String,     // أسلوب الكتاب ومستواه اللغوي
  summary: String,      // خلاصة متجددة لما سبق (تسلسل الأفكار)
  terms: [{ _id: false, src: String, tgt: String }],
  updatedAt: { type: Date, default: Date.now, expires: 120 * 86400 },
});
const usageSchema = new mongoose.Schema({ _id: String, count: { type: Number, default: 0 } }); // عدّاد الطلبات العام لكل يوم

// استعمال كل مستخدم في اليوم (للتقرير): reqs = طلبات للنموذج (RPD) · hits = من الذاكرة · الذروات بالدقيقة
const dailySchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },   // day|userId  (userId='ALL' للمجموع)
  day: { type: String, index: true },
  userId: String,
  reqs: { type: Number, default: 0 }, hits: { type: Number, default: 0 },
  inTok: { type: Number, default: 0 }, outTok: { type: Number, default: 0 },
  peakRpm: { type: Number, default: 0 }, peakTpm: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now, expires: 120 * 86400 },
});
// رموز تأكيد البريد (تنتهي تلقائياً)
const codeSchema = new mongoose.Schema({
  userId: { type: String, unique: true },
  email: String, codeHash: String, attempts: { type: Number, default: 0 },
  sentAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, expires: 0 },
});

module.exports = {
  AiDaily: mongoose.models.AiDaily || mongoose.model('AiDaily', dailySchema),
  AiCode: mongoose.models.AiCode || mongoose.model('AiCode', codeSchema),
  AiPage: mongoose.models.AiPage || mongoose.model('AiPage', pageSchema),
  AiDossier: mongoose.models.AiDossier || mongoose.model('AiDossier', dossierSchema),
  AiUsage: mongoose.models.AiUsage || mongoose.model('AiUsage', usageSchema),
};

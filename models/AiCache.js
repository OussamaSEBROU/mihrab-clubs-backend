const mongoose = require('mongoose');

// ترجمات الصفحات (مشتركة بين المستخدمين: نفس الكتاب + الصفحة + اللغة تُترجم مرة واحدة) + ملف الكتاب (الحقل المعرفي والمصطلحات)
const pageSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },   // bookKey|page|lang
  text: { type: String, required: true },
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

module.exports = {
  AiPage: mongoose.models.AiPage || mongoose.model('AiPage', pageSchema),
  AiDossier: mongoose.models.AiDossier || mongoose.model('AiDossier', dossierSchema),
  AiUsage: mongoose.models.AiUsage || mongoose.model('AiUsage', usageSchema),
};

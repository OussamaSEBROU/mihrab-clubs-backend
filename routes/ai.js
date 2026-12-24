// الترجمة السياقية بالذكاء الاصطناعي (Gemini) — المفتاح يبقى هنا في الخادم فقط (GEMINI_API_KEY)
//   عام:    GET /api/ai/config
//   مستخدم: POST /api/ai/verify-email · POST /api/ai/request · GET /api/ai/status · POST /api/ai/translate
//   أنت:    GET/POST /api/ai/decide (من الإيميل) · GET /api/ai/admin?k= (لوحة التحكم) · GET /api/ai/report?k= (تقرير يومي)
// متغيرات Render: GEMINI_API_KEY · AI_ADMIN_SECRET · (BREVO_API_KEY أو RESEND_API_KEY) · MAIL_FROM · PUBLIC_API_URL · AI_ADMIN_EMAIL
//   اختيارية: GEMINI_MODEL · AI_USER_DAILY (25) · AI_GLOBAL_DAILY (450) · AI_GLOBAL_RPM (12) · AI_BUSY_RETRY_SEC (7200)
//             AI_REAL_RPD (500) · AI_REAL_RPM (15) · AI_REAL_TPM (250000)  ← حدود Google الحقيقية لعرضها في التقرير
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const auth = require('../middleware/auth');
const AiAccess = require('../models/AiAccess');
const { AiPage, AiDossier, AiUsage, AiDaily, AiCode } = require('../models/AiCache');
const mail = require('../services/aiMail');

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const ADMIN_EMAIL = process.env.AI_ADMIN_EMAIL || 'oussama.sebrou@gmail.com';
const USER_DAILY = num(process.env.AI_USER_DAILY, 25);
const GLOBAL_DAILY = num(process.env.AI_GLOBAL_DAILY, 450);
const GLOBAL_RPM = num(process.env.AI_GLOBAL_RPM, 12);
const BUSY_RETRY = num(process.env.AI_BUSY_RETRY_SEC, 7200);
const LIMITS = () => ({ userDaily: USER_DAILY, rpd: num(process.env.AI_REAL_RPD, 500), rpm: num(process.env.AI_REAL_RPM, 15), tpm: num(process.env.AI_REAL_TPM, 250000), model: MODEL });
const SECRET = () => process.env.AI_ADMIN_SECRET || '';
const API_URL = () => (process.env.PUBLIC_API_URL || 'https://mihrab-clubs-backend.onrender.com').replace(/\/$/, '');
const LANGS = { ar: 'Arabic', en: 'English', fr: 'French', es: 'Spanish', de: 'German', it: 'Italian', pt: 'Portuguese', ru: 'Russian', tr: 'Turkish', fa: 'Persian', ur: 'Urdu', zh: 'Simplified Chinese', ja: 'Japanese', id: 'Indonesian' };
const esc = mail.esc;

const dayKeyOf = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });   // يوم حدود Google
const dayKey = () => dayKeyOf(Date.now());
const eqSecret = (a) => { const s = SECRET(); if (!s || !a) return false; const x = Buffer.from(String(a)), y = Buffer.from(s); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// ── رابط قرارك الموقّع ──
const sign = (id) => {
  const body = Buffer.from(JSON.stringify({ id: String(id), exp: Date.now() + 14 * 86400000 })).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', SECRET()).update(body).digest('base64url');
};
const verify = (t) => {
  try {
    if (!SECRET() || !t) return null;
    const [body, mac] = String(t).split('.');
    const good = crypto.createHmac('sha256', SECRET()).update(body).digest('base64url');
    if (!mac || mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch (_) { return null; }
};

// ── إيميلات تخصّك ──
async function sendAdminMail(acc) {
  const t = sign(acc._id);
  const link = (a) => `${API_URL()}/api/ai/decide?t=${encodeURIComponent(t)}&a=${a}`;
  const btn = (a, label, bg) => `<a href="${link(a)}" style="display:inline-block;margin:4px;padding:12px 22px;border-radius:10px;background:${bg};color:#fff;font-weight:700;text-decoration:none;font-family:Arial">${label}</a>`;
  const html = `<div dir="rtl" style="font-family:Arial;background:#000a00;color:#fff;padding:24px;border-radius:14px;max-width:520px">
    <h2 style="color:#ef4444;margin:0 0 12px">طلب تفعيل الترجمة السياقية بالذكاء الاصطناعي</h2>
    <p style="margin:4px 0">الاسم: <b>${esc(acc.name)}</b></p>
    <p style="margin:4px 0">البريد: <b>${esc(acc.email)}</b> ${acc.emailVerified ? '<span style="color:#34d399">(مؤكَّد بالرمز)</span>' : '<span style="color:#fbbf24">(غير مؤكَّد)</span>'}</p>
    <p style="margin:4px 0">الاسم المستعار: ${esc(acc.nickname)}</p>
    <p style="margin:4px 0;color:#aaa;font-size:12px">المعرّف الرقمي: ${esc(acc.userId)}</p>
    ${acc.note ? `<p style="margin:8px 0;padding:8px;background:#111;border-radius:8px">${esc(acc.note)}</p>` : ''}
    <div style="margin-top:16px">${btn('approve', 'قبول', '#059669')}${btn('later', 'لاحقاً', '#d97706')}${btn('reject', 'رفض', '#dc2626')}</div>
    <p style="margin-top:14px;color:#888;font-size:11px">كل زر يفتح صفحة تأكيد بنقرة واحدة، ثم تصل المتقدّم رسالة مهذّبة تلقائياً. للإيقاف أو التعطيل لاحقاً: لوحة التحكم.</p></div>`;
  return (await mail.send({ to: ADMIN_EMAIL, subject: `طلب ترجمة سياقية: ${acc.name || acc.nickname}`, html })).ok;
}

const page = (title, body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;background:#000a00;color:#fff;font-family:Arial,sans-serif;padding:20px}.c{max-width:760px;margin:auto;border:1px solid #7f1d1d55;border-radius:16px;padding:20px;background:#ffffff08}
h2{color:#ef4444;margin:0 0 12px;font-size:18px}p{margin:6px 0;font-size:14px}.m{color:#9ca3af;font-size:12px}button{border:0;border-radius:9px;padding:9px 14px;color:#fff;font-weight:700;margin:3px;font-size:12px;cursor:pointer}
select,input{background:#0b130b;color:#fff;border:1px solid #ffffff22;border-radius:8px;padding:7px;font-size:12px}.u{border-top:1px solid #ffffff14;padding:12px 0}a{color:#38bdf8}</style></head><body><div class="c">${body}</div></body></html>`;
const ACT = { approve: ['approved', 'قبول', '#059669'], reject: ['rejected', 'رفض', '#dc2626'], later: ['later', 'تأجيل', '#d97706'] };

// تطبيق قرار + إرسال الرسالة المناسبة للمتقدّم. يعيد { acc, mailed }
async function applyDecision(acc, action, opts = {}) {
  const name = acc.name || acc.nickname || 'there';
  let m = null;
  if (action === 'approve') { acc.status = 'approved'; acc.suspendedUntil = undefined; acc.suspendReason = ''; m = mail.tpl.approved({ name, daily: USER_DAILY }); }
  else if (action === 'reject') { acc.status = 'rejected'; m = mail.tpl.rejected({ name }); }
  else if (action === 'later') { acc.status = 'later'; m = mail.tpl.later({ name }); }
  else if (action === 'suspend') {
    const hours = opts.hours === 'perm' ? 0 : num(opts.hours, 24);
    acc.status = 'suspended'; acc.suspendReason = mail.REASONS[opts.reason] ? opts.reason : 'other';
    acc.suspendedUntil = hours ? new Date(Date.now() + hours * 3600000) : undefined;
    m = mail.tpl.suspended({ name, reason: acc.suspendReason, until: acc.suspendedUntil });
  } else if (action === 'reinstate') { acc.status = 'approved'; acc.suspendedUntil = undefined; acc.suspendReason = ''; m = mail.tpl.reinstated({ name, daily: USER_DAILY }); }
  else return { acc, mailed: false };
  acc.decidedAt = new Date();
  await acc.save();
  const r = acc.email && m ? await mail.send({ to: acc.email, subject: m.subject, html: m.html }) : { ok: false };
  return { acc, mailed: r.ok };
}
// إنهاء الإيقاف المؤقت تلقائياً عند انتهاء مدّته
async function refreshSuspension(acc) {
  if (acc && acc.status === 'suspended' && acc.suspendedUntil && acc.suspendedUntil <= new Date()) {
    await applyDecision(acc, 'reinstate');
  }
  return acc;
}

router.get('/decide', async (req, res) => {
  const p = verify(req.query.t);
  if (!p) return res.status(400).send(page('رابط غير صالح', '<h2>الرابط غير صالح أو منتهٍ</h2>'));
  const acc = await AiAccess.findById(p.id).catch(() => null);
  if (!acc) return res.status(404).send(page('غير موجود', '<h2>الطلب غير موجود</h2>'));
  const a = ACT[req.query.a];
  const info = `<p>الاسم: <b>${esc(acc.name)}</b></p><p>البريد: <b>${esc(acc.email)}</b> ${acc.emailVerified ? '✔ مؤكَّد' : ''}</p><p class="m">الحالة الحالية: ${esc(acc.status)} · المعرّف: ${esc(acc.userId)}</p>`;
  const form = (k) => `<form method="POST" action="${API_URL()}/api/ai/decide" style="display:inline"><input type="hidden" name="t" value="${esc(req.query.t)}"><input type="hidden" name="a" value="${k}"><button style="background:${ACT[k][2]}">${ACT[k][1]}</button></form>`;
  res.send(page('قرار الترجمة السياقية', `<h2>${a ? `تأكيد: ${a[1]}` : 'طلب تفعيل الترجمة السياقية'}</h2>${info}<div style="margin-top:12px">${a ? form(req.query.a) : Object.keys(ACT).map(form).join('')}</div><p class="m" style="margin-top:12px">سترسَل للمتقدّم رسالة مهذّبة بالإنجليزية تلقائياً.</p>`));
});

router.post('/decide', express.urlencoded({ extended: false }), async (req, res) => {
  const p = verify(req.body.t);
  const a = ACT[req.body.a];
  if (!p || !a) return res.status(400).send(page('رابط غير صالح', '<h2>الرابط غير صالح أو منتهٍ</h2>'));
  const acc = await AiAccess.findById(p.id).catch(() => null);
  if (!acc) return res.status(404).send(page('غير موجود', '<h2>الطلب غير موجود</h2>'));
  const { mailed } = await applyDecision(acc, req.body.a);
  res.send(page('تم', `<h2>تم: ${a[1]}</h2><p>${esc(acc.name)} — ${esc(acc.email)}</p><p class="m">${mailed ? 'أُرسلت رسالة للمتقدّم.' : 'تعذّر إرسال الرسالة للمتقدّم (راجع إعدادات البريد). القرار نُفِّذ في التطبيق.'}</p>`));
});

// ── لوحة التحكم: قبول/رفض/تأجيل + إيقاف مؤقت أو دائم + إعادة التفعيل، مع الرسالة المقولبة ──
router.get('/admin', async (req, res) => {
  if (!eqSecret(req.query.k)) return res.status(403).send('forbidden');
  const day = dayKey();
  const [list, rows] = await Promise.all([AiAccess.find().sort({ requestedAt: -1 }).limit(150).lean(), AiDaily.find({ day }).lean()]);
  const by = Object.fromEntries(rows.map((r) => [r.userId, r]));
  const k = esc(req.query.k);
  const act = (id, action, label, bg, extra = '') => `<form method="POST" action="${API_URL()}/api/ai/admin/act" style="display:inline"><input type="hidden" name="k" value="${k}"><input type="hidden" name="id" value="${id}"><input type="hidden" name="action" value="${action}">${extra}<button style="background:${bg}">${label}</button></form>`;
  const html = list.map((a) => {
    const u = by[String(a.userId)] || {};
    const susp = a.status === 'suspended' ? `<span style="color:#f87171">موقوف ${a.suspendedUntil ? 'حتى ' + esc(mail.fmtDate(a.suspendedUntil)) : 'نهائياً'} (${esc(a.suspendReason)})</span>` : '';
    const suspendForm = `<form method="POST" action="${API_URL()}/api/ai/admin/act" style="display:inline"><input type="hidden" name="k" value="${k}"><input type="hidden" name="id" value="${a._id}"><input type="hidden" name="action" value="suspend">
<select name="hours"><option value="24">24 ساعة</option><option value="72">3 أيام</option><option value="168">7 أيام</option><option value="perm">نهائي</option></select>
<select name="reason"><option value="heavy">استهلاك مرتفع</option><option value="capacity">ضغط على الخدمة</option><option value="policy">مخالفة الاستعمال</option><option value="maintenance">صيانة</option><option value="other">أسباب تشغيلية</option></select>
<button style="background:#b91c1c">إيقاف + إرسال السبب</button></form>`;
    return `<div class="u"><p><b>${esc(a.name || a.nickname)}</b> · <span dir="ltr">${esc(a.email)}</span> ${a.emailVerified ? '✔' : ''} <span class="m">· ${esc(a.status)} · اليوم ${u.reqs || 0}+${u.hits || 0} · الكل ${a.totalCount}</span> ${susp}</p>
<div>${act(a._id, 'approve', 'قبول', '#059669')}${act(a._id, 'later', 'تأجيل', '#d97706')}${act(a._id, 'reject', 'رفض', '#6b7280')}${a.status === 'suspended' ? act(a._id, 'reinstate', 'إعادة التفعيل', '#2563eb') : ''}</div><div style="margin-top:4px">${suspendForm}</div></div>`;
  }).join('');
  res.send(page('لوحة الترجمة السياقية', `<h2>لوحة الترجمة السياقية (${list.length})</h2><p class="m">يوم ${esc(day)} · <a href="${API_URL()}/api/ai/report?k=${k}&force=1&today=1">أرسل لي تقرير اليوم الآن</a></p>${html || '<p>لا طلبات</p>'}`));
});
router.post('/admin/act', express.urlencoded({ extended: false }), async (req, res) => {
  if (!eqSecret(req.body.k)) return res.status(403).send('forbidden');
  const acc = await AiAccess.findById(req.body.id).catch(() => null);
  if (!acc) return res.status(404).send(page('غير موجود', '<h2>غير موجود</h2>'));
  const { mailed } = await applyDecision(acc, String(req.body.action), { hours: req.body.hours, reason: req.body.reason });
  res.send(page('تم', `<h2>تم تنفيذ: ${esc(req.body.action)}</h2><p>${esc(acc.name)} — ${esc(acc.email)}</p><p class="m">${mailed ? 'أُرسلت رسالة للمستخدم.' : 'لم تُرسل رسالة (راجع إعدادات البريد).'}</p><p><a href="${API_URL()}/api/ai/admin?k=${encodeURIComponent(req.body.k)}">رجوع للوحة</a></p>`));
});

// ── إعداد عام + تأكيد البريد + الطلب ──
router.get('/config', (_req, res) => res.json({ verify: mail.canMailExternal(), userDaily: USER_DAILY }));
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 120;
const hashCode = (c) => crypto.createHash('sha256').update(String(c) + SECRET()).digest('hex');

router.post('/verify-email', auth, async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const name = String(req.body.name || '').trim().slice(0, 80);
    if (!emailOk(email)) return res.status(400).json({ error: 'BAD_EMAIL' });
    if (!mail.canMailExternal()) return res.json({ verify: false });
    const prev = await AiCode.findOne({ userId: String(req.userId) });
    if (prev && Date.now() - prev.sentAt.getTime() < 60000) return res.status(429).json({ error: 'WAIT', retryAfterSec: Math.ceil((60000 - (Date.now() - prev.sentAt.getTime())) / 1000) });
    const code = String(crypto.randomInt(100000, 1000000));
    const m = mail.tpl.code({ name, code });
    const r = await mail.send({ to: email, subject: m.subject, html: m.html });
    if (!r.ok) return res.status(502).json({ error: 'MAIL_FAILED' });
    await AiCode.updateOne({ userId: String(req.userId) }, { $set: { email, codeHash: hashCode(code), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + 10 * 60000) } }, { upsert: true });
    res.json({ verify: true, sent: true });
  } catch (e) { console.log('[ai] verify-email', e.message); res.status(500).json({ error: 'Server error' }); }
});

router.post('/request', auth, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 80);
    const email = String(req.body.email || '').trim().toLowerCase();
    const note = String(req.body.note || '').trim().slice(0, 300);
    const code = String(req.body.code || '').trim();
    if (name.length < 2 || !emailOk(email)) return res.status(400).json({ error: 'BAD_INPUT' });
    let acc = await AiAccess.findOne({ userId: req.userId });
    if (acc && (acc.status === 'approved' || acc.status === 'suspended')) return res.json({ status: acc.status });
    let verified = false;
    if (mail.canMailExternal()) {
      const rec = await AiCode.findOne({ userId: String(req.userId) });
      if (!rec || rec.email !== email || rec.expiresAt < new Date()) return res.status(400).json({ error: 'CODE_REQUIRED' });
      if (rec.attempts >= 5) return res.status(429).json({ error: 'CODE_LOCKED' });
      if (rec.codeHash !== hashCode(code)) { rec.attempts += 1; await rec.save(); return res.status(400).json({ error: 'BAD_CODE', left: 5 - rec.attempts }); }
      await AiCode.deleteOne({ _id: rec._id });
      verified = true;
    }
    if (acc && acc.status === 'pending' && Date.now() - acc.requestedAt.getTime() < 10 * 60 * 1000) return res.json({ status: 'pending' });
    if (!acc) acc = new AiAccess({ userId: req.userId });
    Object.assign(acc, { nickname: req.user.nickname, name, email, note, emailVerified: verified, status: 'pending', requestedAt: new Date() });
    await acc.save();
    const mailed = await sendAdminMail(acc);
    res.json({ status: 'pending', mailed });
  } catch (e) { console.log('[ai] request error', e.message); res.status(500).json({ error: 'Server error' }); }
});

router.get('/status', auth, async (req, res) => {
  try {
    let acc = await AiAccess.findOne({ userId: req.userId });
    if (!acc) return res.json({ status: 'none', limit: USER_DAILY });
    acc = await refreshSuspension(acc);
    const used = acc.dayKey === dayKey() ? acc.dayCount : 0;
    res.json({ status: acc.status, limit: USER_DAILY, remaining: Math.max(0, USER_DAILY - used), until: acc.suspendedUntil || null, reason: acc.suspendReason || '' });
  } catch (_) { res.status(500).json({ error: 'Server error' }); }
});

// ── قياس الاستعمال (RPD/RPM/TPM) ──
const win = new Map();
function bump(key, tok) {
  const now = Date.now(); const a = win.get(key) || [];
  a.push({ t: now, tok }); while (a.length && now - a[0].t > 60000) a.shift(); win.set(key, a);
  return { rpm: a.length, tpm: a.reduce((s, x) => s + x.tok, 0) };
}
async function record(userId, kind, usage) {
  try {
    const day = dayKey();
    const upd = async (uid, peaks) => AiDaily.updateOne({ key: `${day}|${uid}` }, {
      $setOnInsert: { day, userId: uid },
      $inc: kind === 'hit' ? { hits: 1 } : { reqs: 1, inTok: usage.inTok, outTok: usage.outTok },
      ...(peaks ? { $max: { peakRpm: peaks.rpm, peakTpm: peaks.tpm } } : {}),
    }, { upsert: true });
    if (kind === 'hit') { await upd(String(userId)); await upd('ALL'); return; }
    const tok = usage.inTok + usage.outTok;
    await upd(String(userId), bump(String(userId), tok)); await upd('ALL', bump('ALL', tok));
  } catch (_) { /* القياس لا يُفشل الترجمة */ }
}

// ── التقرير اليومي ──
async function buildReport(day) {
  const [rows, accs] = await Promise.all([AiDaily.find({ day }).lean(), AiAccess.find({ status: { $in: ['approved', 'suspended'] } }).lean()]);
  const by = Object.fromEntries(rows.map((r) => [r.userId, r]));
  const users = accs.map((a) => ({ ...(by[String(a.userId)] || {}), name: a.name, nickname: a.nickname, email: a.email, status: a.status }))
    .sort((x, y) => ((y.reqs || 0) + (y.hits || 0)) - ((x.reqs || 0) + (x.hits || 0)));
  return mail.renderReport({ day, users, all: by.ALL || {}, limits: LIMITS() });
}
async function sendReport(day, force) {
  const mark = `report|${day}`;
  if (!force && await AiUsage.findById(mark).lean()) return { sent: false, reason: 'already' };
  const r = await mail.send({ to: ADMIN_EMAIL, subject: `تقرير الترجمة السياقية — ${day}`, html: await buildReport(day) });
  if (r.ok) await AiUsage.updateOne({ _id: mark }, { $set: { count: 1 } }, { upsert: true });
  return { sent: r.ok };
}
// يومٌ كامل انتهى بتوقيت Google (يبدأ اليوم الجديد منتصف الليل بتوقيت المحيط الهادئ)
const lastFullDay = () => dayKeyOf(Date.now() - 12 * 3600 * 1000);
router.get('/report', async (req, res) => {
  if (!eqSecret(req.query.k)) return res.status(403).send('forbidden');
  const day = req.query.today ? dayKey() : (String(req.query.day || '') || lastFullDay());
  const r = await sendReport(day, !!req.query.force);
  res.send(page('التقرير', `<h2>${r.sent ? 'أُرسل التقرير إلى بريدك' : r.reason === 'already' ? 'أُرسل تقرير هذا اليوم من قبل' : 'تعذّر إرسال التقرير (راجع إعدادات البريد)'}</h2><p class="m">اليوم: ${esc(day)}</p>`));
});
// احتياط: إن كان الخادم مستيقظاً بعد 09:00 UTC نرسل تقرير اليوم المنتهي مرة واحدة
setInterval(() => { try { if (new Date().getUTCHours() >= 9 && SECRET() && require('mongoose').connection.readyState === 1) sendReport(lastFullDay(), false); } catch (_) {} }, 3600 * 1000).unref();

// ── الترجمة ──
const stamps = [];
const rpmOk = () => { const now = Date.now(); while (stamps.length && now - stamps[0] > 60000) stamps.shift(); return stamps.length < GLOBAL_RPM; };
const inflight = new Map();

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    translation: { type: 'STRING' },
    field: { type: 'STRING' }, register: { type: 'STRING' }, summary: { type: 'STRING' },
    terms: { type: 'ARRAY', items: { type: 'OBJECT', properties: { src: { type: 'STRING' }, tgt: { type: 'STRING' } }, required: ['src', 'tgt'] } },
    keyTerms: { type: 'ARRAY', items: { type: 'OBJECT', properties: { src: { type: 'STRING' }, tgt: { type: 'STRING' } }, required: ['src', 'tgt'] } },
  },
  required: ['translation', 'keyTerms'],   // بلا إلزام يُسقط النموذج المصطلحات أحياناً
};

const bodyOnly = (t) => String(t).split('\n').filter((l) => !/^\s*\[\[(R|N)\]\]/.test(l)).join('\n');
// بنية الصفحة (fmt 2): كتلة لكل سطر بوسمها
const LAYOUT_RULES = `- LAYOUT: the page is given as one block per line. A line may start with a tag: [[R]] running head and page number, [[H]] heading, [[N]] footnote; a line without a tag is a body paragraph.
- "translation" must contain the same blocks in the same order, one per line, each starting with the same tag. Never merge, split, drop or reorder blocks. Separate lines with a newline.
- In [[N]] blocks keep the note number first; translate explanatory prose, but keep bibliographic references (titles, abbreviations, page and line numbers) in their original form.
- If the page arrives as an image, identify these blocks yourself and tag them the same way.`;

function buildPrompt({ title, author, page, totalPages, langName, dossier, prevTail, fmt }) {
  const d = dossier || {};
  const terms = (d.terms || []).slice(-60).map((t) => `${t.src} => ${t.tgt}`).join('\n');
  return `You are a senior specialist translator working inside a reading app. You translate ONE page of a book at a time into ${langName}, while keeping the whole book coherent.

BOOK: "${title || 'Unknown'}"${author ? ` by ${author}` : ''}. Page ${page + 1}${totalPages ? ` of ${totalPages}` : ''}.
${d.field ? `RESEARCH FIELD: ${d.field}` : 'RESEARCH FIELD: not known yet — infer it from this page.'}
${d.register ? `STYLE & REGISTER: ${d.register}` : ''}
${d.summary ? `WHAT HAS BEEN ARGUED SO FAR (continue this thread, do not repeat it): ${d.summary}` : ''}
${terms ? `ESTABLISHED TERMINOLOGY (always reuse exactly):\n${terms}` : ''}
${prevTail ? `END OF THE PREVIOUS PAGE'S TRANSLATION (this page may continue mid-sentence):\n${prevTail}` : ''}

RULES
- Translate by meaning and context, in the established academic voice of the field; never word-for-word. Use the field's standard terms in ${langName}.
- Keep the author's argument structure, paragraph breaks, quotations, footnote numbers and emphasis. Do not summarize, explain or add commentary inside the translation.
- Names: transliterate consistently.
${fmt === 2 ? LAYOUT_RULES : '- Ignore running headers, page numbers and scan noise unless meaningful.'}
- If the page is blank or has no readable text, return an empty translation.
- Also return: "field" (short phrase), "register" (one short sentence on style/language level), "summary" (max 60 words: the book's argument up to and including this page, merging the earlier summary), "terms" (up to 8 NEW key terms: source term => chosen translation, only when useful), and "keyTerms": the 3 to 7 most central technical terms or concepts of THIS page as pairs {src: the exact term in the original language, tgt: the exact phrase as it appears VERBATIM inside your translation}. tgt must be a substring of "translation".
Return JSON only.`;
}

async function callGemini(prompt, text, image, { schema = SCHEMA, extra = [] } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) { const e = new Error('NO_KEY'); e.code = 'NO_KEY'; throw e; }
  const parts = [{ text: prompt }];
  if (text) parts.push({ text: `PAGE TEXT:\n${text}` });
  if (image) parts.push({ inlineData: { mimeType: 'image/jpeg', data: image } });
  parts.push(...extra);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    stamps.push(Date.now());
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: 6000 } }),
    });
    if (r.status === 429 || r.status === 503) { const e = new Error('UPSTREAM_BUSY'); e.code = 'BUSY'; throw e; }
    if (!r.ok) { const t = await r.text(); console.log('[ai] gemini', r.status, t.slice(0, 300)); const e = new Error('UPSTREAM'); e.code = 'UPSTREAM'; throw e; }
    const j = await r.json();
    const raw = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts.map((p) => p.text || '').join('');
    if (!raw) { const e = new Error('EMPTY'); e.code = 'UPSTREAM'; throw e; }
    const u = j.usageMetadata || {};
    let out; try { out = JSON.parse(raw); } catch (_) { out = { translation: raw }; }
    return { out, usage: { inTok: u.promptTokenCount || 0, outTok: u.candidatesTokenCount || 0 } };
  } finally { clearTimeout(timer); }
}

// المصطلحات المحورية: نقبل فقط ما يظهر حرفياً في الترجمة (لتظليلها بأمان)، بلا تكرار
function cleanMarks(list, translation) {
  const seen = new Set(); const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    const tgt = String((m && m.tgt) || '').trim(); const src = String((m && m.src) || '').trim();
    if (tgt.length < 2 || tgt.length > 60 || src.length < 2 || src.length > 80 || !translation.includes(tgt) || seen.has(tgt)) continue;
    seen.add(tgt); out.push({ tgt, src });
    if (out.length >= 7) break;
  }
  return out;
}

// ── كشف «الترجمة» التي أعادت النص الأصلي كما هو ──
const SCRIPTS = { ar: /\p{Script=Arabic}/gu, fa: /\p{Script=Arabic}/gu, ur: /\p{Script=Arabic}/gu, ru: /\p{Script=Cyrillic}/gu, zh: /\p{Script=Han}/gu, ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu };
const letters = (s) => (s.match(/\p{L}/gu) || []).length;
const scriptRatio = (s, lang) => (s.match(SCRIPTS[lang]) || []).length / (letters(s) || 1);
const words = (s) => String(s).toLowerCase().match(/\p{L}{4,}/gu) || [];
// هل بقيت كتلة متن طويلة (أو المتن كله) دون ترجمة؟ الرأس والحواشي تُستثنى لأن المراجع تبقى بلغتها
function isEcho(tr, source, lang) {
  const blocks = bodyOnly(tr).split('\n').map((l) => l.replace(/^\s*\[\[H\]\]\s*/, '')).filter((l) => l.trim());
  if (!blocks.length) return false;
  const all = blocks.join(' ');
  const src = new Set(words(source));
  const same = (s) => {
    if (SCRIPTS[lang]) return scriptRatio(s, lang) < 0.25;
    const w = words(s);
    return src.size > 0 && w.length > 0 && w.filter((x) => src.has(x)).length / w.length > 0.8;
  };
  return (letters(all) >= 40 && same(all)) || blocks.some((b) => letters(b) >= 150 && same(b));
}
const langOrder = (langName) => ({ text: `OUTPUT LANGUAGE: ${langName}. Every heading and paragraph of "translation" MUST be written in ${langName}, whatever the language of the page. Never return the page in its original language. Only proper names and bibliographic references may stay as they are.` });

router.post('/translate', auth, async (req, res) => {
  try {
    let acc = await AiAccess.findOne({ userId: req.userId });
    if (acc) acc = await refreshSuspension(acc);
    if (acc && acc.status === 'suspended') return res.status(403).json({ error: 'SUSPENDED', until: acc.suspendedUntil || null, reason: acc.suspendReason });
    if (!acc || acc.status !== 'approved') return res.status(403).json({ error: 'NOT_APPROVED' });

    const b = req.body || {};
    const lang = LANGS[b.lang] ? b.lang : 'ar';
    const bookKey = String(b.bookKey || '').slice(0, 128);
    const pageNo = Number(b.page);
    if (!bookKey || !Number.isInteger(pageNo) || pageNo < 0) return res.status(400).json({ error: 'BAD_INPUT' });
    const text = typeof b.text === 'string' ? b.text.slice(0, 14000) : '';
    const image = typeof b.image === 'string' && b.image.length < 1400000 ? b.image : '';
    if (!text.trim() && !image) return res.json({ text: '', empty: true });

    const fmt = Number(b.fmt) === 2 ? 2 : 1;
    const suffix = fmt === 2 ? '|f2' : '';
    const ckey = `${bookKey}|${pageNo}|${lang}${suffix}`;
    const day = dayKey();
    const used = acc.dayKey === day ? acc.dayCount : 0;
    const hit = await AiPage.findOne({ key: ckey }).lean();
    // صفحة محفوظة قبل هذا الفحص وقد تكون بلغتها الأصلية: تُحذف وتُترجم من جديد
    if (hit && !hit.checked && isEcho(hit.text, text, lang)) await AiPage.deleteOne({ key: ckey });
    else if (hit) { record(req.userId, 'hit'); return res.json({ text: hit.text, marks: hit.marks || [], cached: true, remaining: Math.max(0, USER_DAILY - used) }); }

    if (used >= USER_DAILY) return res.status(429).json({ error: 'USER_QUOTA', remaining: 0, limit: USER_DAILY });
    const g = await AiUsage.findById(day).lean();
    if ((g ? g.count : 0) >= GLOBAL_DAILY) return res.status(429).json({ error: 'BUSY', retryAfterSec: BUSY_RETRY });
    if (!rpmOk()) return res.status(429).json({ error: 'BUSY', retryAfterSec: 60 });

    let job = inflight.get(ckey); let creator = false;
    if (!job) {
      creator = true;
      job = (async () => {
        const dkey = `${bookKey}|${lang}`;
        const dossier = await AiDossier.findOne({ key: dkey }).lean();
        const prev = pageNo > 0 ? await AiPage.findOne({ key: `${bookKey}|${pageNo - 1}|${lang}${suffix}` }).lean() : null;
        let prevTail = prev ? bodyOnly(prev.text).slice(-500) : (typeof b.prevTail === 'string' ? b.prevTail.slice(-500) : '');
        if (SCRIPTS[lang] && prevTail && scriptRatio(prevTail, lang) < 0.25) prevTail = '';   // لا نغذّي النموذج بسياق غير مترجم
        const prompt = buildPrompt({ title: String(b.title || '').slice(0, 200), author: String(b.author || '').slice(0, 120), page: pageNo, totalPages: Number(b.totalPages) || 0, langName: LANGS[lang], dossier, prevTail, fmt });
        let { out, usage } = await callGemini(prompt, text, image, { extra: [langOrder(LANGS[lang])] });
        record(req.userId, 'api', usage);
        let tr = String(out.translation || '').trim();
        if (tr && isEcho(tr, text, lang) && rpmOk()) {
          console.log('[ai] untranslated output, retrying', lang, pageNo);
          await AiUsage.updateOne({ _id: day }, { $inc: { count: 1 } }, { upsert: true });
          ({ out, usage } = await callGemini(buildPrompt({ title: String(b.title || '').slice(0, 200), author: '', page: pageNo, totalPages: Number(b.totalPages) || 0, langName: LANGS[lang], dossier: null, prevTail: '', fmt }), text, image, { extra: [langOrder(LANGS[lang])] }));
          record(req.userId, 'api', usage);
          tr = String(out.translation || '').trim();
        }
        // ما زالت بالأصل: لا تُحفظ ولا تُخصم، ويظهر للقارئ زر إعادة المحاولة
        // (اللغات اللاتينية: قد يكون الكتاب بلغة الهدف نفسها، فتُقبل)
        if (tr && SCRIPTS[lang] && isEcho(tr, text, lang) && scriptRatio(bodyOnly(tr), lang) < 0.15) {
          await AiUsage.updateOne({ _id: day }, { $inc: { count: 1 } }, { upsert: true });
          const e = new Error('UNTRANSLATED'); e.code = 'UPSTREAM'; throw e;
        }
        const marks = cleanMarks(out.keyTerms, tr);
        if (tr) {
          await AiPage.updateOne({ key: ckey }, { $set: { text: tr, marks, checked: true, createdAt: new Date() } }, { upsert: true });
          const terms = [...((dossier && dossier.terms) || []), ...((out.terms || []).filter((t) => t && t.src && t.tgt)), ...marks];
          const seen = new Set(); const merged = [];
          for (const t of terms.reverse()) { if (!seen.has(t.src)) { seen.add(t.src); merged.push({ src: String(t.src).slice(0, 80), tgt: String(t.tgt).slice(0, 80) }); } }
          await AiDossier.updateOne({ key: dkey }, { $set: {
            title: String(b.title || '').slice(0, 200),
            field: out.field || (dossier && dossier.field) || '',
            register: (dossier && dossier.register) || out.register || '',
            summary: String(out.summary || (dossier && dossier.summary) || '').slice(0, 600),
            terms: merged.reverse().slice(-80), updatedAt: new Date(),
          } }, { upsert: true });
          await AiUsage.updateOne({ _id: day }, { $inc: { count: 1 } }, { upsert: true });
        }
        return { tr, marks };
      })().finally(() => inflight.delete(ckey));
      inflight.set(ckey, job);
    }
    const { tr, marks } = await job;
    if (!creator) record(req.userId, 'hit');
    if (tr) {
      if (acc.dayKey !== day) { acc.dayKey = day; acc.dayCount = 0; }
      acc.dayCount += 1; acc.totalCount += 1; await acc.save();
    }
    res.json({ text: tr, marks, empty: !tr, remaining: Math.max(0, USER_DAILY - (tr ? used + 1 : used)) });
  } catch (e) {
    if (e && e.code === 'BUSY') return res.status(429).json({ error: 'BUSY', retryAfterSec: 120 });
    if (e && e.code === 'NO_KEY') return res.status(503).json({ error: 'NOT_CONFIGURED' });
    console.log('[ai] translate error', e && e.message);
    res.status(502).json({ error: 'UPSTREAM' });
  }
});

// ── إبراز تحديدات القارئ: نعيد المقابل الحرفي لكل مقطع أصلي داخل الترجمة (لا يُخصم من حصة المستخدم) ──
const LOCATE_SCHEMA = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { i: { type: 'INTEGER' }, tgt: { type: 'STRING' } }, required: ['i', 'tgt'] } } }, required: ['items'] };
const LOCATE_DAILY = num(process.env.AI_LOCATE_DAILY, 30);
const located = new Map();   // userId → { day, n }

router.post('/locate', auth, async (req, res) => {
  try {
    let acc = await AiAccess.findOne({ userId: req.userId });
    if (acc) acc = await refreshSuspension(acc);
    if (!acc || acc.status !== 'approved') return res.status(403).json({ error: 'NOT_APPROVED' });
    const b = req.body || {};
    const translation = typeof b.translation === 'string' ? b.translation.slice(0, 14000) : '';
    const sources = (Array.isArray(b.sources) ? b.sources : []).slice(0, 8);
    if (!translation || !sources.length) return res.json({ items: [] });

    const day = dayKey();
    const u = located.get(String(req.userId));
    const n = u && u.day === day ? u.n : 0;
    const g = await AiUsage.findById(day).lean();
    if (n >= LOCATE_DAILY || (g ? g.count : 0) >= GLOBAL_DAILY || !rpmOk()) return res.status(429).json({ error: 'BUSY' });
    located.set(String(req.userId), { day, n: n + 1 });

    const extra = [];
    sources.forEach((s, i) => {
      if (typeof s.text === 'string' && s.text) extra.push({ text: `PASSAGE ${i} (original language): ${s.text.slice(0, 500)}` });
      else if (typeof s.image === 'string' && s.image.length < 250000) extra.push({ text: `PASSAGE ${i} is the text in this image:` }, { inlineData: { mimeType: 'image/jpeg', data: s.image } });
    });
    const prompt = `The reader marked some passages in the original page. For each PASSAGE, copy from the ${LANGS[b.lang] || 'target language'} TRANSLATION below the exact contiguous substring that renders it, character for character. Use the passage number as "i". Skip a passage that has no match. Return JSON only.\nTRANSLATION:\n${translation}`;
    const { out, usage } = await callGemini(prompt, '', '', { schema: LOCATE_SCHEMA, extra });
    record(req.userId, 'api', usage);
    await AiUsage.updateOne({ _id: day }, { $inc: { count: 1 } }, { upsert: true });
    const items = (Array.isArray(out.items) ? out.items : [])
      .map((x) => ({ i: Number(x.i), tgt: String(x.tgt || '').trim() }))
      .filter((x) => Number.isInteger(x.i) && x.i >= 0 && x.i < sources.length && x.tgt.length > 1 && x.tgt.length <= 700 && translation.includes(x.tgt));
    res.json({ items });
  } catch (e) {
    console.log('[ai] locate error', e && e.message);
    res.status(502).json({ error: 'UPSTREAM' });
  }
});

module.exports = router;

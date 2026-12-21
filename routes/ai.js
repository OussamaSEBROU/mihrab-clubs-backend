// الترجمة الذكية السياقية (Gemini) — المفتاح يبقى هنا في الخادم فقط (GEMINI_API_KEY) ولا يصل للتطبيق أبداً
//   POST /api/ai/request     (auth) طلب الانضمام لقائمة الانتظار → إيميل لك بأزرار قبول/رفض/لاحقاً
//   GET  /api/ai/status      (auth) حالة المستخدم وحصّته
//   POST /api/ai/translate   (auth) ترجمة صفحة واحدة (للمقبولين فقط)
//   GET/POST /api/ai/decide  صفحة قرارك (رابط موقّع من الإيميل)
//   GET  /api/ai/admin?k=…   قائمة الطلبات (احتياط إن تعذّر الإيميل)
// متغيرات Render: GEMINI_API_KEY (إلزامي) · AI_ADMIN_SECRET (إلزامي) · RESEND_API_KEY · PUBLIC_API_URL · AI_ADMIN_EMAIL
//   اختيارية: GEMINI_MODEL · AI_USER_DAILY (25) · AI_GLOBAL_DAILY (450) · AI_GLOBAL_RPM (12) · AI_BUSY_RETRY_SEC (7200)
const router = require('express').Router();
const crypto = require('crypto');
const auth = require('../middleware/auth');
const AiAccess = require('../models/AiAccess');
const { AiPage, AiDossier, AiUsage } = require('../models/AiCache');

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const ADMIN_EMAIL = process.env.AI_ADMIN_EMAIL || 'oussama.sebrou@gmail.com';
const USER_DAILY = num(process.env.AI_USER_DAILY, 25);
const GLOBAL_DAILY = num(process.env.AI_GLOBAL_DAILY, 450);   // الحدّ الحقيقي 500: نترك هامش أمان
const GLOBAL_RPM = num(process.env.AI_GLOBAL_RPM, 12);        // الحدّ الحقيقي 15
const BUSY_RETRY = num(process.env.AI_BUSY_RETRY_SEC, 7200);
const SECRET = () => process.env.AI_ADMIN_SECRET || '';
const API_URL = () => (process.env.PUBLIC_API_URL || 'https://mihrab-clubs-backend.onrender.com').replace(/\/$/, '');
const LANGS = { ar: 'Arabic', en: 'English', fr: 'French', es: 'Spanish', de: 'German', tr: 'Turkish' };

// يوم حدود Google يبدأ بتوقيت المحيط الهادئ
const dayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── رابط موقّع لقرارك ──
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

async function sendAdminMail(acc) {
  const t = sign(acc._id);
  const link = (a) => `${API_URL()}/api/ai/decide?t=${encodeURIComponent(t)}&a=${a}`;
  const btn = (a, label, bg) => `<a href="${link(a)}" style="display:inline-block;margin:4px;padding:12px 22px;border-radius:10px;background:${bg};color:#fff;font-weight:700;text-decoration:none;font-family:Arial">${label}</a>`;
  const html = `<div dir="rtl" style="font-family:Arial;background:#000a00;color:#fff;padding:24px;border-radius:14px;max-width:520px">
    <h2 style="color:#ef4444;margin:0 0 12px">طلب تفعيل الترجمة الذكية — المحراب</h2>
    <p style="margin:4px 0">الاسم: <b>${esc(acc.name)}</b></p>
    <p style="margin:4px 0">البريد: <b>${esc(acc.email)}</b></p>
    <p style="margin:4px 0">الاسم المستعار: ${esc(acc.nickname)}</p>
    <p style="margin:4px 0;color:#aaa;font-size:12px">المعرّف الرقمي: ${esc(acc.userId)}</p>
    ${acc.note ? `<p style="margin:8px 0;padding:8px;background:#111;border-radius:8px">${esc(acc.note)}</p>` : ''}
    <div style="margin-top:16px">${btn('approve', 'قبول', '#059669')}${btn('later', 'لاحقاً', '#d97706')}${btn('reject', 'رفض', '#dc2626')}</div>
    <p style="margin-top:14px;color:#888;font-size:11px">كل زر يفتح صفحة تأكيد من نقرة واحدة. الرابط صالح 14 يوماً.</p></div>`;
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.log('[ai] RESEND_API_KEY غير مضبوط: لم يُرسل الإيميل. افتح /api/ai/admin?k=… لرؤية الطلبات'); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Mihrab <onboarding@resend.dev>', to: [ADMIN_EMAIL], subject: `طلب ترجمة ذكية: ${acc.name || acc.nickname}`, html }),
    });
    if (!r.ok) console.log('[ai] Resend error', r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.log('[ai] mail failed', e.message); return false; }
}

const page = (title, body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;background:#000a00;color:#fff;font-family:Arial,sans-serif;padding:24px}.c{max-width:480px;margin:auto;border:1px solid #7f1d1d55;border-radius:16px;padding:20px;background:#ffffff08}
h2{color:#ef4444;margin:0 0 12px;font-size:18px}p{margin:6px 0;font-size:14px}.m{color:#999;font-size:12px}button{border:0;border-radius:10px;padding:12px 20px;color:#fff;font-weight:700;margin:6px 4px 0 0;font-size:14px}</style></head><body><div class="c">${body}</div></body></html>`;
const ACT = { approve: ['approved', 'قبول', '#059669'], reject: ['rejected', 'رفض', '#dc2626'], later: ['later', 'تأجيل', '#d97706'] };

router.get('/decide', async (req, res) => {
  const p = verify(req.query.t);
  if (!p) return res.status(400).send(page('رابط غير صالح', '<h2>الرابط غير صالح أو منتهٍ</h2>'));
  const acc = await AiAccess.findById(p.id).catch(() => null);
  if (!acc) return res.status(404).send(page('غير موجود', '<h2>الطلب غير موجود</h2>'));
  const a = ACT[req.query.a];
  const info = `<p>الاسم: <b>${esc(acc.name)}</b></p><p>البريد: <b>${esc(acc.email)}</b></p><p class="m">الحالة الحالية: ${esc(acc.status)} · المعرّف: ${esc(acc.userId)}</p>`;
  const form = (k) => `<form method="POST" action="${API_URL()}/api/ai/decide" style="display:inline"><input type="hidden" name="t" value="${esc(req.query.t)}"><input type="hidden" name="a" value="${k}"><button style="background:${ACT[k][2]}">${ACT[k][1]}</button></form>`;
  res.send(page('قرار الترجمة الذكية', `<h2>${a ? `تأكيد: ${a[1]}` : 'طلب تفعيل الترجمة الذكية'}</h2>${info}<div style="margin-top:12px">${a ? form(req.query.a) : Object.keys(ACT).map(form).join('')}</div>`));
});

router.post('/decide', require('express').urlencoded({ extended: false }), async (req, res) => {
  const p = verify(req.body.t);
  const a = ACT[req.body.a];
  if (!p || !a) return res.status(400).send(page('رابط غير صالح', '<h2>الرابط غير صالح أو منتهٍ</h2>'));
  const acc = await AiAccess.findByIdAndUpdate(p.id, { status: a[0], decidedAt: new Date() }, { new: true }).catch(() => null);
  if (!acc) return res.status(404).send(page('غير موجود', '<h2>الطلب غير موجود</h2>'));
  res.send(page('تم', `<h2>تم: ${a[1]}</h2><p>${esc(acc.name)} — ${esc(acc.email)}</p><p class="m">يمكنك تغيير القرار بفتح رابط الإيميل مرة أخرى.</p>`));
});

router.get('/admin', async (req, res) => {
  if (!SECRET() || req.query.k !== SECRET()) return res.status(403).send('forbidden');
  const list = await AiAccess.find().sort({ requestedAt: -1 }).limit(100).lean();
  const rows = list.map((a) => `<div style="border-top:1px solid #333;padding:10px 0"><p><b>${esc(a.name)}</b> · ${esc(a.email)} · <span class="m">${esc(a.status)} · اليوم ${a.dayCount} · الكل ${a.totalCount}</span></p><p><a style="color:#38bdf8" href="${API_URL()}/api/ai/decide?t=${encodeURIComponent(sign(a._id))}">فتح القرار</a></p></div>`).join('');
  res.send(page('الطلبات', `<h2>طلبات الترجمة الذكية (${list.length})</h2>${rows}`));
});

router.post('/request', auth, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 80);
    const email = String(req.body.email || '').trim().slice(0, 120);
    const note = String(req.body.note || '').trim().slice(0, 300);
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'BAD_INPUT' });
    let acc = await AiAccess.findOne({ userId: req.userId });
    if (acc && acc.status === 'approved') return res.json({ status: 'approved' });
    if (acc && acc.status === 'pending' && Date.now() - acc.requestedAt.getTime() < 10 * 60 * 1000) return res.json({ status: 'pending' });
    if (!acc) acc = new AiAccess({ userId: req.userId });
    Object.assign(acc, { nickname: req.user.nickname, name, email, note, status: 'pending', requestedAt: new Date() });
    await acc.save();
    const mailed = await sendAdminMail(acc);
    res.json({ status: 'pending', mailed });
  } catch (e) { console.log('[ai] request error', e.message); res.status(500).json({ error: 'Server error' }); }
});

router.get('/status', auth, async (req, res) => {
  try {
    const acc = await AiAccess.findOne({ userId: req.userId }).lean();
    if (!acc) return res.json({ status: 'none' });
    const used = acc.dayKey === dayKey() ? acc.dayCount : 0;
    res.json({ status: acc.status, limit: USER_DAILY, remaining: Math.max(0, USER_DAILY - used) });
  } catch (_) { res.status(500).json({ error: 'Server error' }); }
});

// ── محدّد المعدّل (دقيقة منزلقة) + دمج الطلبات المتطابقة ──
const stamps = [];
const rpmOk = () => { const now = Date.now(); while (stamps.length && now - stamps[0] > 60000) stamps.shift(); return stamps.length < GLOBAL_RPM; };
const inflight = new Map();

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    translation: { type: 'STRING' },
    field: { type: 'STRING' }, register: { type: 'STRING' }, summary: { type: 'STRING' },
    terms: { type: 'ARRAY', items: { type: 'OBJECT', properties: { src: { type: 'STRING' }, tgt: { type: 'STRING' } }, required: ['src', 'tgt'] } },
  },
  required: ['translation'],
};

function buildPrompt({ title, author, page, totalPages, langName, dossier, prevTail }) {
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
- Keep the author's argument structure, paragraph breaks, quotations, footnote numbers and emphasis. Do not summarize, explain or add commentary.
- Names: transliterate consistently; keep the original in parentheses only at first mention or when ambiguous.
- Ignore running headers, page numbers and scan noise unless meaningful.
- If the page is blank or has no readable text, return an empty translation.
- Also return: "field" (short phrase), "register" (one short sentence on style/language level), "summary" (max 60 words: the book's argument up to and including this page, merging the earlier summary), and "terms" (up to 8 NEW key terms: source term => chosen translation) — only when useful.
Return JSON only.`;
}

async function callGemini(prompt, text, image) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) { const e = new Error('NO_KEY'); e.code = 'NO_KEY'; throw e; }
  const parts = [{ text: prompt }];
  if (text) parts.push({ text: `PAGE TEXT:\n${text}` });
  if (image) parts.push({ inlineData: { mimeType: 'image/jpeg', data: image } });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    stamps.push(Date.now());
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 6000 } }),
    });
    if (r.status === 429 || r.status === 503) { const e = new Error('UPSTREAM_BUSY'); e.code = 'BUSY'; throw e; }
    if (!r.ok) { const t = await r.text(); console.log('[ai] gemini', r.status, t.slice(0, 300)); const e = new Error('UPSTREAM'); e.code = 'UPSTREAM'; throw e; }
    const j = await r.json();
    const raw = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts.map((p) => p.text || '').join('');
    if (!raw) { const e = new Error('EMPTY'); e.code = 'UPSTREAM'; throw e; }
    try { return JSON.parse(raw); } catch (_) { return { translation: raw }; }
  } finally { clearTimeout(timer); }
}

router.post('/translate', auth, async (req, res) => {
  try {
    const acc = await AiAccess.findOne({ userId: req.userId });
    if (!acc || acc.status !== 'approved') return res.status(403).json({ error: 'NOT_APPROVED' });

    const b = req.body || {};
    const lang = LANGS[b.lang] ? b.lang : 'ar';
    const bookKey = String(b.bookKey || '').slice(0, 128);
    const pageNo = Number(b.page);
    if (!bookKey || !Number.isInteger(pageNo) || pageNo < 0) return res.status(400).json({ error: 'BAD_INPUT' });
    const text = typeof b.text === 'string' ? b.text.slice(0, 14000) : '';
    const image = typeof b.image === 'string' && b.image.length < 1400000 ? b.image : '';
    if (!text.trim() && !image) return res.json({ text: '', empty: true });

    const ckey = `${bookKey}|${pageNo}|${lang}`;
    const hit = await AiPage.findOne({ key: ckey }).lean();
    const day = dayKey();
    const used = acc.dayKey === day ? acc.dayCount : 0;
    if (hit) return res.json({ text: hit.text, cached: true, remaining: Math.max(0, USER_DAILY - used) });

    if (used >= USER_DAILY) return res.status(429).json({ error: 'USER_QUOTA', remaining: 0, limit: USER_DAILY });
    const g = await AiUsage.findById(day).lean();
    if ((g ? g.count : 0) >= GLOBAL_DAILY) return res.status(429).json({ error: 'BUSY', retryAfterSec: BUSY_RETRY });
    if (!rpmOk()) return res.status(429).json({ error: 'BUSY', retryAfterSec: 60 });

    let job = inflight.get(ckey);
    if (!job) {
      job = (async () => {
        const dkey = `${bookKey}|${lang}`;
        const dossier = await AiDossier.findOne({ key: dkey }).lean();
        const prev = pageNo > 0 ? await AiPage.findOne({ key: `${bookKey}|${pageNo - 1}|${lang}` }).lean() : null;
        const prevTail = prev ? prev.text.slice(-500) : (typeof b.prevTail === 'string' ? b.prevTail.slice(-500) : '');
        const out = await callGemini(buildPrompt({ title: String(b.title || '').slice(0, 200), author: String(b.author || '').slice(0, 120), page: pageNo, totalPages: Number(b.totalPages) || 0, langName: LANGS[lang], dossier, prevTail }), text, image);
        const tr = String(out.translation || '').trim();
        if (tr) {
          await AiPage.updateOne({ key: ckey }, { $set: { text: tr, createdAt: new Date() } }, { upsert: true });
          const terms = [...((dossier && dossier.terms) || []), ...((out.terms || []).filter((t) => t && t.src && t.tgt))];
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
        return tr;
      })().finally(() => inflight.delete(ckey));
      inflight.set(ckey, job);
    }
    const tr = await job;
    if (tr) {
      if (acc.dayKey !== day) { acc.dayKey = day; acc.dayCount = 0; }
      acc.dayCount += 1; acc.totalCount += 1; await acc.save();
    }
    res.json({ text: tr, empty: !tr, remaining: Math.max(0, USER_DAILY - (tr ? used + 1 : used)) });
  } catch (e) {
    if (e && e.code === 'BUSY') return res.status(429).json({ error: 'BUSY', retryAfterSec: 120 });
    if (e && e.code === 'NO_KEY') return res.status(503).json({ error: 'NOT_CONFIGURED' });
    console.log('[ai] translate error', e && e.message);
    res.status(502).json({ error: 'UPSTREAM' });
  }
});

module.exports = router;

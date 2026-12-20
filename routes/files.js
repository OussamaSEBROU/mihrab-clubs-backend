// نسخ كتب المنافسات في سحابة النادي — MongoDB GridFS (قرص Render المجاني يُمسح عند كل إعادة تشغيل)
//   GET    /api/groups/:groupId/files               → استهلاك النادي { count, bytes, maxFiles, maxBytes }
//   GET    /api/groups/:groupId/files/quota?size=N  → هل يتّسع النادي/الخادم لملف بهذا الحجم؟
//   GET    /api/groups/:groupId/files/by-hash/:hash → ملف مرفوع سابقاً بنفس بصمة المحتوى في هذا النادي
//   POST   /api/groups/:groupId/files?hash=H        → رفع (multipart، الحقل file) → { id, size, url }
//   GET    /api/groups/:groupId/files/:fileId       → تنزيل (يدعم Range وETag)
//   DELETE /api/groups/:groupId/files/:fileId       → حذف (مشرف)
// حدود قابلة للضبط من متغيرات Render: CLUB_FILES_TOTAL_MB (400) · CLUB_FILES_PER_CLUB_MB (300) · CLUB_FILES_MAX_COUNT (5) · CLUB_FILES_TTL_DAYS (90)
const router = require('express').Router({ mergeParams: true });
const mongoose = require('mongoose');
const Busboy = require('busboy');
const auth = require('../middleware/auth');
const { loadMember } = require('../middleware/permissions');

const MB = 1024 * 1024;
const MAX_BYTES = 100 * MB; // حدّ الملف الواحد (نفس حدّ التطبيق)
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const TOTAL_CAP = num(process.env.CLUB_FILES_TOTAL_MB, 400) * MB;
const CLUB_CAP = num(process.env.CLUB_FILES_PER_CLUB_MB, 300) * MB;
const CLUB_MAX_FILES = num(process.env.CLUB_FILES_MAX_COUNT, 5);
const TTL_MS = num(process.env.CLUB_FILES_TTL_DAYS, 90) * 86400000;

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'clubfiles' });
const files = () => mongoose.connection.db.collection('clubfiles.files');
const ready = () => mongoose.connection.readyState === 1;
const gid = (req) => String(req.params.groupId);

const canUpload = (m) =>
  m.role === 'owner' || m.role === 'full_admin' || m.role === 'content_admin' ||
  (m.permissions && (m.permissions.manage_shared_book === true || m.permissions.manage_group_info === true));

async function usageOf(groupId) {
  const [g] = await files().aggregate([
    { $match: { 'metadata.groupId': groupId } },
    { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: '$length' } } },
  ]).toArray();
  return { count: g ? g.count : 0, bytes: g ? g.bytes : 0 };
}
async function totalBytes() {
  const [g] = await files().aggregate([{ $group: { _id: null, bytes: { $sum: '$length' } } }]).toArray();
  return g ? g.bytes : 0;
}
/** null إن كان الرفع ممكناً، وإلا رمز السبب */
async function whyNot(groupId, size) {
  if (size > MAX_BYTES) return 'FILE_TOO_LARGE';
  const u = await usageOf(groupId);
  if (u.count >= CLUB_MAX_FILES) return 'CLUB_MAX_FILES';
  if (u.bytes + size > CLUB_CAP) return 'CLUB_QUOTA';
  if ((await totalBytes()) + size > TOTAL_CAP) return 'STORAGE_FULL';
  return null;
}

router.get('/', auth, loadMember, async (req, res) => {
  try {
    if (!ready()) return res.status(503).json({ error: 'DB_NOT_READY' });
    const u = await usageOf(gid(req));
    res.json({ ...u, maxFiles: CLUB_MAX_FILES, maxBytes: CLUB_CAP });
  } catch (_) { res.status(500).json({ error: 'Server error' }); }
});

router.get('/quota', auth, loadMember, async (req, res) => {
  try {
    if (!canUpload(req.member)) return res.status(403).json({ error: 'FORBIDDEN' });
    if (!ready()) return res.status(503).json({ error: 'DB_NOT_READY' });
    const reason = await whyNot(gid(req), Number(req.query.size) || 0);
    res.json(reason ? { ok: false, reason } : { ok: true });
  } catch (_) { res.status(500).json({ error: 'Server error' }); }
});

router.get('/by-hash/:hash', auth, loadMember, async (req, res) => {
  try {
    if (!ready()) return res.status(503).json({ error: 'DB_NOT_READY' });
    const h = String(req.params.hash).slice(0, 128);
    const f = await files().findOne({ 'metadata.groupId': gid(req), 'metadata.hash': h });
    if (!f) return res.status(404).json({ error: 'NOT_FOUND' });
    res.json({ id: String(f._id), size: f.length, url: `/api/groups/${gid(req)}/files/${f._id}` });
  } catch (_) { res.status(500).json({ error: 'Server error' }); }
});

router.post('/', auth, loadMember, async (req, res) => {
  console.log(`[files] POST group=${gid(req)} user=${req.userId} role=${req.member.role} len=${req.headers['content-length'] || '?'}`);
  if (!canUpload(req.member)) return res.status(403).json({ error: 'FORBIDDEN' });
  if (!ready()) return res.status(503).json({ error: 'DB_NOT_READY' });
  if (!/^multipart\/form-data/i.test(req.headers['content-type'] || '')) return res.status(400).json({ error: 'NOT_MULTIPART' });

  let done = false, up = null, size = 0;
  const finish = (code, body) => { if (done) return; done = true; console.log(`[files] POST -> ${code}`, (body && body.error) || (body && body.size) || ''); res.status(code).json(body); };
  const fail = (code, err) => { if (up) { try { up.abort(); } catch (_) {} } finish(code, { error: err }); };

  const declared = Number(req.headers['content-length']) || 0;
  try {
    const reason = await whyNot(gid(req), declared);
    if (reason) { req.resume(); return finish(reason === 'FILE_TOO_LARGE' ? 413 : 409, { error: reason }); }
  } catch (_) { return finish(500, { error: 'Server error' }); }

  const hash = String(req.query.hash || '').slice(0, 128) || undefined;
  let bb;
  try { bb = Busboy({ headers: req.headers, limits: { fileSize: MAX_BYTES, files: 1, fields: 5 } }); }
  catch (_) { return finish(400, { error: 'BAD_MULTIPART' }); }

  bb.on('file', (name, file, info) => {
    if (name !== 'file' || up) { file.resume(); return; }
    up = bucket().openUploadStream(String(info.filename || 'book.pdf').slice(0, 200), {
      metadata: { groupId: gid(req), mime: info.mimeType || 'application/pdf', by: String(req.userId), hash, lastAt: new Date() },
    });
    file.on('data', (d) => { size += d.length; });
    file.on('limit', () => fail(413, 'FILE_TOO_LARGE'));
    up.once('error', () => fail(500, 'STORE_FAILED'));
    up.once('finish', () => finish(200, { id: String(up.id), size, url: `/api/groups/${gid(req)}/files/${up.id}` }));
    file.pipe(up);
  });
  bb.on('error', () => fail(400, 'BAD_MULTIPART'));
  bb.on('close', () => { if (!up) finish(400, { error: 'NO_FILE' }); });
  req.on('aborted', () => { console.log('[files] client aborted after', size, 'bytes'); if (up && !done) { try { up.abort(); } catch (_) {} done = true; } });
  req.pipe(bb);
});

router.get('/:fileId', auth, loadMember, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.fileId)) return res.status(400).json({ error: 'BAD_ID' });
    const _id = new mongoose.Types.ObjectId(req.params.fileId);
    const f = await files().findOne({ _id, 'metadata.groupId': gid(req) });
    if (!f) return res.status(404).json({ error: 'NOT_FOUND' });

    const etag = `"${f._id}"`;
    const base = {
      'Content-Type': (f.metadata && f.metadata.mime) || 'application/pdf',
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Cache-Control': 'private, max-age=86400, immutable',
    };
    if (req.headers['if-none-match'] === etag) return res.status(304).set(base).end();

    let start = 0, end = f.length - 1, code = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), end); }
      else { start = Math.max(0, f.length - Number(m[2])); }
      if (start > end || start >= f.length) return res.status(416).set('Content-Range', `bytes */${f.length}`).end();
      code = 206;
      base['Content-Range'] = `bytes ${start}-${end}/${f.length}`;
    }
    base['Content-Length'] = String(end - start + 1);
    res.status(code).set(base);
    files().updateOne({ _id }, { $set: { 'metadata.lastAt': new Date() } }).catch(() => {});
    bucket().openDownloadStream(_id, { start, end: end + 1 }).on('error', () => res.end()).pipe(res);
  } catch (_) { res.status(500).json({ error: 'Server error' }); }
});

router.delete('/:fileId', auth, loadMember, async (req, res) => {
  try {
    if (!canUpload(req.member)) return res.status(403).json({ error: 'FORBIDDEN' });
    if (!mongoose.Types.ObjectId.isValid(req.params.fileId)) return res.status(400).json({ error: 'BAD_ID' });
    const _id = new mongoose.Types.ObjectId(req.params.fileId);
    const f = await files().findOne({ _id, 'metadata.groupId': gid(req) });
    if (!f) return res.json({ ok: true });
    await bucket().delete(_id);
    res.json({ ok: true });
  } catch (_) { res.status(500).json({ error: 'Server error' }); }
});

// تنظيف يومي: حذف الملفات التي لم تُفتح (أو تُرفع) منذ المدة المحدّدة
async function cleanup() {
  try {
    if (!ready()) return;
    const cut = new Date(Date.now() - TTL_MS);
    const old = await files().find({ $expr: { $lt: [{ $ifNull: ['$metadata.lastAt', '$uploadDate'] }, cut] } }).limit(50).toArray();
    for (const f of old) { try { await bucket().delete(f._id); console.log('[files] cleanup removed', String(f._id)); } catch (_) {} }
  } catch (_) {}
}
setTimeout(cleanup, 90 * 1000).unref();
setInterval(cleanup, 24 * 3600 * 1000).unref();

module.exports = router;

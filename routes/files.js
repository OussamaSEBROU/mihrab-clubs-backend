// رفع/تنزيل نسخة كتاب المنافسة — GridFS (قرص Render المجاني يُمسح عند كل إعادة تشغيل)
// POST /api/groups/:groupId/files        (حقل multipart باسم file)  → { id, size, url }
// GET  /api/groups/:groupId/files/:fileId                            → ملف الكتاب
const router = require('express').Router({ mergeParams: true });
const mongoose = require('mongoose');
const Busboy = require('busboy');
const auth = require('../middleware/auth');
const { loadMember } = require('../middleware/permissions');

const MAX_BYTES = 100 * 1024 * 1024; // نفس حدّ التطبيق
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'clubfiles' });

const canUpload = (m) =>
  m.role === 'owner' || m.role === 'full_admin' || m.role === 'content_admin' ||
  (m.permissions && (m.permissions.manage_shared_book === true || m.permissions.manage_group_info === true));

router.post('/', auth, loadMember, (req, res) => {
  console.log(`[files] POST group=${req.params.groupId} user=${req.userId} role=${req.member.role} len=${req.headers['content-length'] || '?'}`);
  if (!canUpload(req.member)) return res.status(403).json({ error: 'FORBIDDEN' });
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'DB_NOT_READY' });
  const ct = req.headers['content-type'] || '';
  if (!/^multipart\/form-data/i.test(ct)) return res.status(400).json({ error: 'NOT_MULTIPART' });

  let done = false;
  let up = null;
  let size = 0;
  const finish = (code, body) => { if (done) return; done = true; console.log(`[files] POST -> ${code}`, body && body.error ? body.error : (body && body.size) || ''); res.status(code).json(body); };
  const fail = (code, err) => { if (up) { try { up.abort(); } catch (_) {} } finish(code, { error: err }); };

  let bb;
  try { bb = Busboy({ headers: req.headers, limits: { fileSize: MAX_BYTES, files: 1, fields: 5 } }); }
  catch (_) { return res.status(400).json({ error: 'BAD_MULTIPART' }); }

  bb.on('file', (name, file, info) => {
    if (name !== 'file' || up) { file.resume(); return; }
    up = bucket().openUploadStream(String(info.filename || 'book.pdf').slice(0, 200), {
      metadata: { groupId: String(req.params.groupId), mime: info.mimeType || 'application/pdf', by: String(req.userId) },
    });
    file.on('data', (d) => { size += d.length; });
    file.on('limit', () => fail(413, 'LIMIT_FILE_SIZE'));
    up.once('error', () => fail(500, 'STORE_FAILED'));
    up.once('finish', () => finish(200, { id: String(up.id), size, url: `/api/groups/${req.params.groupId}/files/${up.id}` }));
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
    const f = await mongoose.connection.db.collection('clubfiles.files')
      .findOne({ _id, 'metadata.groupId': String(req.params.groupId) });
    if (!f) return res.status(404).json({ error: 'NOT_FOUND' });
    res.set({
      'Content-Type': (f.metadata && f.metadata.mime) || 'application/pdf',
      'Content-Length': String(f.length),
      'Cache-Control': 'private, max-age=3600',
    });
    bucket().openDownloadStream(_id).on('error', () => res.end()).pipe(res);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;

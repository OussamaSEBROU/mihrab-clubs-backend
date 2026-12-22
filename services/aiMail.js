// البريد (Brevo أو Resend) + قوالب الرسائل (للمتقدّم بالإنجليزية المهذّبة، ولك بالعربية) + التقرير اليومي
// المزوّد: BREVO_API_KEY (+ MAIL_FROM بريد مُوثَّق عندهم) أو RESEND_API_KEY (+ MAIL_FROM من نطاقك المُوثَّق)
// ملاحظة: Resend بلا نطاق يرسل إلى بريدك أنت فقط (onboarding@resend.dev)، فلا يصل للمتقدّمين.
const FROM_NAME = 'Mihrab';
const FROM = () => process.env.MAIL_FROM || 'onboarding@resend.dev';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** هل نستطيع الإرسال إلى بريد أي شخص (لا لبريدك فقط)؟ */
const canMailExternal = () => !!process.env.BREVO_API_KEY || (!!process.env.RESEND_API_KEY && !!process.env.MAIL_FROM && !/resend\.dev\s*$/i.test(process.env.MAIL_FROM));

async function send({ to, subject, html }) {
  try {
    if (process.env.BREVO_API_KEY) {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { name: FROM_NAME, email: FROM() }, to: [{ email: to }], subject, htmlContent: html }),
      });
      if (!r.ok) { console.log('[mail] brevo', r.status, (await r.text()).slice(0, 200)); return { ok: false }; }
      return { ok: true };
    }
    if (process.env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: `${FROM_NAME} <${FROM()}>`, to: [to], subject, html }),
      });
      if (!r.ok) { console.log('[mail] resend', r.status, (await r.text()).slice(0, 200)); return { ok: false }; }
      return { ok: true };
    }
    console.log('[mail] لا يوجد مزوّد بريد مضبوط (BREVO_API_KEY أو RESEND_API_KEY)');
    return { ok: false };
  } catch (e) { console.log('[mail] failed', e.message); return { ok: false }; }
}

// ── هيكل الرسائل الموجّهة للمتقدّم (إنجليزية، فاتحة وواضحة في كل تطبيقات البريد) ──
const layout = (title, inner) => `<div style="background:#f4f4f2;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" style="max-width:520px;margin:auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e5e0">
<tr><td style="background:#000a00;padding:18px 24px"><span style="color:#ef4444;font-weight:800;letter-spacing:3px;font-size:15px">MIHRAB</span><span style="color:#ffffff66;font-size:11px;margin-left:10px">Contextual AI Translation</span></td></tr>
<tr><td style="padding:26px 24px;color:#1a1a1a;font-size:14px;line-height:1.7">
<h2 style="margin:0 0 14px;font-size:18px;color:#111">${esc(title)}</h2>${inner}
<p style="margin:22px 0 0;color:#666;font-size:12px">With kind regards,<br>The Mihrab team</p></td></tr>
<tr><td style="background:#fafaf8;padding:12px 24px;color:#999;font-size:11px">This is an automated message about your Mihrab account.</td></tr></table></div>`;
const fmtDate = (d) => new Date(d).toUTCString().replace(' GMT', ' UTC');

const REASONS = {
  heavy: 'Your recent usage was very high compared with the shared allowance, and we need to keep the service fair and stable for everyone.',
  policy: 'We noticed usage that does not match the intended use of this service.',
  capacity: 'The service is temporarily at capacity and we are pausing some accounts to keep it available.',
  maintenance: 'We are performing maintenance on the translation service.',
  other: 'We have had to pause your access for operational reasons.',
};

const tpl = {
  code: ({ name, code }) => ({
    subject: `Your Mihrab verification code: ${code}`,
    html: layout('Confirm your email', `<p>Hello ${esc(name || '')},</p><p>Use this code to confirm your email address and complete your request:</p>
<p style="font-size:30px;letter-spacing:8px;font-weight:800;margin:18px 0;color:#b91c1c">${esc(code)}</p><p style="color:#666;font-size:12px">The code expires in 10 minutes. If you did not request it, you can ignore this email.</p>`),
  }),
  approved: ({ name, daily }) => ({
    subject: 'Your Contextual AI Translation access is now active',
    html: layout('Welcome aboard', `<p>Dear ${esc(name)},</p><p>Thank you for your patience. We are pleased to let you know that <b>your request has been approved</b> and Contextual AI Translation is now active on your account.</p>
<p><b>How to use it:</b> open any book, tap the translate icon at the top of the reader, choose your language once, and the current page will be translated in the context of the whole book.</p>
<p style="color:#555">To keep the service available to everyone, each account can translate up to ${esc(daily)} new pages per day. Pages you have already translated stay available without using your allowance.</p>`),
  }),
  later: ({ name }) => ({
    subject: 'Your request is on our waiting list',
    html: layout('Your request is on the waiting list', `<p>Dear ${esc(name)},</p><p>Thank you for your interest in Contextual AI Translation. We are admitting users gradually to keep the service fast and reliable, so <b>your request has been placed on our waiting list</b>.</p>
<p>There is nothing more you need to do. We will email you as soon as a place becomes available.</p>`),
  }),
  rejected: ({ name }) => ({
    subject: 'An update on your request',
    html: layout('An update on your request', `<p>Dear ${esc(name)},</p><p>Thank you for your interest in Contextual AI Translation. After reviewing the requests received, we are <b>unable to offer access at this time</b>.</p>
<p>This is not a final decision about your account, and you are welcome to apply again in the future. We truly appreciate your understanding.</p>`),
  }),
  suspended: ({ name, reason, until }) => ({
    subject: until ? 'Your translation access is temporarily paused' : 'Your translation access has been stopped',
    html: layout(until ? 'Access temporarily paused' : 'Access stopped', `<p>Dear ${esc(name)},</p><p>${esc(REASONS[reason] || REASONS.other)}</p>
${until ? `<p>As a result, <b>your access is paused until ${esc(fmtDate(until))}</b>. It will resume automatically, and you do not need to do anything.</p>` : `<p>As a result, <b>your access to Contextual AI Translation has been stopped</b>. If you believe this is a mistake, simply reply to this email and we will gladly look into it.</p>`}
<p style="color:#555">Thank you for your understanding.</p>`),
  }),
  reinstated: ({ name, daily }) => ({
    subject: 'Your translation access has been restored',
    html: layout('Access restored', `<p>Dear ${esc(name)},</p><p>Good news: <b>your Contextual AI Translation access is active again</b>. You can continue translating up to ${esc(daily)} new pages per day.</p><p style="color:#555">Thank you for your patience.</p>`),
  }),
};

// ── تقرير يومي لك (عربي، جدول منظّم) ──
const nf = (n) => Number(n || 0).toLocaleString('en-US');
function noteFor(u, userDaily) {
  if (u.status === 'suspended') return ['موقوف', '#9ca3af'];
  if (u.status !== 'approved') return ['—', '#9ca3af'];
  const pages = (u.reqs || 0) + (u.hits || 0);
  if (!pages) return ['لم يستعمل الخدمة هذا اليوم', '#9ca3af'];
  if ((u.reqs || 0) >= userDaily * 0.8) return ['استعمال مكثف: قارب الحصّة اليومية', '#dc2626'];
  if ((u.peakRpm || 0) >= 5) return ['استعمال متتابع سريع (ذروة طلبات)', '#d97706'];
  if ((u.reqs || 0) >= userDaily * 0.4) return ['استعمال نشِط', '#059669'];
  if ((u.reqs || 0) <= 3) return ['استعمال خفيف', '#6b7280'];
  return ['استعمال معتدل', '#059669'];
}
function renderReport({ day, users, all, limits }) {
  const L = limits;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const reqs = all.reqs || 0, hits = all.hits || 0;
  const card = (label, val, sub, color) => `<td style="padding:10px 12px;background:#0b130b;border:1px solid #ffffff12;border-radius:10px;text-align:center"><div style="font-size:10px;color:#9ca3af">${label}</div><div style="font-size:20px;font-weight:800;color:${color}">${val}</div><div style="font-size:10px;color:#6b7280">${sub}</div></td>`;
  const rows = users.map((u) => {
    const [note, col] = noteFor(u, L.userDaily);
    return `<tr style="border-top:1px solid #ffffff10">
<td style="padding:8px 6px"><b>${esc(u.name || u.nickname || '—')}</b><div dir="ltr" style="font-size:10px;color:#9ca3af">${esc(u.email || '')}</div></td>
<td style="padding:8px 6px">${esc(u.status)}</td>
<td style="padding:8px 6px">${nf(u.reqs)} <span style="color:#6b7280;font-size:10px">/ ${L.userDaily} (${pct(u.reqs, L.userDaily)}%)</span></td>
<td style="padding:8px 6px">${nf(u.hits)}</td>
<td style="padding:8px 6px" dir="ltr">${nf(u.inTok)} / ${nf(u.outTok)}</td>
<td style="padding:8px 6px">${nf(u.peakRpm)}</td>
<td style="padding:8px 6px">${nf(u.peakTpm)}</td>
<td style="padding:8px 6px;color:${col}">${esc(note)}</td></tr>`;
  }).join('') || `<tr><td colspan="8" style="padding:14px;text-align:center;color:#9ca3af">لا مستخدمين مفعّلين بعد</td></tr>`;
  return `<div dir="rtl" style="background:#000a00;color:#fff;font-family:Arial,sans-serif;padding:22px;border-radius:14px">
<h2 style="margin:0 0 4px;color:#ef4444;font-size:18px">التقرير اليومي — الترجمة السياقية بالذكاء الاصطناعي</h2>
<div style="color:#9ca3af;font-size:12px;margin-bottom:14px">اليوم (بتوقيت Google): ${esc(day)} · النموذج: ${esc(L.model)}</div>
<table role="presentation" width="100%" cellspacing="6"><tr>
${card('الطلبات RPD', `${nf(reqs)}`, `من ${nf(L.rpd)} (${pct(reqs, L.rpd)}%)`, pct(reqs, L.rpd) >= 80 ? '#ef4444' : '#34d399')}
${card('ذروة RPM', nf(all.peakRpm), `من ${nf(L.rpm)}`, (all.peakRpm || 0) >= L.rpm * 0.8 ? '#ef4444' : '#34d399')}
${card('ذروة TPM', nf(all.peakTpm), `من ${nf(L.tpm)}`, (all.peakTpm || 0) >= L.tpm * 0.8 ? '#ef4444' : '#34d399')}
${card('من الذاكرة', `${pct(hits, reqs + hits)}%`, `${nf(hits)} صفحة بلا استهلاك`, '#fbbf24')}
</tr></table>
<table width="100%" cellspacing="0" style="font-size:12px;margin-top:10px;border-collapse:collapse">
<tr style="color:#9ca3af;font-size:11px;text-align:right"><th style="padding:8px 6px">المستخدم</th><th>الحالة</th><th>الطلبات اليوم (RPD)</th><th>من الذاكرة</th><th>التوكنز دخل/خرج</th><th>ذروة RPM</th><th>ذروة TPM</th><th>ملاحظة</th></tr>
${rows}</table>
<p style="color:#6b7280;font-size:11px;margin:14px 0 0">RPD = طلبات للنموذج في اليوم · RPM = طلبات في الدقيقة · TPM = توكنز في الدقيقة (الذروة خلال اليوم). الصفحات المُقدَّمة من الذاكرة لا تستهلك أيّاً منها.</p></div>`;
}

module.exports = { send, canMailExternal, tpl, renderReport, esc, REASONS, fmtDate };

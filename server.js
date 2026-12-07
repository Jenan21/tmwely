'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const express = require('express');
const { q, hashPassword, verifyPassword, getSettings, saveSettings, logActivity } = require('./db');
const F = require('./financing');
const A = require('./assistant');
const Deals = require('./deals');

const UPLOAD_DIR = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '200kb' }));
// حماية الخصوصية: التطبيق خاص بفريق جنان برو فقط ولا يُفهرس في محركات البحث
app.use((req, res, next) => { res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive'); next(); });

// ---------- أدوات ----------
const nowIso = () => new Date().toISOString();
const today = () => A.tzDate(new Date(), getSettings().timezone);
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const COOKIE = 'jsid';
const SESSION_DAYS = 60;

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((p) => p.trim().split('=').map(decodeURIComponent)).filter((x) => x[0]));
}
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(lat2 - lat1), dLng = toR(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
const wrap = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const publicUser = (u) => u && ({ id: u.id, username: u.username, full_name: u.full_name, role: u.role, phone: u.phone, active: !!u.active, approval_status: u.approval_status || 'approved', onboarded: !!u.onboarded, must_change_password: !!u.must_change_password, created_at: u.created_at, last_login_at: u.last_login_at });

// ---------- المصادقة ----------
app.use((req, res, next) => {
  const token = parseCookies(req)[COOKIE];
  if (token) {
    const row = q.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1', sha(token), nowIso());
    if (row) req.user = row;
  }
  next();
});
const auth = (req, res, next) => (req.user ? next() : bad(res, 'يرجى تسجيل الدخول', 401));
const admin = (req, res, next) => (req.user && req.user.role === 'admin' ? next() : bad(res, 'هذه الصفحة للمدير فقط', 403));

const loginAttempts = new Map();
app.post('/api/login', wrap((req, res) => {
  const { username, password, remember = true } = req.body || {};
  const key = `${req.ip}|${String(username).toLowerCase()}`;
  const att = loginAttempts.get(key) || { n: 0, t: Date.now() };
  if (att.n >= 8 && Date.now() - att.t < 10 * 60 * 1000) return bad(res, 'محاولات كثيرة، حاول بعد 10 دقائق', 429);
  const u = q.get('SELECT * FROM users WHERE username = ?', String(username || '').trim());
  if (!u || !verifyPassword(password || '', u.password_hash)) {
    loginAttempts.set(key, { n: att.n + 1, t: att.n ? att.t : Date.now() });
    return bad(res, 'اسم المستخدم أو كلمة المرور غير صحيحة', 401);
  }
  if (u.approval_status === 'pending') return bad(res, 'حسابك بانتظار موافقة المدير. ستتمكن من الدخول فور اعتماده.', 403);
  if (u.approval_status === 'rejected') return bad(res, 'تم رفض طلب التسجيل. يرجى التواصل مع المدير.', 403);
  if (!u.active) return bad(res, 'تم إيقاف هذا الحساب. تواصل مع المدير.', 403);
  loginAttempts.delete(key);
  const token = crypto.randomBytes(32).toString('hex');
  const days = remember ? SESSION_DAYS : 1;
  const exp = new Date(Date.now() + days * 86400000).toISOString();
  q.run('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?, ?, ?)', sha(token), u.id, exp);
  q.run('UPDATE users SET last_login_at = ? WHERE id = ?', nowIso(), u.id);
  logActivity(u.id, 'login', 'تسجيل دخول');
  const maxAge = remember ? `; Max-Age=${SESSION_DAYS * 86400}` : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${maxAge}${req.secure ? '; Secure' : ''}`);
  res.json({ user: publicUser(u) });
}));
app.post('/api/register', wrap((req, res) => {
  const b = req.body || {};
  const username = String(b.username || '').trim();
  const fullName = String(b.full_name || '').trim();
  const phone = String(b.phone || '').trim() || null;
  if (!fullName) return bad(res, 'الاسم الكامل مطلوب');
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) return bad(res, 'اسم المستخدم: 3 أحرف إنجليزية/أرقام على الأقل بدون مسافات');
  if (!b.password || String(b.password).length < 6) return bad(res, 'كلمة المرور يجب ألا تقل عن 6 أحرف');
  if (q.get('SELECT id FROM users WHERE username = ?', username)) return bad(res, 'اسم المستخدم مسجل مسبقاً، اختر اسماً آخر');
  const r = q.run("INSERT INTO users(username, password_hash, full_name, role, phone, active, approval_status, onboarded) VALUES(?, ?, ?, 'employee', ?, 0, 'pending', 0)",
    username, hashPassword(b.password), fullName, phone);
  logActivity(r.lastInsertRowid, 'register_request', `طلب تسجيل موظف جديد: ${fullName}`);
  res.json({ ok: true, message: 'تم إرسال طلب التسجيل للمدير بنجاح. ستتمكن من الدخول فور موافقة المدير على حسابك.' });
}));
app.post('/api/forgot-password', wrap((req, res) => {
  const b = req.body || {};
  const idf = String(b.identifier || '').trim();
  if (!idf) return bad(res, 'أدخل اسم المستخدم أو رقم الجوال');
  const u = q.get('SELECT * FROM users WHERE username = ? OR (phone IS NOT NULL AND phone = ?)', idf, idf);
  if (u && u.role !== 'admin') {
    const exists = q.get("SELECT id FROM password_reset_requests WHERE user_id = ? AND status = 'pending'", u.id);
    if (!exists) {
      q.run("INSERT INTO password_reset_requests(user_id, note, status) VALUES(?, ?, 'pending')", u.id, String(b.note || '').trim() || null);
      logActivity(u.id, 'password_reset_request', `طلب إعادة تعيين كلمة المرور: ${u.full_name}`);
    }
  }
  res.json({ ok: true, message: 'تم إرسال طلب استعادة كلمة المرور للمدير. سيزودك بكلمة مرور جديدة قريباً.' });
}));
app.post('/api/logout', (req, res) => {
  const token = parseCookies(req)[COOKIE];
  if (token) q.run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
  res.json({ ok: true });
});

app.get('/api/me', auth, wrap((req, res) => {
  const s = getSettings();
  const att = q.get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', req.user.id, today());
  res.json({
    user: publicUser(req.user), attendance: att || null, today: today(),
    settings: { company_name: s.company_name, require_checkin: s.require_checkin, allow_local_wifi_checkin: s.allow_local_wifi_checkin !== false, offices_configured: (s.offices || []).length > 0, work_start: s.work_start, work_end: s.work_end, grace_minutes: Number(s.grace_minutes) || 0, daily_call_target: s.daily_call_target },
  });
}));
app.post('/api/me/onboarded', auth, (req, res) => { q.run('UPDATE users SET onboarded = 1 WHERE id = ?', req.user.id); res.json({ ok: true }); });
app.post('/api/me/password', auth, wrap((req, res) => {
  const { current, next } = req.body || {};
  if (!verifyPassword(current || '', req.user.password_hash)) return bad(res, 'كلمة المرور الحالية غير صحيحة');
  if (!next || String(next).length < 6) return bad(res, 'كلمة المرور الجديدة يجب ألا تقل عن 6 أحرف');
  q.run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hashPassword(next), req.user.id);
  logActivity(req.user.id, 'password', 'تغيير كلمة المرور');
  res.json({ ok: true });
}));

function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) urls.push(`http://${ni.address}:${port}`);
    }
  }
  return urls;
}
function isPrivateIp(req) {
  const raw = String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  return raw === '127.0.0.1' || raw === '::1' || raw === 'localhost'
    || /^10\./.test(raw) || /^192\.168\./.test(raw) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(raw);
}
app.get('/api/server-info', auth, (req, res) => {
  const port = Number(process.env.PORT) || 3000;
  res.json({ port, localUrl: `http://localhost:${port}`, lanUrls: getLanUrls(port) });
});

// ---------- الحضور والانصراف ----------
function parseHHMM(str, fallback = '08:30') {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || fallback).trim());
  if (!m) return parseHHMM(fallback, '08:30');
  return (Number(m[1]) * 60) + Number(m[2]);
}
function nowMinsInTz(tz = 'Asia/Riyadh') {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return h * 60 + m;
}
function formatDurationAr(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(total / 60), m = total % 60;
  const hTxt = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
  const mTxt = m === 0 ? '' : m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
  if (hTxt && mTxt) return `${hTxt} و${mTxt}`;
  return hTxt || mTxt || 'أقل من دقيقة';
}
function fmtClockAr(hhmm) {
  const mins = parseHHMM(hhmm);
  const h24 = Math.floor(mins / 60), m = String(mins % 60).padStart(2, '0');
  const suffix = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 || 12;
  return `${h12}:${m} ${suffix}`;
}
function locate(lat, lng, accuracy) {
  const offices = getSettings().offices || [];
  if (!offices.length) return { ok: true, distance: null, office: null, unconfigured: true };
  let best = null;
  for (const o of offices) {
    const d = haversine(lat, lng, Number(o.lat), Number(o.lng));
    if (!best || d < best.d) best = { d, o };
  }
  const tolerance = Math.min(Number(accuracy) || 0, 75); // تسامح بسيط مع دقة GPS
  return { ok: best.d - tolerance <= Number(best.o.radius || 150), distance: Math.round(best.d), office: best.o.name, radius: Number(best.o.radius || 150) };
}
function readLoc(body) {
  const lat = Number(body?.lat), lng = Number(body?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng, accuracy: Number(body.accuracy) || null };
}
app.post('/api/attendance/check-in', auth, wrap((req, res) => {
  const s = getSettings();
  const loc = readLoc(req.body);
  const wifiOk = !loc && req.body?.wifi_local && s.allow_local_wifi_checkin !== false && isPrivateIp(req);
  if (!loc && !wifiOk) return bad(res, 'يجب تفعيل الموقع (GPS) أو الاتصال بشبكة المكتب المحلية لتسجيل الحضور');
  const L = wifiOk
    ? { ok: true, distance: 0, office: 'شبكة المكتب المحلية (Wi-Fi)' }
    : locate(loc.lat, loc.lng, loc.accuracy);
  if (!L.ok) return bad(res, `أنت خارج نطاق ${L.office} (${L.distance} م، والمسموح ${L.radius} م). توجه للمكتب ثم أعد المحاولة.`);
  const d = today();
  const existing = q.get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', req.user.id, d);
  if (existing?.check_in_at) return res.json({ attendance: existing, already: true, late_minutes: existing.late_minutes || 0 });

  const startMins = parseHHMM(s.work_start, '08:30');
  const grace = Math.max(0, Number(s.grace_minutes) || 0);
  const nowM = nowMinsInTz(s.timezone);
  const lateMinutes = nowM > (startMins + grace) ? (nowM - startMins) : 0;
  const lateText = lateMinutes > 0 ? formatDurationAr(lateMinutes) : null;

  q.run(`INSERT INTO attendance(user_id, date, check_in_at, check_in_lat, check_in_lng, check_in_accuracy, check_in_distance, check_in_office, late_minutes)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`, req.user.id, d, nowIso(), loc?.lat ?? null, loc?.lng ?? null, loc?.accuracy ?? null, L.distance, L.office, lateMinutes);
  logActivity(req.user.id, 'check_in', `${L.office ? `حضور — ${L.office}${L.distance ? ` (${L.distance} م)` : ''}` : 'حضور'}${lateMinutes > 0 ? ` · متأخر ${lateText}` : ' · في الموعد'}`);
  res.json({
    attendance: q.get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', req.user.id, d),
    late_minutes: lateMinutes,
    late_text: lateText,
    notice: lateMinutes > 0 ? `لقد تأخرت مدة ${lateText} عن موعد بداية الدوام (${fmtClockAr(s.work_start)}).` : null,
  });
}));
app.post('/api/attendance/check-out', auth, wrap((req, res) => {
  const s = getSettings();
  const loc = readLoc(req.body);
  const wifiOk = !loc && req.body?.wifi_local && s.allow_local_wifi_checkin !== false && isPrivateIp(req);
  if (!loc && !wifiOk) return bad(res, 'يجب تفعيل الموقع (GPS) أو الاتصال بشبكة المكتب المحلية لتسجيل الانصراف');
  const d = today();
  const att = q.get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', req.user.id, d);
  if (!att?.check_in_at) return bad(res, 'لم تسجل حضورك اليوم');
  if (att.check_out_at) return res.json({ attendance: att, already: true, early_leave_minutes: att.early_leave_minutes || 0 });
  const L = wifiOk
    ? { ok: true, distance: 0, office: 'شبكة المكتب المحلية (Wi-Fi)' }
    : locate(loc.lat, loc.lng, loc.accuracy);
  if (!L.ok) return bad(res, `أنت خارج نطاق ${L.office} (${L.distance} م). يجب تسجيل الانصراف من موقع العمل.`);

  const endMins = parseHHMM(s.work_end, '16:30');
  const nowM = nowMinsInTz(s.timezone);
  const earlyMinutes = nowM < endMins ? (endMins - nowM) : 0;
  const earlyText = earlyMinutes > 0 ? formatDurationAr(earlyMinutes) : null;

  q.run('UPDATE attendance SET check_out_at = ?, check_out_lat = ?, check_out_lng = ?, check_out_accuracy = ?, check_out_distance = ?, check_out_office = ?, early_leave_minutes = ? WHERE id = ?',
    nowIso(), loc?.lat ?? null, loc?.lng ?? null, loc?.accuracy ?? null, L.distance, L.office, earlyMinutes, att.id);
  logActivity(req.user.id, 'check_out', earlyMinutes > 0 ? `انصراف مبكر — متبقي ${earlyText} على نهاية الدوام (خصم)` : 'انصراف');
  res.json({
    attendance: q.get('SELECT * FROM attendance WHERE id = ?', att.id),
    early_leave_minutes: earlyMinutes,
    early_leave_text: earlyText,
    notice: earlyMinutes > 0 ? `تم تسجيل انصرافك قبل انتهاء الدوام بمدة ${earlyText} — سيتم خصم الساعات التي لم تداومها.` : null,
  });
}));
app.get('/api/attendance/mine', auth, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM attendance WHERE user_id = ? ORDER BY date DESC LIMIT 60', req.user.id) });
});

// ---------- جهات الاتصال ----------
const CONTACT_TYPES = ['client', 'broker', 'company', 'other'];
function canAccessContact(req, c) { return c && (req.user.role === 'admin' || c.owner_id === req.user.id); }
const CONTACT_SELECT = `
  SELECT c.*, u.full_name AS owner_name, b.name AS broker_name,
    (SELECT COUNT(*) FROM interactions i WHERE i.contact_id = c.id) AS interactions_count,
    (SELECT COUNT(*) FROM contacts x WHERE x.broker_id = c.id AND x.archived = 0) AS referred_count
  FROM contacts c JOIN users u ON u.id = c.owner_id LEFT JOIN contacts b ON b.id = c.broker_id`;

app.get('/api/contacts', auth, wrap((req, res) => {
  const where = ['c.archived = 0'], params = [];
  if (req.user.role !== 'admin') { where.push('c.owner_id = ?'); params.push(req.user.id); }
  else if (req.query.owner) { where.push('c.owner_id = ?'); params.push(Number(req.query.owner)); }
  if (CONTACT_TYPES.includes(req.query.type)) { where.push('c.type = ?'); params.push(req.query.type); }
  if (req.query.q) { where.push('(c.name LIKE ? OR c.phone LIKE ? OR c.company LIKE ?)'); const l = `%${req.query.q}%`; params.push(l, l, l); }
  const rows = q.all(`${CONTACT_SELECT} WHERE ${where.join(' AND ')} ORDER BY COALESCE(c.last_contact_at, c.created_at) ASC LIMIT 1000`, ...params);
  const tz = getSettings().timezone;
  for (const r of rows) r.days_since = A.daysBetween(r.last_contact_at || r.created_at, tz);
  res.json({ rows });
}));
function contactPayload(b) {
  return {
    type: CONTACT_TYPES.includes(b.type) ? b.type : 'client',
    name: String(b.name || '').trim(), phone: String(b.phone || '').trim() || null,
    company: String(b.company || '').trim() || null, city: String(b.city || '').trim() || null,
    status: String(b.status || '').trim() || null, notes: String(b.notes || '').trim() || null,
    next_followup: /^\d{4}-\d{2}-\d{2}$/.test(b.next_followup || '') ? b.next_followup : null,
    broker_id: Number(b.broker_id) || null,
  };
}
// ---------- سجل المنشآت التلقائي للأدمن (الاسم والجوال وسبب عدم الإكمال) ----------
function recordEstablishment({ name, owner_name, phone, city, source = 'contact', contact_id = null, deal_id = null, registered_by = null, incomplete_reason = undefined }) {
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim() || null;
  if (!cleanName && !cleanPhone) return null;
  const displayName = cleanName || cleanPhone;
  const cleanOwner = String(owner_name || '').trim() || null;
  const cleanCity = String(city || '').trim() || null;
  const hasReason = incomplete_reason !== undefined;
  const cleanReason = hasReason ? (String(incomplete_reason || '').trim() || null) : null;

  let existing = null;
  if (contact_id) existing = q.get('SELECT * FROM establishments WHERE contact_id = ?', contact_id);
  if (!existing && deal_id) existing = q.get('SELECT * FROM establishments WHERE deal_id = ?', deal_id);
  if (!existing && cleanPhone) existing = q.get('SELECT * FROM establishments WHERE phone = ? AND name = ?', cleanPhone, displayName);

  if (existing) {
    q.run(`UPDATE establishments SET
      name = COALESCE(NULLIF(?, ''), name),
      owner_name = COALESCE(?, owner_name),
      phone = COALESCE(?, phone),
      city = COALESCE(?, city),
      incomplete_reason = CASE WHEN ? = 1 THEN ? ELSE incomplete_reason END,
      contact_id = COALESCE(?, contact_id),
      deal_id = COALESCE(?, deal_id)
      WHERE id = ?`,
      displayName, cleanOwner, cleanPhone, cleanCity, hasReason ? 1 : 0, cleanReason, contact_id, deal_id, existing.id);
    return q.get('SELECT * FROM establishments WHERE id = ?', existing.id);
  }
  const r = q.run(
    'INSERT INTO establishments(name, owner_name, phone, city, source, contact_id, deal_id, registered_by, incomplete_reason) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)',
    displayName, cleanOwner, cleanPhone, cleanCity, source, contact_id, deal_id, registered_by, cleanReason,
  );
  return q.get('SELECT * FROM establishments WHERE id = ?', r.lastInsertRowid);
}
// مزامنة المنشآت السابقة إن وُجدت في جدول جهات الاتصال
try {
  const prev = q.all("SELECT * FROM contacts WHERE archived = 0 AND (type IN ('client','company') OR (company IS NOT NULL AND company != ''))");
  for (const c of prev) {
    recordEstablishment({
      name: c.company || c.name, owner_name: c.company ? c.name : null,
      phone: c.phone, city: c.city, source: 'contact', contact_id: c.id, registered_by: c.created_by || c.owner_id,
      incomplete_reason: c.incomplete_reason || null,
    });
  }
} catch { /* ignore */ }

app.post('/api/contacts', auth, wrap((req, res) => {
  const p = contactPayload(req.body || {});
  if (!p.name) return bad(res, 'الاسم مطلوب');
  const owner = req.user.role === 'admin' && req.body.owner_id ? Number(req.body.owner_id) : req.user.id;
  if (p.phone) {
    const dup = q.get('SELECT c.name, u.full_name FROM contacts c JOIN users u ON u.id = c.owner_id WHERE c.phone = ? AND c.archived = 0', p.phone);
    if (dup && !req.body.force) return res.status(409).json({ error: `هذا الرقم مسجل مسبقاً باسم "${dup.name}" لدى ${dup.full_name}`, duplicate: true });
  }
  const statusVal = p.status || (p.type === 'broker' ? 'active' : 'new');
  const rawFunded = String(req.body?.funded_at || '').trim();
  const fundedAt = statusVal === 'funded' ? (/^\d{4}-\d{2}-\d{2}/.test(rawFunded) ? rawFunded.slice(0, 10) : today()) : null;
  const incReason = String(req.body?.incomplete_reason || '').trim() || null;
  const r = q.run(`INSERT INTO contacts(owner_id, type, name, phone, company, city, status, broker_id, notes, next_followup, funded_at, funded_90_notified, incomplete_reason, created_by)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`, owner, p.type, p.name, p.phone, p.company, p.city, statusVal, p.broker_id, p.notes, p.next_followup, fundedAt, incReason, req.user.id);
  const cid = r.lastInsertRowid;
  if (p.type === 'client' || p.type === 'company' || p.company) {
    recordEstablishment({
      name: p.company || p.name, owner_name: p.company ? p.name : null,
      phone: p.phone, city: p.city, source: 'contact', contact_id: cid, registered_by: req.user.id,
      incomplete_reason: incReason,
    });
  }
  logActivity(req.user.id, 'contact_add', `إضافة ${({ client: 'عميل', broker: 'وسيط', company: 'جهة', other: 'جهة اتصال' })[p.type]}: ${p.name}`);
  res.json({ contact: q.get(`${CONTACT_SELECT} WHERE c.id = ?`, cid) });
}));
app.get('/api/contacts/:id', auth, wrap((req, res) => {
  const c = q.get(`${CONTACT_SELECT} WHERE c.id = ?`, Number(req.params.id));
  if (!canAccessContact(req, c)) return bad(res, 'غير موجود', 404);
  c.days_since = A.daysBetween(c.last_contact_at || c.created_at, getSettings().timezone);
  if (c.status === 'funded' && c.funded_at) c.funded_days = A.daysBetween(c.funded_at, getSettings().timezone);
  const interactions = q.all('SELECT i.*, u.full_name AS user_name FROM interactions i JOIN users u ON u.id = i.user_id WHERE contact_id = ? ORDER BY created_at DESC LIMIT 200', c.id);
  const referred = q.all("SELECT id, name, status FROM contacts WHERE broker_id = ? AND archived = 0", c.id);
  const recs = q.all('SELECT id, summary, eligible_count, created_at FROM recommendations WHERE contact_id = ? ORDER BY created_at DESC LIMIT 20', c.id);
  res.json({ contact: c, interactions, referred, recommendations: recs });
}));
app.put('/api/contacts/:id', auth, wrap((req, res) => {
  const c = q.get('SELECT * FROM contacts WHERE id = ?', Number(req.params.id));
  if (!canAccessContact(req, c)) return bad(res, 'غير موجود', 404);
  const b = req.body || {};
  const p = contactPayload({ ...c, ...b });
  if (!p.name) return bad(res, 'الاسم مطلوب');
  const owner = req.user.role === 'admin' && b.owner_id ? Number(b.owner_id) : c.owner_id;
  const nextStatus = p.status || c.status;
  let fundedAt = c.funded_at;
  let notified = c.funded_90_notified || 0;
  if ('funded_at' in b) {
    const rawF = String(b.funded_at || '').trim();
    const newF = /^\d{4}-\d{2}-\d{2}/.test(rawF) ? rawF.slice(0, 10) : null;
    if (newF !== c.funded_at) notified = 0;
    fundedAt = newF;
  }
  if (nextStatus === 'funded' && !fundedAt) { fundedAt = today(); notified = 0; }
  if (nextStatus !== 'funded' && b.status) { notified = 0; }
  const incReason = 'incomplete_reason' in b ? (String(b.incomplete_reason || '').trim() || null) : c.incomplete_reason;
  q.run(`UPDATE contacts SET type=?, name=?, phone=?, company=?, city=?, status=?, broker_id=?, notes=?, next_followup=?, owner_id=?, funded_at=?, funded_90_notified=?, incomplete_reason=?, updated_at=? WHERE id=?`,
    p.type, p.name, p.phone, p.company, p.city, nextStatus, p.broker_id, p.notes, 'next_followup' in b ? p.next_followup : c.next_followup, owner, fundedAt, notified, incReason, nowIso(), c.id);
  if (p.type === 'client' || p.type === 'company' || p.company) {
    recordEstablishment({
      name: p.company || p.name, owner_name: p.company ? p.name : null,
      phone: p.phone, city: p.city, source: 'contact', contact_id: c.id, registered_by: req.user.id,
      incomplete_reason: incReason,
    });
  }
  if (b.status && b.status !== c.status) logActivity(req.user.id, 'status', `${c.name}: تغيير الحالة إلى ${b.status}`);
  res.json({ contact: q.get(`${CONTACT_SELECT} WHERE c.id = ?`, c.id) });
}));
app.delete('/api/contacts/:id', auth, wrap((req, res) => {
  const c = q.get('SELECT * FROM contacts WHERE id = ?', Number(req.params.id));
  if (!canAccessContact(req, c)) return bad(res, 'غير موجود', 404);
  q.run('UPDATE contacts SET archived = 1, updated_at = ? WHERE id = ?', nowIso(), c.id);
  logActivity(req.user.id, 'contact_archive', `أرشفة: ${c.name}`);
  res.json({ ok: true });
}));

const INTER_LABEL = { call: 'اتصال', whatsapp: 'واتساب', meeting: 'اجتماع/زيارة', offer: 'إرسال عرض', docs: 'استلام مستندات', other: 'تواصل' };
const OUTCOME_LABEL = { answered: 'تم الرد', no_answer: 'لم يرد', interested: 'مهتم', not_interested: 'غير مهتم', callback: 'طلب معاودة الاتصال', deal: 'إغلاق صفقة', referral: 'أحال عميلاً' };
app.post('/api/contacts/:id/interactions', auth, wrap((req, res) => {
  const c = q.get('SELECT * FROM contacts WHERE id = ?', Number(req.params.id));
  if (!canAccessContact(req, c)) return bad(res, 'غير موجود', 404);
  const b = req.body || {};
  const type = INTER_LABEL[b.type] ? b.type : 'call';
  const outcome = OUTCOME_LABEL[b.outcome] ? b.outcome : null;
  const at = nowIso();
  q.run('INSERT INTO interactions(contact_id, user_id, type, outcome, notes, created_at) VALUES(?, ?, ?, ?, ?, ?)', c.id, req.user.id, type, outcome, String(b.notes || '').trim() || null, at);
  // تحديث آخر تواصل + الحالة تلقائياً
  let status = b.status || c.status;
  if (!b.status && c.type === 'client') {
    if (type === 'offer') status = 'offer_sent';
    else if (outcome === 'interested' && ['new', 'contacted'].includes(c.status)) status = 'interested';
    else if (outcome === 'not_interested') status = 'lost';
    else if (outcome === 'deal') status = 'funded';
    else if (c.status === 'new' && outcome !== 'no_answer') status = 'contacted';
  }
  const nf = /^\d{4}-\d{2}-\d{2}$/.test(b.next_followup || '') ? b.next_followup : (c.next_followup && c.next_followup <= today() ? null : c.next_followup);
  let fundedAt = c.funded_at;
  let notified = c.funded_90_notified || 0;
  if (status === 'funded' && (c.status !== 'funded' || !fundedAt)) { fundedAt = today(); notified = 0; }
  const incReason = 'incomplete_reason' in b ? (String(b.incomplete_reason || '').trim() || null) : c.incomplete_reason;
  q.run('UPDATE contacts SET last_contact_at = ?, status = ?, next_followup = ?, funded_at = ?, funded_90_notified = ?, incomplete_reason = ?, reengage_notified_at = NULL, updated_at = ? WHERE id = ?', at, status, nf, fundedAt, notified, incReason, at, c.id);
  if (c.type === 'client' || c.type === 'company' || c.company) {
    recordEstablishment({
      name: c.company || c.name, owner_name: c.company ? c.name : null,
      phone: c.phone, city: c.city, source: 'contact', contact_id: c.id, registered_by: c.owner_id,
      incomplete_reason: incReason,
    });
  }
  // إنجاز مهام اليوم المرتبطة بجهة الاتصال
  q.run('UPDATE tasks SET done = 1, done_at = ? WHERE user_id = ? AND contact_id = ? AND date = ? AND done = 0', at, req.user.id, c.id, today());
  logActivity(req.user.id, 'interaction', `${INTER_LABEL[type]}${outcome ? ' (' + OUTCOME_LABEL[outcome] + ')' : ''} — ${c.name}`);
  res.json({ ok: true, contact: q.get(`${CONTACT_SELECT} WHERE c.id = ?`, c.id) });
}));

// ---------- المهام اليومية ----------
app.get('/api/tasks', auth, (req, res) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today();
  const uid = req.user.role === 'admin' && req.query.user ? Number(req.query.user) : req.user.id;
  res.json({ date: d, rows: q.all('SELECT t.*, c.name AS contact_name, c.phone AS contact_phone FROM tasks t LEFT JOIN contacts c ON c.id = t.contact_id WHERE t.user_id = ? AND t.date = ? ORDER BY t.done, t.id', uid, d) });
});
app.post('/api/tasks', auth, wrap((req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  if (!title) return bad(res, 'اكتب المهمة');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : today();
  const contactId = Number(b.contact_id) || null;
  if (contactId && q.get('SELECT id FROM tasks WHERE user_id = ? AND date = ? AND contact_id = ? AND done = 0', req.user.id, d, contactId)) return bad(res, 'هذه المهمة موجودة في خطتك');
  const r = q.run('INSERT INTO tasks(user_id, date, title, contact_id, source) VALUES(?, ?, ?, ?, ?)', req.user.id, d, title, contactId, b.source || 'manual');
  res.json({ task: q.get('SELECT * FROM tasks WHERE id = ?', r.lastInsertRowid) });
}));
app.put('/api/tasks/:id', auth, wrap((req, res) => {
  const t = q.get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  if (!t) return bad(res, 'غير موجود', 404);
  const done = req.body.done !== undefined ? (req.body.done ? 1 : 0) : t.done;
  q.run('UPDATE tasks SET done = ?, done_at = ?, title = ? WHERE id = ?', done, done ? nowIso() : null, String(req.body.title || t.title), t.id);
  if (done && !t.done) logActivity(req.user.id, 'task_done', `إنجاز مهمة: ${t.title}`);
  res.json({ ok: true });
}));
app.delete('/api/tasks/:id', auth, (req, res) => { q.run('DELETE FROM tasks WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id); res.json({ ok: true }); });

// ---------- التقرير اليومي ----------
app.get('/api/reports/today', auth, (req, res) => {
  const d = today();
  const s = getSettings();
  const report = q.get('SELECT * FROM reports WHERE user_id = ? AND date = ?', req.user.id, d);
  const from = A.dayStartIso(d, s.timezone);
  const log = q.all(`SELECT i.type, i.outcome, i.notes, i.created_at, c.name, c.type AS ctype FROM interactions i JOIN contacts c ON c.id = i.contact_id
    WHERE i.user_id = ? AND i.created_at >= ? ORDER BY i.created_at`, req.user.id, from);
  res.json({ date: d, report, stats: A.dayStats(req.user.id, d, s), log });
});
app.post('/api/reports', auth, wrap((req, res) => {
  const b = req.body || {};
  const d = today();
  const s = getSettings();
  const stats = JSON.stringify(A.dayStats(req.user.id, d, s));
  q.run(`INSERT INTO reports(user_id, date, done_text, plan_text, challenges, stats_json) VALUES(?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET done_text = excluded.done_text, plan_text = excluded.plan_text, challenges = excluded.challenges, stats_json = excluded.stats_json, updated_at = ?`,
    req.user.id, d, b.done_text || '', b.plan_text || '', b.challenges || '', stats, nowIso());
  // تحويل خطة الغد إلى مهام
  if (b.plan_to_tasks && b.plan_text) {
    const tomorrow = A.addDays(d, 1);
    for (const line of String(b.plan_text).split('\n').map((l) => l.replace(/^[\s\-•*\d.)]+/, '').trim()).filter(Boolean).slice(0, 15)) {
      if (!q.get('SELECT id FROM tasks WHERE user_id = ? AND date = ? AND title = ?', req.user.id, tomorrow, line)) {
        q.run("INSERT INTO tasks(user_id, date, title, source) VALUES(?, ?, ?, 'plan')", req.user.id, tomorrow, line);
      }
    }
  }
  logActivity(req.user.id, 'report', 'كتابة التقرير اليومي');
  res.json({ ok: true });
}));
app.get('/api/reports/mine', auth, (req, res) => {
  res.json({ rows: q.all('SELECT * FROM reports WHERE user_id = ? ORDER BY date DESC LIMIT 30', req.user.id) });
});

// ---------- المرشد ----------
app.get('/api/assistant', auth, wrap((req, res) => {
  const s = getSettings();
  const d = today();
  if (req.user.role !== 'admin') {
    const existingTasks = q.get('SELECT COUNT(*) n FROM tasks WHERE user_id = ? AND date = ?', req.user.id, d).n;
    if (!existingTasks) A.generateDailyTasks(req.user.id, s);
  }
  const { alerts, stats } = A.computeAlerts(req.user.id, s);
  const evaluation = A.computeEvaluation(req.user.id, d, s);
  const briefing = A.computeRobotBriefing(req.user.id, req.user.full_name, s);
  const tasks = q.all('SELECT t.*, c.name AS contact_name FROM tasks t LEFT JOIN contacts c ON c.id = t.contact_id WHERE t.user_id = ? AND t.date = ? ORDER BY t.done, t.id', req.user.id, d);
  const pipeline = q.all("SELECT status, COUNT(*) n FROM contacts WHERE owner_id = ? AND type = 'client' AND archived = 0 GROUP BY status", req.user.id);
  const counts = q.all('SELECT type, COUNT(*) n FROM contacts WHERE owner_id = ? AND archived = 0 GROUP BY type', req.user.id);
  const week = [];
  for (let i = 6; i >= 0; i--) { const day = A.addDays(d, -i); week.push({ date: day, ...A.dayStats(req.user.id, day, s) }); }
  const idea = A.ideaOfDay(req.user.id, 0);
  const idea2 = A.ideaOfDay(req.user.id, 1);
  res.json({
    alerts, stats, evaluation, briefing, tasks, pipeline, counts, week,
    tip: A.tipOfDay(req.user.id), tip2: A.tipOfDay(req.user.id, 11), idea, idea2,
    adTemplates: A.AD_TEMPLATES,
    coachTopics: A.COACH_QA.map(({ id, title }) => ({ id, title })),
    hour: A.tzHour(new Date(), s.timezone),
  });
}));
app.post('/api/assistant/generate-tasks', auth, wrap((req, res) => {
  const s = getSettings();
  const created = A.generateDailyTasks(req.user.id, s);
  res.json({ ok: true, createdCount: created.length, created });
}));
app.post('/api/assistant/ask', auth, wrap((req, res) => {
  const s = getSettings();
  const answer = A.askMentor(req.body?.question || '', req.user.id, s);
  res.json({ answer });
}));
app.get('/api/tips', auth, (req, res) => res.json({ tips: A.TIPS, ideas: A.IDEAS, adTemplates: A.AD_TEMPLATES }));

// ---------- الترشيح وجهات التمويل الديناميكية ----------
app.get('/api/products', auth, (req, res) => {
  const includeInactive = req.user.role === 'admin' && req.query.all === '1';
  res.json({
    products: F.getProducts(includeInactive),
    docTemplates: { general: F.DOCS_GENERAL, rajhi_pos: F.DOCS_RAJHI_EMKAN_POS, rajhi_tax: F.DOCS_RAJHI_EMKAN_TAX },
  });
});
function notifyAllProductsUpdate(title, body, actorId) {
  const r = q.run(
    "INSERT INTO announcements(title, body, priority, target_user_id, created_by) VALUES(?, ?, 'normal', NULL, ?)",
    title, body, actorId,
  );
  const ann = q.get('SELECT a.*, u.full_name AS author_name FROM announcements a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?', r.lastInsertRowid);
  if (ann) pushAnnouncement(ann);
}
app.post('/api/admin/products', admin, wrap((req, res) => {
  const b = req.body || {};
  const p = F.saveProduct(null, b);
  logActivity(req.user.id, 'product_add', `إضافة جهة تمويلية: ${p.entity} — ${p.product}`);
  if (b.notify !== false) {
    notifyAllProductsUpdate(
      `جهة تمويلية جديدة: ${p.entity}`,
      `تمت إضافة جهة/منتج تمويلي جديد إلى الدليل والمرشد الإلكتروني:\n• الجهة: ${p.entity}\n• المنتج: ${p.product}\n• الفائدة: ${p.rateText}\n• عمر المنشأة: ${p.age}\n\nتم التحديث تلقائياً في دليل الجهات وأداة الترشيح الإلكتروني وحاسبة التمويل.`,
      req.user.id,
    );
  }
  res.json({ product: p });
}));
app.put('/api/admin/products/:id', admin, wrap((req, res) => {
  const existing = F.getProduct(req.params.id);
  if (!existing) return bad(res, 'الجهة غير موجودة', 404);
  const b = req.body || {};
  const p = F.saveProduct(existing.id, b);
  logActivity(req.user.id, 'product_edit', `تحديث جهة تمويلية: ${p.entity} — ${p.product}`);
  if (b.notify !== false) {
    const statusNote = !p.active ? ' (تم إيقافها مؤقتاً)' : '';
    notifyAllProductsUpdate(
      `تحديث شروط التمويل: ${p.entity}`,
      `تم تحديث بيانات وشروط الجهة التمويلية في الدليل والمرشد الإلكتروني${statusNote}:\n• الجهة: ${p.entity} — ${p.product}\n• الفائدة: ${p.rateText}\n• عمر المنشأة: ${p.age}\n\nراجع دليل الجهات التمويلية؛ كما تم تحديث أداة الترشيح الإلكتروني تلقائياً.`,
      req.user.id,
    );
  }
  res.json({ product: p });
}));
app.delete('/api/admin/products/:id', admin, wrap((req, res) => {
  const existing = F.getProduct(req.params.id);
  if (!existing) return bad(res, 'الجهة غير موجودة', 404);
  F.deleteProduct(existing.id);
  logActivity(req.user.id, 'product_delete', `حذف جهة تمويلية: ${existing.entity} — ${existing.product}`);
  if (req.query.notify === '1') {
    notifyAllProductsUpdate(
      `إزالة جهة تمويلية: ${existing.entity}`,
      `تمت إزالة (${existing.entity} — ${existing.product}) من دليل الجهات والمرشد الإلكتروني.`,
      req.user.id,
    );
  }
  res.json({ ok: true });
}));
app.post('/api/recommend', auth, wrap((req, res) => {
  const b = req.body || {};
  const result = F.recommend(b.input || {});
  if (b.save !== false) {
    let contactId = Number(b.contact_id) || null;
    const c = contactId ? q.get('SELECT * FROM contacts WHERE id = ?', contactId) : null;
    if (contactId && !canAccessContact(req, c)) contactId = null;
    const summary = result.best ? `الأنسب: ${result.best.entity} — ${result.best.product}` : 'لا توجد جهة مطابقة حالياً';
    const r = q.run('INSERT INTO recommendations(user_id, contact_id, establishment, input_json, summary, eligible_count) VALUES(?, ?, ?, ?, ?, ?)',
      req.user.id, contactId, result.input.name || null, JSON.stringify(result.input), summary, result.eligibleCount);
    result.id = r.lastInsertRowid;
    if (result.input.name) {
      recordEstablishment({
        name: result.input.name, owner_name: c?.name || null, phone: c?.phone || b.phone || null,
        city: c?.city || null, source: 'recommend', contact_id: contactId, registered_by: req.user.id,
      });
    }
    logActivity(req.user.id, 'recommend', `ترشيح ${result.input.name || 'منشأة'}: ${summary}`);
  }
  res.json(result);
}));
app.post('/api/recommendations/:id/offer', auth, wrap((req, res) => {
  // تسجيل إرسال العرض للعميل كتفاعل
  const rec = q.get('SELECT * FROM recommendations WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  if (!rec) return bad(res, 'غير موجود', 404);
  const contactId = Number(req.body.contact_id) || rec.contact_id;
  const c = contactId && q.get('SELECT * FROM contacts WHERE id = ?', contactId);
  if (!canAccessContact(req, c)) return res.json({ ok: true, logged: false });
  q.run('UPDATE recommendations SET contact_id = ? WHERE id = ?', c.id, rec.id);
  const at = nowIso();
  q.run("INSERT INTO interactions(contact_id, user_id, type, outcome, notes, created_at) VALUES(?, ?, 'offer', NULL, ?, ?)", c.id, req.user.id, rec.summary, at);
  q.run("UPDATE contacts SET last_contact_at = ?, status = CASE WHEN type = 'client' AND status IN ('new','contacted','interested') THEN 'offer_sent' ELSE status END, updated_at = ? WHERE id = ?", at, at, c.id);
  logActivity(req.user.id, 'interaction', `إرسال عرض — ${c.name}`);
  res.json({ ok: true, logged: true });
}));
app.get('/api/recommendations', auth, (req, res) => {
  const uid = req.user.role === 'admin' && req.query.user ? Number(req.query.user) : req.user.id;
  res.json({ rows: q.all('SELECT r.*, c.name AS contact_name FROM recommendations r LEFT JOIN contacts c ON c.id = r.contact_id WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 50', uid) });
});

// ---------- لوحة المدير ----------
app.get('/api/admin/establishments', admin, wrap((req, res) => {
  const where = ['1=1'], params = [];
  if (req.query.employee) { where.push('e.registered_by = ?'); params.push(Number(req.query.employee)); }
  if (req.query.q) {
    where.push('(e.name LIKE ? OR e.phone LIKE ? OR e.owner_name LIKE ? OR e.city LIKE ? OR e.incomplete_reason LIKE ?)');
    const l = `%${req.query.q}%`; params.push(l, l, l, l, l);
  }
  const rows = q.all(`
    SELECT e.*, u.full_name AS registered_by_name
    FROM establishments e
    LEFT JOIN users u ON u.id = e.registered_by
    WHERE ${where.join(' AND ')}
    ORDER BY e.created_at DESC LIMIT 1000
  `, ...params);
  if (req.query.format === 'csv') {
    const tz = getSettings().timezone;
    const fdt = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
    const srcLbl = { contact: 'جهات الاتصال', deal: 'المعاملات', recommend: 'أداة الترشيح' };
    const lines = [['اسم المنشأة', 'المسؤول / العميل', 'رقم الجوال', 'المدينة', 'سبب عدم إكمال الملف', 'الموظف المسجّل', 'المصدر', 'تاريخ التسجيل'].join(',')];
    for (const r of rows) {
      lines.push([r.name, r.owner_name || '', r.phone || '', r.city || '', r.incomplete_reason || '', r.registered_by_name || '', srcLbl[r.source] || r.source, fdt(r.created_at)]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="establishments_${today()}.csv"`);
    return res.send('\uFEFF' + lines.join('\n'));
  }
  const employees = q.all("SELECT id, full_name FROM users WHERE role = 'employee' AND approval_status = 'approved' ORDER BY full_name");
  res.json({ rows, employees, total: rows.length });
}));
app.delete('/api/admin/establishments/:id', admin, wrap((req, res) => {
  q.run('DELETE FROM establishments WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
}));

app.get('/api/admin/overview', admin, wrap((req, res) => {
  const s = getSettings();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today();
  const emps = q.all("SELECT * FROM users WHERE role = 'employee' AND approval_status = 'approved' ORDER BY active DESC, full_name");
  const rows = emps.map((u) => {
    const att = q.get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', u.id, d);
    const stats = A.dayStats(u.id, d, s);
    const { alerts } = A.computeAlerts(u.id, s);
    const counts = Object.fromEntries(q.all('SELECT type, COUNT(*) n FROM contacts WHERE owner_id = ? AND archived = 0 GROUP BY type', u.id).map((r) => [r.type, r.n]));
    const dCounts = Object.fromEntries(q.all("SELECT status, COUNT(*) n FROM deals WHERE assigned_to = ? AND status != 'cancelled' GROUP BY status", u.id).map((r) => [r.status, r.n]));
    const dealStats = {
      pending: dCounts.pending_accept || 0,
      in_progress: dCounts.in_progress || 0,
      completed: dCounts.completed || 0,
      total: (dCounts.pending_accept || 0) + (dCounts.in_progress || 0) + (dCounts.completed || 0),
    };
    return { user: publicUser(u), attendance: att || null, stats, overdue: alerts.filter((a) => a.level === 'danger').length, warnings: alerts.filter((a) => a.level === 'warn').length, counts, dealStats };
  });
  const totals = rows.reduce((t, r) => ({
    present: t.present + (r.attendance?.check_in_at ? 1 : 0), touches: t.touches + r.stats.touches, offers: t.offers + r.stats.offers,
    newContacts: t.newContacts + r.stats.newContacts, deals: t.deals + r.stats.deals, overdue: t.overdue + r.overdue,
    dealsPending: t.dealsPending + r.dealStats.pending, dealsInProgress: t.dealsInProgress + r.dealStats.in_progress, dealsCompleted: t.dealsCompleted + r.dealStats.completed,
  }), { present: 0, touches: 0, offers: 0, newContacts: 0, deals: 0, overdue: 0, dealsPending: 0, dealsInProgress: 0, dealsCompleted: 0 });
  const pipeline = q.all("SELECT status, COUNT(*) n FROM contacts WHERE type = 'client' AND archived = 0 GROUP BY status");
  const pendingApprovals = q.get("SELECT COUNT(*) n FROM users WHERE approval_status = 'pending'").n;
  const pendingResets = q.get("SELECT COUNT(*) n FROM password_reset_requests WHERE status = 'pending'").n;
  const establishmentsCount = q.get('SELECT COUNT(*) n FROM establishments').n;
  const recentEstablishments = q.all(`SELECT e.*, u.full_name AS registered_by_name FROM establishments e LEFT JOIN users u ON u.id = e.registered_by ORDER BY e.created_at DESC LIMIT 8`);
  res.json({ date: d, employees: rows, totals, activeCount: emps.filter((u) => u.active).length, pipeline, officesConfigured: (s.offices || []).length > 0, adminMustChange: !!req.user.must_change_password, pendingApprovals, pendingResets, establishmentsCount, recentEstablishments });
}));
app.get('/api/admin/requests', admin, (req, res) => {
  const registrations = q.all("SELECT * FROM users WHERE approval_status = 'pending' ORDER BY created_at DESC").map(publicUser);
  const resets = q.all(`SELECT r.*, u.username, u.full_name, u.phone FROM password_reset_requests r JOIN users u ON u.id = r.user_id WHERE r.status = 'pending' ORDER BY r.created_at DESC`);
  res.json({ registrations, resets });
});
app.post('/api/admin/users/:id/approve', admin, wrap((req, res) => {
  const u = q.get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return bad(res, 'غير موجود', 404);
  q.run("UPDATE users SET approval_status = 'approved', active = 1 WHERE id = ?", u.id);
  logActivity(req.user.id, 'user_approve', `الموافقة على تسجيل: ${u.full_name}`);
  res.json({ user: publicUser(q.get('SELECT * FROM users WHERE id = ?', u.id)) });
}));
app.post('/api/admin/users/:id/reject', admin, wrap((req, res) => {
  const u = q.get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return bad(res, 'غير موجود', 404);
  q.run("UPDATE users SET approval_status = 'rejected', active = 0 WHERE id = ?", u.id);
  q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  logActivity(req.user.id, 'user_reject', `رفض تسجيل: ${u.full_name}`);
  res.json({ ok: true });
}));
app.post('/api/admin/reset-requests/:id/resolve', admin, wrap((req, res) => {
  const r = q.get('SELECT * FROM password_reset_requests WHERE id = ?', Number(req.params.id));
  if (!r) return bad(res, 'غير موجود', 404);
  const pw = String(req.body?.password || '').trim();
  if (pw.length < 6) return bad(res, 'كلمة المرور الجديدة 6 أحرف على الأقل');
  q.run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hashPassword(pw), r.user_id);
  q.run('DELETE FROM sessions WHERE user_id = ?', r.user_id);
  q.run("UPDATE password_reset_requests SET status = 'resolved', resolved_at = ? WHERE id = ?", nowIso(), r.id);
  const u = q.get('SELECT full_name FROM users WHERE id = ?', r.user_id);
  logActivity(req.user.id, 'password_reset_done', `تعيين كلمة مرور جديدة للموظف: ${u?.full_name || ''}`);
  res.json({ ok: true });
}));
app.post('/api/admin/reset-requests/:id/dismiss', admin, wrap((req, res) => {
  q.run("UPDATE password_reset_requests SET status = 'dismissed', resolved_at = ? WHERE id = ?", nowIso(), Number(req.params.id));
  res.json({ ok: true });
}));
app.get('/api/admin/employee/:id', admin, wrap((req, res) => {
  const s = getSettings();
  const u = q.get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return bad(res, 'غير موجود', 404);
  const d = today();
  const { alerts, stats } = A.computeAlerts(u.id, s);
  const week = [];
  for (let i = 6; i >= 0; i--) { const day = A.addDays(d, -i); week.push({ date: day, ...A.dayStats(u.id, day, s) }); }
  const empDeals = q.all(`${DEAL_SELECT} WHERE d.assigned_to = ? ORDER BY CASE d.status WHEN 'pending_accept' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END, d.created_at DESC LIMIT 200`, u.id).map(Deals.enrichDeal);
  const dealStats = {
    pending: empDeals.filter((x) => x.status === 'pending_accept').length,
    in_progress: empDeals.filter((x) => x.status === 'in_progress').length,
    completed: empDeals.filter((x) => x.status === 'completed').length,
    total: empDeals.filter((x) => x.status !== 'cancelled').length,
  };
  res.json({
    user: publicUser(u), alerts, stats, week, deals: empDeals, dealStats,
    attendance: q.all('SELECT * FROM attendance WHERE user_id = ? ORDER BY date DESC LIMIT 31', u.id),
    interactions: q.all(`SELECT i.*, c.name AS contact_name, c.type AS contact_type FROM interactions i JOIN contacts c ON c.id = i.contact_id WHERE i.user_id = ? ORDER BY i.created_at DESC LIMIT 100`, u.id),
    reports: q.all('SELECT * FROM reports WHERE user_id = ? ORDER BY date DESC LIMIT 30', u.id),
    tasks: q.all('SELECT t.*, c.name AS contact_name FROM tasks t LEFT JOIN contacts c ON c.id = t.contact_id WHERE t.user_id = ? AND t.date >= ? ORDER BY t.date DESC, t.done, t.id', u.id, A.addDays(d, -6)),
    recommendations: q.all('SELECT r.*, c.name AS contact_name FROM recommendations r LEFT JOIN contacts c ON c.id = r.contact_id WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 50', u.id),
    activity: q.all('SELECT * FROM activity WHERE user_id = ? ORDER BY created_at DESC LIMIT 100', u.id),
  });
}));
app.get('/api/admin/users', admin, (req, res) => res.json({ rows: q.all('SELECT * FROM users ORDER BY role, full_name').map(publicUser) }));
app.post('/api/admin/users', admin, wrap((req, res) => {
  const b = req.body || {};
  const username = String(b.username || '').trim();
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) return bad(res, 'اسم المستخدم: 3 أحرف إنجليزية/أرقام على الأقل بدون مسافات');
  if (!b.full_name) return bad(res, 'الاسم الكامل مطلوب');
  if (!b.password || String(b.password).length < 6) return bad(res, 'كلمة المرور 6 أحرف على الأقل');
  if (q.get('SELECT id FROM users WHERE username = ?', username)) return bad(res, 'اسم المستخدم مستخدم مسبقاً');
  const role = b.role === 'admin' ? 'admin' : 'employee';
  const r = q.run('INSERT INTO users(username, password_hash, full_name, role, phone, onboarded) VALUES(?, ?, ?, ?, ?, ?)', username, hashPassword(b.password), String(b.full_name).trim(), role, b.phone || null, role === 'admin' ? 1 : 0);
  logActivity(req.user.id, 'user_add', `إنشاء حساب: ${b.full_name}`);
  res.json({ user: publicUser(q.get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid)) });
}));
app.put('/api/admin/users/:id', admin, wrap((req, res) => {
  const u = q.get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return bad(res, 'غير موجود', 404);
  const b = req.body || {};
  if (u.id === req.user.id && b.active === false) return bad(res, 'لا يمكنك إيقاف حسابك');
  if (b.password) {
    if (String(b.password).length < 6) return bad(res, 'كلمة المرور 6 أحرف على الأقل');
    q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(b.password), u.id);
    q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  }
  q.run('UPDATE users SET full_name = ?, phone = ?, active = ?, role = ? WHERE id = ?',
    String(b.full_name || u.full_name).trim(), b.phone ?? u.phone, b.active === undefined ? u.active : (b.active ? 1 : 0),
    u.id === req.user.id ? u.role : (b.role === 'admin' ? 'admin' : b.role === 'employee' ? 'employee' : u.role), u.id);
  if (b.active === false) q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  res.json({ user: publicUser(q.get('SELECT * FROM users WHERE id = ?', u.id)) });
}));
app.get('/api/admin/attendance', admin, wrap((req, res) => {
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : today();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : A.addDays(to, -6);
  const params = [from, to];
  let extra = '';
  if (req.query.user) { extra = ' AND a.user_id = ?'; params.push(Number(req.query.user)); }
  const rows = q.all(`SELECT a.*, u.full_name FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.date BETWEEN ? AND ?${extra} ORDER BY a.date DESC, u.full_name`, ...params);
  if (req.query.format === 'csv') {
    const tz = getSettings().timezone;
    const t = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }) : '');
    const hrs = (r) => (r.check_in_at && r.check_out_at ? ((new Date(r.check_out_at) - new Date(r.check_in_at)) / 3600000).toFixed(2) : '');
    const lines = [['الموظف', 'التاريخ', 'الحضور', 'الانصراف', 'الساعات', 'التأخير', 'انصراف مبكر (خصم)', 'الموقع', 'المسافة (م)'].join(',')];
    for (const r of rows) lines.push([
      r.full_name, r.date, t(r.check_in_at), t(r.check_out_at), hrs(r),
      r.late_minutes > 0 ? formatDurationAr(r.late_minutes) : 'في الموعد',
      r.early_leave_minutes > 0 ? formatDurationAr(r.early_leave_minutes) : '—',
      r.check_in_office || '', r.check_in_distance ?? '',
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="attendance_${from}_${to}.csv"`);
    return res.send('\uFEFF' + lines.join('\n'));
  }
  res.json({ from, to, rows });
}));
app.get('/api/admin/activity', admin, (req, res) => {
  res.json({ rows: q.all('SELECT a.*, u.full_name FROM activity a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT ?', Math.min(Number(req.query.limit) || 150, 500)) });
});
app.get('/api/admin/reports', admin, (req, res) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today();
  res.json({ date: d, rows: q.all('SELECT r.*, u.full_name FROM reports r JOIN users u ON u.id = r.user_id WHERE r.date = ? ORDER BY u.full_name', d) });
});
app.get('/api/admin/settings', admin, (req, res) => res.json({ settings: getSettings() }));
app.put('/api/admin/settings', admin, wrap((req, res) => {
  const b = req.body || {};
  const patch = {};
  if (Array.isArray(b.offices)) {
    patch.offices = b.offices.map((o) => ({ name: String(o.name || 'المكتب').trim(), lat: Number(o.lat), lng: Number(o.lng), radius: Math.max(30, Math.min(5000, Number(o.radius) || 150)) }))
      .filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lng));
  }
  for (const k of ['broker_followup_days', 'client_followup_days', 'offer_followup_days', 'partner_followup_days', 'daily_call_target', 'daily_new_contacts_target']) {
    if (b[k] !== undefined) patch[k] = Math.max(1, Math.min(100, Number(b[k]) || 1));
  }
  if (b.repeat_financing_days !== undefined) patch.repeat_financing_days = Math.max(1, Math.min(365, Number(b.repeat_financing_days) || 90));
  if (b.reengage_unfunded_days !== undefined) patch.reengage_unfunded_days = Math.max(1, Math.min(365, Number(b.reengage_unfunded_days) || 60));
  if (b.grace_minutes !== undefined) patch.grace_minutes = Math.max(0, Math.min(120, Number(b.grace_minutes) || 0));
  for (const k of ['company_name', 'work_start', 'work_end']) if (b[k]) patch[k] = String(b[k]);
  if (b.require_checkin !== undefined) patch.require_checkin = !!b.require_checkin;
  if (b.allow_local_wifi_checkin !== undefined) patch.allow_local_wifi_checkin = !!b.allow_local_wifi_checkin;
  logActivity(req.user.id, 'settings', 'تحديث الإعدادات');
  res.json({ settings: saveSettings(patch) });
}));

// ---------- التعاميم والبث الفوري (SSE) ----------
const sseClients = new Set(); // { res, userId, role }
function pushAnnouncement(ann) {
  const payload = `event: announcement\ndata: ${JSON.stringify(ann)}\n\n`;
  for (const c of sseClients) {
    if (c.role === 'admin') continue;
    if (ann.target_user_id && c.userId !== ann.target_user_id) continue;
    try { c.res.write(payload); } catch { sseClients.delete(c); }
  }
}
app.get('/api/stream', auth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': connected\n\n');
  const client = { res, userId: req.user.id, role: req.user.role };
  sseClients.add(client);
  const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch { clearInterval(hb); sseClients.delete(client); } }, 25000);
  req.on('close', () => { clearInterval(hb); sseClients.delete(client); });
});
app.get('/api/announcements/unread', auth, (req, res) => {
  if (req.user.role === 'admin') return res.json({ rows: [] });
  const rows = q.all(`
    SELECT a.*, u.full_name AS author_name
    FROM announcements a LEFT JOIN users u ON u.id = a.created_by
    WHERE (a.target_user_id IS NULL OR a.target_user_id = ?)
      AND NOT EXISTS (SELECT 1 FROM announcement_reads r WHERE r.announcement_id = a.id AND r.user_id = ?)
    ORDER BY a.created_at DESC LIMIT 20`, req.user.id, req.user.id);
  res.json({ rows });
});
app.get('/api/announcements', auth, (req, res) => {
  const rows = q.all(`
    SELECT a.*, u.full_name AS author_name,
      (SELECT read_at FROM announcement_reads r WHERE r.announcement_id = a.id AND r.user_id = ?) AS read_at
    FROM announcements a LEFT JOIN users u ON u.id = a.created_by
    WHERE (a.target_user_id IS NULL OR a.target_user_id = ?)
    ORDER BY a.created_at DESC LIMIT 50`, req.user.id, req.user.id);
  res.json({ rows });
});
app.post('/api/announcements/:id/read', auth, wrap((req, res) => {
  const id = Number(req.params.id);
  const ann = q.get('SELECT * FROM announcements WHERE id = ?', id);
  if (!ann) return bad(res, 'غير موجود', 404);
  if (ann.target_user_id && ann.target_user_id !== req.user.id && req.user.role !== 'admin') return bad(res, 'غير مصرح', 403);
  q.run('INSERT OR IGNORE INTO announcement_reads(announcement_id, user_id, read_at) VALUES(?, ?, ?)', id, req.user.id, nowIso());
  res.json({ ok: true });
}));
app.get('/api/admin/announcements', admin, (req, res) => {
  const totalActive = q.get("SELECT COUNT(*) n FROM users WHERE role = 'employee' AND active = 1 AND approval_status = 'approved'").n;
  const rows = q.all(`
    SELECT a.*, t.full_name AS target_name, u.full_name AS author_name
    FROM announcements a
    LEFT JOIN users t ON t.id = a.target_user_id
    LEFT JOIN users u ON u.id = a.created_by
    ORDER BY a.created_at DESC LIMIT 100`);
  for (const r of rows) {
    r.readers = q.all('SELECT u.full_name, ar.read_at FROM announcement_reads ar JOIN users u ON u.id = ar.user_id WHERE ar.announcement_id = ? ORDER BY ar.read_at DESC', r.id);
    r.target_count = r.target_user_id ? 1 : totalActive;
  }
  res.json({ rows });
});
app.post('/api/admin/announcements', admin, wrap((req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  const body = String(b.body || '').trim();
  if (!title || !body) return bad(res, 'العنوان ونص التعميم مطلوبان');
  const priority = b.priority === 'urgent' ? 'urgent' : 'normal';
  const targetId = b.target_user_id ? Number(b.target_user_id) : null;
  let targetUser = null;
  if (targetId) {
    targetUser = q.get('SELECT id, full_name FROM users WHERE id = ?', targetId);
    if (!targetUser) return bad(res, 'الموظف المحدد غير موجود');
  }
  const r = q.run('INSERT INTO announcements(title, body, priority, target_user_id, created_by) VALUES(?, ?, ?, ?, ?)',
    title, body, priority, targetId, req.user.id);
  const ann = q.get('SELECT a.*, u.full_name AS author_name FROM announcements a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?', r.lastInsertRowid);
  logActivity(req.user.id, 'announcement', `تعميم (${targetUser ? targetUser.full_name : 'الجميع'}): ${title}`);
  pushAnnouncement(ann);
  res.json({ announcement: ann });
}));
app.delete('/api/admin/announcements/:id', admin, (req, res) => {
  q.run('DELETE FROM announcements WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});

// ---------- توزيع المعاملات العشوائي العادل + المهلة والملفات ----------
const DEAL_SELECT = `
  SELECT d.*, u.full_name AS assigned_name, u.phone AS assigned_phone,
    (SELECT COUNT(*) FROM deal_files f WHERE f.deal_id = d.id) AS files_count
  FROM deals d JOIN users u ON u.id = d.assigned_to`;
const canAccessDeal = (req, d) => d && (req.user.role === 'admin' || d.assigned_to === req.user.id);

app.get('/api/deals', auth, wrap((req, res) => {
  Deals.processDealTimers(pushAnnouncement);
  const rows = req.user.role === 'admin'
    ? q.all(`${DEAL_SELECT} ORDER BY CASE d.status WHEN 'pending_accept' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, COALESCE(d.deadline_at, d.created_at) ASC LIMIT 300`)
    : q.all(`${DEAL_SELECT} WHERE d.assigned_to = ? ORDER BY CASE d.status WHEN 'pending_accept' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, COALESCE(d.deadline_at, d.created_at) ASC LIMIT 200`, req.user.id);
  res.json({ rows: rows.map(Deals.enrichDeal) });
}));
app.get('/api/deals/:id', auth, wrap((req, res) => {
  Deals.processDealTimers(pushAnnouncement);
  const d = q.get(`${DEAL_SELECT} WHERE d.id = ?`, Number(req.params.id));
  if (!canAccessDeal(req, d)) return bad(res, 'غير موجود أو تم تحويل المعاملة لموظف آخر', 404);
  const files = q.all('SELECT f.*, u.full_name AS uploader_name FROM deal_files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.deal_id = ? ORDER BY f.created_at DESC', d.id);
  const history = q.all('SELECT h.*, u.full_name AS user_name FROM deal_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.deal_id = ? ORDER BY h.created_at DESC', d.id);
  res.json({ deal: Deals.enrichDeal(d), files, history });
}));
app.post('/api/deals/:id/accept', auth, wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!d || d.assigned_to !== req.user.id) return bad(res, 'غير موجود', 404);
  if (d.status !== 'pending_accept') return res.json({ deal: Deals.enrichDeal(q.get(`${DEAL_SELECT} WHERE d.id = ?`, d.id)) });
  const at = nowIso();
  const sla = d.sla_days || 10;
  const deadline = Deals.plusDaysIso(sla);
  // إنشاء جهة اتصال مرتبطة تلقائياً إن لم توجد
  let contactId = d.contact_id;
  if (!contactId) {
    const cr = q.run(`INSERT INTO contacts(owner_id, type, name, phone, company, city, status, notes, created_by) VALUES(?, 'client', ?, ?, ?, ?, 'new', ?, ?)`,
      req.user.id, d.client_name || d.company || d.phone, d.phone, d.company || null, d.city || null, d.admin_notes || null, req.user.id);
    contactId = cr.lastInsertRowid;
  }
  q.run("UPDATE deals SET status = 'in_progress', accepted_at = ?, deadline_at = ?, contact_id = ? WHERE id = ?", at, deadline, contactId, d.id);
  recordEstablishment({
    name: d.company || d.client_name || d.phone, owner_name: d.company ? d.client_name : null,
    phone: d.phone && d.phone !== '—' ? d.phone : null, city: d.city, source: 'deal',
    contact_id: contactId, deal_id: d.id, registered_by: req.user.id,
  });
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    d.id, req.user.id, 'accepted', `تم الاستلام بواسطة ${req.user.full_name} — بدأت مهلة ${sla} أيام`);
  logActivity(req.user.id, 'deal_accept', `استلام معاملة: ${Deals.dealLabel(d)} (مهلة ${sla} أيام)`);
  res.json({ deal: Deals.enrichDeal(q.get(`${DEAL_SELECT} WHERE d.id = ?`, d.id)) });
}));
app.put('/api/deals/:id', auth, wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!canAccessDeal(req, d)) return bad(res, 'غير موجود', 404);
  const b = req.body || {};
  const details = b.details ? JSON.stringify(b.details) : d.details_json;
  q.run(`UPDATE deals SET client_name=?, company=?, city=?, financing_type=?, requested_amount=?, employee_notes=?, details_json=? WHERE id=?`,
    b.client_name ?? d.client_name, b.company ?? d.company, b.city ?? d.city,
    b.financing_type ?? d.financing_type, b.requested_amount !== undefined ? (Number(b.requested_amount) || null) : d.requested_amount,
    b.employee_notes ?? d.employee_notes, details, d.id);
  if (d.contact_id && (b.client_name || b.company || b.city)) {
    q.run('UPDATE contacts SET name = COALESCE(?, name), company = COALESCE(?, company), city = COALESCE(?, city), updated_at = ? WHERE id = ?',
      b.client_name || null, b.company || null, b.city || null, nowIso(), d.contact_id);
  }
  recordEstablishment({
    name: b.company ?? d.company ?? b.client_name ?? d.client_name ?? d.phone,
    owner_name: (b.company ?? d.company) ? (b.client_name ?? d.client_name) : null,
    phone: d.phone && d.phone !== '—' ? d.phone : null,
    city: b.city ?? d.city, source: 'deal', contact_id: d.contact_id, deal_id: d.id, registered_by: req.user.id,
  });
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    d.id, req.user.id, 'updated', `تحديث بيانات المعاملة بواسطة ${req.user.full_name}`);
  res.json({ deal: Deals.enrichDeal(q.get(`${DEAL_SELECT} WHERE d.id = ?`, d.id)) });
}));
app.post('/api/deals/:id/complete', auth, wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!canAccessDeal(req, d)) return bad(res, 'غير موجود', 404);
  const at = nowIso();
  const note = String(req.body?.note || '').trim();
  let details = {};
  try { details = d.details_json ? JSON.parse(d.details_json) : {}; } catch { details = {}; }
  if (req.body?.audit && typeof req.body.audit === 'object') {
    details.pre_submit_audit = { ...req.body.audit, audited_at: at, audited_by: req.user.full_name };
  }
  q.run("UPDATE deals SET status = 'completed', completed_at = ?, details_json = ?, employee_notes = CASE WHEN ? != '' THEN COALESCE(employee_notes || char(10), '') || ? ELSE employee_notes END WHERE id = ?",
    at, JSON.stringify(details), note, note, d.id);
  if (d.contact_id) q.run("UPDATE contacts SET status = 'submitted', updated_at = ? WHERE id = ?", at, d.contact_id);
  const auditTag = req.body?.audit?.passed ? ' (تمت مراجعة المراجع الذكي قبل الرفع ✓)' : '';
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    d.id, req.user.id, 'completed', `تم إكمال المعاملة وتقديمها بواسطة ${req.user.full_name}${auditTag}${note ? ': ' + note : ''}`);
  logActivity(req.user.id, 'deal_complete', `إكمال معاملة: ${Deals.dealLabel(d)}${auditTag}`);
  res.json({ deal: Deals.enrichDeal(q.get(`${DEAL_SELECT} WHERE d.id = ?`, d.id)) });
}));
app.post('/api/deals/:id/files', auth, express.json({ limit: '15mb' }), wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!canAccessDeal(req, d)) return bad(res, 'غير موجود', 404);
  const { name, mime, data } = req.body || {};
  if (!name || !data) return bad(res, 'اختر ملفاً للرفع');
  const cleanName = path.basename(String(name)).slice(0, 180);
  const ext = path.extname(cleanName).toLowerCase();
  if (!['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx', '.xls', '.xlsx', '.txt'].includes(ext)) {
    return bad(res, 'نوع الملف غير مدعوم (المدعوم: PDF، صور، Word، Excel)');
  }
  const b64 = String(data).includes(',') ? String(data).split(',')[1] : String(data);
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.length > 10 * 1024 * 1024) return bad(res, 'حجم الملف يجب ألا يتجاوز 10 ميجابايت');
  const stored = `${d.id}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
  const r = q.run('INSERT INTO deal_files(deal_id, uploaded_by, original_name, stored_name, mime_type, size_bytes) VALUES(?, ?, ?, ?, ?, ?)',
    d.id, req.user.id, cleanName, stored, String(mime || 'application/octet-stream').slice(0, 100), buf.length);
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    d.id, req.user.id, 'file_upload', `رفع ملف: ${cleanName}`);
  logActivity(req.user.id, 'deal_file', `رفع ملف (${cleanName}) لمعاملة ${Deals.dealLabel(d)}`);
  res.json({ file: q.get('SELECT * FROM deal_files WHERE id = ?', r.lastInsertRowid) });
}));

function inspectDocumentBuffer(buf, ext, docType, explicitExpiry) {
  const checks = [];
  const warnings = [];
  let text = '';
  if (ext === '.txt') {
    text = buf.toString('utf8');
  } else if (ext === '.pdf') {
    const isPdf = buf.slice(0, 5).toString('ascii') === '%PDF-';
    checks.push({ label: 'سلامة ملف PDF', ok: isPdf, detail: isPdf ? 'ملف PDF سليم' : 'ترويسة PDF غير صالحة' });
    // استخراج النص الظاهر والصفحات من PDF
    const raw = buf.toString('latin1');
    const pages = (raw.match(/\/Type\s*\/Page\b/g) || []).length;
    if (pages > 0) checks.push({ label: 'عدد الصفحات', ok: true, detail: `${pages} صفحة` });
    text = buf.toString('utf8').replace(/[^\u0600-\u06FF0-9a-zA-Z\s/\-.:]/g, ' ');
  } else if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    checks.push({ label: 'صورة مرفقة', ok: buf.length > 5000, detail: buf.length > 5000 ? 'دقة مناسبة للفحص البصري' : 'حجم الصورة صغير جداً — تأكد من وضوحها' });
  } else {
    text = buf.toString('utf8').replace(/[^\u0600-\u06FF0-9a-zA-Z\s/\-.:]/g, ' ');
  }

  // فحص نموذج الطلب
  if (docType === 'application_form') {
    const hasCR = /\b[147]\d{9}\b/.test(text) || /السجل التجاري|سجل تجاري/.test(text);
    const hasId = /\b[12]\d{9}\b/.test(text) || /الهوية|الإقامة/.test(text);
    const hasPhone = /\b05\d{8}\b/.test(text) || /جوال|هاتف/.test(text);
    const hasSign = /توقيع|التوقيع|الختم|ختم|المفوض/.test(text);
    const hasAmount = /المبلغ|التمويل|ريال/.test(text);
    if (text.trim().length > 40) {
      checks.push({ label: 'بيانات السجل التجاري', ok: hasCR, detail: hasCR ? 'موجود في النموذج' : 'لم يُرصد نصياً — تأكد منه بصرياً' });
      checks.push({ label: 'رقم الهوية / الإقامة', ok: hasId, detail: hasId ? 'موجود في النموذج' : 'لم يُرصد نصياً — تأكد منه بصرياً' });
      checks.push({ label: 'رقم الجوال والتواصل', ok: hasPhone, detail: hasPhone ? 'موجود في النموذج' : 'لم يُرصد نصياً — تأكد منه بصرياً' });
      checks.push({ label: 'مبلغ التمويل المطلوب', ok: hasAmount, detail: hasAmount ? 'موجود في النموذج' : 'تأكد من كتابة المبلغ المطلوب' });
      checks.push({ label: 'خانة التوقيع والختم', ok: hasSign, detail: hasSign ? 'مرصودة — تحقق من التوقيع الفعلي بصرياً' : 'تأكد من وجود التوقيع والختم في أسفل النموذج' });
    } else {
      warnings.push('النموذج عبارة عن صورة أو PDF ممسوح ضوئياً — راجع المعاينة الفورية للتأكد من تعبئة جميع الحقول والتواقيع والأختام.');
    }
  }

  // فحص تاريخ الانتهاء (سواء أدخله الموظف أو تم استخراجه من النص)
  let detectedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(explicitExpiry || '').trim()) ? String(explicitExpiry).trim() : null;
  if (!detectedDate && text) {
    const isoM = text.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
    if (isoM) detectedDate = `${isoM[1]}-${String(isoM[2]).padStart(2, '0')}-${String(isoM[3]).padStart(2, '0')}`;
    else {
      const dmyM = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/);
      if (dmyM) detectedDate = `${dmyM[3]}-${String(dmyM[2]).padStart(2, '0')}-${String(dmyM[1]).padStart(2, '0')}`;
    }
  }

  let expiryStatus = 'unknown';
  let daysRemaining = null;
  let expiryMessage = 'لم يُحدد تاريخ انتهاء — أدخل تاريخ الانتهاء الظاهر على المستند للتحقق من صلاحيته.';
  if (detectedDate) {
    const diff = Math.ceil((new Date(detectedDate + 'T23:59:59Z') - Date.now()) / 86400000);
    daysRemaining = diff;
    if (diff < 0) {
      expiryStatus = 'expired';
      expiryMessage = `منتهي الصلاحية منذ ${Math.abs(diff)} يوم (${detectedDate}) — يجب تجديد المستند قبل رفع الطلب!`;
      warnings.push(expiryMessage);
    } else if (diff <= 30) {
      expiryStatus = 'expiring_soon';
      expiryMessage = `قارب على الانتهاء — متبقي ${diff} يوم فقط (${detectedDate}).`;
      warnings.push(expiryMessage);
    } else {
      expiryStatus = 'valid';
      expiryMessage = `ساري المفعول (متبقي ${diff} يوم حتى ${detectedDate}).`;
    }
    checks.push({ label: 'صلاحية المستند', ok: expiryStatus !== 'expired', detail: expiryMessage });
  }

  return { checks, warnings, expiryDate: detectedDate, expiryStatus, daysRemaining, expiryMessage };
}

app.post('/api/deals/:id/inspect-file', auth, express.json({ limit: '15mb' }), wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!canAccessDeal(req, d)) return bad(res, 'غير موجود', 404);
  const { name, mime, data, doc_type = 'other', doc_label = 'مستند', expiry_date = '' } = req.body || {};
  if (!name || !data) return bad(res, 'اختر ملفاً للفحص');
  const cleanName = path.basename(String(name)).slice(0, 180);
  const ext = path.extname(cleanName).toLowerCase();
  if (!['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx', '.xls', '.xlsx', '.txt'].includes(ext)) {
    return bad(res, 'نوع الملف غير مدعوم (المدعوم: PDF، صور، Word، Excel)');
  }
  const b64 = String(data).includes(',') ? String(data).split(',')[1] : String(data);
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.length > 10 * 1024 * 1024) return bad(res, 'حجم الملف يجب ألا يتجاوز 10 ميجابايت');

  const stored = `${d.id}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
  const r = q.run('INSERT INTO deal_files(deal_id, uploaded_by, original_name, stored_name, mime_type, size_bytes) VALUES(?, ?, ?, ?, ?, ?)',
    d.id, req.user.id, cleanName, stored, String(mime || 'application/octet-stream').slice(0, 100), buf.length);
  const fileRow = q.get('SELECT * FROM deal_files WHERE id = ?', r.lastInsertRowid);

  const report = inspectDocumentBuffer(buf, ext, doc_type, expiry_date);
  let details = {};
  try { details = d.details_json ? JSON.parse(d.details_json) : {}; } catch { details = {}; }
  const inspected = Array.isArray(details.inspected_docs) ? details.inspected_docs : [];
  const entry = {
    file_id: fileRow.id,
    file_name: cleanName,
    doc_type,
    doc_label: String(doc_label || cleanName),
    expiry_date: report.expiryDate,
    expiry_status: report.expiryStatus,
    days_remaining: report.daysRemaining,
    expiry_message: report.expiryMessage,
    checks: report.checks,
    warnings: report.warnings,
    inspected_at: nowIso(),
  };
  inspected.unshift(entry);
  details.inspected_docs = inspected.slice(0, 40);
  q.run('UPDATE deals SET details_json = ? WHERE id = ?', JSON.stringify(details), d.id);
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    d.id, req.user.id, 'doc_inspect', `فحص ${entry.doc_label} (${cleanName}): ${report.expiryStatus === 'expired' ? 'منتهي الصلاحية ⚠️' : report.expiryStatus === 'valid' ? 'ساري ✓' : 'تم الفحص'}`);
  res.json({ file: fileRow, inspection: entry });
}));
app.get('/api/deals/:id/files/:fid', auth, wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!canAccessDeal(req, d)) return bad(res, 'غير مصرح', 403);
  const f = q.get('SELECT * FROM deal_files WHERE id = ? AND deal_id = ?', Number(req.params.fid), d.id);
  if (!f) return bad(res, 'الملف غير موجود', 404);
  const full = path.join(UPLOAD_DIR, path.basename(f.stored_name));
  if (!fs.existsSync(full)) return bad(res, 'الملف غير موجود على القرص', 404);
  res.setHeader('Content-Type', f.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.original_name)}`);
  fs.createReadStream(full).pipe(res);
}));
app.delete('/api/deals/:id/files/:fid', auth, wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!canAccessDeal(req, d)) return bad(res, 'غير مصرح', 403);
  const f = q.get('SELECT * FROM deal_files WHERE id = ? AND deal_id = ?', Number(req.params.fid), d.id);
  if (!f) return bad(res, 'غير موجود', 404);
  try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(f.stored_name))); } catch { /* ignore */ }
  q.run('DELETE FROM deal_files WHERE id = ?', f.id);
  res.json({ ok: true });
}));

// إدارة توزيع المعاملات وبيان الموظفين (للمدير)
app.get('/api/admin/deals', admin, wrap((req, res) => {
  Deals.processDealTimers(pushAnnouncement);
  const empId = Number(req.query.employee) || 0;
  const where = empId ? ' WHERE d.assigned_to = ?' : '';
  const raw = empId
    ? q.all(`${DEAL_SELECT}${where} ORDER BY CASE d.status WHEN 'pending_accept' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, COALESCE(d.deadline_at, d.created_at) ASC LIMIT 500`, empId)
    : q.all(`${DEAL_SELECT} ORDER BY CASE d.status WHEN 'pending_accept' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, COALESCE(d.deadline_at, d.created_at) ASC LIMIT 500`);
  const rows = raw.map(Deals.enrichDeal);
  if (req.query.format === 'csv') {
    const tz = getSettings().timezone;
    const fdt = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
    const stLbl = { pending_accept: 'بانتظار الاستلام', in_progress: 'تحت التجهيز', completed: 'تم تقديم الطلب', cancelled: 'ملغاة' };
    const lines = [['الموظف', 'المنشأة / العميل', 'الجوال', 'الجهة / نوع التمويل', 'المبلغ المطلوب', 'الحالة', 'تاريخ الإسناد', 'تاريخ الاستلام', 'تاريخ تقديم الطلب', 'المرفقات'].join(',')];
    for (const d of rows) {
      lines.push([
        d.assigned_name || '',
        d.company || d.client_name || '',
        d.phone || '',
        d.financing_type || '',
        d.requested_amount || '',
        stLbl[d.status] || d.status,
        fdt(d.assigned_at || d.created_at),
        fdt(d.accepted_at),
        fdt(d.completed_at),
        d.files_count || 0,
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="deals_report_${today()}.csv"`);
    return res.send('\uFEFF' + lines.join('\n'));
  }
  res.json({ rows, fairness: Deals.getFairnessStats() });
}));
app.post('/api/admin/deals', admin, wrap((req, res) => {
  const b = req.body || {};
  const phone = String(b.phone || '').trim();
  const company = String(b.company || '').trim() || null;
  const clientName = String(b.client_name || '').trim() || null;
  if (!phone && !company && !clientName) return bad(res, 'أدخل رقم التواصل أو معلومات المنشأة');
  const chosen = Deals.pickFairRandomEmployee();
  if (!chosen) return bad(res, 'لا يوجد موظفون نشطون ومعتمدون لتوزيع المعاملة عليهم');
  const r = q.run(`INSERT INTO deals(client_name, phone, company, city, financing_type, requested_amount, admin_notes, status, assigned_to, sla_days, created_by)
    VALUES(?, ?, ?, ?, ?, ?, ?, 'pending_accept', ?, 10, ?)`,
    clientName, phone || '—', company, String(b.city || '').trim() || null,
    String(b.financing_type || '').trim() || null, Number(b.requested_amount) || null,
    String(b.admin_notes || '').trim() || null, chosen.id, req.user.id);
  const deal = q.get(`${DEAL_SELECT} WHERE d.id = ?`, r.lastInsertRowid);
  const label = Deals.dealLabel(deal);
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    deal.id, req.user.id, 'assigned', `توزيع عشوائي عادل إلى ${chosen.full_name} (عبئه الحالي: ${chosen.active_load})`);
  logActivity(req.user.id, 'deal_assign', `توزيع معاملة (${label}) عشوائياً وعادلاً إلى ${chosen.full_name}`);
  Deals.notifyEmployee(
    chosen.id,
    `معاملة جديدة مسندة إليك`,
    `تم اختيارك لاستلام معاملة جديدة:\n• ${label}${phone ? `\n• الجوال: ${phone}` : ''}${b.admin_notes ? `\n• ملاحظة: ${b.admin_notes}` : ''}\n\nادخل على قسم "المعاملات" واضغط "تم الاستلام" وسجّل بيانات المعاملة ليبدأ العد التنازلي (10 أيام).`,
    'urgent',
    pushAnnouncement,
    req.user.id,
  );
  res.json({ deal: Deals.enrichDeal(deal), chosen });
}));
app.post('/api/admin/deals/:id/reassign', admin, wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!d) return bad(res, 'غير موجود', 404);
  const next = Deals.reassignDeal(d, req.user.id, pushAnnouncement, false, req.body?.target_user_id || null);
  if (!next) return bad(res, 'لا يوجد موظف آخر متاح لتحويل المعاملة إليه');
  res.json({ deal: Deals.enrichDeal(q.get(`${DEAL_SELECT} WHERE d.id = ?`, d.id)), next });
}));
app.post('/api/admin/deals/:id/missing-docs', admin, wrap((req, res) => {
  const d = q.get('SELECT * FROM deals WHERE id = ?', Number(req.params.id));
  if (!d) return bad(res, 'غير موجود', 404);
  const docs = Array.isArray(req.body?.docs)
    ? req.body.docs.map((x) => String(x || '').trim()).filter(Boolean)
    : String(req.body?.docs || '').split(/[\n،,]+/).map((x) => x.trim()).filter(Boolean);
  const note = String(req.body?.note || '').trim();
  if (!docs.length && !note) return bad(res, 'حدد المستند الناقص أو اكتب ملاحظة النواقص');
  let details = {};
  try { details = d.details_json ? JSON.parse(d.details_json) : {}; } catch { details = {}; }
  details.admin_missing_docs = { docs, note, requested_at: nowIso(), requested_by: req.user.full_name };
  q.run('UPDATE deals SET details_json = ? WHERE id = ?', JSON.stringify(details), d.id);
  const label = Deals.dealLabel(d);
  const docsText = docs.join('، ');
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    d.id, req.user.id, 'missing_docs', `طلب نواقص من المدير: ${docsText || note}`);
  logActivity(req.user.id, 'deal_missing_docs', `طلب نواقص لمعاملة ${label}: ${docsText || note}`);
  Deals.notifyEmployee(
    d.assigned_to,
    `نواقص مستندات — معاملة ${label}`,
    `معاملة "${label}" تحتاج استكمال المستندات التالية فوراً:\n• ${docs.length ? docs.join('\n• ') : note}${docs.length && note ? `\n\nملاحظة المدير: ${note}` : ''}\n\nافتح المعاملة وارفع المستندات الناقصة الآن.`,
    'urgent',
    pushAnnouncement,
    req.user.id,
  );
  res.json({ deal: Deals.enrichDeal(q.get(`${DEAL_SELECT} WHERE d.id = ?`, d.id)) });
}));
app.delete('/api/admin/deals/:id', admin, (req, res) => {
  const files = q.all('SELECT stored_name FROM deal_files WHERE deal_id = ?', Number(req.params.id));
  for (const f of files) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(f.stored_name))); } catch { /* ignore */ } }
  q.run('DELETE FROM deals WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});

// فحص تلقائي لمهل المعاملات كل دقيقة (تنبيه الـ 5 أيام + السحب التلقائي بعد 10 أو 7 أيام)
setInterval(() => { try { Deals.processDealTimers(pushAnnouncement); } catch (e) { console.error(e); } }, 60 * 1000).unref();
setTimeout(() => { try { Deals.processDealTimers(pushAnnouncement); } catch (e) { console.error(e); } }, 2000).unref();

// فحص صحة السيرفر وشارات الإشعارات الحية
app.get('/api/health', (req, res) => res.json({ ok: true, app: 'jenan-pro', time: new Date().toISOString() }));
app.get('/api/nav-badges', auth, wrap((req, res) => {
  if (req.user.role === 'admin') {
    const pendingUsers = q.get("SELECT COUNT(*) c FROM users WHERE approval_status = 'pending'").c;
    const pendingResets = q.get("SELECT COUNT(*) c FROM password_reset_requests WHERE status = 'pending'").c;
    const urgentDeals = q.get(`SELECT COUNT(*) c FROM deals
      WHERE status = 'pending_accept'
         OR (status = 'in_progress' AND deadline_at IS NOT NULL AND (julianday(deadline_at) - julianday('now')) <= 3)`).c;
    return res.json({ badges: { '#/admin/users': pendingUsers + pendingResets, '#/admin/deals': urgentDeals } });
  }
  const myPending = q.get("SELECT COUNT(*) c FROM deals WHERE assigned_to = ? AND status IN ('pending_accept', 'in_progress')", req.user.id).c;
  res.json({ badges: { '#/deals': myPending } });
}));

// تحميل حزمة كود التطبيق كاملة كملف ZIP (للمدير فقط — بدون node_modules أو قاعدة البيانات)
const zlib = require('zlib');
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function buildProjectZip(rootDir) {
  const skip = new Set(['node_modules', 'data', '.git']);
  const files = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) files.push({ full, rel: path.relative(rootDir, full).split(path.sep).join('/') });
    }
  };
  walk(rootDir);
  const parts = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const raw = fs.readFileSync(f.full);
    const comp = zlib.deflateRawSync(raw, { level: 9 });
    const nameBuf = Buffer.from(f.rel, 'utf8');
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nameBuf.length, 26);
    parts.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cBuf, eocd]);
}
app.get('/api/admin/download-code', admin, wrap((req, res) => {
  const zipBuf = buildProjectZip(__dirname);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="jenan-pro-tmwely.zip"');
  res.send(zipBuf);
}));

// ---------- الواجهة ----------
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, p) => { if (/\.(html|js|css|webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate'); },
}));
app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'حدث خطأ غير متوقع' }); });

if (!process.env.VERCEL && require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n✔ جنان برو — يعمل محلياً على هذا الجهاز: http://localhost:${PORT}`);
    const lan = getLanUrls(PORT);
    if (lan.length) console.log(`✔ رابط الموظفين على شبكة المكتب (Wi-Fi): ${lan.join('  |  ')}\n`);
  });
}

module.exports = app;

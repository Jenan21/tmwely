// ===== جنان برو — الأدوات المشتركة =====
export const state = { me: null, settings: {}, attendance: null, today: null, badge: 0 };
export const TZ = 'Asia/Riyadh';
const LOC = 'ar-u-nu-latn-ca-gregory';

export async function api(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && path !== '/login') { window.dispatchEvent(new Event('jenan:logout')); }
  if (!res.ok) { const e = new Error(data.error || 'تعذر الاتصال بالخادم'); e.status = res.status; e.data = data; throw e; }
  return data;
}

const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  wa: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  chart: '<path d="M12 20V10M18 20V4M6 20v-4"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
  bulb: '<path d="M9 18h6M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z"/><path d="M20 17v5H6.5A2.5 2.5 0 0 1 4 19.5"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  phoneDev: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  spark: '<path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4M12 2v13"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="8.01" y2="10"/><line x1="12" y1="10" x2="12.01" y2="10"/><line x1="16" y1="10" x2="16.01" y2="10"/><line x1="8" y1="14" x2="8.01" y2="14"/><line x1="12" y1="14" x2="12.01" y2="14"/><line x1="16" y1="14" x2="16.01" y2="14"/><line x1="8" y1="18" x2="12" y2="18"/><line x1="16" y1="18" x2="16.01" y2="18"/>',
};
export const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

export function toast(msg, type = 'ok') {
  const wrap = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `${icon(type === 'err' ? 'alert' : 'check', 'sm')}<span>${esc(msg)}</span>`;
  wrap.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateY(-10px)'; }, 3200);
  setTimeout(() => t.remove(), 3600);
}
export const fail = (e) => toast(e?.message || 'حدث خطأ', 'err');

/** نافذة منبثقة من الأسفل (Bottom sheet) */
export function sheet({ title, body, onMount, wide }) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="sheet" ${wide ? 'style="max-width:860px"' : ''} role="dialog" aria-modal="true">
    <div class="sh"><h2>${title}</h2><button class="iconbtn" data-close aria-label="إغلاق">${icon('x')}</button></div>
    <div class="sb">${body}</div></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const close = () => { ov.remove(); if (!document.querySelector('.overlay')) document.body.style.overflow = ''; };
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
  onMount?.(ov.querySelector('.sheet'), close);
  return close;
}
export function confirmBox(text, okText = 'تأكيد', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const close = sheet({
      title: 'تأكيد', body: `<p style="margin-bottom:18px">${esc(text)}</p>
      <div class="row"><button class="btn ${danger ? 'danger' : ''} grow" id="cb-ok">${okText}</button><button class="btn ghost grow" data-close>إلغاء</button></div>`,
      onMount: (el) => { el.querySelector('#cb-ok').onclick = () => { done = true; resolve(true); close(); }; },
    });
    const obs = new MutationObserver(() => { if (!document.body.contains(document.querySelector('#cb-ok'))) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(document.body, { childList: true });
  });
}

// ===== التنسيق =====
export const n = (v) => Number(v || 0).toLocaleString('en-US');
export const money = (v) => `${n(Math.round(v || 0))} ر.س`;
export const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString(LOC, { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const fmtDateLong = (d) => new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString(LOC, { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString(LOC, { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : '—');
export const fmtDT = (d) => (d ? `${fmtDate(d)} · ${fmtTime(d)}` : '');
export function relDays(days) {
  if (days == null) return '';
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'أمس';
  if (days === 2) return 'منذ يومين';
  if (days <= 10) return `منذ ${days} أيام`;
  return `منذ ${days} يوماً`;
}
export function localDate(offset = 0) {
  const d = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || '؟';
export const firstName = (name = '') => name.trim().split(/\s+/)[0] || '';
export function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date())) % 24;
  return h < 12 ? 'صباح الخير' : h < 17 ? 'مساء النور' : 'مساء الخير';
}
export function parseHHMM(str, fallback = '08:30') {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || fallback).trim());
  if (!m) return parseHHMM(fallback, '08:30');
  return (Number(m[1]) * 60) + Number(m[2]);
}
export function nowMinsRiyadh() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return h * 60 + m;
}
export function formatDurationAr(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(total / 60), m = total % 60;
  const hTxt = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
  const mTxt = m === 0 ? '' : m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
  if (hTxt && mTxt) return `${hTxt} و${mTxt}`;
  return hTxt || mTxt || 'أقل من دقيقة';
}
export function fmtClockAr(hhmm, fallback = '08:30') {
  const mins = parseHHMM(hhmm, fallback);
  const h24 = Math.floor(mins / 60), m = String(mins % 60).padStart(2, '0');
  const suffix = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 || 12;
  return `${h12}:${m} ${suffix}`;
}

// ===== التسميات =====
export const TYPES = { company: 'منشأة', client: 'عميل', broker: 'وسيط', other: 'أخرى' };
export const TYPES_PL = { company: 'المنشآت', client: 'عملائي', broker: 'وسطائي', other: 'أخرى' };
export const STATUSES = {
  client: { new: 'تحت التجهيز', contacted: 'تم التواصل', interested: 'تحت التجهيز', offer_sent: 'تم إرسال عرض', docs: 'نواقص مستندات', submitted: 'تم التقديم للجهة', approved: 'تمت الموافقة', funded: 'تم التمويل', rejected: 'مرفوض', lost: 'غير مهتم' },
  broker: { active: 'وسيط نشط', strong: 'وسيط مميز', inactive: 'غير نشط' },
  company: { active: 'لفحص الأهلية', inactive: 'غير مؤهلة حالياً' },
  other: { active: 'نشط', inactive: 'غير نشط' },
};
export const STATUS_TONE = { new: 'aqua', contacted: '', interested: 'warn', offer_sent: 'aqua', docs: 'warn', submitted: 'navy', approved: 'ok', funded: 'ok', rejected: 'danger', lost: 'danger', active: 'ok', strong: 'aqua', inactive: '' };
export const INTER = { call: 'اتصال', whatsapp: 'واتساب', meeting: 'اجتماع / زيارة', offer: 'إرسال عرض', docs: 'استلام مستندات', other: 'أخرى' };
export const INTER_ICON = { call: 'phone', whatsapp: 'wa', meeting: 'users', offer: 'send', docs: 'file', other: 'activity' };
export const OUTCOMES = { answered: 'تم الرد', no_answer: 'لم يرد', interested: 'مهتم', callback: 'طلب معاودة الاتصال', not_interested: 'غير مهتم', referral: 'أحال عميلاً', deal: 'إغلاق صفقة 🎉' };
export const statusLabel = (type, s) => (STATUSES[type] || STATUSES.other)[s] || s || '';
export const statusBadge = (type, s) => `<span class="badge ${STATUS_TONE[s] || ''}">${esc(statusLabel(type, s))}</span>`;
export function daysTone(days, type) {
  const th = type === 'broker' ? 3 : type === 'client' ? 2 : 7;
  return days >= th * 2 ? 'danger' : days >= th ? 'warn' : 'ok';
}

// ===== روابط الاتصال =====
export function intlPhone(p = '') {
  let d = String(p).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('05') && d.length === 10) d = '966' + d.slice(1);
  else if (d.startsWith('5') && d.length === 9) d = '966' + d;
  return d;
}
export const telLink = (p) => `tel:${String(p || '').replace(/[^\d+]/g, '')}`;
export const waLink = (p, text = '') => `https://wa.me/${intlPhone(p)}${text ? '?text=' + encodeURIComponent(text) : ''}`;

// ===== الموقع الجغرافي (مع دعم شبكة المكتب المحلية بدون دومين) =====
export function getLocation() {
  return new Promise((resolve, reject) => {
    const wifiAllowed = state.settings?.allow_local_wifi_checkin !== false;
    if (!state.settings?.offices_configured) {
      return resolve({ wifi_local: true, accuracy: 0 });
    }
    if (!window.isSecureContext) {
      if (wifiAllowed) return resolve({ wifi_local: true, accuracy: 0 });
      return reject(new Error('تحديد الموقع يتطلب فتح التطبيق عبر رابط آمن (https)'));
    }
    if (!('geolocation' in navigator)) {
      if (wifiAllowed) return resolve({ wifi_local: true, accuracy: 0 });
      return reject(new Error('جهازك لا يدعم تحديد الموقع'));
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      (err) => reject(new Error(err.code === 1 ? 'تم رفض إذن الموقع. فعّل الموقع للتطبيق من إعدادات الجوال ثم أعد المحاولة' : 'تعذر تحديد موقعك، تأكد من تفعيل GPS ثم أعد المحاولة')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

export function go(hash) { if (location.hash !== hash) location.hash = hash; else window.dispatchEvent(new HashChangeEvent('hashchange')); }
export const loading = () => '<div class="loading"><div class="spinner"></div></div>';
export const empty = (ic, t, s = '') => `<div class="empty">${icon(ic)}<div class="t">${t}</div><div class="small">${s}</div></div>`;
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  toast('تم النسخ');
}
export async function downloadFile(url, filename) {
  try {
    toast('جارٍ تجهيز الملف للتحميل…');
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) throw new Error('تعذر تحميل الملف');
    const blob = await r.blob();
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
    toast(`تم بدء تحميل ${filename}`);
  } catch (e) {
    fail(e);
  }
}

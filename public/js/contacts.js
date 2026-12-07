// ===== جهات الاتصال (العملاء، الوسطاء، الجهات/الشركات) =====
import { state, api, icon, esc, toast, fail, $, $$, sheet, confirmBox, initials, TYPES, TYPES_PL, STATUSES, statusBadge, INTER, INTER_ICON, OUTCOMES, relDays, daysTone, fmtDT, fmtDate, telLink, waLink, go, empty, localDate } from './core.js';
import { setTitle } from './app.js';

let currentFilter = 'company';
let clientSubFilter = 'all';
let searchTerm = '';

export async function renderContacts(el, initialType) {
  if (initialType && ['company', 'client', 'broker', 'all', 'other'].includes(initialType)) currentFilter = initialType;
  setTitle('المنشآت', state.me.role === 'admin' ? 'جميع المنشآت والعملاء والوسطاء (مزامنة فورية)' : 'المنشآت لفحص الأهلية · عملائي · وسطائي');
  const isAdmin = state.me.role === 'admin';
  const [data, usersData] = await Promise.all([
    api('/contacts'),
    isAdmin ? api('/admin/users') : Promise.resolve({ rows: [] }),
  ]);
  const all = data.rows;
  let ownerFilter = '';

  const counts = { all: all.length, company: 0, client: 0, broker: 0, other: 0 };
  all.forEach((c) => { counts[c.type] = (counts[c.type] || 0) + 1; });

  el.innerHTML = `<div class="stack">
    <div class="seg" id="ct-tabs">
      <button data-t="company" class="${currentFilter === 'company' ? 'on' : ''}">المنشآت<span class="c">${counts.company}</span></button>
      <button data-t="client" class="${currentFilter === 'client' ? 'on' : ''}">عملائي<span class="c">${counts.client}</span></button>
      <button data-t="broker" class="${currentFilter === 'broker' ? 'on' : ''}">وسطائي<span class="c">${counts.broker}</span></button>
      <button data-t="all" class="${currentFilter === 'all' ? 'on' : ''}">الكل<span class="c">${counts.all}</span></button>
    </div>

    <div id="ct-sub" class="${currentFilter === 'client' ? '' : 'hidden'}">
      <div class="row wrap" style="gap:6px" id="ct-client-filters">
        <button type="button" class="btn sm ${clientSubFilter === 'all' ? '' : 'outline'}" data-cs="all">كل عملائي</button>
        <button type="button" class="btn sm ${clientSubFilter === 'submitted' ? '' : 'outline'}" data-cs="submitted">تم التقديم للجهة</button>
        <button type="button" class="btn sm ${clientSubFilter === 'prep' ? '' : 'outline'}" data-cs="prep">تحت التجهيز</button>
        <button type="button" class="btn sm ${clientSubFilter === 'docs' ? '' : 'outline'}" data-cs="docs">نواقص مستندات</button>
        <button type="button" class="btn sm ${clientSubFilter === 'funded' ? '' : 'outline'}" data-cs="funded">تم التمويل</button>
      </div>
    </div>

    <div class="row wrap">
      <input class="input grow" id="ct-q" type="search" placeholder="ابحث باسم الشركة، المالك، الجوال، أو الوسيط…" value="${esc(searchTerm)}">
      ${isAdmin ? `<select class="input" id="ct-owner" style="width:auto;min-width:160px">
        <option value="">كل الموظفين</option>
        ${usersData.rows.filter((u) => u.role === 'employee').map((u) => `<option value="${u.id}">${esc(u.full_name)}</option>`).join('')}
      </select>` : ''}
    </div>
    <div class="stack" id="ct-list" style="gap:10px"></div>
    <button class="fab" id="ct-fab" aria-label="إضافة منشأة أو عميل أو وسيط">${icon('plus', 'lg')}</button>
  </div>`;

  const paint = () => {
    $('#ct-sub', el).classList.toggle('hidden', currentFilter !== 'client');
    const q = searchTerm.trim().toLowerCase();
    const list = all.filter((c) => {
      if (currentFilter !== 'all' && c.type !== currentFilter) return false;
      if (currentFilter === 'client' && clientSubFilter !== 'all') {
        if (clientSubFilter === 'submitted' && c.status !== 'submitted') return false;
        if (clientSubFilter === 'docs' && c.status !== 'docs') return false;
        if (clientSubFilter === 'funded' && c.status !== 'funded') return false;
        if (clientSubFilter === 'prep' && !['new', 'contacted', 'interested', 'offer_sent'].includes(c.status)) return false;
      }
      if (ownerFilter && String(c.owner_id) !== ownerFilter) return false;
      if (q && ![c.name, c.phone, c.company, c.city, c.owner_name, c.broker_name].some((v) => String(v || '').toLowerCase().includes(q))) return false;
      return true;
    });
    const wrap = $('#ct-list', el);
    if (!list.length) {
      const emptyMsg = currentFilter === 'company'
        ? ['لا توجد منشآت مسجلة بعد', 'اضغط زر (+) لإضافة اسم الشركة والمالك والجوال وفحص أهلية التمويل (تُزامن فوراً مع المدير)']
        : currentFilter === 'client'
          ? ['لا يوجد عملاء مطابقون', 'اضغط زر (+) لإضافة عميل جديد وتحديد حالته والوسيط المحيل']
          : ['لا يوجد وسطاء مسجلون بعد', 'اضغط زر (+) لتسجيل وسطائك بالاسم والجوال (يُزامن فوراً مع المدير)'];
      wrap.innerHTML = `<div class="card">${empty('users', emptyMsg[0], emptyMsg[1])}</div>`;
      return;
    }
    wrap.innerHTML = list.map((c) => {
      const tone = daysTone(c.days_since, c.type);
      const displayTitle = c.type === 'company' ? (c.company || c.name) : c.name;
      const subParts = [
        c.type === 'company' && c.company && c.name ? `المالك: ${c.name}` : (c.company || null),
        c.phone,
        c.broker_name ? `من طرف الوسيط: ${c.broker_name}` : null,
        c.type === 'broker' && c.referred_count ? `أحال ${c.referred_count} منشآت` : null,
        isAdmin ? `الموظف: ${c.owner_name}` : null,
      ].filter(Boolean);
      return `<div class="contact-card" data-cid="${c.id}">
        <div class="initials ${c.type}">${esc(initials(displayTitle))}</div>
        <div class="grow" style="min-width:0">
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <strong style="font-size:.96rem">${esc(displayTitle)}</strong>
            ${statusBadge(c.type, c.status)}
            ${currentFilter === 'all' ? `<span class="badge">${TYPES[c.type] || ''}</span>` : ''}
          </div>
          <div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
            ${subParts.map(esc).join(' · ')}
          </div>
          <div class="row wrap" style="gap:8px;margin-top:4px;align-items:center">
            <span class="pill-days ${tone}">${icon('clock', 'sm')} ${c.last_contact_at ? `آخر تواصل: ${relDays(c.days_since)}` : `لم يُتواصل معه (${relDays(c.days_since)})`}</span>
            ${c.type !== 'broker' ? `<a class="btn outline sm" style="padding:3px 9px;font-size:.74rem" href="#/recommend/${c.id}" onclick="event.stopPropagation()">${icon('compass', 'sm')} فحص أهلية التمويل</a>` : ''}
          </div>
        </div>
        <div class="row" style="gap:6px" onclick="event.stopPropagation()">
          ${c.phone ? `<a class="iconbtn call" href="${telLink(c.phone)}" title="اتصال">${icon('phone', 'sm')}</a>` : ''}
          ${c.phone ? `<a class="iconbtn wa" target="_blank" rel="noopener" href="${waLink(c.phone)}" title="واتساب">${icon('wa', 'sm')}</a>` : ''}
          <button class="iconbtn" data-qlog="${c.id}" title="تسجيل تواصل">${icon('check', 'sm')}</button>
        </div>
      </div>`;
    }).join('');
    $$('[data-cid]', wrap).forEach((card) => { card.onclick = () => go(`#/contact/${card.dataset.cid}`); });
    $$('[data-qlog]', wrap).forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const c = all.find((x) => x.id === Number(b.dataset.qlog));
        if (c) openLogSheet(c, () => renderContacts(el));
      };
    });
  };

  $$('#ct-tabs button', el).forEach((b) => {
    b.onclick = () => {
      currentFilter = b.dataset.t;
      $$('#ct-tabs button', el).forEach((x) => x.classList.toggle('on', x === b));
      paint();
    };
  });
  $$('#ct-client-filters button', el).forEach((b) => {
    b.onclick = () => {
      clientSubFilter = b.dataset.cs;
      $$('#ct-client-filters button', el).forEach((x) => { x.className = `btn sm ${x === b ? '' : 'outline'}`; });
      paint();
    };
  });
  $('#ct-q', el).oninput = (e) => { searchTerm = e.target.value; paint(); };
  if ($('#ct-owner', el)) $('#ct-owner', el).onchange = (e) => { ownerFilter = e.target.value; paint(); };
  $('#ct-fab', el).onclick = () => openContactForm({ type: currentFilter === 'all' ? 'company' : currentFilter }, () => renderContacts(el));
  paint();
}

export async function renderContactPage(el, id) {
  const d = await api(`/contacts/${id}`);
  const c = d.contact;
  setTitle(c.name, `${TYPES[c.type] || ''} ${c.company ? '· ' + c.company : ''}`);

  el.innerHTML = `<div class="stack">
    <div class="spread">
      <button class="btn ghost sm" id="cp-back">${icon('right', 'sm')} رجوع</button>
      <div class="row" style="gap:6px">
        <button class="btn outline sm" id="cp-edit">${icon('edit', 'sm')} تعديل</button>
        <button class="btn ghost sm" id="cp-del" style="color:var(--danger)">${icon('trash', 'sm')}</button>
      </div>
    </div>

    <section class="card">
      <div class="row" style="align-items:flex-start">
        <div class="initials ${c.type}" style="width:54px;height:54px;font-size:1.15rem">${esc(initials(c.name))}</div>
        <div class="grow">
          <div class="row wrap" style="gap:6px">
            <h2>${esc(c.name)}</h2>
            ${statusBadge(c.type, c.status)}
            <span class="badge">${TYPES[c.type] || ''}</span>
          </div>
          <div class="small muted" style="margin-top:4px">${[c.company, c.city, c.phone].filter(Boolean).map(esc).join(' · ')}</div>
          ${c.broker_name ? `<div class="xs muted" style="margin-top:2px">عن طريق الوسيط: <a href="#/contact/${c.broker_id}">${esc(c.broker_name)}</a></div>` : ''}
          ${state.me.role === 'admin' ? `<div class="xs muted" style="margin-top:2px">الموظف المسؤول: <b>${esc(c.owner_name)}</b></div>` : ''}
        </div>
      </div>

      <div class="row wrap" style="margin-top:14px">
        ${c.phone ? `<a class="btn sm" href="${telLink(c.phone)}">${icon('phone', 'sm')} اتصال</a>` : ''}
        ${c.phone ? `<a class="btn ok sm" target="_blank" rel="noopener" href="${waLink(c.phone)}">${icon('wa', 'sm')} واتساب</a>` : ''}
        <button class="btn navy sm" id="cp-log">${icon('check', 'sm')} تسجيل تواصل</button>
        ${c.type === 'client' ? `<button class="btn outline sm" id="cp-rec">${icon('compass', 'sm')} ترشيح جهة تمويلية</button>` : ''}
      </div>

      ${c.status === 'funded' && c.funded_at ? `<div class="banner ${c.funded_days >= 90 ? 'warn' : 'info'}" style="margin-top:12px">
        ${icon('spark', 'sm')}
        <span>تاريخ استلام التمويل: <b>${fmtDate(c.funded_at)}</b> — ${c.funded_days >= 90 ? `مرّ <b>${c.funded_days} يوماً</b>! تواصل الآن واعرض عليه تمويلاً جديداً.` : `متبقي <b>${Math.max(0, 90 - (c.funded_days || 0))} يوماً</b> على تذكير عرض التمويل الجديد.`}</span>
      </div>` : ''}

      ${c.incomplete_reason ? `<div class="banner" style="background:var(--danger-50);color:var(--danger);margin-top:10px">
        ${icon('alert', 'sm')}
        <span><b>سبب عدم إكمال الملف / عدم التمويل:</b> ${esc(c.incomplete_reason)}</span>
      </div>` : ''}

      ${c.notes ? `<hr class="divider"><p class="small" style="white-space:pre-wrap">${esc(c.notes)}</p>` : ''}
      <hr class="divider">
      <div class="row wrap small muted" style="gap:16px">
        <span>آخر تواصل: <b>${c.last_contact_at ? fmtDT(c.last_contact_at) : 'لم يُتواصل معه بعد'}</b></span>
        ${c.next_followup ? `<span>موعد المتابعة القادم: <b style="color:var(--aqua-700)">${fmtDate(c.next_followup)}</b></span>` : ''}
      </div>
    </section>

    ${d.referred?.length ? `<section class="card">
      <div class="card-h"><h3>${icon('users')} عملاء أحالهم هذا الوسيط (${d.referred.length})</h3></div>
      <div class="list">${d.referred.map((r) => `<div class="item clickable" data-ref="${r.id}"><div class="body"><div class="t">${esc(r.name)}</div></div>${statusBadge('client', r.status)}</div>`).join('')}</div>
    </section>` : ''}

    ${d.recommendations?.length ? `<section class="card">
      <div class="card-h"><h3>${icon('compass')} ترشيحات التمويل السابقة</h3></div>
      <div class="list">${d.recommendations.map((r) => `<div class="item"><div class="body"><div class="t">${esc(r.summary)}</div><div class="s">${fmtDT(r.created_at)} · ${r.eligible_count} جهات مؤهلة</div></div></div>`).join('')}</div>
    </section>` : ''}

    <section class="card">
      <div class="card-h"><h3>${icon('activity')} سجل التواصل (${d.interactions.length})</h3></div>
      ${d.interactions.length ? `<div class="timeline">${d.interactions.map((i) => `
        <div class="tl">
          <div class="h">${INTER[i.type] || i.type}${i.outcome ? ` · <span class="badge">${OUTCOMES[i.outcome] || i.outcome}</span>` : ''}</div>
          <div class="m">${fmtDT(i.created_at)} · ${esc(i.user_name)}</div>
          ${i.notes ? `<div class="n">${esc(i.notes)}</div>` : ''}
        </div>`).join('')}</div>` : empty('phone', 'لا يوجد سجل تواصل بعد', 'اضغط "تسجيل تواصل" بعد أول مكالمة أو رسالة')}
    </section>
  </div>`;

  $('#cp-back', el).onclick = () => go('#/contacts');
  $('#cp-log', el).onclick = () => openLogSheet(c, () => renderContactPage(el, id));
  $('#cp-edit', el).onclick = () => openContactForm(c, () => renderContactPage(el, id));
  if ($('#cp-rec', el)) $('#cp-rec', el).onclick = () => go(`#/recommend/${c.id}`);
  $('#cp-del', el).onclick = async () => {
    if (!(await confirmBox(`هل تريد أرشفة "${c.name}"؟`, 'نعم، أرشفة', true))) return;
    try { await api(`/contacts/${c.id}`, { method: 'DELETE' }); toast('تمت الأرشفة'); go('#/contacts'); } catch (e) { fail(e); }
  };
  $$('[data-ref]', el).forEach((r) => { r.onclick = () => go(`#/contact/${r.dataset.ref}`); });
}

const INCOMPLETE_PRESETS = [
  'عدم وجود إقرار ضريبي رابع',
  'الإقرار الضريبي ليس باسم الشركة / المنشأة',
  'عمر المنشأة لم يكمل المدة المطلوبة',
  'الإيرادات أقل من الحد الأدنى',
  'وجود تمويل نقاط بيع قائم',
  'ارتفاع المديونية القائمة',
  'نقص مستندات أو قوائم مالية',
  'العميل أجّل الطلب مؤقتاً',
];

/** نافذة تسجيل تواصل سريع */
export function openLogSheet(contact, onDone) {
  let type = 'call';
  let outcome = 'answered';
  const statuses = STATUSES[contact.type] || STATUSES.other;
  sheet({
    title: `تسجيل تواصل — ${esc(contact.name)}`,
    body: `<form class="stack" id="lg-form">
      <div class="field"><label>نوع التواصل</label>
        <div class="chips" id="lg-types">${Object.entries(INTER).map(([k, v]) => `<button type="button" class="chip ${k === type ? 'on aqua' : ''}" data-k="${k}">${icon(INTER_ICON[k], 'sm')} ${v}</button>`).join('')}</div>
      </div>
      <div class="field"><label>النتيجة</label>
        <div class="chips" id="lg-out">${Object.entries(OUTCOMES).map(([k, v]) => `<button type="button" class="chip ${k === outcome ? 'on' : ''}" data-k="${k}">${v}</button>`).join('')}</div>
      </div>
      <div class="form-grid two">
        <div class="field"><label>تحديث الحالة (اختياري)</label>
          <select class="input" id="lg-status"><option value="">تلقائي</option>${Object.entries(statuses).map(([k, v]) => `<option value="${k}" ${contact.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        </div>
        <div class="field"><label>موعد المتابعة القادم</label>
          <input class="input" type="date" id="lg-nf" min="${localDate(0)}">
          <div class="chips" style="margin-top:4px">
            <button type="button" class="chip" data-addd="1">غداً</button>
            <button type="button" class="chip" data-addd="2">بعد يومين</button>
            <button type="button" class="chip" data-addd="3">بعد 3 أيام</button>
            <button type="button" class="chip" data-addd="7">بعد أسبوع</button>
          </div>
        </div>
      </div>
      <div class="field hidden" id="lg-reason-wrap">
        <label>سبب عدم إكمال الملف / عدم التمويل (يُحفظ في قسم المنشآت للتذكير لاحقاً)</label>
        <input class="input" id="lg-reason" value="${esc(contact.incomplete_reason || '')}" placeholder="مثلاً: عدم وجود إقرار ضريبي رابع / الإقرار ليس باسم الشركة…">
        <div class="chips" style="margin-top:4px">${INCOMPLETE_PRESETS.map((r) => `<button type="button" class="chip" data-lgr="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      </div>
      <div class="field"><label>ملاحظات</label><textarea class="input" id="lg-notes" placeholder="ماذا اتفقتم؟ ما الخطوة القادمة؟"></textarea></div>
      <button class="btn lg block" type="submit">${icon('check')} حفظ التواصل</button>
    </form>`,
    onMount: (sEl, close) => {
      const syncReasonVis = () => {
        const stVal = $('#lg-status', sEl).value;
        const show = outcome === 'not_interested' || ['rejected', 'lost', 'docs'].includes(stVal);
        $('#lg-reason-wrap', sEl).classList.toggle('hidden', !show);
      };
      $('#lg-status', sEl).onchange = syncReasonVis;
      $$('#lg-types .chip', sEl).forEach((b) => { b.onclick = () => { type = b.dataset.k; $$('#lg-types .chip', sEl).forEach((x) => x.classList.toggle('on', x === b)); }; });
      $$('#lg-out .chip', sEl).forEach((b) => { b.onclick = () => { outcome = b.dataset.k; $$('#lg-out .chip', sEl).forEach((x) => x.classList.toggle('on', x === b)); syncReasonVis(); }; });
      $$('[data-addd]', sEl).forEach((b) => { b.onclick = () => { $('#lg-nf', sEl).value = localDate(Number(b.dataset.addd)); }; });
      $$('[data-lgr]', sEl).forEach((b) => { b.onclick = () => { $('#lg-reason', sEl).value = b.dataset.lgr; }; });
      syncReasonVis();
      $('#lg-form', sEl).onsubmit = async (e) => {
        e.preventDefault();
        try {
          const body = { type, outcome, status: $('#lg-status', sEl).value || undefined, next_followup: $('#lg-nf', sEl).value || undefined, notes: $('#lg-notes', sEl).value };
          if (!$('#lg-reason-wrap', sEl).classList.contains('hidden')) body.incomplete_reason = $('#lg-reason', sEl).value;
          await api(`/contacts/${contact.id}/interactions`, { method: 'POST', body });
          toast('تم تسجيل التواصل بنجاح');
          close(); onDone?.();
        } catch (err) { fail(err); }
      };
    },
  });
}

/** نافذة إضافة / تعديل جهة اتصال */
export async function openContactForm(existing = {}, onDone) {
  const isEdit = !!existing.id;
  let brokers = [];
  try { brokers = (await api('/contacts?type=broker')).rows; } catch { /* ignore */ }
  const curType = existing.type || 'client';
  const renderStatusOpts = (t, cur) => Object.entries(STATUSES[t] || STATUSES.other).map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${v}</option>`).join('');

  sheet({
    title: isEdit ? `تعديل: ${esc(existing.name)}` : 'إضافة جهة اتصال جديدة',
    body: `<form class="stack" id="cf-form">
      <div class="field"><label>التصنيف</label>
        <div class="seg" id="cf-type">${Object.entries(TYPES).map(([k, v]) => `<button type="button" data-k="${k}" class="${k === curType ? 'on' : ''}">${v}</button>`).join('')}</div>
      </div>
      <div class="form-grid two">
        <div class="field"><label>الاسم *</label><input class="input" id="cf-name" required value="${esc(existing.name || '')}" placeholder="اسم العميل أو الوسيط"></div>
        <div class="field"><label>رقم الجوال</label><input class="input ltr" id="cf-phone" type="tel" value="${esc(existing.phone || '')}" placeholder="05xxxxxxxx"></div>
      </div>
      <div class="form-grid two">
        <div class="field"><label>اسم المنشأة / الشركة</label><input class="input" id="cf-comp" value="${esc(existing.company || '')}" placeholder="مؤسسة أو شركة…"></div>
        <div class="field"><label>المدينة</label><input class="input" id="cf-city" value="${esc(existing.city || '')}" placeholder="الرياض، جدة…"></div>
      </div>
      <div class="form-grid two">
        <div class="field"><label>الحالة</label><select class="input" id="cf-status">${renderStatusOpts(curType, existing.status)}</select></div>
        <div class="field"><label>موعد المتابعة القادم</label><input class="input" type="date" id="cf-nf" value="${esc(existing.next_followup || '')}"></div>
      </div>
      <div class="field ${existing.status === 'funded' ? '' : 'hidden'}" id="cf-funded-wrap">
        <label>تاريخ استلام التمويل (يُنبهك المرشد تلقائياً بعد 90 يوماً لعرض تمويل جديد)</label>
        <input class="input" type="date" id="cf-funded" value="${esc((existing.funded_at || '').slice(0, 10) || localDate(0))}">
      </div>
      <div class="field ${curType === 'client' ? '' : 'hidden'}" id="cf-reason-wrap">
        <label>سبب عدم إكمال الملف / العائق (اختياري — يُحفظ للمدير ويعيد المرشد تذكيرك لاحقاً)</label>
        <input class="input" id="cf-reason" value="${esc(existing.incomplete_reason || '')}" placeholder="مثلاً: عدم وجود إقرار ضريبي رابع / الإقرار ليس باسم الشركة…">
        <div class="chips" style="margin-top:4px">${INCOMPLETE_PRESETS.map((r) => `<button type="button" class="chip" data-cfr="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      </div>
      <div class="field ${curType === 'client' ? '' : 'hidden'}" id="cf-broker-wrap"><label>الوسيط المُحيل (اختياري)</label>
        <select class="input" id="cf-broker"><option value="">بدون وسيط</option>${brokers.map((b) => `<option value="${b.id}" ${existing.broker_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
      </div>
      <div class="field"><label>ملاحظات</label><textarea class="input" id="cf-notes" placeholder="تفاصيل النشاط أو الاحتياج…">${esc(existing.notes || '')}</textarea></div>
      <button class="btn lg block" type="submit">${icon('check')} ${isEdit ? 'حفظ التعديلات' : 'حفظ'}</button>
    </form>`,
    onMount: (sEl, close) => {
      let type = curType;
      const syncFundedVis = () => {
        const stVal = $('#cf-status', sEl).value;
        $('#cf-funded-wrap', sEl).classList.toggle('hidden', stVal !== 'funded');
        $('#cf-reason-wrap', sEl).classList.toggle('hidden', type !== 'client' || stVal === 'funded');
      };
      $('#cf-status', sEl).onchange = syncFundedVis;
      $$('[data-cfr]', sEl).forEach((b) => { b.onclick = () => { $('#cf-reason', sEl).value = b.dataset.cfr; }; });
      $$('#cf-type button', sEl).forEach((b) => {
        b.onclick = () => {
          type = b.dataset.k;
          $$('#cf-type button', sEl).forEach((x) => x.classList.toggle('on', x === b));
          $('#cf-status', sEl).innerHTML = renderStatusOpts(type, '');
          $('#cf-broker-wrap', sEl).classList.toggle('hidden', type !== 'client');
          syncFundedVis();
        };
      });
      syncFundedVis();
      const submit = async (force = false) => {
        const stVal = $('#cf-status', sEl).value;
        const body = {
          type, force, name: $('#cf-name', sEl).value, phone: $('#cf-phone', sEl).value,
          company: $('#cf-comp', sEl).value, city: $('#cf-city', sEl).value,
          status: stVal, next_followup: $('#cf-nf', sEl).value || null,
          funded_at: stVal === 'funded' ? ($('#cf-funded', sEl).value || localDate(0)) : (existing.funded_at || null),
          incomplete_reason: type === 'client' && stVal !== 'funded' ? ($('#cf-reason', sEl).value || null) : null,
          broker_id: type === 'client' ? ($('#cf-broker', sEl).value || null) : null,
          notes: $('#cf-notes', sEl).value,
        };
        try {
          if (isEdit) await api(`/contacts/${existing.id}`, { method: 'PUT', body });
          else await api('/contacts', { method: 'POST', body });
          toast(isEdit ? 'تم التحديث' : 'تم الحفظ بنجاح');
          close(); onDone?.();
        } catch (err) {
          if (err.status === 409 && err.data?.duplicate) {
            if (await confirmBox(`${err.message}. هل تريد حفظه على أي حال؟`, 'نعم، احفظه')) submit(true);
          } else fail(err);
        }
      };
      $('#cf-form', sEl).onsubmit = (e) => { e.preventDefault(); submit(false); };
    },
  });
}

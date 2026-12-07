// ===== لوحة المدير (متابعة الموظفين، الحضور، جهات الاتصال، التقارير، الإعدادات) =====
import { api, icon, esc, toast, fail, $, $$, sheet, confirmBox, fmtTime, fmtDate, fmtDT, go, empty, localDate, INTER, OUTCOMES, getLocation, copyText, downloadFile, waLink, telLink, formatDurationAr } from './core.js';
import { setTitle } from './app.js';

export async function renderOverview(el) {
  setTitle('لوحة المتابعة — المدير', 'ملخص أداء الفريق والمعاملات اليوم');
  let date = localDate(0);

  const load = async () => {
    const d = await api(`/admin/overview?date=${date}`);
    const t = d.totals;
    el.innerHTML = `<div class="stack">
      ${d.pendingApprovals ? `<div class="banner" style="background:var(--danger-50);color:var(--danger)">${icon('users', 'sm')}<span class="grow">يوجد <b>${d.pendingApprovals}</b> طلب تسجيل موظف جديد بانتظار موافقتك.</span><a class="btn danger sm" href="#/admin/users">مراجعة الآن</a></div>` : ''}
      ${d.pendingResets ? `<div class="banner">${icon('key', 'sm')}<span class="grow">يوجد <b>${d.pendingResets}</b> طلب استعادة كلمة مرور بانتظارك.</span><a class="btn sm" href="#/admin/users">تعيين كلمة مرور</a></div>` : ''}
      ${d.adminMustChange ? `<div class="banner">${icon('key', 'sm')}<span class="grow">كلمة مرور المدير ما زالت الافتراضية — يُنصح بتغييرها الآن.</span><a class="btn sm" href="#/password">تغيير</a></div>` : ''}
      ${!d.officesConfigured ? `<div class="banner info">${icon('pin', 'sm')}<span class="grow">لم يتم تحديد إحداثيات المكتب بعد — حدد موقع العمل لتفعيل نطاق الحضور والانصراف.</span><a class="btn sm" href="#/admin/settings">تحديد الموقع</a></div>` : ''}

      <section class="hero">
        <div class="spread" style="margin-bottom:14px">
          <div>
            <h1>متابعة الفريق</h1>
            <p class="small" style="color:var(--aqua-300)">${fmtDate(d.date)}</p>
          </div>
          <input class="input" type="date" id="ad-date" value="${d.date}" style="width:auto;background:rgba(255,255,255,.1);color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.2)">
        </div>
        <div class="kpis">
          <div class="kpi"><div class="l">الحاضرون اليوم</div><div class="v num">${t.present}<small> / ${d.activeCount}</small></div></div>
          <div class="kpi"><div class="l">معاملات تحت التجهيز</div><div class="v num" style="color:var(--aqua-300)">${(t.dealsInProgress || 0) + (t.dealsPending || 0)}</div></div>
          <div class="kpi"><div class="l">معاملات تم تقديمها</div><div class="v num" style="color:#86efac">${t.dealsCompleted || 0}</div></div>
          <div class="kpi"><div class="l">المنشآت المسجلة</div><div class="v num">${d.establishmentsCount || 0}</div></div>
        </div>
        <div class="row wrap" style="margin-top:14px">
          <a class="btn chrome sm" href="#/admin/deals">${icon('spark', 'sm')} توزيع المعاملات وبيانها</a>
          <a class="btn sm" href="#/admin/establishments" style="background:rgba(47,214,236,.18);border:1px solid rgba(47,214,236,.35);box-shadow:none">${icon('briefcase', 'sm')} المنشآت (${d.establishmentsCount || 0})</a>
          <a class="btn sm" href="#/guide" style="background:rgba(255,255,255,.14);box-shadow:none">${icon('book', 'sm')} جهات التمويل</a>
          <a class="btn sm" href="#/admin/announcements" style="background:rgba(255,255,255,.14);box-shadow:none">${icon('bell', 'sm')} إرسال تعميم</a>
          <a class="btn sm" href="#/admin/users" style="background:rgba(255,255,255,.12);box-shadow:none">${icon('plus', 'sm')} الموظفون</a>
          <a class="btn sm" href="#/admin/attendance" style="background:rgba(255,255,255,.12);box-shadow:none">${icon('pin', 'sm')} الحضور</a>
          <a class="btn sm" href="#/admin/reports" style="background:rgba(255,255,255,.12);box-shadow:none">${icon('file', 'sm')} التقارير</a>
          <button type="button" class="btn ok sm" id="ad-dl-zip">${icon('download', 'sm')} تحميل الكود (ZIP)</button>
        </div>
      </section>

      <div class="section-title">الموظفون (${d.employees.length}) — اضغط على أي موظف لعرض بيان معاملاته وتفاصيله الكاملة</div>
      ${d.employees.length ? `<div class="grid two">
        ${d.employees.map((r) => {
          const ds = r.dealStats || { pending: 0, in_progress: 0, completed: 0, total: 0 };
          return `
          <div class="emp" data-emp="${r.user.id}">
            <div class="row">
              <div class="mini-score" style="--p:${r.stats.score}"><span>${r.stats.score}</span></div>
              <div class="grow" style="min-width:0">
                <div class="row wrap" style="gap:6px">
                  <strong>${esc(r.user.full_name)}</strong>
                  ${!r.user.active ? '<span class="badge danger">موقوف</span>' : r.attendance?.check_in_at ? (r.attendance.check_out_at ? '<span class="badge">انصرف</span>' : '<span class="badge ok">حاضر</span>') : '<span class="badge warn">لم يحضر</span>'}
                  ${r.attendance?.late_minutes > 0 ? `<span class="badge danger">متأخر ${formatDurationAr(r.attendance.late_minutes)}</span>` : ''}
                  ${r.attendance?.early_leave_minutes > 0 ? `<span class="badge warn">انصراف مبكر ${formatDurationAr(r.attendance.early_leave_minutes)}</span>` : ''}
                  ${r.overdue ? `<span class="badge danger">${r.overdue} متأخرة</span>` : ''}
                </div>
                <div class="xs muted">
                  ${r.attendance?.check_in_at ? `حضور ${fmtTime(r.attendance.check_in_at)}${r.attendance.check_out_at ? ' · انصراف ' + fmtTime(r.attendance.check_out_at) : ''}` : 'لا يوجد تسجيل حضور'}
                </div>
              </div>
              ${icon('left', 'sm')}
            </div>
            <div class="stats">
              <div><b class="num" style="color:var(--ok)">${ds.completed}</b><span>مقدّمة</span></div>
              <div><b class="num" style="color:var(--aqua-700)">${ds.in_progress + ds.pending}</b><span>تحت التجهيز</span></div>
              <div><b class="num">${r.stats.touches}</b><span>تواصل</span></div>
              <div><b class="num">${r.counts.client || 0}</b><span>عملاء</span></div>
            </div>
          </div>`;
        }).join('')}
      </div>` : `<div class="card">${empty('users', 'لم تضف أي موظف بعد', 'انتقل إلى "الموظفون" لإنشاء حسابات فريقك')}</div>`}

      <section class="card">
        <div class="card-h">
          <h2>${icon('briefcase')} قسم المنشآت المسجلة (${d.establishmentsCount || 0})</h2>
          <a class="btn outline sm" href="#/admin/establishments">عرض الكل</a>
        </div>
        ${(d.recentEstablishments || []).length ? `<div class="table-wrap"><table class="t">
          <thead><tr><th>اسم المنشأة</th><th>رقم الجوال</th><th>سبب عدم الإكمال</th><th>سجّلها الموظف</th><th>التاريخ</th></tr></thead>
          <tbody>${d.recentEstablishments.map((e) => `<tr>
            <td><b>${esc(e.name)}</b>${e.owner_name ? `<div class="xs muted">${esc(e.owner_name)}</div>` : ''}</td>
            <td class="ltr">${e.phone ? `<a href="${telLink(e.phone)}">${esc(e.phone)}</a>` : '—'}</td>
            <td class="xs">${e.incomplete_reason ? `<span class="badge warn">${esc(e.incomplete_reason)}</span>` : '<span class="muted">—</span>'}</td>
            <td class="small">${esc(e.registered_by_name || '—')}</td>
            <td class="xs muted">${fmtDT(e.created_at)}</td>
          </tr>`).join('')}</tbody>
        </table></div>` : `<p class="small muted">ستُضاف هنا تلقائياً كل منشأة جديدة يسجلها أي موظف (الاسم ورقم الجوال وسبب عدم الإكمال).</p>`}
      </section>
    </div>`;

    $('#ad-date', el).onchange = (e) => { date = e.target.value || localDate(0); load(); };
    $('#ad-dl-zip', el).onclick = () => downloadFile('/api/admin/download-code', 'jenan-pro-tmwely.zip');
    $$('[data-emp]', el).forEach((c) => { c.onclick = () => go(`#/admin/emp/${c.dataset.emp}`); });
  };
  await load();
}

export async function renderEmployee(el, id) {
  const d = await api(`/admin/employee/${id}`);
  setTitle(d.user.full_name, `متابعة الموظف · @${d.user.username}`);
  const urgent = d.alerts.filter((a) => a.level === 'danger' || a.level === 'warn');
  const ds = d.dealStats || { pending: 0, in_progress: 0, completed: 0, total: 0 };
  const deals = d.deals || [];

  el.innerHTML = `<div class="stack">
    <div class="spread">
      <button class="btn ghost sm" id="ae-back">${icon('right', 'sm')} رجوع</button>
      <span class="badge ${d.user.active ? 'ok' : 'danger'}">${d.user.active ? 'نشط' : 'موقوف'}</span>
    </div>

    <section class="hero">
      <div class="row">
        <div class="grow">
          <h1>${esc(d.user.full_name)}</h1>
          <p class="small" style="color:var(--silver-300)">${esc(d.user.phone || '@' + d.user.username)}</p>
        </div>
        <div class="ring" style="--p:${d.stats.score}"><span>${d.stats.score}</span><small>اليوم</small></div>
      </div>
      <div class="kpis" style="margin-top:14px">
        <div class="kpi"><div class="l">معاملات مقدّمة</div><div class="v num" style="color:#86efac">${ds.completed}</div></div>
        <div class="kpi"><div class="l">تحت التجهيز</div><div class="v num" style="color:var(--aqua-300)">${ds.in_progress + ds.pending}</div></div>
        <div class="kpi"><div class="l">تواصل اليوم</div><div class="v num">${d.stats.touches}</div></div>
        <div class="kpi"><div class="l">تنبيهات متأخرة</div><div class="v num">${urgent.length}</div></div>
      </div>
    </section>

    <div class="seg" id="ae-tabs">
      <button data-t="deals" class="on">المعاملات (${ds.total})</button>
      <button data-t="att">الحضور (${d.attendance.length})</button>
      <button data-t="alerts">التنبيهات (${urgent.length})</button>
      <button data-t="inter">التواصل (${d.interactions.length})</button>
      <button data-t="reports">التقارير (${d.reports.length})</button>
      <button data-t="recs">الترشيحات (${d.recommendations.length})</button>
    </div>
    <div id="ae-body"></div>
  </div>`;

  const dealBadge = (dl) => {
    if (dl.status === 'completed') return '<span class="badge ok">تم التقديم</span>';
    if (dl.status === 'pending_accept') return '<span class="badge warn">بانتظار الاستلام</span>';
    if (dl.status === 'cancelled') return '<span class="badge">ملغاة</span>';
    return `<span class="badge ${dl.days_left <= 2 ? 'danger' : 'aqua'}">تحت التجهيز · باقي ${dl.days_left} يوم</span>`;
  };

  const paint = (tab) => {
    const b = $('#ae-body', el);
    if (tab === 'deals') {
      b.innerHTML = `<div class="stack">
        <div class="kpis">
          <div class="kpi"><div class="l">بانتظار الاستلام</div><div class="v num">${ds.pending}</div></div>
          <div class="kpi"><div class="l">تحت التجهيز</div><div class="v num" style="color:var(--aqua-700)">${ds.in_progress}</div></div>
          <div class="kpi"><div class="l">تم تقديمها</div><div class="v num" style="color:var(--ok)">${ds.completed}</div></div>
          <div class="kpi"><div class="l">إجمالي معاملاته</div><div class="v num">${ds.total}</div></div>
        </div>
        <section class="card">
          <div class="card-h">
            <h3>${icon('briefcase')} بيان معاملات ${esc(d.user.full_name)}</h3>
            <a class="btn ok sm" href="/api/admin/deals?format=csv&employee=${d.user.id}">${icon('download', 'sm')} تصدير Excel</a>
          </div>
          ${deals.length ? `<div class="table-wrap"><table class="t">
            <thead><tr><th>المنشأة / العميل</th><th>الجهة / النوع</th><th>الحالة</th><th>تاريخ الاستلام</th><th>تاريخ تقديم الطلب</th></tr></thead>
            <tbody>${deals.map((dl) => `<tr class="clickable" data-open-deal="${dl.id}">
              <td><b>${esc(dl.company || dl.client_name || dl.phone)}</b><div class="xs muted">${esc(dl.phone || '')}</div></td>
              <td class="small">${esc(dl.financing_type || '—')}</td>
              <td>${dealBadge(dl)}</td>
              <td class="xs">${dl.accepted_at ? fmtDT(dl.accepted_at) : '<span class="muted">لم يستلم بعد</span>'}</td>
              <td class="xs">${dl.completed_at ? `<b style="color:var(--ok)">${fmtDT(dl.completed_at)}</b>` : (dl.status === 'in_progress' ? '<span class="muted">تحت التجهيز</span>' : '—')}</td>
            </tr>`).join('')}</tbody>
          </table></div>` : empty('briefcase', 'لا توجد معاملات مسندة لهذا الموظف بعد')}
        </section>
      </div>`;
      $$('[data-open-deal]', b).forEach((tr) => { tr.onclick = () => go(`#/deal/${tr.dataset.openDeal}`); });
    } else if (tab === 'alerts') {
      b.innerHTML = `<section class="card">${d.alerts.length ? d.alerts.map((a) => `
        <div class="alert-item ${a.level}"><div class="ai">${icon(a.level === 'danger' ? 'alert' : 'clock', 'sm')}</div><div class="tx">${esc(a.text)}</div></div>`).join('') : empty('check', 'لا توجد تنبيهات متأخرة')}</section>`;
    } else if (tab === 'inter') {
      b.innerHTML = `<section class="card">${d.interactions.length ? `<div class="timeline">${d.interactions.map((i) => `
        <div class="tl"><div class="h"><a href="#/contact/${i.contact_id}">${esc(i.contact_name)}</a> · ${INTER[i.type] || i.type}${i.outcome ? ` (${OUTCOMES[i.outcome] || i.outcome})` : ''}</div>
        <div class="m">${fmtDT(i.created_at)}</div>${i.notes ? `<div class="n">${esc(i.notes)}</div>` : ''}</div>`).join('')}</div>` : empty('phone', 'لا يوجد سجل تواصل')}</section>`;
    } else if (tab === 'reports') {
      b.innerHTML = `<div class="stack">${d.reports.length ? d.reports.map((r) => `
        <section class="card">
          <div class="spread" style="margin-bottom:8px"><strong>${fmtDate(r.date)}</strong><span class="xs muted">${fmtTime(r.updated_at || r.created_at)}</span></div>
          ${r.done_text ? `<div class="small"><b>أنجز:</b> ${esc(r.done_text)}</div>` : ''}
          ${r.plan_text ? `<div class="small" style="margin-top:6px"><b>خطة الغد:</b> ${esc(r.plan_text)}</div>` : ''}
          ${r.challenges ? `<div class="small muted" style="margin-top:6px"><b>ملاحظات:</b> ${esc(r.challenges)}</div>` : ''}
        </section>`).join('') : `<div class="card">${empty('file', 'لا توجد تقارير بعد')}</div>`}</div>`;
    } else if (tab === 'att') {
      b.innerHTML = `<section class="card">${d.attendance.length ? `<div class="table-wrap"><table class="t">
        <thead><tr><th>التاريخ</th><th>الحضور</th><th>التأخير</th><th>الانصراف</th><th>انصراف مبكر (خصم)</th><th>الموقع</th></tr></thead>
        <tbody>${d.attendance.map((a) => `<tr>
          <td>${fmtDate(a.date)}</td>
          <td>${fmtTime(a.check_in_at)}</td>
          <td>${a.late_minutes > 0 ? `<span class="badge danger">${formatDurationAr(a.late_minutes)}</span>` : '<span class="badge ok">في الموعد</span>'}</td>
          <td>${fmtTime(a.check_out_at)}</td>
          <td>${a.early_leave_minutes > 0 ? `<span class="badge warn">${formatDurationAr(a.early_leave_minutes)}</span>` : '—'}</td>
          <td>${esc(a.check_in_office || '—')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : empty('pin', 'لا يوجد سجل حضور')}</section>`;
    } else if (tab === 'recs') {
      b.innerHTML = `<section class="card">${d.recommendations.length ? `<div class="list">${d.recommendations.map((r) => `
        <div class="item"><div class="body"><div class="t">${esc(r.establishment || r.contact_name || 'منشأة')} — ${esc(r.summary)}</div><div class="s">${fmtDT(r.created_at)} · ${r.eligible_count} جهات مؤهلة</div></div></div>`).join('')}</div>` : empty('compass', 'لا توجد ترشيحات بعد')}</section>`;
    }
  };
  $('#ae-back', el).onclick = () => go('#/admin');
  $$('#ae-tabs button', el).forEach((b) => { b.onclick = () => { $$('#ae-tabs button', el).forEach((x) => x.classList.toggle('on', x === b)); paint(b.dataset.t); }; });
  paint('deals');
}

export async function renderUsers(el) {
  setTitle('إدارة الموظفين', 'الموافقات، استعادة كلمات المرور، والحسابات');
  const [{ rows }, reqs] = await Promise.all([api('/admin/users'), api('/admin/requests')]);
  const approvedUsers = rows.filter((u) => u.approval_status !== 'pending');

  el.innerHTML = `<div class="stack">
    ${reqs.registrations.length ? `<section class="card" style="box-shadow:inset 0 0 0 1.5px var(--aqua-500), var(--shadow-2)">
      <div class="card-h"><h2>${icon('users')} طلبات تسجيل جديدة بانتظار موافقتك (${reqs.registrations.length})</h2></div>
      <div class="list">
        ${reqs.registrations.map((u) => `
          <div class="item">
            <div class="initials broker">${esc(u.full_name.trim()[0] || '؟')}</div>
            <div class="body">
              <div class="t">${esc(u.full_name)}</div>
              <div class="s">@${esc(u.username)}${u.phone ? ' · ' + esc(u.phone) : ''} · ${fmtDT(u.created_at)}</div>
            </div>
            <div class="acts">
              <button class="btn ok sm" data-approve="${u.id}">${icon('check', 'sm')} موافقة</button>
              <button class="btn danger sm" data-reject="${u.id}">رفض</button>
            </div>
          </div>`).join('')}
      </div>
    </section>` : ''}

    ${reqs.resets.length ? `<section class="card" style="box-shadow:inset 0 0 0 1.5px var(--warn), var(--shadow-2)">
      <div class="card-h"><h2>${icon('key')} طلبات استعادة كلمة المرور (${reqs.resets.length})</h2></div>
      <div class="list">
        ${reqs.resets.map((r) => `
          <div class="item">
            <div class="ic warn">${icon('key', 'sm')}</div>
            <div class="body">
              <div class="t">${esc(r.full_name)} <span class="xs muted">@${esc(r.username)}</span></div>
              <div class="s">${r.note ? esc(r.note) + ' · ' : ''}${fmtDT(r.created_at)}</div>
            </div>
            <div class="acts">
              <button class="btn sm" data-resolve-reset="${r.id}">تعيين كلمة مرور</button>
              <button class="btn ghost sm" data-dismiss-reset="${r.id}">تجاهل</button>
            </div>
          </div>`).join('')}
      </div>
    </section>` : ''}

    <div class="spread">
      <span class="small muted">الحسابات المعتمدة: ${approvedUsers.length}</span>
      <button class="btn sm" id="us-add">${icon('plus', 'sm')} إضافة موظف مباشرة</button>
    </div>
    <section class="card" style="padding:6px 14px">
      <div class="list">
        ${approvedUsers.map((u) => `
          <div class="item">
            <div class="initials ${u.role === 'admin' ? 'company' : 'broker'}">${esc(u.full_name.trim()[0] || '؟')}</div>
            <div class="body">
              <div class="row wrap" style="gap:6px">
                <span class="t">${esc(u.full_name)}</span>
                <span class="badge ${u.role === 'admin' ? 'navy' : 'aqua'}">${u.role === 'admin' ? 'مدير' : 'موظف'}</span>
                ${u.approval_status === 'rejected' ? '<span class="badge danger">مرفوض</span>' : !u.active ? '<span class="badge danger">موقوف</span>' : ''}
              </div>
              <div class="s">@${esc(u.username)}${u.phone ? ' · ' + esc(u.phone) : ''}${u.last_login_at ? ' · آخر دخول: ' + fmtDT(u.last_login_at) : ''}</div>
            </div>
            <button class="btn outline sm" data-eu="${u.id}">تعديل</button>
          </div>`).join('')}
      </div>
    </section>
  </div>`;

  $$('[data-approve]', el).forEach((b) => {
    b.onclick = async () => {
      try { await api(`/admin/users/${b.dataset.approve}/approve`, { method: 'POST' }); toast('تمت الموافقة وتفعيل حساب الموظف'); renderUsers(el); } catch (e) { fail(e); }
    };
  });
  $$('[data-reject]', el).forEach((b) => {
    b.onclick = async () => {
      try { await api(`/admin/users/${b.dataset.reject}/reject`, { method: 'POST' }); toast('تم رفض الطلب'); renderUsers(el); } catch (e) { fail(e); }
    };
  });
  $$('[data-dismiss-reset]', el).forEach((b) => {
    b.onclick = async () => {
      try { await api(`/admin/reset-requests/${b.dataset.dismissReset}/dismiss`, { method: 'POST' }); renderUsers(el); } catch (e) { fail(e); }
    };
  });
  $$('[data-resolve-reset]', el).forEach((b) => {
    b.onclick = () => {
      const r = reqs.resets.find((x) => x.id === Number(b.dataset.resolveReset));
      const gen = () => 'JP' + Math.floor(100000 + Math.random() * 900000);
      sheet({
        title: `كلمة مرور جديدة — ${esc(r.full_name)}`,
        body: `<form class="stack" id="rr-form">
          <div class="field"><label>كلمة المرور الجديدة (6 أحرف فأكثر)</label>
            <div class="row"><input class="input ltr grow" id="rr-pw" required minlength="6" value="${gen()}"><button type="button" class="btn outline sm" id="rr-gen">توليد</button></div>
          </div>
          <button class="btn lg block" type="submit">${icon('check')} حفظ وتعيين</button>
        </form>
        <div id="rr-done" class="hidden stack" style="margin-top:12px">
          <div class="banner info">${icon('check', 'sm')}<span>تم تعيين كلمة المرور بنجاح — أرسلها للموظف الآن:</span></div>
          <div class="row wrap">
            <button class="btn sm grow" id="rr-copy">${icon('copy', 'sm')} نسخ بيانات الدخول</button>
            ${r.phone ? `<a class="btn ok sm grow" id="rr-wa" target="_blank" rel="noopener">${icon('wa', 'sm')} إرسال عبر واتساب</a>` : ''}
          </div>
        </div>`,
        onMount: (sEl) => {
          $('#rr-gen', sEl).onclick = () => { $('#rr-pw', sEl).value = gen(); };
          $('#rr-form', sEl).onsubmit = async (e) => {
            e.preventDefault();
            const pw = $('#rr-pw', sEl).value.trim();
            try {
              await api(`/admin/reset-requests/${r.id}/resolve`, { method: 'POST', body: { password: pw } });
              toast('تم تعيين كلمة المرور الجديدة');
              const msg = `مرحباً ${r.full_name}، تم إعادة تعيين كلمة مرورك في تطبيق جنان برو:\nاسم المستخدم: ${r.username}\nكلمة المرور الجديدة: ${pw}`;
              $('#rr-form', sEl).classList.add('hidden');
              $('#rr-done', sEl).classList.remove('hidden');
              $('#rr-copy', sEl).onclick = () => copyText(msg);
              if ($('#rr-wa', sEl)) $('#rr-wa', sEl).href = waLink(r.phone, msg);
              renderUsers(el);
            } catch (err) { fail(err); }
          };
        },
      });
    };
  });

  const openUser = (u = null) => {
    sheet({
      title: u ? `تعديل: ${esc(u.full_name)}` : 'إنشاء حساب موظف جديد',
      body: `<form class="stack" id="uf-form">
        <div class="field"><label>الاسم الكامل *</label><input class="input" id="uf-name" required value="${esc(u?.full_name || '')}" placeholder="مثلاً: أحمد العتيبي"></div>
        ${!u ? `<div class="field"><label>اسم المستخدم (إنجليزي بدون مسافات) *</label><input class="input ltr" id="uf-user" required pattern="[a-zA-Z0-9._-]{3,32}" placeholder="ahmed"></div>` : ''}
        <div class="form-grid two">
          <div class="field"><label>رقم الجوال</label><input class="input ltr" id="uf-phone" value="${esc(u?.phone || '')}" placeholder="05xxxxxxxx"></div>
          <div class="field"><label>الصلاحية</label>
            <select class="input" id="uf-role"><option value="employee" ${u?.role !== 'admin' ? 'selected' : ''}>موظف</option><option value="admin" ${u?.role === 'admin' ? 'selected' : ''}>مدير</option></select>
          </div>
        </div>
        <div class="field"><label>${u ? 'كلمة مرور جديدة (اتركه فارغاً للإبقاء على الحالية)' : 'كلمة المرور (6 أحرف فأكثر) *'}</label>
          <input class="input ltr" id="uf-pass" type="text" ${u ? '' : 'required'} minlength="6" placeholder="••••••">
        </div>
        ${u ? `<div class="toggle-row"><div><div class="t">الحساب نشط</div><div class="d">إيقاف الحساب يمنع تسجيل الدخول فوراً</div></div><label class="switch"><input type="checkbox" id="uf-act" ${u.active ? 'checked' : ''}><span></span></label></div>` : ''}
        <button class="btn lg block" type="submit">${icon('check')} حفظ</button>
      </form>`,
      onMount: (sEl, close) => {
        $('#uf-form', sEl).onsubmit = async (e) => {
          e.preventDefault();
          try {
            const body = { full_name: $('#uf-name', sEl).value, phone: $('#uf-phone', sEl).value, role: $('#uf-role', sEl).value, password: $('#uf-pass', sEl).value || undefined };
            if (u) { body.active = $('#uf-act', sEl).checked; await api(`/admin/users/${u.id}`, { method: 'PUT', body }); }
            else { body.username = $('#uf-user', sEl).value; await api('/admin/users', { method: 'POST', body }); }
            toast(u ? 'تم التحديث' : 'تم إنشاء الحساب بنجاح');
            close(); renderUsers(el);
          } catch (err) { fail(err); }
        };
      },
    });
  };
  $('#us-add', el).onclick = () => openUser(null);
  $$('[data-eu]', el).forEach((b) => { b.onclick = () => openUser(rows.find((x) => x.id === Number(b.dataset.eu))); });
}

export async function renderAttendance(el) {
  setTitle('سجل الحضور والانصراف', 'متابعة وتصدير حضور الموظفين');
  let from = localDate(-6), to = localDate(0);
  const load = async () => {
    const d = await api(`/admin/attendance?from=${from}&to=${to}`);
    el.innerHTML = `<div class="stack">
      <div class="card row wrap">
        <div class="field grow"><label>من</label><input class="input" type="date" id="at-from" value="${d.from}"></div>
        <div class="field grow"><label>إلى</label><input class="input" type="date" id="at-to" value="${d.to}"></div>
        <a class="btn ok sm" style="align-self:flex-end" href="/api/admin/attendance?from=${d.from}&to=${d.to}&format=csv">${icon('download', 'sm')} تصدير Excel (CSV)</a>
      </div>
      <section class="card">
        ${d.rows.length ? `<div class="table-wrap"><table class="t">
          <thead><tr><th>الموظف</th><th>التاريخ</th><th>الحضور</th><th>التأخير</th><th>الانصراف</th><th>انصراف مبكر (خصم)</th><th>الموقع</th></tr></thead>
          <tbody>${d.rows.map((r) => `<tr>
            <td><b>${esc(r.full_name)}</b></td>
            <td>${fmtDate(r.date)}</td>
            <td>${fmtTime(r.check_in_at)}</td>
            <td>${r.late_minutes > 0 ? `<span class="badge danger">${formatDurationAr(r.late_minutes)}</span>` : '<span class="badge ok">في الموعد</span>'}</td>
            <td>${fmtTime(r.check_out_at)}</td>
            <td>${r.early_leave_minutes > 0 ? `<span class="badge warn">${formatDurationAr(r.early_leave_minutes)}</span>` : '—'}</td>
            <td>${esc(r.check_in_office || '—')}</td>
          </tr>`).join('')}</tbody>
        </table></div>` : empty('pin', 'لا توجد سجلات حضور في هذه الفترة')}
      </section>
    </div>`;
    $('#at-from', el).onchange = (e) => { from = e.target.value; load(); };
    $('#at-to', el).onchange = (e) => { to = e.target.value; load(); };
  };
  await load();
}

export async function renderReports(el) {
  setTitle('التقارير اليومية للموظفين', '');
  let date = localDate(0);
  const load = async () => {
    const d = await api(`/admin/reports?date=${date}`);
    el.innerHTML = `<div class="stack">
      <div class="spread">
        <button class="btn ghost sm" id="rp-back">${icon('right', 'sm')} رجوع</button>
        <input class="input" type="date" id="rp-date" value="${d.date}" style="width:auto">
      </div>
      ${d.rows.length ? d.rows.map((r) => `
        <section class="card stack" style="gap:8px">
          <div class="spread"><h3>${esc(r.full_name)}</h3><span class="xs muted">${fmtTime(r.updated_at || r.created_at)}</span></div>
          ${r.done_text ? `<div class="small"><b>ماذا أنجز:</b><div style="white-space:pre-wrap;margin-top:2px">${esc(r.done_text)}</div></div>` : ''}
          ${r.plan_text ? `<div class="small"><b>خطة الغد:</b><div style="white-space:pre-wrap;margin-top:2px">${esc(r.plan_text)}</div></div>` : ''}
          ${r.challenges ? `<div class="small muted"><b>تحديات:</b> ${esc(r.challenges)}</div>` : ''}
        </section>`).join('') : `<div class="card">${empty('file', 'لم يرسل أي موظف تقريره في هذا اليوم')}</div>`}
    </div>`;
    $('#rp-back', el).onclick = () => go('#/admin');
    $('#rp-date', el).onchange = (e) => { date = e.target.value; load(); };
  };
  await load();
}

export async function renderActivity(el) {
  setTitle('سجل النشاط المباشر', 'آخر 150 حركة في التطبيق');
  const { rows } = await api('/admin/activity');
  el.innerHTML = `<div class="stack">
    <button class="btn ghost sm" style="align-self:flex-start" id="ac-back">${icon('right', 'sm')} رجوع</button>
    <section class="card">
      ${rows.length ? `<div class="timeline">${rows.map((a) => `
        <div class="tl"><div class="h"><b>${esc(a.full_name || 'النظام')}</b> — ${esc(a.details || a.action)}</div><div class="m">${fmtDT(a.created_at)}</div></div>`).join('')}</div>` : empty('activity', 'لا يوجد نشاط بعد')}
    </section>
  </div>`;
  $('#ac-back', el).onclick = () => go('#/admin');
}

export async function renderSettings(el) {
  setTitle('إعدادات الموقع والتنبيهات', 'تخصيص المكتب وفترات المتابعة');
  const { settings: s } = await api('/admin/settings');
  let offices = [...(s.offices || [])];

  const paintOffices = () => {
    $('#st-offices', el).innerHTML = offices.length ? offices.map((o, i) => `
      <div class="item">
        <div class="ic info">${icon('pin', 'sm')}</div>
        <div class="body"><div class="t">${esc(o.name)}</div><div class="s num">${o.lat.toFixed(5)}, ${o.lng.toFixed(5)} · نطاق ${o.radius} متر</div></div>
        <button type="button" class="iconbtn" data-rm-of="${i}">${icon('trash', 'sm')}</button>
      </div>`).join('') : '<p class="small muted">لا توجد مواقع محددة بعد — اضغط "التقاط موقعي الحالي كمكتب" وأنت داخل مقر العمل.</p>';
    $$('[data-rm-of]', el).forEach((b) => { b.onclick = () => { offices.splice(Number(b.dataset.rmOf), 1); paintOffices(); }; });
  };

  el.innerHTML = `<form class="stack" id="st-form">
    <section class="card stack">
      <div class="card-h"><h2>${icon('pin')} مواقع العمل (للحضور والانصراف)</h2></div>
      <div id="st-offices"></div>
      <div class="row wrap">
        <button type="button" class="btn sm" id="st-cap">${icon('pin', 'sm')} التقاط موقعي الحالي كمكتب</button>
        <button type="button" class="btn outline sm" id="st-manual">${icon('plus', 'sm')} إدخال إحداثيات يدوياً</button>
      </div>
      <div class="toggle-row">
        <div><div class="t">إلزام الموظف بتسجيل الحضور قبل البدء</div><div class="d">تظهر شاشة الحضور قبل دخول التطبيق يومياً</div></div>
        <label class="switch"><input type="checkbox" id="st-req" ${s.require_checkin ? 'checked' : ''}><span></span></label>
      </div>
      <div class="toggle-row">
        <div><div class="t">السماح بالحضور عبر شبكة المكتب المحلية (Wi-Fi)</div><div class="d">للتشغيل المحلي بدون دومين — يثبت وجود الموظف داخل المكتب تلقائياً</div></div>
        <label class="switch"><input type="checkbox" id="st-wifi" ${s.allow_local_wifi_checkin !== false ? 'checked' : ''}><span></span></label>
      </div>
    </section>

    <section class="card stack">
      <div class="card-h"><h2>${icon('clock')} مواعيد الدوام الرسمي والتأخير والانصراف</h2></div>
      <div class="form-grid two">
        <div class="field"><label>بداية الدوام الرسمي (التأخير بعدها)</label><input class="input ltr" type="time" id="st-start" value="${esc(s.work_start || '08:30')}"></div>
        <div class="field"><label>نهاية الدوام الرسمي (الانصراف المبكر قبلها)</label><input class="input ltr" type="time" id="st-end" value="${esc(s.work_end || '16:30')}"></div>
        <div class="field"><label>فترة السماح بعد بداية الدوام (بالدقائق)</label><input class="input ltr" type="number" id="st-grace" min="0" max="120" value="${Number(s.grace_minutes) || 0}"></div>
      </div>
    </section>

    <section class="card stack">
      <div class="card-h"><h2>${icon('bell')} قواعد تنبيهات المرشد والأهداف</h2></div>
      <div class="form-grid two">
        <div class="field"><label>تنبيه عدم الاتصال بالوسيط (أيام)</label><input class="input ltr" type="number" id="st-br" min="1" max="30" value="${s.broker_followup_days}"></div>
        <div class="field"><label>تنبيه عدم التواصل مع العميل (أيام)</label><input class="input ltr" type="number" id="st-cl" min="1" max="30" value="${s.client_followup_days}"></div>
        <div class="field"><label>تنبيه متابعة العرض المرسل (أيام)</label><input class="input ltr" type="number" id="st-of" min="1" max="30" value="${s.offer_followup_days}"></div>
        <div class="field"><label>هدف التواصل اليومي للموظف</label><input class="input ltr" type="number" id="st-tg" min="1" max="100" value="${s.daily_call_target}"></div>
        <div class="field"><label>هدف جهات الاتصال الجديدة يومياً</label><input class="input ltr" type="number" id="st-nc" min="1" max="50" value="${s.daily_new_contacts_target}"></div>
        <div class="field"><label>تنبيه عرض تمويل جديد بعد استلام التمويل (أيام)</label><input class="input ltr" type="number" id="st-rep" min="1" max="365" value="${s.repeat_financing_days || 90}"></div>
        <div class="field"><label>إعادة التواصل مع المنشآت غير الممولة / غير المكتملة (أيام)</label><input class="input ltr" type="number" id="st-reeng" min="1" max="365" value="${s.reengage_unfunded_days || 60}"></div>
      </div>
    </section>

    <button class="btn lg block" type="submit">${icon('check')} حفظ الإعدادات</button>
  </form>`;

  paintOffices();
  $('#st-cap', el).onclick = async () => {
    try {
      toast('جارٍ التقاط موقعك…');
      const loc = await getLocation();
      offices.push({ name: `المقر الرئيسي ${offices.length ? offices.length + 1 : ''}`.trim(), lat: loc.lat, lng: loc.lng, radius: 150 });
      paintOffices();
      toast('تم التقاط الموقع — اضغط "حفظ الإعدادات" لتفعيله');
    } catch (e) { fail(e); }
  };
  $('#st-manual', el).onclick = () => {
    sheet({
      title: 'إضافة موقع عمل يدوياً',
      body: `<form class="stack" id="mo-f">
        <div class="field"><label>اسم الموقع</label><input class="input" id="mo-n" value="المقر الرئيسي" required></div>
        <div class="form-grid two">
          <div class="field"><label>خط العرض (Latitude)</label><input class="input ltr" id="mo-lat" type="number" step="any" required placeholder="24.7136"></div>
          <div class="field"><label>خط الطول (Longitude)</label><input class="input ltr" id="mo-lng" type="number" step="any" required placeholder="46.6753"></div>
        </div>
        <div class="field"><label>نطاق السماح (بالمتر)</label><input class="input ltr" id="mo-r" type="number" value="150" min="30" max="5000"></div>
        <button class="btn block" type="submit">إضافة</button>
      </form>`,
      onMount: (sEl, close) => {
        $('#mo-f', sEl).onsubmit = (e) => {
          e.preventDefault();
          offices.push({ name: $('#mo-n', sEl).value, lat: Number($('#mo-lat', sEl).value), lng: Number($('#mo-lng', sEl).value), radius: Number($('#mo-r', sEl).value) || 150 });
          paintOffices(); close();
        };
      },
    });
  };
  $('#st-form', el).onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/admin/settings', {
        method: 'PUT',
        body: {
          offices, require_checkin: $('#st-req', el).checked,
          allow_local_wifi_checkin: $('#st-wifi', el).checked,
          work_start: $('#st-start', el).value, work_end: $('#st-end', el).value, grace_minutes: $('#st-grace', el).value,
          broker_followup_days: $('#st-br', el).value, client_followup_days: $('#st-cl', el).value,
          offer_followup_days: $('#st-of', el).value, repeat_financing_days: $('#st-rep', el).value,
          reengage_unfunded_days: $('#st-reeng', el).value,
          daily_call_target: $('#st-tg', el).value, daily_new_contacts_target: $('#st-nc', el).value,
        },
      });
      toast('تم حفظ الإعدادات بنجاح');
    } catch (err) { fail(err); }
  };
}

export async function renderAnnouncements(el) {
  setTitle('التعاميم والرسائل الفورية', 'يظهر التعميم فوراً على شاشة الموظف');
  const [{ rows }, { rows: users }] = await Promise.all([api('/admin/announcements'), api('/admin/users')]);
  const emps = users.filter((u) => u.role === 'employee' && u.active && u.approval_status === 'approved');

  el.innerHTML = `<div class="stack">
    <form class="card stack" id="an-form">
      <div class="card-h"><h2>${icon('bell')} إرسال تعميم فوري جديد</h2></div>
      <div class="form-grid two">
        <div class="field"><label>المستهدفون</label>
          <select class="input" id="an-target">
            <option value="">جميع الموظفين (${emps.length})</option>
            ${emps.map((u) => `<option value="${u.id}">موظف محدد: ${esc(u.full_name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>الأهمية</label>
          <div class="seg" id="an-pri">
            <button type="button" data-v="normal" class="on">تعميم عادي</button>
            <button type="button" data-v="urgent">عاجل ومهم</button>
          </div>
        </div>
      </div>
      <div class="field"><label>عنوان التعميم *</label>
        <input class="input" id="an-title" required placeholder="مثلاً: تحديث عاجل في شروط التمويل / توجيه لليوم">
      </div>
      <div class="field"><label>نص التعميم *</label>
        <textarea class="input" id="an-body" required placeholder="اكتب التعميم أو التوجيه بوضوح… سيظهر فوراً في نافذة بارزة على شاشة الموظف."></textarea>
      </div>
      <button class="btn lg block" type="submit" id="an-send">${icon('send')} إرسال الآن</button>
    </form>

    <div class="section-title">التعاميم المرسلة (${rows.length})</div>
    ${rows.length ? rows.map((a) => `
      <section class="card stack" style="gap:8px">
        <div class="spread">
          <div class="row wrap" style="gap:6px">
            <strong>${esc(a.title)}</strong>
            ${a.priority === 'urgent' ? '<span class="badge danger">عاجل</span>' : '<span class="badge aqua">تعميم</span>'}
            <span class="badge ${a.target_user_id ? 'navy' : ''}">${a.target_user_id ? `خاص بـ: ${esc(a.target_name || 'موظف')}` : 'للجميع'}</span>
          </div>
          <button class="iconbtn" data-del-an="${a.id}" title="حذف">${icon('trash', 'sm')}</button>
        </div>
        <p class="small" style="white-space:pre-wrap">${esc(a.body)}</p>
        <div class="spread xs muted">
          <span>${fmtDT(a.created_at)}</span>
          <span class="badge ${a.readers.length >= a.target_count && a.target_count > 0 ? 'ok' : ''}">اطّلع عليه: ${a.readers.length} / ${a.target_count}</span>
        </div>
        ${a.readers.length ? `<div class="xs muted">قرأه: ${a.readers.map((r) => `${esc(r.full_name)} (${fmtTime(r.read_at)})`).join(' · ')}</div>` : ''}
      </section>`).join('') : `<div class="card">${empty('bell', 'لم ترسل أي تعميم بعد', 'أرسل أول تعميم وسيظهر فوراً على شاشة الموظفين')}</div>`}
  </div>`;

  let priority = 'normal';
  $$('#an-pri button', el).forEach((b) => { b.onclick = () => { priority = b.dataset.v; $$('#an-pri button', el).forEach((x) => x.classList.toggle('on', x === b)); }; });
  $('#an-form', el).onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#an-send', el); btn.disabled = true;
    try {
      await api('/admin/announcements', {
        method: 'POST',
        body: { title: $('#an-title', el).value, body: $('#an-body', el).value, priority, target_user_id: $('#an-target', el).value || null },
      });
      toast('تم إرسال التعميم فوراً');
      renderAnnouncements(el);
    } catch (err) { fail(err); btn.disabled = false; }
  };
  $$('[data-del-an]', el).forEach((b) => {
    b.onclick = async () => {
      try { await api(`/admin/announcements/${b.dataset.delAn}`, { method: 'DELETE' }); toast('تم حذف التعميم'); renderAnnouncements(el); } catch (err) { fail(err); }
    };
  });
}

export async function renderEstablishments(el) {
  setTitle('قسم المنشآت المسجلة', 'كل منشأة يسجلها الموظفون تلقائياً (الاسم والجوال وسبب عدم الإكمال)');
  let qStr = '';
  let empId = '';
  const srcLabel = { contact: 'جهات الاتصال', deal: 'المعاملات', recommend: 'أداة الترشيح' };

  const load = async () => {
    const qs = new URLSearchParams();
    if (qStr.trim()) qs.set('q', qStr.trim());
    if (empId) qs.set('employee', empId);
    const d = await api(`/admin/establishments${qs.toString() ? '?' + qs : ''}`);
    const csvQs = new URLSearchParams(qs); csvQs.set('format', 'csv');

    el.innerHTML = `<div class="stack">
      <div class="spread wrap" style="gap:8px">
        <button class="btn ghost sm" id="es-back">${icon('right', 'sm')} رجوع</button>
        <div class="row wrap" style="gap:6px">
          <button class="btn outline sm" id="es-copy">${icon('copy', 'sm')} نسخ الأسماء والأرقام</button>
          <a class="btn ok sm" href="/api/admin/establishments?${csvQs}">${icon('download', 'sm')} تصدير Excel (CSV)</a>
        </div>
      </div>

      <section class="card row wrap" style="gap:10px">
        <div class="field grow">
          <label>بحث بالاسم أو الجوال أو السبب</label>
          <input class="input" id="es-q" value="${esc(qStr)}" placeholder="ابحث باسم المنشأة، العميل، الجوال، أو سبب عدم الإكمال…">
        </div>
        <div class="field" style="min-width:180px">
          <label>تصفية حسب الموظف المسجّل</label>
          <select class="input" id="es-emp">
            <option value="">كل الموظفين</option>
            ${(d.employees || []).map((u) => `<option value="${u.id}" ${String(u.id) === String(empId) ? 'selected' : ''}>${esc(u.full_name)}</option>`).join('')}
          </select>
        </div>
      </section>

      <section class="card">
        <div class="card-h">
          <h2>${icon('briefcase')} المنشآت (${d.rows.length})</h2>
          <span class="xs muted">تُضاف تلقائياً فور تسجيل أي منشأة جديدة من الموظفين</span>
        </div>
        ${d.rows.length ? `<div class="table-wrap"><table class="t">
          <thead><tr><th>اسم المنشأة</th><th>رقم الجوال</th><th>سبب عدم إكمال الملف</th><th>سجّلها الموظف</th><th>تاريخ التسجيل</th><th>إجراء</th></tr></thead>
          <tbody>${d.rows.map((r) => `<tr>
            <td>
              <b>${esc(r.name)}</b>
              ${r.owner_name ? `<div class="xs muted">${esc(r.owner_name)}</div>` : ''}
              ${r.city ? `<div class="xs muted">${esc(r.city)}</div>` : ''}
            </td>
            <td class="ltr">${r.phone ? `<b>${esc(r.phone)}</b>` : '<span class="muted">—</span>'}</td>
            <td class="xs">${r.incomplete_reason ? `<span class="badge warn">${esc(r.incomplete_reason)}</span>` : '<span class="muted">—</span>'}</td>
            <td class="small">${esc(r.registered_by_name || '—')}<div class="xs muted">${srcLabel[r.source] || r.source}</div></td>
            <td class="xs muted">${fmtDT(r.created_at)}</td>
            <td>
              <div class="row" style="gap:4px">
                ${r.phone ? `<a class="iconbtn call" href="${telLink(r.phone)}" title="اتصال">${icon('phone', 'sm')}</a>` : ''}
                ${r.phone ? `<a class="iconbtn wa" target="_blank" rel="noopener" href="${waLink(r.phone)}" title="واتساب">${icon('wa', 'sm')}</a>` : ''}
                ${r.deal_id ? `<a class="btn ghost sm" href="#/deal/${r.deal_id}">المعاملة</a>` : r.contact_id ? `<a class="btn ghost sm" href="#/contact/${r.contact_id}">الملف</a>` : ''}
                <button class="iconbtn" style="color:var(--danger)" data-del-es="${r.id}" title="حذف">${icon('trash', 'sm')}</button>
              </div>
            </td>
          </tr>`).join('')}</tbody>
        </table></div>` : empty('briefcase', 'لا توجد منشآت مسجلة بعد', 'فور تسجيل أي موظف لمنشأة جديدة ستظهر هنا مباشرة بالاسم والجوال')}
      </section>
    </div>`;

    $('#es-back', el).onclick = () => go('#/admin');
    $('#es-copy', el).onclick = () => {
      if (!d.rows.length) return toast('لا توجد بيانات للنسخ', 'err');
      const txt = d.rows.map((r, i) => `${i + 1}. ${r.name}${r.phone ? ' — ' + r.phone : ''}${r.incomplete_reason ? ' (' + r.incomplete_reason + ')' : ''}`).join('\n');
      copyText(txt);
    };
    let tmr;
    $('#es-q', el).oninput = (e) => { qStr = e.target.value; clearTimeout(tmr); tmr = setTimeout(load, 260); };
    $('#es-emp', el).onchange = (e) => { empId = e.target.value; load(); };
    $$('[data-del-es]', el).forEach((b) => {
      b.onclick = async () => {
        if (!await confirmBox('حذف هذه المنشأة من كشف المنشآت؟', 'حذف', true)) return;
        try { await api(`/admin/establishments/${b.dataset.delEs}`, { method: 'DELETE' }); toast('تم الحذف'); load(); } catch (err) { fail(err); }
      };
    });
  };
  await load();
}

// ===== شاشة يومي (الحضور والانصراف، خطة اليوم، التقرير اليومي) =====
import { state, api, icon, esc, toast, fail, $, $$, sheet, fmtTime, fmtDateLong, getLocation, INTER, OUTCOMES, localDate, parseHHMM, nowMinsRiyadh, formatDurationAr, fmtClockAr } from './core.js';
import { setTitle, refreshMe } from './app.js';

export async function renderDaily(el) {
  setTitle('يومي', fmtDateLong(state.today || localDate(0)));
  const [tasksData, repData] = await Promise.all([api('/tasks'), api('/reports/today')]);
  const att = state.attendance;
  const rep = repData.report;
  const s = repData.stats;
  const ws = fmtClockAr(state.settings?.work_start, '08:30');
  const we = fmtClockAr(state.settings?.work_end, '16:30');
  const endMins = parseHHMM(state.settings?.work_end, '16:30');
  const remainingMins = Math.max(0, endMins - nowMinsRiyadh());

  el.innerHTML = `<div class="stack">
    <section class="card">
      <div class="card-h">
        <h2>${icon('pin')} الحضور والانصراف</h2>
        ${att?.check_in_at ? (att.check_out_at ? '<span class="badge ok">تم الانصراف</span>' : '<span class="badge aqua">على رأس العمل</span>') : '<span class="badge warn">لم يسجل حضور</span>'}
      </div>
      <div class="xs muted" style="margin-bottom:10px">مواعيد الدوام الرسمي: من <b>${ws}</b> إلى <b>${we}</b></div>
      ${att?.late_minutes > 0 ? `<div class="banner" style="background:var(--danger-50);color:var(--danger);margin-bottom:10px">${icon('alert', 'sm')}<span>لقد تأخرت اليوم مدة <b>${formatDurationAr(att.late_minutes)}</b> عن موعد بداية الدوام (${ws}).</span></div>` : ''}
      ${att?.early_leave_minutes > 0 ? `<div class="banner" style="background:var(--warn-50,#fff7ed);color:var(--warn);margin-bottom:10px">${icon('clock', 'sm')}<span>انصرفت مبكراً قبل نهاية الدوام بمدة <b>${formatDurationAr(att.early_leave_minutes)}</b> — سيتم خصم الساعات التي لم تداومها.</span></div>` : ''}
      ${att?.check_in_at && !att.check_out_at && remainingMins > 0 ? `<div class="banner info" style="margin-bottom:10px">${icon('clock', 'sm')}<span>متبقي على انتهاء الدوام: <b>${formatDurationAr(remainingMins)}</b> (حتى ${we}).</span></div>` : ''}
      <div class="grid two" style="gap:10px;margin-bottom:12px">
        <div class="kpi" style="background:var(--silver-50)"><div class="l">وقت الحضور</div><div class="v">${fmtTime(att?.check_in_at)}</div><div class="xs muted">${att?.late_minutes > 0 ? `متأخر ${formatDurationAr(att.late_minutes)}` : esc(att?.check_in_office || (att?.check_in_at ? 'في الموعد' : '—'))}</div></div>
        <div class="kpi" style="background:var(--silver-50)"><div class="l">وقت الانصراف</div><div class="v">${fmtTime(att?.check_out_at)}</div><div class="xs muted">${att?.early_leave_minutes > 0 ? `مبكر ${formatDurationAr(att.early_leave_minutes)}` : esc(att?.check_out_office || '—')}</div></div>
      </div>
      <div class="row wrap">
        ${!att?.check_in_at ? `<button class="btn ok grow" id="dy-in">${icon('pin', 'sm')} تسجيل الحضور بالموقع</button>` : ''}
        ${att?.check_in_at && !att.check_out_at ? `<button class="btn navy grow" id="dy-out">${icon('logout', 'sm')} تسجيل الانصراف بالموقع</button>` : ''}
        <a class="btn ghost sm" href="#/attendance">سجل حضوري</a>
      </div>
      <p class="xs muted" id="dy-loc-msg" style="margin-top:8px"></p>
    </section>

    <section class="card">
      <div class="card-h">
        <h2>${icon('calendar')} خطة اليوم — ماذا ستفعل اليوم؟</h2>
        <div class="row" style="gap:6px">
          <button type="button" class="btn outline sm" id="dy-gen-tasks">${icon('spark', 'sm')} توليد مهام من المرشد</button>
          <span class="badge">${s.tasksDone} / ${s.tasksTotal}</span>
        </div>
      </div>
      <form class="row" id="dy-add-task" style="margin-bottom:12px">
        <input class="input grow" id="dy-task-in" placeholder="أضف مهمة لليوم (مثلاً: الاتصال بـ 5 وسطاء)…" required>
        <button class="btn" type="submit">${icon('plus', 'sm')} إضافة</button>
      </form>
      <div id="dy-tasks">
        ${tasksData.rows.length ? tasksData.rows.map((t) => `
          <div class="task ${t.done ? 'done' : ''}">
            <button class="check ${t.done ? 'on' : ''}" data-tk="${t.id}" data-done="${t.done}">${icon('check', 'sm')}</button>
            <div class="tt">${esc(t.title)}${t.source === 'mentor' ? ' <span class="badge aqua" style="font-size:.66rem">المرشد</span>' : ''}</div>
            <button class="iconbtn" data-del-tk="${t.id}" title="حذف">${icon('trash', 'sm')}</button>
          </div>`).join('') : '<p class="small muted">ابدأ بكتابة مهامك أو اضغط "توليد مهام من المرشد" ليجهزها لك تلقائياً.</p>'}
      </div>
    </section>

    <section class="card">
      <div class="card-h">
        <h2>${icon('file')} التقرير اليومي — ماذا فعلت وماذا ستفعل؟</h2>
        ${rep ? '<span class="badge ok">تم الحفظ</span>' : '<span class="badge warn">لم يُكتب بعد</span>'}
      </div>

      <div class="kpis" style="margin-bottom:14px">
        <div class="kpi" style="background:var(--silver-50)"><div class="l">إجمالي التواصل</div><div class="v num">${s.touches}</div></div>
        <div class="kpi" style="background:var(--silver-50)"><div class="l">مكالمات</div><div class="v num">${s.calls}</div></div>
        <div class="kpi" style="background:var(--silver-50)"><div class="l">عروض</div><div class="v num">${s.offers}</div></div>
        <div class="kpi" style="background:var(--silver-50)"><div class="l">جهات جديدة</div><div class="v num">${s.newContacts}</div></div>
      </div>

      ${repData.log.length ? `<details style="margin-bottom:12px;background:var(--silver-50);padding:10px 12px;border-radius:12px">
        <summary class="small" style="cursor:pointer;font-weight:600">ملخص تفاعلاتك اليوم تلقائياً (${repData.log.length})</summary>
        <div class="stack" style="gap:4px;margin-top:8px">
          ${repData.log.map((l) => `<div class="xs">• <b>${esc(l.name)}</b>: ${INTER[l.type] || l.type}${l.outcome ? ` (${OUTCOMES[l.outcome] || l.outcome})` : ''}${l.notes ? ` — ${esc(l.notes)}` : ''}</div>`).join('')}
        </div>
      </details>` : ''}

      <form class="stack" id="dy-rep-form">
        <div class="field"><label>ماذا أنجزت اليوم؟</label>
          <textarea class="input" id="dy-done" placeholder="ملخص أهم المكالمات، العملاء المهتمين، العروض المرسلة…">${esc(rep?.done_text || '')}</textarea>
        </div>
        <div class="field"><label>ماذا ستفعل غداً؟ (كل سطر يصبح مهمة للغد)</label>
          <textarea class="input" id="dy-plan" placeholder="الاتصال بالوسيط فلان\nإرسال عرض لمؤسسة …\nتصميم إعلان ونشره">${esc(rep?.plan_text || '')}</textarea>
        </div>
        <div class="field"><label>تحديات أو ملاحظات للمدير (اختياري)</label>
          <textarea class="input" id="dy-chal" style="min-height:66px" placeholder="أي عائق أو طلب دعم…">${esc(rep?.challenges || '')}</textarea>
        </div>
        <div class="toggle-row" style="padding:4px 0">
          <div><div class="t">تحويل خطة الغد إلى مهام تلقائياً</div><div class="d">تظهر لك غداً صباحاً في قائمة المهام</div></div>
          <label class="switch"><input type="checkbox" id="dy-to-tasks" checked><span></span></label>
        </div>
        <button class="btn lg block" type="submit">${icon('check')} حفظ التقرير اليومي</button>
      </form>
    </section>
  </div>`;

  const doGeo = async (endpoint, btn, okMsg) => {
    const msg = $('#dy-loc-msg', el);
    btn.disabled = true; msg.textContent = 'جارٍ تحديد موقعك…';
    try {
      const loc = await getLocation();
      const r = await api(endpoint, { method: 'POST', body: loc });
      state.attendance = r.attendance;
      await refreshMe();
      if (r.notice) {
        sheet({
          title: r.late_minutes > 0 ? 'ملاحظة تأخير عن الدوام' : 'تنبيه انصراف مبكر',
          body: `<div class="stack" style="text-align:center">
            <div class="badge danger" style="align-self:center;font-size:.95rem;padding:6px 14px">${r.late_minutes > 0 ? `تأخير ${esc(r.late_text)}` : `انصراف مبكر ${esc(r.early_leave_text)}`}</div>
            <p style="font-size:1rem;line-height:1.8;font-weight:600;color:var(--navy-900)">${esc(r.notice)}</p>
            <button class="btn lg block" data-close>${icon('check')} حسناً</button>
          </div>`,
        });
      } else {
        toast(okMsg);
      }
      renderDaily(el);
    } catch (e) { msg.textContent = e.message; msg.style.color = 'var(--danger)'; btn.disabled = false; }
  };
  if ($('#dy-in', el)) $('#dy-in', el).onclick = (e) => doGeo('/attendance/check-in', e.currentTarget, 'تم تسجيل حضورك في الموعد — يوم موفق!');
  if ($('#dy-out', el)) {
    $('#dy-out', el).onclick = (e) => {
      const btn = e.currentTarget;
      const rem = Math.max(0, parseHHMM(state.settings?.work_end, '16:30') - nowMinsRiyadh());
      if (rem > 0) {
        const remText = formatDurationAr(rem);
        sheet({
          title: 'تنبيه قبل الانصراف المبكر',
          body: `<div class="stack" style="text-align:center">
            <div class="badge danger" style="align-self:center;font-size:.95rem;padding:6px 14px">متبقي على انتهاء الدوام: ${esc(remText)}</div>
            <p style="font-size:1rem;line-height:1.8;font-weight:700;color:var(--navy-900)">متبقي على انتهاء الدوام مدة ${esc(remText)} (ينتهي الدوام ${esc(we)}).</p>
            <div class="banner" style="background:var(--danger-50);color:var(--danger);text-align:right">
              ${icon('alert', 'sm')}
              <span><b>تنبيه مهم:</b> عند المغادرة قبل انتهاء الدوام سيتم خصم الساعات التي لم تداومها.</span>
            </div>
            <div class="row" style="gap:8px;margin-top:6px">
              <button class="btn danger grow" id="co-confirm">${icon('logout', 'sm')} تأكيد الانصراف المبكر</button>
              <button class="btn outline grow" data-close>إلغاء والبقاء</button>
            </div>
          </div>`,
          onMount: (sEl, close) => {
            $('#co-confirm', sEl).onclick = () => { close(); doGeo('/attendance/check-out', btn, 'تم تسجيل انصرافك'); };
          },
        });
      } else {
        doGeo('/attendance/check-out', btn, 'تم تسجيل انصرافك — يعطيك العافية!');
      }
    };
  }

  if ($('#dy-gen-tasks', el)) {
    $('#dy-gen-tasks', el).onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        const r = await api('/assistant/generate-tasks', { method: 'POST' });
        toast(r.createdCount ? `أضاف المرشد ${r.createdCount} مهام جديدة لخطتك` : 'مهامك محدثة بالفعل');
        renderDaily(el);
      } catch (err) { fail(err); btn.disabled = false; }
    };
  }
  $('#dy-add-task', el).onsubmit = async (e) => {
    e.preventDefault();
    const inp = $('#dy-task-in', el);
    try { await api('/tasks', { method: 'POST', body: { title: inp.value } }); inp.value = ''; renderDaily(el); } catch (err) { fail(err); }
  };
  $$('[data-tk]', el).forEach((b) => {
    b.onclick = async () => {
      try { await api(`/tasks/${b.dataset.tk}`, { method: 'PUT', body: { done: b.dataset.done !== '1' } }); renderDaily(el); } catch (err) { fail(err); }
    };
  });
  $$('[data-del-tk]', el).forEach((b) => {
    b.onclick = async () => { try { await api(`/tasks/${b.dataset.delTk}`, { method: 'DELETE' }); renderDaily(el); } catch (err) { fail(err); } };
  });
  $('#dy-rep-form', el).onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/reports', {
        method: 'POST',
        body: { done_text: $('#dy-done', el).value, plan_text: $('#dy-plan', el).value, challenges: $('#dy-chal', el).value, plan_to_tasks: $('#dy-to-tasks', el).checked },
      });
      toast('تم حفظ تقريرك اليومي');
      renderDaily(el);
    } catch (err) { fail(err); }
  };
}

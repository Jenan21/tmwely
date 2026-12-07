// ===== المزيد: دليل الجهات، الأفكار والإعلانات، سجل الحضور، التعاميم، التثبيت، كلمة المرور =====
import { state, api, icon, esc, toast, fail, $, $$, sheet, confirmBox, money, fmtDate, fmtTime, fmtDT, go, copyText, downloadFile, empty, formatDurationAr } from './core.js';
import { setTitle, logout, deferredInstall } from './app.js';
import { LOGO_SRC } from './brand.js';

export async function renderMore(el) {
  setTitle('المزيد', state.me.full_name);
  const isAdmin = state.me.role === 'admin';
  const rows = [
    ...(isAdmin ? [
      ['#/admin/deals', 'spark', 'توزيع المعاملات العشوائي العادل', 'إسناد تلقائي ومتابعة مهل 10 و7 أيام'],
      ['#/admin/establishments', 'briefcase', 'المنشآت المسجلة (الاسم والجوال)', 'كل منشأة يسجلها الموظفون تلقائياً مع بحث وتصدير Excel'],
      ['#/admin/announcements', 'bell', 'التعاميم والرسائل الفورية', 'إرسال تعميم للجميع أو لموظف محدد'],
      ['#/guide', 'book', 'إدارة جهات التمويل والشروط', 'إضافة جهة أو تعديل الشروط — يتحدث فوراً عند الموظفين والمرشد'],
      ['#/recommend', 'compass', 'أداة ترشيح الجهات التمويلية', 'ترشيح الجهة الأنسب لأي منشأة'],
      ['#/admin/attendance', 'pin', 'سجل الحضور والانصراف', 'متابعة وتصدير حضور الفريق'],
      ['#/admin/reports', 'file', 'التقارير اليومية للموظفين', 'ماذا أنجز كل موظف وماذا سيفعل'],
      ['#/admin/activity', 'activity', 'سجل النشاط المباشر', 'كل الحركات لحظة بلحظة'],
      ['#/admin/settings', 'sliders', 'إعدادات الموقع والدوام والتنبيهات', 'إحداثيات المكتب وساعات الدوام (8:30) وفترات المتابعة'],
    ] : [
      ['#/daily', 'calendar', 'يومي — الحضور والخطة والتقرير', 'تسجيل الحضور والانصراف وخطة وتقرير اليوم'],
      ['#/announcements', 'bell', 'التعاميم والتوجيهات', 'التعاميم المرسلة لك من المدير'],
      ['#/attendance', 'pin', 'سجل حضوري وانصرافي', 'مواعيدك المسجلة'],
      ['#/guide', 'book', 'دليل الجهات التمويلية', 'جدول الشروط والفوائد والمستندات الكامل'],
    ]),
    ['#/calculator', 'calc', 'حاسبة التمويل الاحترافية', 'احسب القسط أو المبلغ الصافي بيد العميل وإجمالي الفائدة'],
    ['#/tips', 'bulb', 'أفكار التسويق والإعلانات الجاهزة', 'نصائح وأفكار لرفع إنتاجيتك + قوالب نسخ'],
    ['#/install', 'phoneDev', 'تثبيت التطبيق على الجوال والكمبيوتر', 'أيقونة مستقلة على آيفون وأندرويد وويندوز وماك'],
    ['#/password', 'key', 'تغيير كلمة المرور', 'حماية حسابك'],
  ];

  el.innerHTML = `<div class="stack">
    <section class="card">
      <div class="row">
        <div class="initials company" style="width:52px;height:52px;font-size:1.2rem">${esc(state.me.full_name.trim()[0] || '؟')}</div>
        <div class="grow">
          <h2>${esc(state.me.full_name)}</h2>
          <div class="small muted">@${esc(state.me.username)} · ${isAdmin ? 'مدير النظام' : 'موظف مبيعات وتسويق'}</div>
        </div>
      </div>
    </section>

    <section class="card" style="padding:6px 14px">
      <div class="list">
        ${rows.map(([h, ic, t, s]) => `
          <a class="item clickable" href="${h}" style="color:inherit">
            <div class="ic info">${icon(ic, 'sm')}</div>
            <div class="body"><div class="t">${t}</div><div class="s">${s}</div></div>
            ${icon('left', 'sm')}
          </a>`).join('')}
      </div>
    </section>

    ${isAdmin ? `<button type="button" class="btn ok block" id="mr-dl-zip">${icon('download', 'sm')} تحميل ملفات التطبيق كاملة (jenan-pro-tmwely.zip)</button>` : ''}
    <button class="btn danger block" id="mr-out">${icon('logout', 'sm')} تسجيل الخروج</button>
  </div>`;
  if ($('#mr-dl-zip', el)) $('#mr-dl-zip', el).onclick = () => downloadFile('/api/admin/download-code', 'jenan-pro-tmwely.zip');
  $('#mr-out', el).onclick = logout;
}

export async function renderGuide(el) {
  const isAdmin = state.me.role === 'admin';
  setTitle(isAdmin ? 'إدارة جهات التمويل والشروط' : 'دليل الجهات التمويلية', isAdmin ? 'أي إضافة أو تعديل يظهر للموظفين ويتحدث في المرشد الإلكتروني فوراً' : 'المرجع السريع للشروط والمستندات');
  const { products, docTemplates } = await api(isAdmin ? '/products?all=1' : '/products');

  const ruleBadges = (p) => {
    const r = p.rules || {};
    const out = [];
    if (r.requirePOS) out.push('يشترط نقاط بيع');
    if (r.require24mReturns) out.push('إقرارات 24 شهراً');
    if (r.minTaxReturns > 0) out.push(`${r.minTaxReturns}+ إقرارات`);
    if (r.minRevenue > 0) out.push(`إيرادات ${(r.minRevenue / 1e6).toFixed(r.minRevenue % 1e6 ? 1 : 0)}M+`);
    if (r.rejectMultiPartner) out.push('مؤسسة / شخص واحد فقط');
    if (r.requireRajhiAccount) out.push('حساب الراجحي');
    if (r.maxDebtRatio > 0) out.push(`مديونية ≤ ${r.maxDebtRatio}%`);
    if (r.requireDeferredInvoices) out.push('فواتير آجل/مقاولات');
    if (r.requireProperty) out.push('رهن عقاري');
    return out;
  };

  el.innerHTML = `<div class="stack">
    <div class="spread wrap" style="gap:8px">
      <button class="btn ghost sm" id="gd-back">${icon('right', 'sm')} رجوع</button>
      ${isAdmin ? `<button class="btn sm" id="gd-add">${icon('plus', 'sm')} إضافة جهة تمويلية جديدة</button>` : ''}
    </div>

    ${isAdmin ? `<div class="banner info">${icon('spark', 'sm')}<span>أي <b>إضافة</b> أو <b>تعديل</b> على الشروط أو الفوائد أو المستندات هنا يظهر فوراً في دليل الموظفين، ويتحدث تلقائياً في <b>المرشد الإلكتروني (أداة الترشيح)</b> و<b>حاسبة التمويل</b> مع إشعار فوري للفريق.</span></div>` : ''}

    <section class="card">
      <div class="card-h"><h2>${icon('compass')} جدول المقارنة السريع (${products.length})</h2></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الجهة</th><th>المنتج</th><th>الفائدة</th><th>المدة</th><th>عمر المنشأة</th>${isAdmin ? '<th>الحالة</th>' : ''}</tr></thead>
          <tbody>
            ${products.map((p) => `<tr style="${p.active === false ? 'opacity:.55' : ''}">
              <td><b>${esc(p.entity)}</b></td>
              <td>${esc(p.product)}</td>
              <td><span class="badge navy">${esc(p.rateText)}</span></td>
              <td>${p.termMonths ? p.termMonths + ' شهراً' : 'حسب الجهة'}</td>
              <td class="small">${esc(p.age)}</td>
              ${isAdmin ? `<td><span class="badge ${p.active !== false ? 'ok' : 'danger'}">${p.active !== false ? 'مفعّلة' : 'موقوفة'}</span></td>` : ''}
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>

    ${products.map((p, idx) => `
      <section class="card stack" style="gap:8px;${p.active === false ? 'opacity:.65;border-style:dashed' : ''}">
        <div class="spread" style="align-items:flex-start;gap:8px">
          <div>
            <div class="row wrap" style="gap:6px">
              <h3>${esc(p.entity)}</h3>
              ${p.active === false ? '<span class="badge danger">موقوفة (مخفية عن الموظف والترشيح)</span>' : ''}
            </div>
            <div class="small" style="color:var(--aqua-700);font-weight:700">${esc(p.product)}</div>
          </div>
          <span class="badge navy">${esc(p.rateText)}</span>
        </div>
        <div class="row wrap xs muted" style="gap:10px">
          <span>المدة: <b>${p.termMonths ? p.termMonths + ' شهراً' : 'حسب الجهة'}</b></span>
          <span>عمر المنشأة: <b>${esc(p.age)}</b></span>
          ${p.maxAmount ? `<span>السقف: <b>${money(p.maxAmount)}</b></span>` : ''}
          ${p.adminFee > 0 ? `<span>رسوم إدارية: <b>${+(p.adminFee * 100).toFixed(2)}%</b></span>` : ''}
        </div>
        ${ruleBadges(p).length ? `<div class="row wrap" style="gap:5px">${ruleBadges(p).map((b) => `<span class="badge aqua">${esc(b)}</span>`).join('')}</div>` : ''}
        ${p.conditions.length ? `<div class="small muted"><b>الشروط الأساسية:</b> ${p.conditions.map(esc).join(' · ')}</div>` : ''}
        <details style="background:var(--silver-50);border:1px solid var(--line);border-radius:12px;padding:10px 12px">
          <summary style="cursor:pointer;font-weight:700;font-size:.88rem;color:var(--navy-900);display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span>المستندات المطلوبة (${p.docs.length} مستند)</span>
          </summary>
          <ol class="small" style="margin:10px 0 8px;padding-inline-start:20px;line-height:1.9">
            ${p.docs.map((d) => `<li>${esc(d)}</li>`).join('')}
          </ol>
          <button class="btn outline sm" data-cp-docs="${idx}">${icon('copy', 'sm')} نسخ قائمة المستندات للعميل</button>
        </details>
        ${isAdmin ? `<div class="row wrap" style="gap:6px;padding-top:4px;border-top:1px solid var(--line)">
          <button class="btn sm" data-edit-p="${esc(p.id)}">${icon('edit', 'sm')} تعديل الشروط والمستندات</button>
          <button class="btn outline sm" data-toggle-p="${esc(p.id)}" data-act="${p.active !== false ? '1' : '0'}">${p.active !== false ? 'إيقاف مؤقت' : 'إعادة تفعيل'}</button>
          <button class="btn ghost sm" style="color:var(--danger)" data-del-p="${esc(p.id)}">${icon('trash', 'sm')} حذف</button>
        </div>` : ''}
      </section>`).join('')}
  </div>`;

  $('#gd-back', el).onclick = () => go(isAdmin ? '#/admin' : '#/more');
  $$('[data-cp-docs]', el).forEach((b) => {
    b.onclick = () => {
      const p = products[Number(b.dataset.cpDocs)];
      const txt = `المستندات المطلوبة — ${p.entity} (${p.product}):\n` + p.docs.map((d, i) => `${i + 1}. ${d}`).join('\n');
      copyText(txt);
    };
  });

  if (!isAdmin) return;

  const openEditor = (p) => {
    const r = p?.rules || {};
    const defDocs = (p?.docs?.length ? p.docs : (docTemplates?.general || [])).join('\n');
    const defConds = (p?.conditions || []).join('\n');
    sheet({
      wide: true,
      title: p ? `تعديل جهة: ${p.entity}` : 'إضافة جهة تمويلية جديدة',
      body: `<form class="stack" id="pe-form">
        <div class="section-title" style="margin:0">1. البيانات الأساسية والفائدة</div>
        <div class="form-grid two">
          <div class="field"><label>اسم الجهة التمويلية *</label><input class="input" id="pe-ent" required value="${esc(p?.entity || '')}" placeholder="مثلاً: بنك البلاد / شركة التيسير"></div>
          <div class="field"><label>اسم المنتج التمويلي *</label><input class="input" id="pe-prod" required value="${esc(p?.product || '')}" placeholder="مثلاً: تمويل نقاط البيع / تمويل المنشآت"></div>
        </div>
        <div class="form-grid two">
          <div class="field"><label>نص الفائدة المعروض للموظف</label><input class="input" id="pe-rtxt" value="${esc(p?.rateText || '')}" placeholder="مثلاً: 11% سنوياً أو 14% + 2% رسوم"></div>
          <div class="field"><label>نسبة الفائدة السنوية (%) للحاسبة والترتيب</label><input class="input ltr" type="number" step="0.1" id="pe-rate" value="${p?.annualRate != null ? +(p.annualRate * 100).toFixed(2) : ''}" placeholder="مثلاً: 11"></div>
        </div>
        <div class="form-grid two">
          <div class="field"><label>الرسوم الإدارية (%)</label><input class="input ltr" type="number" step="0.1" id="pe-fee" value="${p?.adminFee ? +(p.adminFee * 100).toFixed(2) : 0}"></div>
          <div class="field"><label>مدة التمويل (بالأشهر)</label><input class="input ltr" type="number" id="pe-term" value="${p?.termMonths || ''}" placeholder="مثلاً: 36"></div>
        </div>
        <div class="form-grid two">
          <div class="field"><label>السقف الأعلى للتمويل (ريال — اختياري)</label><input class="input ltr" type="number" step="50000" id="pe-max" value="${p?.maxAmount || ''}" placeholder="اتركه فارغاً لغير محدود"></div>
          <div class="field"><label>نص عمر المنشأة المعروض في الدليل</label><input class="input" id="pe-age" value="${esc(p?.age || '')}" placeholder="يُولّد تلقائياً إن تُرك فارغاً"></div>
        </div>

        <hr class="divider">
        <div class="section-title" style="margin:0">2. قواعد المرشد الإلكتروني (أداة الترشيح التلقائي)</div>
        <div class="form-grid two">
          <div class="field"><label>أقل عمر للمنشأة السعودية (أشهر)</label><input class="input ltr" type="number" min="0" id="pe-ages" value="${r.minAgeSaudi ?? 24}"></div>
          <div class="field"><label>أقل عمر للاستثمار الأجنبي (أشهر)</label><input class="input ltr" type="number" min="0" id="pe-agef" value="${r.minAgeForeign ?? 24}"></div>
        </div>
        <div class="form-grid two">
          <div class="field"><label>الحد الأدنى للإيرادات السنوية (ريال)</label><input class="input ltr" type="number" min="0" step="100000" id="pe-rev" value="${r.minRevenue || 0}" placeholder="0 = لا يشترط"></div>
          <div class="field"><label>أقل عدد إقرارات ضريبية مطلوبة</label><input class="input ltr" type="number" min="0" id="pe-taxc" value="${r.minTaxReturns || 0}" placeholder="0 = لا يشترط"></div>
        </div>
        <div class="form-grid two">
          <div class="field"><label>أقصى نسبة مديونية من الإيرادات (%)</label><input class="input ltr" type="number" min="0" max="100" id="pe-debt" value="${r.maxDebtRatio || ''}" placeholder="مثلاً: 20 (فارغ = غير محدد)"></div>
          <div class="field"><label>سياسة وجود تمويل نقاط بيع قائم</label>
            <select class="input" id="pe-pospol">
              <option value="any" ${(r.posFinancingPolicy || 'any') === 'any' ? 'selected' : ''}>غير مؤثر / يقبل</option>
              <option value="none" ${r.posFinancingPolicy === 'none' ? 'selected' : ''}>يشترط عدم وجود تمويل نقاط بيع قائم</option>
              <option value="rajhi_settlement" ${r.posFinancingPolicy === 'rajhi_settlement' ? 'selected' : ''}>لا يقبل قائماً إلا سداد مديونية الراجحي</option>
              <option value="rajhi_extra" ${r.posFinancingPolicy === 'rajhi_extra' ? 'selected' : ''}>يقبل عميل نقاط الراجحي كتمويل إضافي</option>
              <option value="sub_cr_ok" ${r.posFinancingPolicy === 'sub_cr_ok' ? 'selected' : ''}>يقبل عند توفر سجل فرعي غير مموّل</option>
            </select>
          </div>
        </div>

        <div class="grid two" style="gap:8px;background:var(--silver-50);padding:10px 12px;border-radius:12px">
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-rpos" ${r.requirePOS ? 'checked' : ''}><span>يشترط وجود نقاط بيع (POS)</span></label>
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-r24" ${r.require24mReturns ? 'checked' : ''}><span>يشترط إقرارات وسداد 24 شهراً</span></label>
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-nmp" ${r.rejectMultiPartner ? 'checked' : ''}><span>مؤسسات وشركة شخص واحد فقط</span></label>
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-rraj" ${r.requireRajhiAccount ? 'checked' : ''}><span>يشترط حساب بنكي بالراجحي</span></label>
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-rinv" ${r.requireDeferredInvoices ? 'checked' : ''}><span>منتج فواتير آجل / مقاولات</span></label>
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-rcon" ${r.requireContractAssignment ? 'checked' : ''}><span>يشترط التنازل عن العقد</span></label>
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-rprop" ${r.requireProperty ? 'checked' : ''}><span>منتج رهن عقاري (يشترط عقار)</span></label>
          <label class="row small" style="cursor:pointer;gap:6px"><input type="checkbox" id="pe-fdoc" ${r.autoForeignDoc !== false ? 'checked' : ''}><span>إضافة الترخيص الاستثماري للأجنبي تلقائياً</span></label>
        </div>

        <hr class="divider">
        <div class="section-title" style="margin:0">3. الشروط والمستندات المطلوبة</div>
        <div class="field"><label>الشروط الأساسية المعروضة للموظف (سطر لكل شرط)</label>
          <textarea class="input" id="pe-conds" style="min-height:76px" placeholder="اكتب كل شرط في سطر مستقل…">${esc(defConds)}</textarea>
        </div>
        <div class="field">
          <div class="spread">
            <label>المستندات المطلوبة (سطر لكل مستند)</label>
            <div class="row" style="gap:4px">
              <button type="button" class="chip" data-tpl="general">قالب عام</button>
              <button type="button" class="chip" data-tpl="rajhi_pos">قالب نقاط بيع</button>
              <button type="button" class="chip" data-tpl="rajhi_tax">قالب إقرارات</button>
            </div>
          </div>
          <textarea class="input" id="pe-docs" style="min-height:115px">${esc(defDocs)}</textarea>
        </div>

        <div class="toggle-row" style="padding:6px 0">
          <div><div class="t">إرسال إشعار فوري لجميع الموظفين بهذا التحديث</div><div class="d">تظهر نافذة التحديث على شاشات الموظفين ويتحدث المرشد الإلكتروني فوراً</div></div>
          <label class="switch"><input type="checkbox" id="pe-notify" checked><span></span></label>
        </div>

        <button class="btn lg block" type="submit" id="pe-save">${icon('check')} ${p ? 'حفظ التعديلات وتحديث المرشد الإلكتروني' : 'إضافة الجهة وتحديث المرشد الإلكتروني'}</button>
      </form>`,
      onMount: (sEl, close) => {
        $$('[data-tpl]', sEl).forEach((b) => {
          b.onclick = () => {
            const list = docTemplates?.[b.dataset.tpl] || [];
            if (list.length) $('#pe-docs', sEl).value = list.join('\n');
          };
        });
        $('#pe-form', sEl).onsubmit = async (e) => {
          e.preventDefault();
          const btn = $('#pe-save', sEl); btn.disabled = true;
          try {
            const payload = {
              entity: $('#pe-ent', sEl).value,
              product: $('#pe-prod', sEl).value,
              rateText: $('#pe-rtxt', sEl).value,
              annualRate: $('#pe-rate', sEl).value === '' ? null : Number($('#pe-rate', sEl).value),
              adminFee: $('#pe-fee', sEl).value === '' ? 0 : Number($('#pe-fee', sEl).value),
              termMonths: $('#pe-term', sEl).value === '' ? null : Number($('#pe-term', sEl).value),
              maxAmount: $('#pe-max', sEl).value === '' ? null : Number($('#pe-max', sEl).value),
              age: $('#pe-age', sEl).value,
              conditions: $('#pe-conds', sEl).value,
              docs: $('#pe-docs', sEl).value,
              notify: $('#pe-notify', sEl).checked,
              rules: {
                ...(p?.rules || {}),
                minAgeSaudi: Number($('#pe-ages', sEl).value) || 0,
                minAgeForeign: Number($('#pe-agef', sEl).value) || 0,
                minRevenue: Number($('#pe-rev', sEl).value) || 0,
                minTaxReturns: Number($('#pe-taxc', sEl).value) || 0,
                maxDebtRatio: $('#pe-debt', sEl).value === '' ? null : Number($('#pe-debt', sEl).value),
                posFinancingPolicy: $('#pe-pospol', sEl).value,
                requirePOS: $('#pe-rpos', sEl).checked,
                require24mReturns: $('#pe-r24', sEl).checked,
                rejectMultiPartner: $('#pe-nmp', sEl).checked,
                requireRajhiAccount: $('#pe-rraj', sEl).checked,
                requireDeferredInvoices: $('#pe-rinv', sEl).checked,
                requireContractAssignment: $('#pe-rcon', sEl).checked,
                requireProperty: $('#pe-rprop', sEl).checked,
                autoForeignDoc: $('#pe-fdoc', sEl).checked,
              },
            };
            if (p) await api(`/admin/products/${encodeURIComponent(p.id)}`, { method: 'PUT', body: payload });
            else await api('/admin/products', { method: 'POST', body: payload });
            toast(p ? 'تم حفظ التعديلات وتحديث الدليل والمرشد الإلكتروني!' : 'تمت إضافة الجهة وتحديث الدليل والمرشد الإلكتروني!');
            close();
            renderGuide(el);
          } catch (err) { fail(err); btn.disabled = false; }
        };
      },
    });
  };

  $('#gd-add', el).onclick = () => openEditor(null);
  $$('[data-edit-p]', el).forEach((b) => { b.onclick = () => openEditor(products.find((x) => x.id === b.dataset.editP)); });
  $$('[data-toggle-p]', el).forEach((b) => {
    b.onclick = async () => {
      const nextActive = b.dataset.act !== '1';
      try {
        await api(`/admin/products/${encodeURIComponent(b.dataset.toggleP)}`, { method: 'PUT', body: { active: nextActive, notify: true } });
        toast(nextActive ? 'تمت إعادة تفعيل الجهة في الدليل والمرشد' : 'تم إيقاف الجهة مؤقتاً');
        renderGuide(el);
      } catch (err) { fail(err); }
    };
  });
  $$('[data-del-p]', el).forEach((b) => {
    b.onclick = async () => {
      const target = products.find((x) => x.id === b.dataset.delP);
      if (!await confirmBox(`حذف "${target?.entity} — ${target?.product}" نهائياً من الدليل والمرشد الإلكتروني؟`, 'حذف نهائي', true)) return;
      try {
        await api(`/admin/products/${encodeURIComponent(b.dataset.delP)}?notify=1`, { method: 'DELETE' });
        toast('تم حذف الجهة وتحديث المرشد الإلكتروني');
        renderGuide(el);
      } catch (err) { fail(err); }
    };
  });
}

export async function renderTips(el) {
  setTitle('أفكار التسويق والإعلانات', 'أفكار عملية لرفع مبيعاتك يومياً');
  const { tips, ideas, adTemplates } = await api('/tips');
  el.innerHTML = `<div class="stack">
    <button class="btn ghost sm" style="align-self:flex-start" id="tp-back">${icon('right', 'sm')} رجوع</button>

    <section class="card">
      <div class="card-h"><h2>${icon('copy')} إعلانات ورسائل جاهزة للنسخ والنشر</h2></div>
      <div class="stack" style="gap:10px">
        ${(adTemplates || []).map((a, i) => `
          <div class="card flat" style="background:var(--silver-50)">
            <div class="spread" style="margin-bottom:8px">
              <span class="badge aqua">${esc(a.channel)}</span>
              <button class="btn sm" data-cp-ad="${i}">${icon('copy', 'sm')} نسخ</button>
            </div>
            <pre style="margin:0;white-space:pre-wrap;font-family:inherit;font-size:.88rem;line-height:1.7">${esc(a.text)}</pre>
          </div>`).join('')}
      </div>
    </section>

    <section class="card">
      <div class="card-h"><h2>${icon('spark')} أفكار لتنتج أكثر وأكثر</h2></div>
      <div class="list">
        ${ideas.map((id) => `
          <div class="item">
            <div class="ic info">${icon('bulb', 'sm')}</div>
            <div class="body"><div class="t">${esc(id.title)}</div><div class="s">${esc(id.text)}</div></div>
            <button class="btn outline sm" data-add-t="${esc(id.title)}">+ مهمة</button>
          </div>`).join('')}
      </div>
    </section>

    <section class="card">
      <div class="card-h"><h2>${icon('star')} نصائح ذهبية في المبيعات والمتابعة</h2></div>
      <div class="list">
        ${tips.map((t) => `<div class="item"><span class="badge aqua">${esc(t.cat)}</span><div class="body"><div class="s" style="color:var(--ink)">${esc(t.text)}</div></div></div>`).join('')}
      </div>
    </section>
  </div>`;
  $('#tp-back', el).onclick = () => go('#/more');
  $$('[data-cp-ad]', el).forEach((b) => { b.onclick = () => copyText(adTemplates[Number(b.dataset.cpAd)].text); });
  $$('[data-add-t]', el).forEach((b) => {
    b.onclick = async () => {
      try { await api('/tasks', { method: 'POST', body: { title: b.dataset.addT, source: 'idea' } }); toast('أُضيفت الفكرة إلى مهامك اليوم'); } catch (e) { fail(e); }
    };
  });
}

export async function renderMyAttendance(el) {
  setTitle('سجل حضوري', 'آخر 60 يوماً');
  const { rows } = await api('/attendance/mine');
  el.innerHTML = `<div class="stack">
    <button class="btn ghost sm" style="align-self:flex-start" id="ma-back">${icon('right', 'sm')} رجوع</button>
    <section class="card">
      ${rows.length ? `<div class="table-wrap"><table class="t">
        <thead><tr><th>التاريخ</th><th>الحضور</th><th>التأخير</th><th>الانصراف</th><th>انصراف مبكر</th><th>الموقع</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td>${fmtDate(r.date)}</td>
          <td>${fmtTime(r.check_in_at)}</td>
          <td>${r.late_minutes > 0 ? `<span class="badge danger">${formatDurationAr(r.late_minutes)}</span>` : '<span class="badge ok">في الموعد</span>'}</td>
          <td>${fmtTime(r.check_out_at)}</td>
          <td>${r.early_leave_minutes > 0 ? `<span class="badge warn">${formatDurationAr(r.early_leave_minutes)}</span>` : '—'}</td>
          <td>${esc(r.check_in_office || '—')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : empty('pin', 'لا يوجد سجل حضور بعد')}
    </section>
  </div>`;
  $('#ma-back', el).onclick = () => go('#/more');
}

export async function renderPassword(el) {
  setTitle('تغيير كلمة المرور', '');
  el.innerHTML = `<div class="stack">
    <button class="btn ghost sm" style="align-self:flex-start" id="pw-back">${icon('right', 'sm')} رجوع</button>
    <form class="card stack" id="pw-form" style="max-width:460px">
      <div class="field"><label>كلمة المرور الحالية</label><input class="input ltr" id="pw-cur" type="password" required></div>
      <div class="field"><label>كلمة المرور الجديدة (6 أحرف فأكثر)</label><input class="input ltr" id="pw-new" type="password" minlength="6" required></div>
      <div class="field"><label>تأكيد كلمة المرور الجديدة</label><input class="input ltr" id="pw-cfm" type="password" minlength="6" required></div>
      <button class="btn lg block" type="submit">${icon('key', 'sm')} حفظ كلمة المرور</button>
    </form>
  </div>`;
  $('#pw-back', el).onclick = () => go('#/more');
  $('#pw-form', el).onsubmit = async (e) => {
    e.preventDefault();
    if ($('#pw-new', el).value !== $('#pw-cfm', el).value) return toast('كلمة المرور الجديدة غير متطابقة', 'err');
    try {
      await api('/me/password', { method: 'POST', body: { current: $('#pw-cur', el).value, next: $('#pw-new', el).value } });
      state.me.must_change_password = false;
      toast('تم تغيير كلمة المرور بنجاح');
      go('#/more');
    } catch (err) { fail(err); }
  };
}

export async function renderInstall(el) {
  setTitle('تثبيت تطبيق جنان برو', 'أيقونة مستقلة لفريق العمل على جميع الأجهزة');
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const appUrl = location.origin;
  el.innerHTML = `<div class="stack">
    <button class="btn ghost sm" style="align-self:flex-start" id="in-back">${icon('right', 'sm')} رجوع</button>
    <section class="card stack" style="text-align:center">
      <img src="/icons/icon-192.png" id="in-icon" alt="جنان برو" style="width:84px;height:84px;border-radius:20px;margin:0 auto;box-shadow:var(--shadow-2);object-fit:contain;background:#071a28">
      <div>
        <span class="badge ${installed ? 'ok' : 'aqua'}">${installed ? 'مُثبّت حالياً كتطبيق مستقل ✓' : 'تطبيق خاص بفريق جنان برو — يعمل في كل مكان'}</span>
      </div>
      <h2>تثبيت تطبيق جنان برو</h2>
      <p class="small muted">يُثبّت مباشرة كأيقونة مستقلة بشعار جنان برو على الآيفون والأندرويد والكمبيوتر ويعمل لفريقك داخل وخارج المكتب 24/7 بدون متجر تطبيقات.</p>
      <div class="row wrap" style="justify-content:center;gap:8px">
        ${deferredInstall ? `<button class="btn lg" id="in-now">${icon('download')} تثبيت التطبيق الآن بضغطة واحدة</button>` : ''}
        <button class="btn outline" id="in-copy">${icon('copy', 'sm')} نسخ رابط التطبيق لفريق العمل</button>
      </div>
    </section>

    <div class="grid three">
      <section class="card stack">
        <h3>على الكمبيوتر (Windows / Mac)</h3>
        <div class="small">1. افتح رابط التطبيق في متصفح <b>Chrome</b> أو <b>Edge</b>.</div>
        <div class="small">2. اضغط أيقونة <b>التثبيت</b> (شاشة بسهم ⬇) في شريط العنوان أعلى المتصفح.</div>
        <div class="small">3. اضغط <b>تثبيت (Install)</b> — ستظهر أيقونة جنان برو على سطح المكتب وشريط المهام كبرنامج مستقل.</div>
      </section>
      <section class="card stack">
        <h3>على الآيفون (iPhone / Safari)</h3>
        <div class="small">1. افتح رابط التطبيق في متصفح <b>Safari</b>.</div>
        <div class="small">2. اضغط زر <b>المشاركة</b> ${icon('share', 'sm')} أسفل الشاشة.</div>
        <div class="small">3. اختر <b>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</b> ثم <b>إضافة</b>.</div>
      </section>
      <section class="card stack">
        <h3>على الأندرويد (Android / Chrome)</h3>
        <div class="small">1. افتح رابط التطبيق في متصفح <b>Chrome</b>.</div>
        <div class="small">2. اضغط القائمة (⋮) أعلى الشاشة أو شريط التثبيت أسفلها.</div>
        <div class="small">3. اختر <b>تثبيت التطبيق (Install App)</b> ثم <b>تثبيت</b>.</div>
      </section>
    </div>
  </div>`;
  $('#in-icon', el).onerror = (e) => { e.target.onerror = null; e.target.src = LOGO_SRC; };
  $('#in-back', el).onclick = () => go('#/more');
  $('#in-copy', el).onclick = () => copyText(appUrl);
  if ($('#in-now', el)) $('#in-now', el).onclick = async () => { deferredInstall.prompt(); await deferredInstall.userChoice; };
}

export async function renderMyAnnouncements(el) {
  setTitle('التعاميم والتوجيهات', 'الرسائل المرسلة لك من الإدارة');
  const { rows } = await api('/announcements');
  el.innerHTML = `<div class="stack">
    <button class="btn ghost sm" style="align-self:flex-start" id="ma2-back">${icon('right', 'sm')} رجوع</button>
    ${rows.length ? rows.map((a) => `
      <section class="card stack" style="gap:6px">
        <div class="row wrap" style="gap:6px">
          <strong>${esc(a.title)}</strong>
          ${a.priority === 'urgent' ? '<span class="badge danger">عاجل</span>' : '<span class="badge aqua">تعميم</span>'}
          ${a.target_user_id ? '<span class="badge navy">خاص بك</span>' : ''}
        </div>
        <p class="small" style="white-space:pre-wrap">${esc(a.body)}</p>
        <div class="xs muted">${esc(a.author_name || 'المدير')} · ${fmtDT(a.created_at)}</div>
      </section>`).join('') : `<div class="card">${empty('bell', 'لا توجد تعاميم حالياً')}</div>`}
  </div>`;
  $('#ma2-back', el).onclick = () => go('#/more');
}

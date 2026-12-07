// ===== أداة ترشيح الجهة التمويلية المناسبة =====
import { api, icon, esc, toast, fail, $, $$, money, n, waLink, copyText, go } from './core.js';
import { setTitle } from './app.js';

export async function renderRecommend(el, preContactId) {
  setTitle('مرشد الترشيح التمويلي', 'أدخل بيانات المنشأة للترشيح الفوري');
  let clients = [];
  try { clients = (await api('/contacts?type=client')).rows; } catch { /* ignore */ }
  const pre = preContactId ? clients.find((c) => String(c.id) === String(preContactId)) : null;

  el.innerHTML = `<div class="stack">
    <form class="card stack" id="rec-form">
      <div class="card-h">
        <h2>${icon('compass')} بيانات المنشأة</h2>
        <div class="row" style="gap:6px">
          <a href="#/calculator" class="btn outline sm">${icon('calc', 'sm')} حاسبة التمويل</a>
          <button type="button" class="btn ghost sm" id="rec-reset">مسح</button>
        </div>
      </div>

      <div class="form-grid two">
        <div class="field"><label>ربط بعميل مسجل (اختياري)</label>
          <select class="input" id="r-contact">
            <option value="">— بدون ربط —</option>
            ${clients.map((c) => `<option value="${c.id}" data-name="${esc(c.company || c.name)}" data-phone="${esc(c.phone || '')}" ${pre && pre.id === c.id ? 'selected' : ''}>${esc(c.name)}${c.company ? ' · ' + esc(c.company) : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>اسم المنشأة</label><input class="input" id="r-name" value="${esc(pre ? (pre.company || pre.name) : '')}" placeholder="مؤسسة / شركة…"></div>
      </div>

      <div class="field"><label>الكيان القانوني للمنشأة</label>
        <div class="seg" id="r-etype">
          <button type="button" data-v="establishment" class="on">مؤسسة فردية</button>
          <button type="button" data-v="single_person_company">شركة شخص واحد</button>
          <button type="button" data-v="multi_partner_company">شركة (أكثر من شريك)</button>
        </div>
      </div>

      <div class="form-grid two">
        <div class="field"><label>ملكية المنشأة</label>
          <div class="seg" id="r-own">
            <button type="button" data-v="saudi" class="on">سعودية</button>
            <button type="button" data-v="foreign">استثمار أجنبي</button>
          </div>
        </div>
        <div class="field"><label>عمر المنشأة (بالأشهر)</label>
          <input class="input ltr" id="r-age" type="number" min="0" max="600" placeholder="مثلاً: 24" value="24">
          <div class="chips" style="margin-top:4px">
            <button type="button" class="chip" data-age="12">سنة (12)</button>
            <button type="button" class="chip" data-age="24">سنتان (24)</button>
            <button type="button" class="chip" data-age="36">3 سنوات (36)</button>
          </div>
        </div>
      </div>

      <div class="form-grid two">
        <div class="field"><label>الإيرادات السنوية (ريال)</label>
          <input class="input ltr" id="r-rev" type="number" min="0" step="100000" placeholder="مثلاً: 3000000">
          <div class="chips" style="margin-top:4px">
            <button type="button" class="chip" data-rev="2000000">2 مليون</button>
            <button type="button" class="chip" data-rev="3000000">3 مليون</button>
            <button type="button" class="chip" data-rev="6000000">6 مليون</button>
            <button type="button" class="chip" data-rev="15000000">15 مليون</button>
          </div>
        </div>
        <div class="field"><label>مبلغ التمويل المطلوب (اختياري لحساب القسط)</label>
          <input class="input ltr" id="r-amt" type="number" min="0" step="50000" placeholder="مثلاً: 500000">
        </div>
      </div>

      <hr class="divider">
      <div class="toggle-row">
        <div><div class="t">تمتلك نقاط بيع (POS)؟</div><div class="d">أجهزة مدى / مبيعات شبكة</div></div>
        <label class="switch"><input type="checkbox" id="r-pos" checked><span></span></label>
      </div>
      <div id="r-pos-extra" class="stack" style="gap:10px;padding:8px 12px;background:var(--silver-50);border-radius:12px">
        <div class="field"><label>هل يوجد تمويل نقاط بيع قائم؟</label>
          <div class="seg" id="r-posf">
            <button type="button" data-v="none" class="on">لا يوجد</button>
            <button type="button" data-v="rajhi">نعم — من الراجحي</button>
            <button type="button" data-v="other">نعم — جهة أخرى</button>
          </div>
        </div>
        <div class="toggle-row hidden" id="r-subcr-wrap" style="padding:4px 0">
          <div><div class="t">هل يوجد سجل فرعي لم يُموَّل؟</div><div class="d">يفتح أهلية شركة التنمية رغم وجود تمويل نقاط قائم</div></div>
          <label class="switch"><input type="checkbox" id="r-subcr"><span></span></label>
        </div>
      </div>

      <div class="form-grid two">
        <div class="field"><label>عدد الإقرارات الضريبية المتوفرة</label>
          <input class="input ltr" id="r-tax" type="number" min="0" max="40" value="4" placeholder="مثلاً: 4 أو 8">
        </div>
        <div class="field"><label>المديونية القائمة حالياً (ريال)</label>
          <input class="input ltr" id="r-debt" type="number" min="0" step="50000" placeholder="0 إذا لا يوجد">
        </div>
      </div>

      <div>
        <div class="toggle-row">
          <div><div class="t">تتوفر إقرارات + إشعارات سداد آخر 24 شهراً؟</div><div class="d">مطلوبة لتمويل الإقرارات (الراجحي وإمكان)</div></div>
          <label class="switch"><input type="checkbox" id="r-24m"><span></span></label>
        </div>
        <div class="toggle-row">
          <div><div class="t">حساب المنشأة البنكي لدى مصرف الراجحي؟</div><div class="d">شرط تمويل الإقرارات لدى الراجحي</div></div>
          <label class="switch"><input type="checkbox" id="r-rajhi"><span></span></label>
        </div>
        <div class="toggle-row">
          <div><div class="t">تتوفر قوائم مالية (معتمدة أو داخلية)؟</div><div class="d">تلزم لدى التنمية فقط إذا تجاوزت الإيرادات 12 مليون</div></div>
          <label class="switch"><input type="checkbox" id="r-fs"><span></span></label>
        </div>
        <div class="toggle-row">
          <div><div class="t">لديها فواتير مبيعات بالآجل أو مستخلصات مقاولات؟</div></div>
          <label class="switch"><input type="checkbox" id="r-inv"><span></span></label>
        </div>
        <div class="toggle-row hidden" id="r-assign-wrap" style="background:var(--silver-50);padding:10px 12px;border-radius:12px;margin:4px 0">
          <div><div class="t">يوافق على التنازل عن العقد لصالح التنمية؟</div><div class="d">الضمان المطلوب لتمويل الفواتير والمستخلصات</div></div>
          <label class="switch"><input type="checkbox" id="r-assign" checked><span></span></label>
        </div>
        <div class="toggle-row">
          <div><div class="t">هل يوجد عقار للرهن العقاري؟</div></div>
          <label class="switch"><input type="checkbox" id="r-prop"><span></span></label>
        </div>
        <div class="field hidden" id="r-rent-wrap" style="background:var(--silver-50);padding:10px 12px;border-radius:12px;margin-top:4px">
          <label>الإيجارات العقارية السنوية (ريال) — اختياري</label>
          <input class="input ltr" id="r-rent" type="number" min="0" step="10000" placeholder="مثلاً: 200000">
        </div>
      </div>

      <button class="btn lg block" type="submit" id="r-submit">${icon('compass')} ترشيح الجهات المناسبة الآن</button>
    </form>

    <div id="rec-out"></div>
  </div>`;

  let ownership = 'saudi';
  let entityType = 'establishment';
  let posFinancing = 'none';
  $$('#r-etype button', el).forEach((b) => { b.onclick = () => { entityType = b.dataset.v; $$('#r-etype button', el).forEach((x) => x.classList.toggle('on', x === b)); }; });
  $$('#r-own button', el).forEach((b) => { b.onclick = () => { ownership = b.dataset.v; $$('#r-own button', el).forEach((x) => x.classList.toggle('on', x === b)); }; });
  $$('#r-posf button', el).forEach((b) => {
    b.onclick = () => {
      posFinancing = b.dataset.v;
      $$('#r-posf button', el).forEach((x) => x.classList.toggle('on', x === b));
      $('#r-subcr-wrap', el).classList.toggle('hidden', posFinancing === 'none');
    };
  });
  $$('[data-age]', el).forEach((b) => { b.onclick = () => { $('#r-age', el).value = b.dataset.age; }; });
  $$('[data-rev]', el).forEach((b) => { b.onclick = () => { $('#r-rev', el).value = b.dataset.rev; }; });
  $('#r-pos', el).onchange = (e) => { $('#r-pos-extra', el).classList.toggle('hidden', !e.target.checked); };
  $('#r-inv', el).onchange = (e) => { $('#r-assign-wrap', el).classList.toggle('hidden', !e.target.checked); };
  $('#r-prop', el).onchange = (e) => { $('#r-rent-wrap', el).classList.toggle('hidden', !e.target.checked); };
  $('#r-contact', el).onchange = (e) => {
    const opt = e.target.selectedOptions[0];
    if (opt?.dataset.name && !$('#r-name', el).value) $('#r-name', el).value = opt.dataset.name;
  };
  $('#rec-reset', el).onclick = () => renderRecommend(el);

  $('#rec-form', el).onsubmit = async (e) => {
    e.preventDefault();
    const input = {
      name: $('#r-name', el).value, ownership, entityType, ageMonths: $('#r-age', el).value,
      annualRevenue: $('#r-rev', el).value, requestedAmount: $('#r-amt', el).value,
      hasPOS: $('#r-pos', el).checked, posFinancing: $('#r-pos', el).checked ? posFinancing : 'none',
      hasUnfundedSubCR: $('#r-subcr', el).checked, taxReturnsCount: $('#r-tax', el).value,
      existingDebt: $('#r-debt', el).value, has24mReturns: $('#r-24m', el).checked,
      rajhiAccount: $('#r-rajhi', el).checked, hasFinancialStatements: $('#r-fs', el).checked,
      hasDeferredInvoices: $('#r-inv', el).checked, acceptsContractAssignment: $('#r-assign', el).checked,
      hasProperty: $('#r-prop', el).checked, annualRent: $('#r-rent', el).value,
    };
    const contactId = $('#r-contact', el).value || null;
    const contactPhone = $('#r-contact', el).selectedOptions[0]?.dataset.phone || '';
    try {
      const res = await api('/recommend', { method: 'POST', body: { input, contact_id: contactId } });
      renderResults($('#rec-out', el), res, contactId, contactPhone);
      $('#rec-out', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) { fail(err); }
  };
}

function buildOfferText(res) {
  const ok = res.results.filter((r) => r.status !== 'ineligible').slice(0, 3);
  const lines = [`عرض ترشيح تمويلي — ${res.input.name || 'منشأتكم'}`, 'من جنان برو للاستشارات التمويلية:', ''];
  ok.forEach((r, i) => {
    lines.push(`${i + 1}) ${r.entity} — ${r.product}`);
    lines.push(`   • الفائدة: ${r.rateText}${r.termMonths ? ` | المدة: ${r.termMonths} شهراً` : ''}`);
    if (r.estimate) lines.push(`   • قسط شهري تقريبي (${n(r.estimate.financed)} ر.س): ${money(r.estimate.monthly)}`);
    if (r.warns.length) lines.push(`   • ملاحظة: ${r.warns[0]}`);
  });
  lines.push('', 'يسعدنا البدء معكم فور تزويدنا بالمستندات المطلوبة.');
  return lines.join('\n');
}

function renderResults(box, res, contactId, contactPhone) {
  const eligible = res.results.filter((r) => r.status !== 'ineligible');
  const offerText = eligible.length ? buildOfferText(res) : '';

  box.innerHTML = `<div class="stack">
    ${res.best ? `<section class="best">
      <div class="label">الترشيح الأفضل · ${res.best.status === 'eligible' ? 'مؤهل بالكامل' : 'مؤهل بشروط'}</div>
      <h2>${esc(res.best.entity)} — ${esc(res.best.product)}</h2>
      <div class="facts">
        <div><span>الفائدة / الرسوم</span><b>${esc(res.best.rateText)}</b></div>
        <div><span>المدة</span><b>${res.best.termMonths ? res.best.termMonths + ' شهراً' : 'حسب التقييم'}</b></div>
        <div><span>${res.best.estimate ? 'قسط تقديري' : 'السقف'}</span><b>${res.best.estimate ? money(res.best.estimate.monthly) : (res.best.maxAmount ? 'حتى 1 مليون' : 'حسب الإيراد')}</b></div>
      </div>
      <div class="row wrap" style="margin-top:14px">
        <button class="btn chrome sm" id="ro-copy">${icon('copy', 'sm')} نسخ ملخص العرض</button>
        ${contactPhone ? `<a class="btn ok sm" target="_blank" rel="noopener" id="ro-wa" href="${waLink(contactPhone, offerText)}">${icon('wa', 'sm')} إرسال عبر واتساب</a>` : ''}
        ${contactId ? `<button class="btn sm" id="ro-log" style="background:rgba(255,255,255,.15);box-shadow:none">${icon('send', 'sm')} تسجيل كعرض مرسل للعميل</button>` : ''}
      </div>
    </section>` : `<section class="card"><div class="banner">${icon('alert')}<span>لا توجد جهة مطابقة حالياً — راجع أسباب عدم الأهلية أدناه لمعرفة ما ينقص العميل.</span></div></section>`}

    <section class="card">
      <div class="card-h"><h3>${icon('bulb')} توجيهات المرشد لك في هذه الصفقة</h3></div>
      <div class="stack" style="gap:6px">
        ${res.advice.map((a) => `<div class="cond hn">${icon('spark', 'sm')}<span>${esc(a)}</span></div>`).join('')}
      </div>
    </section>

    <div class="section-title">جميع الجهات (${eligible.length} مناسبة من ${res.results.length})</div>
    ${res.results.map((r, i) => `
      <div class="result ${r.status} ${i < 2 && r.status !== 'ineligible' ? 'open' : ''}">
        <div class="rh">
          <div class="rank">${r.status === 'eligible' ? icon('check', 'sm') : r.status === 'conditional' ? icon('alert', 'sm') : icon('x', 'sm')}</div>
          <div class="grow">
            <div class="row wrap" style="gap:6px">
              <strong>${esc(r.entity)}</strong>
              <span class="small muted">— ${esc(r.product)}</span>
              ${r.nearMiss ? '<span class="badge warn">قريب جداً (شرط واحد)</span>' : ''}
            </div>
            <div class="meta">
              <span>الفائدة: <b>${esc(r.rateText)}</b></span>
              ${r.termMonths ? `<span>المدة: <b>${r.termMonths} ش</b></span>` : ''}
              ${r.maxAmount ? `<span>السقف: <b>1,000,000 ر.س</b></span>` : ''}
            </div>
          </div>
          <span class="badge ${r.status === 'eligible' ? 'ok' : r.status === 'conditional' ? 'warn' : ''}">${r.status === 'eligible' ? 'مؤهل' : r.status === 'conditional' ? 'بشروط' : 'غير مؤهل'}</span>
        </div>
        <div class="rb">
          ${r.estimate ? `<div class="est">
            <b>حسبة تقريبية لمبلغ ${money(r.estimate.financed)}:</b>
            القسط الشهري ≈ <b>${money(r.estimate.monthly)}</b> · إجمالي الأرباح ≈ ${money(r.estimate.profit)}${r.estimate.fee ? ` · رسوم إدارية ${money(r.estimate.fee)}` : ''}${r.estimate.capped ? ' (تم السقف عند 1 مليون)' : ''}
          </div>` : ''}
          <div style="margin-top:8px">
            ${r.fails.map((f) => `<div class="cond no">${icon('x', 'sm')}<span>${esc(f)}</span></div>`).join('')}
            ${r.warns.map((w) => `<div class="cond wn">${icon('alert', 'sm')}<span>${esc(w)}</span></div>`).join('')}
            ${r.hints.map((h) => `<div class="cond hn">${icon('bulb', 'sm')}<span>${esc(h)}</span></div>`).join('')}
            ${r.passes.map((p) => `<div class="cond ok">${icon('check', 'sm')}<span>${esc(p)}</span></div>`).join('')}
          </div>
          <hr class="divider">
          <div class="spread" style="margin-bottom:6px">
            <b class="small">المستندات المطلوبة (${r.docs.length}):</b>
            <button type="button" class="btn outline sm" data-copy-docs="${i}">${icon('copy', 'sm')} نسخ المستندات للعميل</button>
          </div>
          <ol class="xs" style="margin:0;padding-inline-start:18px;color:var(--ink-2);line-height:1.9">
            ${r.docs.map((doc) => `<li>${esc(doc)}</li>`).join('')}
          </ol>
        </div>
      </div>`).join('')}
  </div>`;

  $$('.result .rh', box).forEach((h) => { h.onclick = () => h.parentElement.classList.toggle('open'); });
  $$('[data-copy-docs]', box).forEach((b) => {
    b.onclick = () => {
      const r = res.results[Number(b.dataset.copyDocs)];
      const txt = `المستندات المطلوبة للتقديم لدى ${r.entity} (${r.product}):\n` + r.docs.map((d, idx) => `${idx + 1}. ${d}`).join('\n');
      copyText(txt);
    };
  });
  if ($('#ro-copy', box)) $('#ro-copy', box).onclick = () => copyText(offerText);
  const logOffer = async () => {
    if (!contactId || !res.id) return;
    try { await api(`/recommendations/${res.id}/offer`, { method: 'POST', body: { contact_id: contactId } }); toast('تم تسجيل إرسال العرض وتحديث حالة العميل'); } catch (e) { fail(e); }
  };
  if ($('#ro-log', box)) $('#ro-log', box).onclick = logOffer;
  if ($('#ro-wa', box)) $('#ro-wa', box).onclick = () => { if (contactId) logOffer(); };
}

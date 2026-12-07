// ===== حاسبة التمويل الاحترافية — جنان برو =====
import { api, icon, esc, $, $$, n, money, copyText, waLink, go } from './core.js';
import { setTitle } from './app.js';

const FALLBACK_PRESETS = [
  { name: 'مصرف الراجحي', rate: 10, months: 36, fee: 0 },
  { name: 'شركة إمكان', rate: 13, months: 36, fee: 0 },
  { name: 'شركة التنمية', rate: 14, months: 18, fee: 2 },
  { name: 'شركة الأولى', rate: 10, months: 18, fee: 0 },
  { name: 'شركة تأجير', rate: 10, months: 36, fee: 0 },
];

const TENORS = [12, 18, 24, 36, 48, 60];

/**
 * محرك حساب التمويل بالاتجاهين (ثابتة Flat أو متناقصة Reducing)
 * mode: 'from_amount' | 'from_installment'
 */
export function computeFinancing({ mode, amount, installment, months, annualRate, rateType, feePct, feeVat, extraDeduct }) {
  const m = Math.max(1, Math.round(Number(months) || 1));
  const years = m / 12;
  const r = Math.max(0, Number(annualRate) || 0) / 100;
  const f = Math.max(0, Number(feePct) || 0) / 100;
  const vatMult = feeVat ? 1.15 : 1;
  const extra = Math.max(0, Number(extraDeduct) || 0);

  let principal = 0;
  let monthly = 0;
  let totalInterest = 0;
  let totalRepay = 0;

  if (mode === 'from_amount') {
    principal = Math.max(0, Number(amount) || 0);
    if (rateType === 'reducing') {
      const i = r / 12;
      if (i === 0) {
        monthly = principal / m;
      } else {
        const pow = Math.pow(1 + i, m);
        monthly = principal * ((i * pow) / (pow - 1));
      }
      totalRepay = monthly * m;
      totalInterest = Math.max(0, totalRepay - principal);
    } else {
      // فائدة ثابتة (Flat — المرابحة السائدة في تمويل المنشآت)
      totalInterest = principal * r * years;
      totalRepay = principal + totalInterest;
      monthly = totalRepay / m;
    }
  } else {
    // حساب عكسي: من القسط الشهري المطلوب → مبلغ التمويل والمبلغ الصافي بيد العميل
    monthly = Math.max(0, Number(installment) || 0);
    totalRepay = monthly * m;
    if (rateType === 'reducing') {
      const i = r / 12;
      if (i === 0) {
        principal = totalRepay;
      } else {
        const pow = Math.pow(1 + i, m);
        principal = monthly * ((pow - 1) / (i * pow));
      }
    } else {
      const denom = 1 + (r * years);
      principal = denom > 0 ? totalRepay / denom : totalRepay;
    }
    totalInterest = Math.max(0, totalRepay - principal);
  }

  const adminFeeBase = principal * f;
  const adminFeeVat = feeVat ? adminFeeBase * 0.15 : 0;
  const adminFeeTotal = adminFeeBase * vatMult;
  const totalDeductions = adminFeeTotal + extra;
  const netInHand = Math.max(0, principal - totalDeductions);
  const annualInterest = years > 0 ? totalInterest / years : 0;
  const monthlyInterestAvg = totalInterest / m;
  const totalCostPct = principal > 0 ? (totalInterest / principal) * 100 : 0;
  const effectiveFlatAnnual = (principal > 0 && years > 0) ? ((totalInterest / principal) / years) * 100 : 0;

  // جدول السداد الشهري
  const schedule = [];
  if (principal > 0 && m <= 240) {
    if (rateType === 'reducing') {
      const i = r / 12;
      let bal = principal;
      for (let k = 1; k <= m; k++) {
        const intPart = bal * i;
        const prinPart = Math.min(bal, Math.max(0, monthly - intPart));
        bal = Math.max(0, bal - prinPart);
        schedule.push({ month: k, payment: monthly, principal: prinPart, interest: intPart, balance: bal });
      }
    } else {
      const prinPart = principal / m;
      const intPart = totalInterest / m;
      let bal = totalRepay;
      for (let k = 1; k <= m; k++) {
        bal = Math.max(0, bal - monthly);
        schedule.push({ month: k, payment: monthly, principal: prinPart, interest: intPart, balance: bal });
      }
    }
  }

  return {
    mode, months: m, years, annualRate: r * 100, rateType,
    principal, monthly, totalInterest, annualInterest, monthlyInterestAvg,
    totalRepay, adminFeeBase, adminFeeVat, adminFeeTotal, extraDeduct: extra,
    totalDeductions, netInHand, totalCostPct, effectiveFlatAnnual, schedule,
  };
}

const fmtDec = (v) => `${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })} ر.س`;
const fmtExact = (v) => `${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ر.س`;

export async function renderCalculator(el, preAmount) {
  setTitle('حاسبة التمويل الاحترافية', 'احسب القسط الشهري أو المبلغ الصافي بيد العميل فوراً');

  let PRESETS = FALLBACK_PRESETS;
  try {
    const { products } = await api('/products');
    const dyn = (products || []).filter((p) => p.annualRate != null && p.termMonths).map((p) => ({
      name: `${p.entity} (${p.product})`,
      shortName: p.entity,
      rate: +(p.annualRate * 100).toFixed(2),
      months: p.termMonths,
      fee: +((p.adminFee || 0) * 100).toFixed(2),
    }));
    if (dyn.length) PRESETS = dyn;
  } catch { /* fallback */ }

  const st = {
    mode: 'from_amount', // from_amount | from_installment
    amount: Number(preAmount) || 500000,
    installment: 15000,
    months: 36,
    annualRate: 10,
    rateType: 'flat', // flat | reducing
    feePct: 0,
    feeVat: true,
    extraDeduct: 0,
    presetName: '',
  };

  el.innerHTML = `<div class="stack">
    <section class="card stack" style="gap:12px">
      <div class="card-h">
        <h2>${icon('calc')} نوع الحساب</h2>
        <button class="btn ghost sm" id="c-reset">${icon('refresh', 'sm')} إعادة ضبط</button>
      </div>

      <div class="seg" id="c-mode">
        <button type="button" data-v="from_amount" class="on">من مبلغ التمويل ← القسط الشهري</button>
        <button type="button" data-v="from_installment">من القسط المطلوب ← المبلغ الصافي</button>
      </div>

      <div>
        <div class="xs muted" style="margin-bottom:6px">قوالب سريعة لجهات جنان برو الحية (تتحدث تلقائياً مع تعديلات المدير):</div>
        <div class="chips" id="c-presets">
          ${PRESETS.map((p, i) => `<button type="button" class="chip" data-preset="${i}">${esc(p.name)} (${p.rate}%)</button>`).join('')}
        </div>
      </div>

      <div class="form-grid two">
        <div class="field" id="c-amt-wrap">
          <label>مبلغ التمويل المطلوب (ر.س)</label>
          <input class="input ltr" id="c-amt" type="number" min="0" step="10000" value="${st.amount}" placeholder="مثلاً: 500000">
          <div class="chips" style="margin-top:4px">
            ${[100000, 250000, 500000, 1000000, 2000000].map((v) => `<button type="button" class="chip" data-qamt="${v}">${v >= 1e6 ? (v / 1e6) + ' مليون' : (v / 1e3) + ' ألف'}</button>`).join('')}
          </div>
        </div>

        <div class="field hidden" id="c-inst-wrap">
          <label>القسط الشهري المطلوب (ر.س)</label>
          <input class="input ltr" id="c-inst" type="number" min="0" step="500" value="${st.installment}" placeholder="مثلاً: 15000">
          <div class="chips" style="margin-top:4px">
            ${[5000, 10000, 15000, 25000, 40000].map((v) => `<button type="button" class="chip" data-qinst="${v}">${n(v)}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <label>مدة التمويل (بالأشهر)</label>
          <input class="input ltr" id="c-months" type="number" min="1" max="240" value="${st.months}" placeholder="مثلاً: 48">
          <div class="chips" style="margin-top:4px">
            ${TENORS.map((m) => `<button type="button" class="chip" data-qm="${m}">${m} شهراً (${m / 12} ${m === 12 ? 'سنة' : m === 24 ? 'سنتان' : 'سنوات'})</button>`).join('')}
          </div>
        </div>
      </div>

      <div class="form-grid two">
        <div class="field">
          <label>نسبة الفائدة السنوية (%)</label>
          <input class="input ltr" id="c-rate" type="number" min="0" max="100" step="0.1" value="${st.annualRate}" placeholder="مثلاً: 11.5">
          <div class="chips" style="margin-top:4px">
            ${[7.5, 9, 11, 12, 13].map((r) => `<button type="button" class="chip" data-qr="${r}">${r}%</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <label>طريقة احتساب الفائدة</label>
          <div class="seg" id="c-rtype">
            <button type="button" data-v="flat" class="on">ثابتة (مرابحة منشآت)</button>
            <button type="button" data-v="reducing">متناقصة (APR)</button>
          </div>
          <div class="xs muted" style="margin-top:4px" id="c-rtype-hint">ثابتة: تُحسب النسبة السنوية على كامل أصل المبلغ × عدد السنوات (الشائع في التمويل التجاري).</div>
        </div>
      </div>

      <details style="background:var(--silver-50);border:1px solid var(--line);border-radius:12px;padding:10px 12px">
        <summary style="cursor:pointer;font-weight:700;font-size:.88rem;color:var(--navy-900)">الرسوم الإدارية والاستقطاعات (لحساب المبلغ الصافي بدقة)</summary>
        <div class="form-grid two" style="margin-top:10px">
          <div class="field">
            <label>الرسوم الإدارية (%)</label>
            <input class="input ltr" id="c-fee" type="number" min="0" max="20" step="0.1" value="${st.feePct}">
            <div class="chips" style="margin-top:4px">
              ${[0, 1, 1.5, 2].map((f) => `<button type="button" class="chip" data-qfee="${f}">${f}%</button>`).join('')}
            </div>
          </div>
          <div class="field">
            <label>أي استقطاع إضافي ثابت (ر.س — اختياري)</label>
            <input class="input ltr" id="c-extra" type="number" min="0" step="500" value="${st.extraDeduct}" placeholder="0">
          </div>
        </div>
        <div class="toggle-row" style="padding:8px 0 0;border:0">
          <div><div class="t">إضافة ضريبة القيمة المضافة 15% على الرسوم الإدارية</div><div class="d">تُخصم مع الرسوم الإدارية للوصول للمبلغ الصافي بيد العميل</div></div>
          <label class="switch"><input type="checkbox" id="c-vat" checked><span></span></label>
        </div>
      </details>
    </section>

    <div id="c-output" class="stack"></div>
  </div>`;

  const out = $('#c-output', el);

  function buildShareText(res) {
    const yearsTxt = (res.months % 12 === 0) ? `${res.months / 12} سنوات (${res.months} شهراً)` : `${res.months} شهراً`;
    const typeTxt = res.rateType === 'flat' ? 'ثابتة' : 'متناقصة';
    const lines = [
      `📊 *حسبة تمويل تقديرية — جنان برو*`,
      st.presetName ? `• الجهة المرجعية: ${st.presetName}` : '',
      `• إجمالي مبلغ التمويل: ${fmtDec(res.principal)}`,
      `• المبلغ الصافي بيد العميل: ${fmtDec(res.netInHand)}`,
      `• القسط الشهري: ${fmtExact(res.monthly)}`,
      `• المدة: ${yearsTxt}`,
      `• نسبة الفائدة السنوية: ${res.annualRate.toFixed(2)}% (${typeTxt})`,
      `• إجمالي الفائدة للمدة: ${fmtDec(res.totalInterest)}`,
      res.adminFeeTotal > 0 ? `• الرسوم الإدارية${st.feeVat ? ' (شاملة الضريبة)' : ''}: ${fmtDec(res.adminFeeTotal)}` : '',
      res.extraDeduct > 0 ? `• استقطاعات أخرى: ${fmtDec(res.extraDeduct)}` : '',
      `• إجمالي المبلغ المسدّد: ${fmtDec(res.totalRepay)}`,
      ``,
      `_ملاحظة: الأرقام تقديرية وتخضع للموافقة والتسعير النهائي للجهة التمويلية._`,
    ].filter(Boolean);
    return lines.join('\n');
  }

  function renderResult() {
    const res = computeFinancing(st);
    const isRev = st.mode === 'from_installment';
    const yearsTxt = (res.months % 12 === 0)
      ? `${res.months / 12} ${res.months === 12 ? 'سنة' : res.months === 24 ? 'سنتان' : 'سنوات'} (${res.months} شهراً)`
      : `${res.months} شهراً (${res.years.toFixed(1)} سنة)`;

    const comparisons = TENORS.map((m) => computeFinancing({ ...st, months: m }));
    const prinShare = res.totalRepay > 0 ? Math.round((res.principal / res.totalRepay) * 100) : 100;
    const intShare = 100 - prinShare;

    out.innerHTML = `
      <section class="hero">
        <div class="spread" style="margin-bottom:10px">
          <span class="badge aqua">${isRev ? 'حساب عكسي من القسط' : 'حساب القسط من مبلغ التمويل'} · فائدة ${res.rateType === 'flat' ? 'ثابتة' : 'متناقصة'}</span>
          ${st.presetName ? `<span class="badge chrome">${esc(st.presetName)}</span>` : ''}
        </div>

        <div class="grid two" style="gap:14px;align-items:stretch">
          <div style="background:rgba(47,214,236,.12);border:1px solid rgba(47,214,236,.32);border-radius:14px;padding:14px">
            <div class="xs" style="color:var(--silver-200)">${isRev ? 'المبلغ الصافي بيد العميل' : 'القسط الشهري التقديري'}</div>
            <div class="num" style="font-size:1.85rem;font-weight:900;color:#fff;margin-top:4px">${isRev ? fmtDec(res.netInHand) : fmtExact(res.monthly)}</div>
            <div class="xs" style="color:var(--aqua-300);margin-top:4px">${isRev ? `أصل التمويل: ${fmtDec(res.principal)}` : `لمدة ${yearsTxt}`}</div>
          </div>

          <div style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:14px">
            <div class="xs" style="color:var(--silver-200)">${isRev ? 'القسط الشهري المدخل' : 'المبلغ الصافي بيد العميل'}</div>
            <div class="num" style="font-size:1.6rem;font-weight:800;color:var(--aqua-300);margin-top:4px">${isRev ? fmtExact(res.monthly) : fmtDec(res.netInHand)}</div>
            <div class="xs" style="color:var(--silver-300);margin-top:4px">${res.totalDeductions > 0 ? `بعد خصم رسوم/استقطاعات ${fmtDec(res.totalDeductions)}` : 'بدون رسوم إدارية مخصومة'}</div>
          </div>
        </div>

        <div class="kpis" style="margin-top:14px">
          <div class="kpi"><div class="l">إجمالي مبلغ التمويل</div><div class="v num">${fmtDec(res.principal)}</div></div>
          <div class="kpi"><div class="l">إجمالي الفائدة للمدة</div><div class="v num" style="color:var(--aqua-300)">${fmtDec(res.totalInterest)}</div></div>
          <div class="kpi"><div class="l">إجمالي المبلغ المسدّد</div><div class="v num">${fmtDec(res.totalRepay)}</div></div>
          <div class="kpi"><div class="l">الفائدة السنوية (متوسط)</div><div class="v num">${fmtDec(res.annualInterest)}</div></div>
        </div>

        <div style="margin-top:14px">
          <div class="spread xs" style="color:var(--silver-200);margin-bottom:5px">
            <span>أصل التمويل (${prinShare}%)</span>
            <span>إجمالي الفائدة (${intShare}% · نسبة التكلفة ${res.totalCostPct.toFixed(1)}%)</span>
          </div>
          <div style="height:10px;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden;display:flex">
            <div style="width:${prinShare}%;background:linear-gradient(90deg,#10bfdb,#2fd6ec)"></div>
            <div style="width:${intShare}%;background:linear-gradient(90deg,#f59e0b,#fbbf24)"></div>
          </div>
        </div>

        <div class="row wrap" style="margin-top:14px;gap:8px">
          <button class="btn chrome sm" id="c-copy">${icon('copy', 'sm')} نسخ الحسبة للعميل</button>
          <a class="btn sm" id="c-wa" href="${waLink('', buildShareText(res))}" target="_blank" style="background:rgba(37,211,102,.2);border:1px solid rgba(37,211,102,.45);color:#fff;box-shadow:none">${icon('wa', 'sm')} إرسال عبر واتساب</a>
          <button class="btn sm" id="c-go-rec" style="background:rgba(255,255,255,.12);box-shadow:none">${icon('compass', 'sm')} ترشيح جهة لهذا المبلغ</button>
        </div>
      </section>

      <section class="card stack" style="gap:8px">
        <div class="card-h"><h2>${icon('list')} التفصيل المالي الكامل</h2></div>
        <div class="list">
          <div class="item"><div class="body"><div class="t">أصل مبلغ التمويل (قيمة العقد)</div></div><strong class="num">${fmtDec(res.principal)}</strong></div>
          ${res.adminFeeBase > 0 ? `<div class="item"><div class="body"><div class="t">الرسوم الإدارية (${st.feePct}%)</div><div class="s">${st.feeVat ? `أساسي ${fmtDec(res.adminFeeBase)} + ضريبة 15% (${fmtDec(res.adminFeeVat)})` : 'بدون ضريبة'}</div></div><strong class="num" style="color:var(--danger)">− ${fmtDec(res.adminFeeTotal)}</strong></div>` : ''}
          ${res.extraDeduct > 0 ? `<div class="item"><div class="body"><div class="t">استقطاعات إضافية</div></div><strong class="num" style="color:var(--danger)">− ${fmtDec(res.extraDeduct)}</strong></div>` : ''}
          <div class="item"><div class="body"><div class="t" style="color:var(--aqua-700)">المبلغ الصافي بيد العميل</div></div><strong class="num" style="color:var(--aqua-700);font-size:1.05rem">${fmtDec(res.netInHand)}</strong></div>
          <div class="item"><div class="body"><div class="t">إجمالي الفائدة طوال المدة (${yearsTxt})</div><div class="s">متوسط الفائدة الشهرية: ${fmtExact(res.monthlyInterestAvg)} · السنوية: ${fmtDec(res.annualInterest)}</div></div><strong class="num">${fmtDec(res.totalInterest)}</strong></div>
          <div class="item"><div class="body"><div class="t">القسط الشهري × ${res.months} شهراً</div><div class="s">نسبة إجمالي الفائدة من الأصل: ${res.totalCostPct.toFixed(1)}% (ما يعادل ${res.effectiveFlatAnnual.toFixed(2)}% ثابتة سنوياً)</div></div><strong class="num">${fmtExact(res.monthly)}</strong></div>
          <div class="item"><div class="body"><div class="t">إجمالي المبلغ المسدّد للجهة التمويلية</div></div><strong class="num" style="font-size:1.05rem">${fmtDec(res.totalRepay)}</strong></div>
        </div>
      </section>

      <section class="card">
        <div class="card-h">
          <h2>${icon('chart')} مقارنة سريعة حسب المدة</h2>
          <span class="xs muted">${isRev ? `بثبات قسط ${fmtDec(res.monthly)}` : `بثبات مبلغ ${fmtDec(res.principal)}`}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>المدة</th>
                <th>القسط الشهري</th>
                <th>المبلغ الصافي بيد العميل</th>
                <th>إجمالي الفائدة</th>
                <th>إجمالي السداد</th>
              </tr>
            </thead>
            <tbody>
              ${comparisons.map((c) => `
                <tr class="clickable" data-pick-m="${c.months}" style="${c.months === res.months ? 'background:var(--aqua-50);font-weight:700' : ''}">
                  <td>${c.months} شهراً <span class="xs muted">(${c.months / 12}س)</span></td>
                  <td class="num">${fmtDec(c.monthly)}</td>
                  <td class="num" style="color:var(--aqua-700)">${fmtDec(c.netInHand)}</td>
                  <td class="num">${fmtDec(c.totalInterest)}</td>
                  <td class="num">${fmtDec(c.totalRepay)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>

      ${res.schedule.length ? `
      <details class="card" style="padding:14px 16px">
        <summary style="cursor:pointer;font-weight:700;color:var(--navy-900)">عرض جدول الأقساط الشهري التفصيلي (${res.schedule.length} قسطاً)</summary>
        <div class="table-wrap" style="margin-top:12px;max-height:360px;overflow:auto">
          <table>
            <thead><tr><th>الشهر</th><th>القسط</th><th>حصة الأصل</th><th>حصة الفائدة</th><th>المتبقي</th></tr></thead>
            <tbody>
              ${res.schedule.map((row) => `
                <tr>
                  <td class="num">${row.month}</td>
                  <td class="num">${fmtExact(row.payment)}</td>
                  <td class="num">${fmtExact(row.principal)}</td>
                  <td class="num">${fmtExact(row.interest)}</td>
                  <td class="num">${fmtDec(row.balance)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </details>` : ''}
    `;

    $('#c-copy', out).onclick = () => copyText(buildShareText(res));
    $('#c-go-rec', out).onclick = () => go('#/recommend');
    $$('[data-pick-m]', out).forEach((tr) => tr.onclick = () => {
      st.months = Number(tr.dataset.pickM);
      $('#c-months', el).value = st.months;
      renderResult();
    });
  }

  // ربط عناصر التحكم
  $$('#c-mode button', el).forEach((b) => b.onclick = () => {
    $$('#c-mode button', el).forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    st.mode = b.dataset.v;
    $('#c-amt-wrap', el).classList.toggle('hidden', st.mode !== 'from_amount');
    $('#c-inst-wrap', el).classList.toggle('hidden', st.mode !== 'from_installment');
    renderResult();
  });

  $$('#c-rtype button', el).forEach((b) => b.onclick = () => {
    $$('#c-rtype button', el).forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    st.rateType = b.dataset.v;
    $('#c-rtype-hint', el).textContent = st.rateType === 'flat'
      ? 'ثابتة: تُحسب النسبة السنوية على كامل أصل المبلغ × عدد السنوات (الشائع في التمويل التجاري).'
      : 'متناقصة (APR): تُحسب الفائدة شهرياً على الرصيد المتبقي فقط فتقل الفائدة كل شهر.';
    renderResult();
  });

  $$('[data-preset]', el).forEach((b) => b.onclick = () => {
    const p = PRESETS[Number(b.dataset.preset)];
    $$('[data-preset]', el).forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    st.presetName = p.name;
    st.annualRate = p.rate;
    st.months = p.months;
    st.feePct = p.fee;
    $('#c-rate', el).value = p.rate;
    $('#c-months', el).value = p.months;
    $('#c-fee', el).value = p.fee;
    renderResult();
  });

  const bindNum = (id, key) => {
    $(id, el).oninput = (e) => { st[key] = Number(e.target.value) || 0; renderResult(); };
  };
  bindNum('#c-amt', 'amount');
  bindNum('#c-inst', 'installment');
  bindNum('#c-months', 'months');
  bindNum('#c-rate', 'annualRate');
  bindNum('#c-fee', 'feePct');
  bindNum('#c-extra', 'extraDeduct');
  $('#c-vat', el).onchange = (e) => { st.feeVat = e.target.checked; renderResult(); };

  $$('[data-qamt]', el).forEach((b) => b.onclick = () => { st.amount = Number(b.dataset.qamt); $('#c-amt', el).value = st.amount; renderResult(); });
  $$('[data-qinst]', el).forEach((b) => b.onclick = () => { st.installment = Number(b.dataset.qinst); $('#c-inst', el).value = st.installment; renderResult(); });
  $$('[data-qm]', el).forEach((b) => b.onclick = () => { st.months = Number(b.dataset.qm); $('#c-months', el).value = st.months; renderResult(); });
  $$('[data-qr]', el).forEach((b) => b.onclick = () => { st.annualRate = Number(b.dataset.qr); $('#c-rate', el).value = st.annualRate; renderResult(); });
  $$('[data-qfee]', el).forEach((b) => b.onclick = () => { st.feePct = Number(b.dataset.qfee); $('#c-fee', el).value = st.feePct; renderResult(); });

  $('#c-reset', el).onclick = () => {
    st.mode = 'from_amount'; st.amount = 500000; st.installment = 15000; st.months = 48;
    st.annualRate = 11.5; st.rateType = 'flat'; st.feePct = 1; st.feeVat = true; st.extraDeduct = 0; st.presetName = '';
    renderCalculator(el);
  };

  renderResult();
}

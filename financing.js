'use strict';
/**
 * محرك ترشيح الجهات التمويلية الديناميكي — جنان برو
 * يقرأ الجهات والشروط والمستندات مباشرة من قاعدة البيانات (financing_products)
 * بحيث أي تعديل أو إضافة يجريها المدير تنعكس فوراً في دليل الجهات والمرشد الإلكتروني وحاسبة التمويل.
 */
const crypto = require('crypto');
const { q } = require('./db');

const M = 1_000_000;

const DOCS_RAJHI_EMKAN_POS = [
  'السجل التجاري',
  'شهادة التوطين',
  'رخصة البلدية (بلدي)',
  'العنوان الوطني للمنشأة والشخصي',
  'مستخرج تجاري',
  'صور للنشاط (من الداخل والخارج)',
  'الموقع من جوجل ماب (Google Maps)',
];
const DOCS_RAJHI_EMKAN_TAX = [
  ...DOCS_RAJHI_EMKAN_POS,
  'الإقرارات الضريبية لآخر 24 شهراً',
  'إشعارات السداد الضريبي لآخر 24 شهراً',
  'شهادة ضريبة القيمة المضافة',
];
const DOCS_GENERAL = [
  'صورة السجل التجاري',
  'صورة الهوية الوطنية',
  'شهادة التأمينات الاجتماعية',
  'شهادة التوطين',
  'شهادة الزكاة والدخل',
  'شهادة ضريبة القيمة المضافة',
  'آخر 6 إقرارات ضريبية',
  'العنوان الوطني (منشأة وشخصي)',
  'عقد الإيجار',
  'كشف حساب لآخر 12 شهر (إكسل + PDF)',
  'رخصة بلدي',
  'ترخيص النشاط (إن وجد)',
  'القوائم المالية (إن وجدت)',
  'دراسة جدوى للمشروع',
  'بروفايل النشاط',
];

const DEFAULT_PRODUCTS = [
  {
    id: 'rajhi_pos', entity: 'مصرف الراجحي', product: 'تمويل نقاط البيع (POS)',
    rateText: '10% سنوياً', annualRate: 0.10, monthlyRate: null, adminFee: 0, termMonths: 36, maxAmount: null,
    age: '24 شهراً (سعودي) / 36 شهراً (استثمار أجنبي)',
    docs: DOCS_RAJHI_EMKAN_POS,
    conditions: ['ألا يكون على المنشأة أي تمويل نقاط بيع قائم لدى أي جهة'],
    rules: {
      requirePOS: true, minAgeSaudi: 24, minAgeForeign: 36, minRevenue: 0, minTaxReturns: 0,
      require24mReturns: false, requireRajhiAccount: false, rejectMultiPartner: false,
      posFinancingPolicy: 'none', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: null, financialStatementsAbove: null,
      warnIfHasPOS: false, autoForeignDoc: true, autoContractDoc: false, noStatementsNote: 'لا يشترط قوائم مالية أو إقرارات ضريبية',
    },
  },
  {
    id: 'rajhi_tax', entity: 'مصرف الراجحي', product: 'تمويل الإقرارات الضريبية',
    rateText: '10% سنوياً', annualRate: 0.10, monthlyRate: null, adminFee: 0, termMonths: 36, maxAmount: null,
    age: '24 شهراً (سعودي) / 36 شهراً (استثمار أجنبي)',
    docs: DOCS_RAJHI_EMKAN_TAX,
    conditions: ['يشترط أن يكون حساب المنشأة البنكي لدى مصرف الراجحي', 'عدم وجود تمويل نقاط بيع قائم', 'مخصص للمنشآت التي لا تمتلك نقاط بيع'],
    rules: {
      requirePOS: false, minAgeSaudi: 24, minAgeForeign: 36, minRevenue: 0, minTaxReturns: 0,
      require24mReturns: true, requireRajhiAccount: true, rejectMultiPartner: false,
      posFinancingPolicy: 'none', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: null, financialStatementsAbove: null,
      warnIfHasPOS: true, autoForeignDoc: true, autoContractDoc: false,
    },
  },
  {
    id: 'emkan_pos', entity: 'شركة إمكان للتمويل', product: 'تمويل نقاط البيع (POS)',
    rateText: 'تبدأ من 13% سنوياً', annualRate: 0.13, monthlyRate: null, adminFee: 0, termMonths: 36, maxAmount: null,
    age: '12 شهراً (سعودي) / 24 شهراً (أجنبي)',
    docs: DOCS_RAJHI_EMKAN_POS,
    conditions: ['تقبل المؤسسات وشركة الشخص الواحد فقط (لا تقبل الشركات متعددة الشركاء)', 'ألا يكون على المنشأة تمويل نقاط بيع قائم', 'استثناء: عميل نقاط الراجحي يمكن تمويله عن طريق سداد المديونية'],
    rules: {
      requirePOS: true, minAgeSaudi: 12, minAgeForeign: 24, minRevenue: 0, minTaxReturns: 0,
      require24mReturns: false, requireRajhiAccount: false, rejectMultiPartner: true,
      posFinancingPolicy: 'rajhi_settlement', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: null, financialStatementsAbove: null,
      warnIfHasPOS: false, autoForeignDoc: true, autoContractDoc: false, noStatementsNote: 'لا يشترط قوائم مالية أو إقرارات ضريبية',
    },
  },
  {
    id: 'emkan_tax', entity: 'شركة إمكان للتمويل', product: 'تمويل الإقرارات الضريبية',
    rateText: 'تبدأ من 13% سنوياً', annualRate: 0.13, monthlyRate: null, adminFee: 0, termMonths: 36, maxAmount: null,
    age: '24 شهراً (سعودي أو مستثمر)',
    docs: DOCS_RAJHI_EMKAN_TAX,
    conditions: ['تقبل المؤسسات وشركة الشخص الواحد فقط (لا تقبل الشركات متعددة الشركاء)', 'لا تشترط حساباً لدى بنك محدد', 'تقبل عميل نقاط الراجحي القائم (تمويل إضافي على الإقرارات)'],
    rules: {
      requirePOS: false, minAgeSaudi: 24, minAgeForeign: 24, minRevenue: 0, minTaxReturns: 0,
      require24mReturns: true, requireRajhiAccount: false, rejectMultiPartner: true,
      posFinancingPolicy: 'rajhi_extra', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: null, financialStatementsAbove: null,
      warnIfHasPOS: true, autoForeignDoc: true, autoContractDoc: false,
    },
  },
  {
    id: 'tanmiah_pos', entity: 'شركة التنمية للتمويل', product: 'تمويل نقاط البيع',
    rateText: '14% + 2% رسوم إدارية', annualRate: 0.14, monthlyRate: null, adminFee: 0.02, termMonths: 18, maxAmount: 1 * M,
    age: '12 شهراً (سعودي أو أجنبي)',
    docs: DOCS_GENERAL,
    conditions: ['إيرادات سنوية لا تقل عن 2 مليون ريال', 'توفر 4 إقرارات ضريبية على الأقل', 'عند وجود تمويل نقاط قائم من جهة أخرى: يشترط سجل فرعي لم يُموَّل'],
    rules: {
      requirePOS: true, minAgeSaudi: 12, minAgeForeign: 12, minRevenue: 2 * M, minTaxReturns: 4,
      require24mReturns: false, requireRajhiAccount: false, rejectMultiPartner: false,
      posFinancingPolicy: 'sub_cr_ok', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: null, financialStatementsAbove: 12 * M,
      warnIfHasPOS: false, autoForeignDoc: true, autoContractDoc: true,
    },
  },
  {
    id: 'tanmiah_invoices', entity: 'شركة التنمية للتمويل', product: 'تمويل فواتير الآجل / المستخلصات (مقاولات)',
    rateText: '1.5% شهرياً', annualRate: 0.18, monthlyRate: 0.015, adminFee: 0, termMonths: 9, maxAmount: 1 * M,
    age: '12 شهراً (سعودي أو أجنبي)',
    docs: [...DOCS_GENERAL, 'عقد المشروع (نشاط مقاولات)'],
    conditions: ['إيرادات سنوية لا تقل عن 3 مليون ريال', 'توفر 4 إقرارات ضريبية على الأقل', 'التنازل عن العقد لصالح شركة التنمية كضمان'],
    rules: {
      requirePOS: false, minAgeSaudi: 12, minAgeForeign: 12, minRevenue: 3 * M, minTaxReturns: 4,
      require24mReturns: false, requireRajhiAccount: false, rejectMultiPartner: false,
      posFinancingPolicy: 'any', requireDeferredInvoices: true, requireContractAssignment: true,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: null, financialStatementsAbove: 12 * M,
      warnIfHasPOS: false, autoForeignDoc: true, autoContractDoc: true,
    },
  },
  {
    id: 'oula', entity: 'شركة الأولى للتمويل', product: 'تمويل المؤسسات',
    rateText: '10%', annualRate: 0.10, monthlyRate: null, adminFee: 0, termMonths: 18, maxAmount: 1 * M,
    age: '24 شهراً',
    docs: DOCS_GENERAL,
    conditions: ['إيرادات سنوية لا تقل عن 3 مليون ريال', 'المديونية القائمة لا تتجاوز 20% من الإيرادات السنوية'],
    rules: {
      requirePOS: false, minAgeSaudi: 24, minAgeForeign: 24, minRevenue: 3 * M, minTaxReturns: 0,
      require24mReturns: false, requireRajhiAccount: false, rejectMultiPartner: false,
      posFinancingPolicy: 'any', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: 20, financialStatementsAbove: null,
      warnIfHasPOS: false, autoForeignDoc: true, autoContractDoc: true, noStatementsNote: 'بدون قوائم مالية للمؤسسات',
    },
  },
  {
    id: 'tajeer', entity: 'شركة تأجير للتمويل', product: 'تمويل المؤسسات',
    rateText: '10%', annualRate: 0.10, monthlyRate: null, adminFee: 0, termMonths: 36, maxAmount: 1 * M,
    age: '24 شهراً',
    docs: DOCS_GENERAL,
    conditions: ['إيرادات سنوية لا تقل عن 3 مليون ريال', 'المديونية القائمة لا تتجاوز 20% من الإيرادات السنوية'],
    rules: {
      requirePOS: false, minAgeSaudi: 24, minAgeForeign: 24, minRevenue: 3 * M, minTaxReturns: 0,
      require24mReturns: false, requireRajhiAccount: false, rejectMultiPartner: false,
      posFinancingPolicy: 'any', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: false, minRentForMortgage: 0, maxDebtRatio: 20, financialStatementsAbove: null,
      warnIfHasPOS: false, autoForeignDoc: true, autoContractDoc: true, noStatementsNote: 'بدون قوائم مالية للمؤسسات',
    },
  },
  {
    id: 'mortgage', entity: 'تمويل الرهن العقاري', product: 'رهن عقاري',
    rateText: 'حسب التقييم', annualRate: null, monthlyRate: null, adminFee: 0, termMonths: null, maxAmount: null,
    age: 'منشأة قائمة أو عقار مؤجر',
    docs: [...DOCS_GENERAL, 'صك العقار', 'عقود الإيجار (إن وجدت)'],
    conditions: ['أحد الشرطين: منشأة قائمة وعليها إيرادات، أو إيجارات عقارية سنوية لا تقل عن 200,000 ريال'],
    rules: {
      requirePOS: false, minAgeSaudi: 0, minAgeForeign: 0, minRevenue: 0, minTaxReturns: 0,
      require24mReturns: false, requireRajhiAccount: false, rejectMultiPartner: false,
      posFinancingPolicy: 'any', requireDeferredInvoices: false, requireContractAssignment: false,
      requireProperty: true, minRentForMortgage: 200000, maxDebtRatio: null, financialStatementsAbove: null,
      warnIfHasPOS: false, autoForeignDoc: true, autoContractDoc: false,
    },
  },
];

// زرع الجهات التمويلية الافتراضية عند أول تشغيل فقط
function seedDefaultProducts() {
  const count = q.get('SELECT COUNT(*) c FROM financing_products').c;
  if (count > 0) return;
  DEFAULT_PRODUCTS.forEach((p, idx) => {
    q.run(`INSERT INTO financing_products(id, entity, product, rate_text, annual_rate, monthly_rate, admin_fee, term_months, max_amount, age_text, docs_json, conditions_json, rules_json, active, sort_order)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      p.id, p.entity, p.product, p.rateText, p.annualRate, p.monthlyRate, p.adminFee || 0,
      p.termMonths, p.maxAmount, p.age, JSON.stringify(p.docs), JSON.stringify(p.conditions), JSON.stringify(p.rules), idx + 1);
  });
}
seedDefaultProducts();

function rowToProduct(r) {
  if (!r) return null;
  let docs = [], conditions = [], rules = {};
  try { docs = JSON.parse(r.docs_json || '[]'); } catch { docs = []; }
  try { conditions = JSON.parse(r.conditions_json || '[]'); } catch { conditions = []; }
  try { rules = JSON.parse(r.rules_json || '{}'); } catch { rules = {}; }
  return {
    id: r.id,
    entity: r.entity,
    product: r.product,
    rateText: r.rate_text || '',
    annualRate: r.annual_rate != null ? Number(r.annual_rate) : null,
    monthlyRate: r.monthly_rate != null ? Number(r.monthly_rate) : null,
    adminFee: Number(r.admin_fee) || 0,
    termMonths: r.term_months != null ? Number(r.term_months) : null,
    maxAmount: r.max_amount != null ? Number(r.max_amount) : null,
    age: r.age_text || '',
    docs: Array.isArray(docs) ? docs : [],
    conditions: Array.isArray(conditions) ? conditions : [],
    rules: rules && typeof rules === 'object' ? rules : {},
    active: !!r.active,
    sortOrder: Number(r.sort_order) || 0,
    updatedAt: r.updated_at,
  };
}

function getProducts(includeInactive = false) {
  const sql = includeInactive
    ? 'SELECT * FROM financing_products ORDER BY active DESC, sort_order ASC, entity ASC'
    : 'SELECT * FROM financing_products WHERE active = 1 ORDER BY sort_order ASC, entity ASC';
  return q.all(sql).map(rowToProduct);
}
function getProduct(id) {
  return rowToProduct(q.get('SELECT * FROM financing_products WHERE id = ?', String(id)));
}

function sanitizeRules(raw = {}) {
  const numOrZero = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
  const numOrNull = (v) => { const x = Number(v); return v !== '' && v != null && Number.isFinite(x) && x > 0 ? x : null; };
  const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';
  const validPolicy = ['any', 'none', 'rajhi_settlement', 'rajhi_extra', 'sub_cr_ok'];
  return {
    requirePOS: bool(raw.requirePOS),
    minAgeSaudi: numOrZero(raw.minAgeSaudi),
    minAgeForeign: numOrZero(raw.minAgeForeign),
    minRevenue: numOrZero(raw.minRevenue),
    minTaxReturns: numOrZero(raw.minTaxReturns),
    require24mReturns: bool(raw.require24mReturns),
    requireRajhiAccount: bool(raw.requireRajhiAccount),
    rejectMultiPartner: bool(raw.rejectMultiPartner),
    posFinancingPolicy: validPolicy.includes(raw.posFinancingPolicy) ? raw.posFinancingPolicy : 'any',
    requireDeferredInvoices: bool(raw.requireDeferredInvoices),
    requireContractAssignment: bool(raw.requireContractAssignment),
    requireProperty: bool(raw.requireProperty),
    minRentForMortgage: numOrZero(raw.minRentForMortgage),
    maxDebtRatio: numOrNull(raw.maxDebtRatio),
    financialStatementsAbove: numOrNull(raw.financialStatementsAbove),
    warnIfHasPOS: bool(raw.warnIfHasPOS),
    autoForeignDoc: raw.autoForeignDoc === undefined ? true : bool(raw.autoForeignDoc),
    autoContractDoc: bool(raw.autoContractDoc),
    noStatementsNote: String(raw.noStatementsNote || '').trim() || undefined,
  };
}

function buildAgeLabel(rules, manualText) {
  if (manualText && String(manualText).trim()) return String(manualText).trim();
  const s = rules.minAgeSaudi || 0, f = rules.minAgeForeign || 0;
  if (!s && !f) return 'حسب التقييم';
  if (s === f) return `${s} شهراً`;
  return `${s} شهراً (سعودي) / ${f} شهراً (أجنبي)`;
}

function saveProduct(id, payload = {}) {
  const existing = id ? getProduct(id) : null;
  const pid = existing ? existing.id : `p_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const entity = String(payload.entity ?? existing?.entity ?? '').trim();
  const product = String(payload.product ?? existing?.product ?? '').trim();
  if (!entity || !product) throw new Error('اسم الجهة التمويلية واسم المنتج مطلوبان');

  const toList = (v, fb) => {
    if (Array.isArray(v)) return v.map((x) => String(x || '').trim()).filter(Boolean);
    if (typeof v === 'string') return v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    return fb || [];
  };

  // السماح بإدخال الفائدة كنسبة مئوية (مثلاً 10 -> 0.10) أو كسر عشري (0.10)
  const parseRate = (v, fb) => {
    if (v === '' || v === null) return null;
    if (v === undefined) return fb ?? null;
    const x = Number(v);
    if (!Number.isFinite(x) || x < 0) return null;
    return x > 1 ? x / 100 : x;
  };
  const parseFee = (v, fb) => {
    if (v === '' || v === null) return 0;
    if (v === undefined) return fb ?? 0;
    const x = Number(v);
    if (!Number.isFinite(x) || x < 0) return 0;
    return x > 1 ? x / 100 : x;
  };
  const parsePosInt = (v, fb) => {
    if (v === '' || v === null) return null;
    if (v === undefined) return fb ?? null;
    const x = Math.round(Number(v));
    return Number.isFinite(x) && x > 0 ? x : null;
  };
  const parsePosNum = (v, fb) => {
    if (v === '' || v === null) return null;
    if (v === undefined) return fb ?? null;
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? x : null;
  };

  const annualRate = parseRate(payload.annualRate, existing?.annualRate);
  const monthlyRate = parseRate(payload.monthlyRate, existing?.monthlyRate);
  const adminFee = parseFee(payload.adminFee, existing?.adminFee);
  const termMonths = parsePosInt(payload.termMonths, existing?.termMonths);
  const maxAmount = parsePosNum(payload.maxAmount, existing?.maxAmount);
  const rules = payload.rules ? sanitizeRules({ ...(existing?.rules || {}), ...payload.rules }) : (existing?.rules || sanitizeRules({}));
  const rateText = String(payload.rateText ?? existing?.rateText ?? (annualRate != null ? `${+(annualRate * 100).toFixed(2)}% سنوياً` : 'حسب التقييم')).trim();
  const ageText = buildAgeLabel(rules, payload.age !== undefined ? payload.age : existing?.age);
  const docs = toList(payload.docs, existing?.docs || DOCS_GENERAL);
  const conditions = toList(payload.conditions, existing?.conditions || []);
  const active = payload.active === undefined ? (existing ? (existing.active ? 1 : 0) : 1) : (payload.active ? 1 : 0);
  const sortOrder = payload.sortOrder != null ? Number(payload.sortOrder) : (existing ? existing.sortOrder : (q.get('SELECT COALESCE(MAX(sort_order), 0) m FROM financing_products').m + 1));
  const now = new Date().toISOString();

  if (existing) {
    q.run(`UPDATE financing_products SET
      entity=?, product=?, rate_text=?, annual_rate=?, monthly_rate=?, admin_fee=?,
      term_months=?, max_amount=?, age_text=?, docs_json=?, conditions_json=?, rules_json=?,
      active=?, sort_order=?, updated_at=? WHERE id=?`,
      entity, product, rateText, annualRate, monthlyRate, adminFee,
      termMonths, maxAmount, ageText, JSON.stringify(docs), JSON.stringify(conditions), JSON.stringify(rules),
      active, sortOrder, now, pid);
  } else {
    q.run(`INSERT INTO financing_products(id, entity, product, rate_text, annual_rate, monthly_rate, admin_fee, term_months, max_amount, age_text, docs_json, conditions_json, rules_json, active, sort_order, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      pid, entity, product, rateText, annualRate, monthlyRate, adminFee,
      termMonths, maxAmount, ageText, JSON.stringify(docs), JSON.stringify(conditions), JSON.stringify(rules),
      active, sortOrder, now);
  }
  return getProduct(pid);
}

function deleteProduct(id) {
  const r = q.run('DELETE FROM financing_products WHERE id = ?', String(id));
  return r.changes > 0;
}

function getRequiredDocsForProduct(p, input = {}) {
  const list = [...(p.docs || [])];
  const r = p.rules || {};
  const addUnique = (doc) => { if (!list.some((x) => x.includes(doc.slice(0, 14)))) list.push(doc); };
  if (input.ownership === 'foreign' && r.autoForeignDoc !== false) {
    addUnique('شهادة الترخيص الاستثماري (منشأة أجنبية)');
  }
  if ((r.requireDeferredInvoices || input.hasDeferredInvoices) && r.autoContractDoc) {
    addUnique('عقد المشروع (نشاط مقاولات)');
  }
  return list;
}

const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const fmtM = (n) => (n >= M ? `${+(n / M).toFixed(2)} مليون` : `${fmt(n)}`);

function normalize(raw = {}) {
  const num = (v) => { const n = Number(String(v ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
  const bool = (v) => v === true || v === 'true' || v === 1 || v === '1' || v === 'yes';
  return {
    name: String(raw.name || '').trim(),
    ownership: raw.ownership === 'foreign' ? 'foreign' : 'saudi',
    entityType: ['establishment', 'single_person_company', 'multi_partner_company'].includes(raw.entityType) ? raw.entityType : 'establishment',
    ageMonths: num(raw.ageMonths),
    annualRevenue: num(raw.annualRevenue),
    hasPOS: bool(raw.hasPOS),
    posFinancing: ['rajhi', 'other'].includes(raw.posFinancing) ? raw.posFinancing : 'none',
    hasUnfundedSubCR: bool(raw.hasUnfundedSubCR),
    taxReturnsCount: num(raw.taxReturnsCount),
    has24mReturns: bool(raw.has24mReturns),
    rajhiAccount: bool(raw.rajhiAccount),
    hasFinancialStatements: bool(raw.hasFinancialStatements),
    existingDebt: num(raw.existingDebt),
    hasDeferredInvoices: bool(raw.hasDeferredInvoices),
    acceptsContractAssignment: bool(raw.acceptsContractAssignment),
    hasProperty: bool(raw.hasProperty),
    annualRent: num(raw.annualRent),
    requestedAmount: num(raw.requestedAmount),
  };
}

/** مساعد لتجميع نتيجة كل منتج */
function checker() {
  const r = { fails: [], warns: [], passes: [], hints: [], gapMonths: 0, hard: false };
  return {
    r,
    need(ok, passText, failText, hint) { if (ok) r.passes.push(passText); else { r.fails.push(failText); if (hint) r.hints.push(hint); } },
    hardNeed(ok, passText, failText) { if (ok) r.passes.push(passText); else { r.fails.push(failText); r.hard = true; } },
    warn(text) { r.warns.push(text); },
    pass(text) { r.passes.push(text); },
    age(i, required) {
      if (!required) return;
      if (i.ageMonths >= required) r.passes.push(`عمر المنشأة ${i.ageMonths} شهراً (المطلوب ${required})`);
      else {
        const gap = required - i.ageMonths;
        r.gapMonths = Math.max(r.gapMonths, gap);
        r.fails.push(`عمر المنشأة ${i.ageMonths} شهراً والمطلوب ${required} شهراً`);
        r.hints.push(`تصبح مؤهلة بعد ${gap} شهراً — أضف تذكير متابعة للعميل`);
      }
    },
  };
}

/** تقييم أي منتج ديناميكياً من قواعده المخزنة في قاعدة البيانات */
function evaluateProduct(p, i, c) {
  const r = p.rules || {};

  // 1. متطلبات هيكلية (نوع المنتج)
  if (r.requirePOS) c.hardNeed(i.hasPOS, 'تمتلك نقاط بيع', 'لا تمتلك المنشأة نقاط بيع');
  if (r.requireDeferredInvoices) c.hardNeed(i.hasDeferredInvoices, 'لديها فواتير آجل / مستخلصات', 'لا توجد فواتير مبيعات آجلة أو مستخلصات مقاولات');
  if (r.requireProperty) {
    c.hardNeed(i.hasProperty, 'يوجد عقار للرهن', 'لا يوجد عقار للرهن');
    const minRent = r.minRentForMortgage || 200000;
    const byRevenue = i.annualRevenue > 0;
    const byRent = i.annualRent >= minRent;
    c.need(byRevenue || byRent,
      byRevenue ? 'منشأة قائمة وعليها إيرادات' : `إيجارات سنوية ${fmt(i.annualRent)} ريال`,
      `لا توجد إيرادات منشأة ولا إيجارات سنوية تبلغ ${fmt(minRent)} ريال`);
  }
  if (r.rejectMultiPartner) {
    c.hardNeed(
      i.entityType !== 'multi_partner_company',
      `الكيان القانوني مقبول لدى ${p.entity} (مؤسسة أو شركة شخص واحد)`,
      `${p.entity} لا تقبل الشركات إلا إذا كانت شركة شخص واحد فقط`,
    );
  }

  // 2. عمر المنشأة (سعودي / أجنبي)
  const reqAge = i.ownership === 'foreign' ? (r.minAgeForeign || 0) : (r.minAgeSaudi || 0);
  if (reqAge > 0) c.age(i, reqAge);

  // 3. الإيرادات السنوية
  if (r.minRevenue > 0) {
    c.need(i.annualRevenue >= r.minRevenue,
      `الإيرادات ${fmtM(i.annualRevenue)} ريال`,
      `الإيرادات ${fmtM(i.annualRevenue)} ريال والحد الأدنى ${fmtM(r.minRevenue)} ريال`);
  }

  // 4. الإقرارات الضريبية
  if (r.require24mReturns) {
    c.need(i.has24mReturns, 'تتوفر إقرارات وإشعارات سداد آخر 24 شهراً', 'لا تتوفر إقرارات وإشعارات سداد ضريبي لآخر 24 شهراً');
  }
  if (r.minTaxReturns > 0) {
    c.need(i.taxReturnsCount >= r.minTaxReturns,
      `يتوفر ${i.taxReturnsCount} إقرارات ضريبية`,
      `يتوفر ${i.taxReturnsCount} إقرارات والمطلوب ${r.minTaxReturns} على الأقل`);
  }

  // 5. حساب الراجحي
  if (r.requireRajhiAccount) {
    c.need(i.rajhiAccount, 'حساب المنشأة لدى مصرف الراجحي', 'حساب المنشأة ليس لدى مصرف الراجحي',
      'يمكن للعميل فتح حساب منشأة لدى الراجحي ثم إعادة الطلب، أو التوجه لجهة لا تشترط بنكاً محدداً');
  }

  // 6. التنازل عن العقد
  if (r.requireContractAssignment) {
    c.need(i.acceptsContractAssignment, `يوافق على التنازل عن العقد لصالح ${p.entity}`, `يشترط التنازل عن العقد لصالح ${p.entity} كضمان`,
      'اشرح للعميل أن التنازل عن العقد هو الضمان المطلوب');
  }

  // 7. سياسة وجود تمويل نقاط بيع قائم
  const pol = r.posFinancingPolicy || 'any';
  if (pol === 'none') {
    c.need(i.posFinancing === 'none', 'لا يوجد تمويل نقاط بيع قائم', 'يوجد تمويل نقاط بيع قائم على المنشأة',
      i.posFinancing === 'rajhi' ? 'بديل: إمكان (سداد مديونية الراجحي أو تمويل على الإقرارات)' : 'بديل: التنمية إذا توفر سجل فرعي غير ممول');
  } else if (pol === 'rajhi_settlement') {
    if (i.posFinancing === 'none') c.pass('لا يوجد تمويل نقاط بيع قائم');
    else if (i.posFinancing === 'rajhi') c.warn('يوجد تمويل نقاط قائم من الراجحي: يتم التمويل عن طريق سداد مديونية الراجحي (ميزة استثنائية)');
    else c.need(false, '', 'يوجد تمويل نقاط بيع قائم من جهة غير الراجحي');
  } else if (pol === 'rajhi_extra') {
    if (i.posFinancing === 'rajhi') c.pass('عميل نقاط الراجحي: يمكن استخراج تمويل إضافي على الإقرارات (ميزة استثنائية)');
    else if (i.posFinancing === 'other') c.warn('يوجد تمويل نقاط من جهة غير الراجحي — تأكد من سياسة الجهة قبل الرفع');
  } else if (pol === 'sub_cr_ok') {
    if (i.posFinancing !== 'none') {
      c.need(i.hasUnfundedSubCR, 'يوجد سجل فرعي غير ممول (يسمح بتمويل نقاط جديد رغم التمويل القائم)',
        'يوجد تمويل نقاط قائم ولا يوجد سجل فرعي غير ممول', 'إذا كان لدى العميل سجل فرعي لم يُموَّل يصبح مؤهلاً');
    } else c.pass('لا يوجد تمويل نقاط قائم (لا يلزم سجل فرعي)');
  }

  // 8. الحد الأقصى للمديونية القائمة كنسبة من الإيرادات
  if (r.maxDebtRatio > 0) {
    if (i.existingDebt > 0) {
      const limit = i.annualRevenue * (r.maxDebtRatio / 100);
      const pct = i.annualRevenue ? Math.round((i.existingDebt / i.annualRevenue) * 100) : 100;
      c.need(i.existingDebt <= limit,
        `المديونية القائمة ${pct}% من الإيرادات (الحد ${r.maxDebtRatio}%)`,
        `المديونية القائمة ${pct}% من الإيرادات وتتجاوز حد ${r.maxDebtRatio}%`,
        `يجب ألا تتجاوز المديونية ${fmt(limit)} ريال`);
    } else c.pass('لا توجد مديونية قائمة');
  }

  // 9. شرط القوائم المالية فوق سقف إيرادات معين
  if (r.financialStatementsAbove > 0) {
    if (i.annualRevenue > r.financialStatementsAbove) {
      if (i.hasFinancialStatements) c.pass(`الإيرادات تتجاوز ${fmtM(r.financialStatementsAbove)} وتتوفر قوائم مالية`);
      else c.warn(`الإيرادات تتجاوز ${fmtM(r.financialStatementsAbove)}: يشترط قوائم مالية (معتمدة أو داخلية) للحصول على كامل السقف`);
    } else c.pass(`لا يشترط قوائم مالية (الإيرادات لا تتجاوز ${fmtM(r.financialStatementsAbove)})`);
  }

  if (r.warnIfHasPOS && i.hasPOS && i.posFinancing === 'none') {
    c.warn('المنشأة تمتلك نقاط بيع — منتج نقاط البيع قد يكون أنسب وأسرع');
  }
  if (r.noStatementsNote) c.pass(r.noStatementsNote);
}

function estimate(p, amount) {
  if (!amount || p.annualRate == null || !p.termMonths) return null;
  const financed = p.maxAmount ? Math.min(amount, p.maxAmount) : amount;
  const profit = p.monthlyRate ? financed * p.monthlyRate * p.termMonths : financed * p.annualRate * (p.termMonths / 12);
  const fee = financed * (p.adminFee || 0);
  const total = financed + profit;
  return {
    financed: Math.round(financed), profit: Math.round(profit), fee: Math.round(fee),
    total: Math.round(total), monthly: Math.round(total / p.termMonths), capped: p.maxAmount && amount > p.maxAmount,
  };
}

function recommend(rawInput) {
  const input = normalize(rawInput);
  const activeProducts = getProducts(false);
  const results = activeProducts.map((p) => {
    const c = checker();
    evaluateProduct(p, input, c);
    const { fails, warns, passes, hints, gapMonths, hard } = c.r;
    const status = fails.length ? 'ineligible' : warns.length ? 'conditional' : 'eligible';
    return {
      ...p, docs: getRequiredDocsForProduct(p, input), status, fails, warns, passes, hints, gapMonths,
      nearMiss: fails.length === 1 && !hard,
      estimate: status !== 'ineligible' ? estimate(p, input.requestedAmount) : null,
    };
  });
  const order = { eligible: 0, conditional: 1, ineligible: 2 };
  results.sort((a, b) =>
    order[a.status] - order[b.status]
    || (a.status === 'ineligible' ? a.fails.length - b.fails.length : 0)
    || ((a.annualRate ?? 9) + (a.adminFee || 0)) - ((b.annualRate ?? 9) + (b.adminFee || 0))
    || (b.termMonths || 0) - (a.termMonths || 0));

  const eligible = results.filter((r) => r.status !== 'ineligible');
  const advice = buildAdvice(input, results);
  return { input, results, best: eligible[0] || null, eligibleCount: eligible.length, advice };
}

function buildAdvice(i, results) {
  const a = [];
  const ok = results.filter((r) => r.status !== 'ineligible');
  if (ok.length >= 2) a.push(`لديك ${ok.length} خيارات مناسبة — اعرض على العميل أفضل خيارين (الأقل تكلفة والأطول مدة) ليشعر بأن لديه بديلاً.`);
  if (ok.length === 0) a.push('لا توجد جهة مطابقة حالياً — لا تخسر العميل: سجّل بياناته وحدد موعد متابعة عند اكتمال الشروط.');
  const near = results.filter((r) => r.nearMiss && r.status === 'ineligible');
  if (near.length) a.push(`قريب من الأهلية لدى: ${[...new Set(near.map((r) => r.entity))].join('، ')} — ينقصه شرط واحد فقط.`);
  const minGap = Math.min(...results.filter((r) => r.gapMonths > 0).map((r) => r.gapMonths));
  if (Number.isFinite(minGap) && minGap <= 6) a.push(`عمر المنشأة سيكتمل لجهات إضافية بعد ${minGap} أشهر فقط — جدول متابعة في ذلك التاريخ.`);
  if (i.posFinancing === 'rajhi') a.push('عميل نقاط الراجحي: استفد من الميزة الاستثنائية لدى إمكان (سداد المديونية أو تمويل على الإقرارات).');
  if (i.hasProperty && i.annualRent >= 200000) a.push('يملك عقاراً بإيجار يتجاوز 200 ألف — الرهن العقاري خيار قوي لمبالغ أعلى.');
  if (i.annualRevenue > 12 * M && !i.hasFinancialStatements) a.push('إيرادات المنشأة كبيرة: جهّز قوائم مالية (ولو داخلية) لرفع المبلغ لدى التنمية.');
  if (!i.has24mReturns && i.taxReturnsCount >= 8) a.push('اسأل العميل عن إشعارات السداد الضريبي لآخر 24 شهراً — قد يفتح له ذلك الراجحي وإمكان.');
  a.push('بعد إرسال العرض: تابع خلال 48 ساعة كحد أقصى — أغلب الصفقات تضيع بسبب تأخر المتابعة.');
  return a;
}

module.exports = {
  get PRODUCTS() { return getProducts(false); },
  DEFAULT_PRODUCTS,
  DOCS_GENERAL,
  DOCS_RAJHI_EMKAN_POS,
  DOCS_RAJHI_EMKAN_TAX,
  getProducts,
  getProduct,
  saveProduct,
  deleteProduct,
  recommend,
  normalize,
};

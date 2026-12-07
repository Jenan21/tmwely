'use strict';
/** المرشد الذكي: يحسب التنبيهات والإحصاءات والنصائح لكل موظف */
const { q, getSettings } = require('./db');

const TYPE_LABEL = { client: 'العميل', broker: 'الوسيط', company: 'الجهة', other: '' };
const CLOSED = ['funded', 'rejected', 'lost', 'inactive'];

function tzDate(d = new Date(), tz = 'Asia/Riyadh') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function tzHour(d = new Date(), tz = 'Asia/Riyadh') {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(d)) % 24;
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
/** فرق الأيام التقويمية بتوقيت المنشأة */
function daysBetween(fromIso, tz) {
  const a = new Date(tzDate(new Date(fromIso), tz) + 'T00:00:00Z');
  const b = new Date(tzDate(new Date(), tz) + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}
/** بداية اليوم المحلي بصيغة UTC ISO (لاستعلامات اليوم) */
function dayStartIso(dateStr, tz) {
  // نحسب الإزاحة الحالية للمنطقة الزمنية
  const probe = new Date(dateStr + 'T12:00:00Z');
  const local = new Date(probe.toLocaleString('en-US', { timeZone: tz }));
  const utc = new Date(probe.toLocaleString('en-US', { timeZone: 'UTC' }));
  const offsetMs = local - utc;
  return new Date(new Date(dateStr + 'T00:00:00Z').getTime() - offsetMs).toISOString();
}
const plural = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
const daysText = (n) => plural(n, 'يوم واحد', 'يومين', 'أيام', 'يوماً');

function dayStats(userId, date, s) {
  const from = dayStartIso(date, s.timezone);
  const to = dayStartIso(addDays(date, 1), s.timezone);
  const rows = q.all('SELECT type, outcome, contact_id FROM interactions WHERE user_id = ? AND created_at >= ? AND created_at < ?', userId, from, to);
  const calls = rows.filter((r) => r.type === 'call').length;
  const touches = rows.length;
  const offers = rows.filter((r) => r.type === 'offer').length;
  const deals = rows.filter((r) => r.outcome === 'deal').length;
  const uniqueContacts = new Set(rows.map((r) => r.contact_id)).size;
  const newContacts = q.get('SELECT COUNT(*) n FROM contacts WHERE owner_id = ? AND created_at >= ? AND created_at < ?', userId, from, to).n;
  const tasks = q.get('SELECT COUNT(*) total, COALESCE(SUM(done),0) done FROM tasks WHERE user_id = ? AND date = ?', userId, date);
  const report = q.get('SELECT id FROM reports WHERE user_id = ? AND date = ?', userId, date);
  const recs = q.get('SELECT COUNT(*) n FROM recommendations WHERE user_id = ? AND created_at >= ? AND created_at < ?', userId, from, to).n;

  const target = Number(s.daily_call_target) || 15;
  const ncTarget = Number(s.daily_new_contacts_target) || 3;
  let score = 0;
  score += Math.min(40, (touches / target) * 40);
  score += Math.min(15, offers * 7.5);
  score += Math.min(15, (newContacts / ncTarget) * 15);
  score += tasks.total ? 10 * (tasks.done / tasks.total) : 0;
  score += tasks.total ? 5 : 0;
  score += report ? 10 : 0;
  score += Math.min(5, recs * 2.5);
  return {
    calls, touches, offers, deals, uniqueContacts, newContacts, recs,
    tasksTotal: tasks.total, tasksDone: tasks.done, reportDone: !!report,
    target, newContactsTarget: ncTarget, score: Math.round(Math.min(100, score)),
  };
}

function computeAlerts(userId, s = getSettings()) {
  const tz = s.timezone;
  const today = tzDate(new Date(), tz);
  const hour = tzHour(new Date(), tz);
  const alerts = [];
  const push = (level, text, extra = {}) => alerts.push({ level, text, ...extra });

  const contacts = q.all(`
    SELECT c.*,
      (SELECT COUNT(*) FROM interactions i WHERE i.contact_id = c.id AND i.type = 'offer') AS offers
    FROM contacts c WHERE c.owner_id = ? AND c.archived = 0`, userId);

  const repeatDays = Number(s.repeat_financing_days) || 90;
  const reengageDays = Number(s.reengage_unfunded_days) || 60;
  for (const c of contacts) {
    if (c.status === 'funded') {
      const fundedRef = c.funded_at || c.updated_at;
      if (fundedRef) {
        const fundedDays = daysBetween(fundedRef, tz);
        if (fundedDays >= repeatDays) {
          const estName = c.company || c.name;
          push('warn',
            `لقد مرّ ${daysText(fundedDays)} على استلام التمويل لـ ${estName} — لماذا لا تتواصل معه وتعرض عليه تمويلاً جديداً؟`,
            { contactId: c.id, contactName: c.name, company: c.company || null, contactType: c.type, phone: c.phone, days: fundedDays, kind: 'repeat_financing', priority: 1 });
        }
      }
      continue;
    }
    if (c.status === 'rejected' || c.status === 'lost') {
      const refClosed = c.last_contact_at || c.updated_at || c.created_at;
      const idleDays = daysBetween(refClosed, tz);
      if (idleDays >= reengageDays) {
        const estName = c.company || c.name;
        const reasonPart = c.incomplete_reason ? ` (السبب السابق: ${c.incomplete_reason})` : '';
        push('info',
          `لقد مرّ ${daysText(idleDays)} على ${estName} ولم تستلم تمويلاً${reasonPart} — لماذا لا تتواصل معها الآن؟ ربما زال العائق أو ارتفعت إيراداتها وتطلب تمويلاً جديداً!`,
          { contactId: c.id, contactName: c.name, company: c.company || null, reason: c.incomplete_reason || null, contactType: c.type, phone: c.phone, days: idleDays, kind: 'reengage_unfunded', priority: 2 });
      }
      continue;
    }
    if (CLOSED.includes(c.status)) continue;
    const label = TYPE_LABEL[c.type] || '';
    const who = `${label} ${c.name}`.trim();
    const ref = c.last_contact_at || c.created_at;
    const days = daysBetween(ref, tz);
    const base = { contactId: c.id, contactName: c.name, contactType: c.type, phone: c.phone, days };

    if (c.next_followup && c.next_followup <= today) {
      const late = Math.round((new Date(today) - new Date(c.next_followup)) / 86400000);
      push(late > 0 ? 'danger' : 'warn',
        late > 0 ? `موعد متابعة ${who} تأخر ${daysText(late)} — اتصل به الآن` : `لديك موعد متابعة اليوم مع ${who}`,
        { ...base, kind: 'followup', priority: late > 0 ? 1 : 2 });
      continue;
    }
    if (!c.last_contact_at) {
      if (days >= 1) push('danger', `أضفت ${who} منذ ${daysText(days)} ولم تتواصل معه حتى الآن`, { ...base, kind: 'never', priority: 1 });
      else push('info', `ابدأ أول تواصل مع ${who} اليوم — الانطباع الأول يصنع الصفقة`, { ...base, kind: 'new', priority: 4 });
      continue;
    }
    if (c.type === 'client') {
      if (c.status === 'interested' && !c.offers) {
        push('warn', `${who} مهتم ولم ترسل له عرضاً بعد — استخدم أداة الترشيح وأرسل العرض`, { ...base, kind: 'offer', priority: 2 });
        continue;
      }
      if (c.status === 'offer_sent' && days >= s.offer_followup_days) {
        push('danger', `أرسلت عرضاً إلى ${who} منذ ${daysText(days)} ولم تتابعه — العرض يبرد مع الوقت`, { ...base, kind: 'offer_followup', priority: 1 });
        continue;
      }
      if (c.status === 'docs' && days >= 2) {
        push('warn', `ذكّر ${who} باستكمال المستندات (آخر تواصل منذ ${daysText(days)})`, { ...base, kind: 'docs', priority: 2 });
        continue;
      }
      if (c.status === 'submitted' && days >= 3) {
        push('info', `ملف ${who} مرفوع للجهة منذ ${daysText(days)} — تابع مع الجهة وطمئن العميل`, { ...base, kind: 'submitted', priority: 3 });
        continue;
      }
    }
    const threshold = c.type === 'broker' ? s.broker_followup_days : c.type === 'client' ? s.client_followup_days : s.partner_followup_days;
    if (days >= threshold) {
      const msg = c.type === 'broker'
        ? `لقد مرّ ${daysText(days)} ولم تتصل على الوسيط ${c.name} تسلّم عليه وتسأله عن المعاملات الجديدة`
        : c.type === 'client'
          ? `لقد مرّ ${daysText(days)} ولم تتواصل مع العميل ${c.name} — تواصل معه الآن قبل أن يبرد الطلب`
          : `لقد مرّ ${daysText(days)} ولم تتواصل مع ${who}`;
      push(days >= threshold * 2 ? 'danger' : 'warn', msg, { ...base, kind: 'stale', priority: days >= threshold * 2 ? 1 : 2 });
    }
  }

  // تنبيهات يومية عامة
  const att = q.get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', userId, today);
  const stats = dayStats(userId, today, s);
  if (!stats.tasksTotal) push('warn', 'لم تضع خطة يومك بعد — حدد 3 مهام على الأقل قبل أن تبدأ', { kind: 'plan', priority: 2, action: 'daily' });
  const yesterdayAtt = q.get('SELECT id FROM attendance WHERE user_id = ? AND date < ? ORDER BY date DESC LIMIT 1', userId, today);
  if (yesterdayAtt) {
    const last = q.get('SELECT date FROM attendance WHERE id = ?', yesterdayAtt.id).date;
    if (!q.get('SELECT id FROM reports WHERE user_id = ? AND date = ?', userId, last)) {
      push('warn', `لم تكتب تقرير يوم ${last} — ماذا أنجزت؟`, { kind: 'report', priority: 3, action: 'daily' });
    }
  }
  const endHour = Number(String(s.work_end || '17:00').split(':')[0]);
  if (att && att.check_in_at && !att.check_out_at && hour >= endHour - 1) {
    push('info', 'اقترب نهاية الدوام: اكتب تقرير اليوم وسجّل انصرافك', { kind: 'checkout', priority: 3, action: 'daily' });
  }
  if (hour >= 12 && stats.touches < stats.target) {
    push('info', `تواصلت ${stats.touches} مرة اليوم من هدف ${stats.target} — باقي ${stats.target - stats.touches}`, { kind: 'target', priority: 4 });
  }
  const brokers = contacts.filter((c) => c.type === 'broker' && !CLOSED.includes(c.status)).length;
  if (brokers < 5) push('info', `لديك ${brokers} وسطاء نشطين فقط — الهدف 10 وسطاء على الأقل لضمان تدفق العملاء`, { kind: 'network', priority: 5, action: 'contacts' });
  const lastClient = q.get("SELECT MAX(created_at) m FROM contacts WHERE owner_id = ? AND type = 'client'", userId).m;
  if (!lastClient || daysBetween(lastClient, tz) >= 5) {
    push('info', lastClient ? `لم تضف عميلاً جديداً منذ ${daysText(daysBetween(lastClient, tz))} — خصص ساعة اليوم لعملاء جدد` : 'لم تسجّل أي عميل بعد — ابدأ بإضافة عملائك', { kind: 'pipeline', priority: 5, action: 'contacts' });
  }

  alerts.sort((a, b) => (a.priority || 9) - (b.priority || 9) || (b.days || 0) - (a.days || 0));
  return { alerts, stats, today };
}

const TIPS = [
  { cat: 'المبيعات', text: 'ابدأ يومك بأصعب مكالمة. طاقتك في الصباح أعلى، والمكالمات المؤجلة تتراكم.' },
  { cat: 'المبيعات', text: 'لا تسأل العميل "هل تحتاج تمويل؟" بل اسأله: "ما الخطوة القادمة التي تريد تمويلها لتوسيع نشاطك؟"' },
  { cat: 'المبيعات', text: 'اعرض دائماً خيارين لا ثلاثة: الأقل تكلفة والأطول مدة. كثرة الخيارات تؤخر القرار.' },
  { cat: 'المبيعات', text: 'كل اعتراض هو طلب لمعلومة إضافية. "النسبة عالية" تعني: وضّح لي القسط الشهري مقارنة بالعائد.' },
  { cat: 'المبيعات', text: 'اختم كل مكالمة بموعد محدد: "أتصل بك الأحد الساعة 10 لنستكمل المستندات؟" ثم سجّله في التطبيق.' },
  { cat: 'المبيعات', text: 'المتابعة خلال 24-48 ساعة من إرسال العرض ترفع نسبة الإغلاق بشكل كبير. لا تنتظر العميل يتصل بك.' },
  { cat: 'المبيعات', text: 'اسأل عن نقاط البيع والإقرارات في أول دقيقتين — هذان السؤالان يحددان 70% من الجهات المناسبة.' },
  { cat: 'الوسطاء', text: 'الوسيط شريك لا مورد. اتصل به مرة كل 3 أيام حتى لو لم يكن لديه عميل — سؤال بسيط يبقيك في ذهنه.' },
  { cat: 'الوسطاء', text: 'أرسل للوسطاء ملخصاً أسبوعياً بالجهات وشروطها المحدثة. الوسيط الذي يفهم الشروط يرسل لك عملاء مؤهلين.' },
  { cat: 'الوسطاء', text: 'اشكر الوسيط علناً عند نجاح أي صفقة من طرفه وأخبره بالنتيجة فوراً — هذا يضاعف إحالاته.' },
  { cat: 'الوسطاء', text: 'صنّف وسطاءك: من أحال صفقة خلال 30 يوماً يستحق اتصالاً أسبوعياً وزيارة شهرية.' },
  { cat: 'التسويق', text: 'اطلب من كل عميل تم تمويله إحالة شخصين من معارفه أصحاب المنشآت. العميل الراضي أفضل مسوّق.' },
  { cat: 'التسويق', text: 'استخدم حالة الواتساب يومياً: معلومة تمويلية قصيرة أو قصة نجاح (بدون أسماء). الظهور المستمر يجلب الاستفسارات.' },
  { cat: 'التسويق', text: 'استهدف القطاعات التي تملك نقاط بيع بكثرة: المطاعم، الصيدليات، محلات التجزئة، المغاسل. هي الأسرع موافقة.' },
  { cat: 'التسويق', text: 'شركات المقاولات ذات المستخلصات مرشحة قوية لمنتج التنمية للفواتير — ابحث عنها في المناقصات والمشاريع القائمة.' },
  { cat: 'التسويق', text: 'زُر الغرف التجارية وفعاليات رواد الأعمال — اجمع 5 بطاقات أعمال في كل فعالية وسجّلها في التطبيق في نفس اليوم.' },
  { cat: 'المعرفة', text: 'عميل لديه تمويل نقاط من الراجحي؟ لا تقل له "لا يمكن". إمكان تقبله بسداد المديونية أو على الإقرارات.' },
  { cat: 'المعرفة', text: 'المنشأة الأجنبية عند الراجحي تحتاج 36 شهراً، بينما إمكان تقبلها من 24 شهراً. اعرف الفرق لتوجه بسرعة.' },
  { cat: 'المعرفة', text: 'منشأة عمرها سنة فقط؟ إمكان تقبل تمويل نقاط البيع للمنشأة السعودية من 12 شهراً (مؤسسة أو شركة شخص واحد)، والتنمية تقبل سعودية أو أجنبية من 12 شهراً (بشرط 4 إقرارات والإيراد المطلوب).' },
  { cat: 'المعرفة', text: 'المديونية القائمة تقتل الطلب عند الأولى وتأجير إذا تجاوزت 20% من الإيرادات. احسبها قبل الرفع لتوفر وقتك.' },
  { cat: 'المعرفة', text: 'العميل يملك عقاراً مؤجراً بـ 200 ألف سنوياً أو أكثر؟ الرهن العقاري يفتح له مبالغ أكبر من التمويلات العادية.' },
  { cat: 'الإنتاجية', text: 'قاعدة 10-3-1: عشر مكالمات تنتج ثلاثة مهتمين، وثلاثة مهتمين ينتجون صفقة. الأرقام تعمل لصالحك إن التزمت.' },
  { cat: 'الإنتاجية', text: 'سجّل كل مكالمة فور انتهائها — دقيقة الآن توفر عليك ساعة بحث وتمنع نسيان المتابعة.' },
  { cat: 'الإنتاجية', text: 'خصص ساعة "بلا مقاطعة" يومياً للمكالمات فقط: أغلق الإشعارات واتصل بقائمة المتابعة كاملة.' },
  { cat: 'الإنتاجية', text: 'نهاية كل يوم: اكتب 3 مهام للغد. ستبدأ يومك التالي بوضوح بدلاً من التفكير فيما يجب فعله.' },
  { cat: 'الإنتاجية', text: 'راجع العملاء "غير المؤهلين حالياً" كل شهر — عمر المنشأة يزيد والإيرادات تتغير، والعميل المرفوض اليوم قد يُقبل غداً.' },
  { cat: 'العميل', text: 'جهّز للعميل قائمة المستندات مكتوبة في رسالة واحدة واضحة. نقص المستندات أكبر سبب لتأخر الصفقات.' },
  { cat: 'العميل', text: 'تحدث بلغة الأرقام: "قسطك الشهري التقريبي كذا" أوضح للعميل من "النسبة 10%".' },
  { cat: 'العميل', text: 'اتصل بالعميل لتبلغه بكل تقدم في ملفه حتى لو بسيط. الصمت يجعله يبحث عن مكتب آخر.' },
  { cat: 'العميل', text: 'بعد التمويل بأسبوعين اتصل للاطمئنان فقط. هذه المكالمة تبني ولاءً وتأتي بإحالات وتمويلات مستقبلية.' },
];

const IDEAS = [
  { title: 'صمّم إعلاناً وأرسله لعملائك', text: 'لماذا لا تصمم إعلاناً مرتباً عن تمويل نقاط البيع (بدون قوائم مالية) وترسله لقائمة عملائك ووسطائك على الواتساب اليوم؟' },
  { title: 'أعلن على فيسبوك وقروبات الأعمال', text: 'لماذا لا تصمم إعلاناً جذاباً وتنشره في فيسبوك ومجموعات أصحاب المطاعم والمقاولين والتجار؟ إعلان واحد قد يجلب لك 5 عملاء جادين.' },
  { title: 'حالة الواتساب يومياً', text: 'لماذا لا تنشر في حالة الواتساب الآن بوستاً قصيراً عن تمويل المنشآت حتى مليون ريال بدون قوائم مالية؟ أغلب عملائك يشاهدون الحالة يومياً.' },
  { title: 'اتصال سلام على الوسطاء', text: 'لماذا لا تختار 3 وسطاء الآن وتسلّم عليهم وتسألهم: "هل عندكم معاملات جديدة هذا الأسبوع نخلصها لكم؟" — السؤال البسيط يحرك السوق.' },
  { title: 'فيديو قصير على سناب وتيك توك', text: 'لماذا لا تنشر مقطعاً قصيراً (30 ثانية) تشرح فيه: "عندك نقاط بيع؟ تقدر تحصل على تمويل بـ 10% بدون قوائم مالية" مع رقم تواصلك؟' },
  { title: 'استغل عملاء الراجحي الحاليين', text: 'لماذا لا تبحث عن منشآت لديها تمويل نقاط بيع قائم من الراجحي وتخبرهم أن لديهم فرصة تمويل إضافي عبر إمكان؟ أغلبهم لا يعرف هذه الميزة!' },
  { title: 'اطلب إحالات من عملائك', text: 'لماذا لا تتصل بآخر 3 عملاء تم تمويلهم، تطمئن عليهم وتطلب من كل واحد ترشيح صاحب منشأة من معارفه؟' },
  { title: 'استهدف قطاعاً واحداً اليوم', text: 'لماذا لا تختار قطاعاً واحداً هذا الأسبوع (مطاعم، مقاولات، صيدليات، مغاسل) وتجمع 20 رقماً من خرائط قوقل وتتصل بهم؟' },
  { title: 'راجع العملاء غير المؤهلين سابقاً', text: 'لماذا لا تراجع العملاء الذين لم يتأهلوا قبل أشهر؟ ربما اكتمل عمر منشأتهم الآن وأصبحوا مؤهلين فوراً!' },
  { title: 'زيارة ميدانية سريعة', text: 'لماذا لا تزور وسيطاً أو 3 محلات تجارية قريبة منك اليوم وتسلّمهم بطاقتك وتشرح لهم التمويل في دقيقتين؟' },
  { title: 'قائمة بث أسبوعية للوسطاء', text: 'لماذا لا تنشئ قائمة بث واتساب لوسطائك وترسل لهم كل أحد ملخص الجهات التمويلية والشروط المحدثة لتبقى أول من يخطر ببالهم؟' },
  { title: 'إعلان لقطاع المقاولات', text: 'لماذا لا تنشر إعلاناً مخصصاً لشركات المقاولات عن تمويل المستخلصات والفواتير الآجلة حتى مليون ريال خلال 9 أشهر؟' },
];

const AD_TEMPLATES = [
  {
    channel: 'واتساب / فيسبوك — نقاط البيع',
    text: '💼 لأصحاب المؤسسات والشركات في المملكة\nهل لديك نقاط بيع (POS) وعمر منشأتك سنتان فأكثر؟\n✅ تمويل يصل إلى 36 شهراً\n✅ فائدة تبدأ من 10% سنوياً\n✅ بدون قوائم مالية وبدون إقرارات ضريبية\n📩 تواصل معنا الآن لدراسة أهلية منشأتك مجاناً — جنان برو للاستشارات التمويلية.',
  },
  {
    channel: 'واتساب / سناب — تمويل المؤسسات',
    text: '🚀 وسّع نشاط مؤسستك الآن!\nتمويل مؤسسات يصل حتى 1,000,000 ريال:\n• بدون قوائم مالية\n• فائدة 10% ومدة سداد تصل إلى 36 شهراً\n• للأنشطة ذات الإيرادات 3 مليون ريال فأكثر\nتواصل معنا لنرشّح لك الجهة الأنسب خلال دقائق.',
  },
  {
    channel: 'فيسبوك / لينكدإن — المقاولات',
    text: '🏗️ لشركات ومؤسسات المقاولات:\nلا تنتظر تحصيل المستخلصات لتبدأ مشروعك القادم!\nتمويل فواتير المبيعات الآجلة والمستخلصات حتى 1,000,000 ريال — عمر منشأة سنة فأكثر.\nتواصل معنا الآن للبدء.',
  },
  {
    channel: 'رسالة سلام للوسطاء (واتساب)',
    text: 'السلام عليكم ورحمة الله وبركاته، حياك الله يا غالي 🌹\nحبينا نسلم عليك ونسأل عن أخبارك، إذا عندك أي معاملات جديدة (نقاط بيع، إقرارات، مؤسسات، مقاولات، أو رهن عقاري) جاهزين نخدمك ونرشح لك أفضل جهة بأسرع وقت.',
  },
];

function tipOfDay(userId, offset = 0) {
  const dayIndex = Math.floor(Date.now() / 86400000);
  return TIPS[(dayIndex + userId * 7 + offset) % TIPS.length];
}
function ideaOfDay(userId, offset = 0) {
  const dayIndex = Math.floor(Date.now() / 86400000);
  return IDEAS[(dayIndex + userId * 3 + offset) % IDEAS.length];
}

const DEAL_DOC_PRESETS = {
  general: [
    'صورة السجل التجاري', 'صورة الهوية الوطنية', 'شهادة التأمينات الاجتماعية', 'شهادة التوطين',
    'شهادة الزكاة والدخل', 'شهادة ضريبة القيمة المضافة', 'آخر 6 إقرارات ضريبية',
    'العنوان الوطني (منشأة وشخصي)', 'عقد الإيجار', 'كشف حساب لآخر 12 شهر (إكسل + PDF)',
    'رخصة بلدي', 'ترخيص النشاط (إن وجد)', 'القوائم المالية (إن وجدت)', 'دراسة جدوى للمشروع', 'بروفايل النشاط',
  ],
  rajhi_pos: [
    'السجل التجاري', 'شهادة التوطين', 'رخصة البلدية (بلدي)', 'العنوان الوطني للمنشأة والشخصي',
    'مستخرج تجاري', 'صور للنشاط (من الداخل والخارج)', 'الموقع من جوجل ماب (Google Maps)',
  ],
  rajhi_tax: [
    'السجل التجاري', 'شهادة التوطين', 'رخصة البلدية (بلدي)', 'العنوان الوطني للمنشأة والشخصي',
    'مستخرج تجاري', 'صور للنشاط (من الداخل والخارج)', 'الموقع من جوجل ماب (Google Maps)',
    'الإقرارات الضريبية لآخر 24 شهراً', 'إشعارات السداد الضريبي لآخر 24 شهراً', 'شهادة ضريبة القيمة المضافة',
  ],
};

function getDealMissingDocs(deal) {
  let details = {};
  try { details = deal.details_json ? JSON.parse(deal.details_json) : {}; } catch { details = {}; }
  const preset = details.doc_preset || 'general';
  const required = [...(DEAL_DOC_PRESETS[preset] || DEAL_DOC_PRESETS.general)];
  if (details.is_foreign) required.push('شهادة الترخيص الاستثماري (شركة أجنبية)');
  if (details.is_contracting && preset === 'general') required.push('عقد المشروع (نشاط مقاولات)');
  const checked = new Set(Array.isArray(details.docs_checked) ? details.docs_checked : []);
  const missing = required.filter((d) => !checked.has(d));
  return { total: required.length, checkedCount: required.length - missing.length, missing };
}

function formatTimeNowAr(tz = 'Asia/Riyadh') {
  return new Intl.DateTimeFormat('ar-SA', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date());
}

function formatMinsAr(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(total / 60), m = total % 60;
  const hTxt = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
  const mTxt = m === 0 ? '' : m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
  if (hTxt && mTxt) return `${hTxt} و${mTxt}`;
  return hTxt || mTxt || 'أقل من دقيقة';
}

/** التقييم اليومي المفصّل من المشرف الذكي */
function computeEvaluation(userId, date, s = getSettings()) {
  const st = dayStats(userId, date, s);
  const yesterday = dayStats(userId, addDays(date, -1), s);
  let weekSum = 0;
  for (let i = 1; i <= 7; i++) weekSum += dayStats(userId, addDays(date, -i), s).score;
  const weekAvg = Math.round(weekSum / 7);

  const score = st.score;
  let grade = 'ضعيف', tone = 'danger', summary = 'نشاطك اليوم لا يزال منخفضاً — ابدأ فوراً بـ 5 مكالمات سريعة لرفع تقييمك!';
  if (score >= 85) { grade = 'ممتاز'; tone = 'ok'; summary = 'أداء استثنائي اليوم! التزامك بالتواصل والمهام يصنع الصفقات.'; }
  else if (score >= 70) { grade = 'جيد جداً'; tone = 'aqua'; summary = 'أداء قوي ومتوازن — بقي القليل لتصل إلى التقييم الممتاز.'; }
  else if (score >= 50) { grade = 'جيد'; tone = 'warn'; summary = 'بداية جيدة، ركّز على إكمال هدف التواصل وإرسال العروض لرفع نتيجتك.'; }
  else if (score >= 30) { grade = 'يحتاج تحسين'; tone = 'warn'; summary = 'تحتاج لتسريع وتيرة التواصل والمتابعة قبل نهاية الدوام.'; }

  const breakdown = [
    { label: 'التواصل اليومي', got: Math.round(Math.min(40, (st.touches / st.target) * 40)), max: 40, detail: `${st.touches} / ${st.target}` },
    { label: 'العروض التمويلية', got: Math.round(Math.min(15, st.offers * 7.5)), max: 15, detail: `${st.offers} عرض` },
    { label: 'عملاء ووسطاء جدد', got: Math.round(Math.min(15, (st.newContacts / st.newContactsTarget) * 15)), max: 15, detail: `${st.newContacts} / ${st.newContactsTarget}` },
    { label: 'خطة ومهام اليوم', got: Math.round((st.tasksTotal ? 5 : 0) + (st.tasksTotal ? 10 * (st.tasksDone / st.tasksTotal) : 0)), max: 15, detail: `${st.tasksDone} / ${st.tasksTotal}` },
    { label: 'التقرير اليومي', got: st.reportDone ? 10 : 0, max: 10, detail: st.reportDone ? 'مكتمل' : 'لم يُكتب' },
    { label: 'استخدام أداة الترشيح', got: Math.round(Math.min(5, st.recs * 2.5)), max: 5, detail: `${st.recs} ترشيح` },
  ];

  const strengths = [];
  const improvements = [];
  if (st.touches >= st.target) strengths.push(`حققت هدف التواصل اليومي (${st.touches} تواصل)`);
  else improvements.push(`أكمل ${st.target - st.touches} تواصل إضافي للوصول لهدفك اليومي (+${40 - breakdown[0].got} نقطة)`);

  if (st.offers >= 2) strengths.push(`أرسلت ${st.offers} عروض تمويلية اليوم`);
  else improvements.push(`أرسل ${2 - st.offers} عرض تمويلي لعملاء مهتمين (+${15 - breakdown[1].got} نقطة)`);

  if (st.newContacts >= st.newContactsTarget) strengths.push(`أضفت ${st.newContacts} جهات اتصال جديدة`);
  else improvements.push(`أضف ${st.newContactsTarget - st.newContacts} عميل/وسيط جديد لتوسيع شبكتك`);

  if (st.tasksTotal && st.tasksDone === st.tasksTotal) strengths.push('أنجزت جميع مهامك اليومية بنسبة 100%');
  else if (!st.tasksTotal) improvements.push('فعّل مهام اليوم من المرشد لتنظيم عملك (+15 نقطة)');
  else improvements.push(`أكمل ${st.tasksTotal - st.tasksDone} مهام متبقية من خطتك اليوم`);

  if (st.reportDone) strengths.push('التزمت بكتابة التقرير اليومي');
  else improvements.push('اكتب التقرير اليومي قبل الانصراف (+10 نقاط)');

  return { score, grade, tone, summary, breakdown, strengths, improvements, yesterdayScore: yesterday.score, weekAvg, diffYesterday: score - yesterday.score };
}

/** توليد مهام يومية تلقائية ذكية في مجال العمل */
function generateDailyTasks(userId, s = getSettings()) {
  const today = tzDate(new Date(), s.timezone);
  const created = [];
  const addTask = (title, contactId = null, source = 'mentor') => {
    if (!title) return;
    const exists = q.get('SELECT id FROM tasks WHERE user_id = ? AND date = ? AND title = ?', userId, today, title);
    if (exists) return;
    if (contactId) {
      const cExists = q.get('SELECT id FROM tasks WHERE user_id = ? AND date = ? AND contact_id = ? AND done = 0', userId, today, contactId);
      if (cExists) return;
    }
    const r = q.run('INSERT INTO tasks(user_id, date, title, contact_id, source) VALUES(?, ?, ?, ?, ?)', userId, today, title, contactId, source);
    created.push(q.get('SELECT * FROM tasks WHERE id = ?', r.lastInsertRowid));
  };

  // 1. معاملات بانتظار الاستلام أو ينقصها مستندات
  const deals = q.all("SELECT * FROM deals WHERE assigned_to = ? AND status IN ('pending_accept','in_progress') ORDER BY CASE status WHEN 'pending_accept' THEN 0 ELSE 1 END, deadline_at ASC LIMIT 3", userId);
  for (const dl of deals) {
    const name = dl.company || dl.client_name || dl.phone;
    if (dl.status === 'pending_accept') {
      addTask(`استلام معاملة "${name}" والبدء بالتواصل مع العميل`, dl.contact_id || null, 'mentor');
    } else {
      const m = getDealMissingDocs(dl);
      if (m.missing.length) {
        addTask(`طلب مستند "${m.missing[0]}" لاستكمال معاملة "${name}"`, dl.contact_id || null, 'mentor');
      } else {
        addTask(`مراجعة ورفع معاملة "${name}" للجهة التمويلية`, dl.contact_id || null, 'mentor');
      }
    }
  }

  // 2. أهم المتابعات العاجلة (عملاء متأخرون / لم يكملوا / عملاء سابقون / وسطاء)
  const { alerts } = computeAlerts(userId, s);
  const contactAlerts = alerts.filter((a) => a.contactId).slice(0, 2);
  for (const a of contactAlerts) {
    if (a.kind === 'repeat_financing') addTask(`عرض تمويل جديد على العميل السابق: ${a.company || a.contactName}`, a.contactId, 'mentor');
    else if (a.kind === 'reengage_unfunded') addTask(`إعادة التواصل مع ${a.company || a.contactName} (لم يكمل طلبه سابقاً)`, a.contactId, 'mentor');
    else if (a.contactType === 'broker') addTask(`اتصال سلام وسؤال عن معاملات جديدة مع الوسيط: ${a.contactName}`, a.contactId, 'mentor');
    else addTask(`متابعة العميل: ${a.contactName}`, a.contactId, 'mentor');
  }

  // 3. مهمة تسويقية يومية من أفكار المرشد
  const idea = ideaOfDay(userId, 0);
  if (idea) addTask(`تسويق: ${idea.title}`, null, 'mentor');

  // 4. مهمة الوصول لهدف التواصل + التقرير اليومي
  const target = Number(s.daily_call_target) || 15;
  addTask(`تحقيق هدف التواصل اليومي (${target} مكالمة/تواصل) وإضافة ${Number(s.daily_new_contacts_target) || 3} جهات جديدة`, null, 'mentor');
  addTask('كتابة التقرير اليومي وتحديد خطة الغد قبل الانصراف', null, 'mentor');

  return created;
}

/** التقرير الافتتاحي التفاعلي للرجل الآلي (المرشد الذكي) فور فتح التطبيق */
function computeRobotBriefing(userId, userName, s = getSettings()) {
  const tz = s.timezone || 'Asia/Riyadh';
  const today = tzDate(new Date(), tz);
  const hour = tzHour(new Date(), tz);
  const timeNow = formatTimeNowAr(tz);
  const greet = hour < 12 ? 'صباح الخير' : hour < 17 ? 'مساء النور' : 'مساء الخير';
  const first = String(userName || '').trim().split(/\s+/)[0] || 'بطل';

  const att = q.get('SELECT * FROM attendance WHERE user_id = ? AND date = ?', userId, today);
  const messages = [];

  // 1. التحية + الوقت + حالة الحضور والتأخير
  if (att?.check_in_at) {
    if (att.late_minutes > 0) {
      messages.push({
        tone: 'danger',
        icon: 'clock',
        text: `${greet} يا ${first}! الوقت الآن ${timeNow} — لقد تأخرت اليوم عن الدوام مدة ${formatMinsAr(att.late_minutes)}، لا بأس! لنعوّض ذلك بإنتاجية عالية وتركيز مضاعف الآن.`,
      });
    } else {
      messages.push({
        tone: 'ok',
        icon: 'spark',
        text: `${greet} يا ${first}! الوقت الآن ${timeNow} — ممتاز، حضرت في الموعد! يومك جاهز لتحقيق صفقات جديدة.`,
      });
    }
  } else {
    const startParts = String(s.work_start || '08:30').split(':');
    const startMins = (Number(startParts[0]) || 8) * 60 + (Number(startParts[1]) || 30);
    const nowParts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    const nowM = (Number(nowParts.find((p) => p.type === 'hour')?.value || 0) % 24) * 60 + Number(nowParts.find((p) => p.type === 'minute')?.value || 0);
    const lateNow = nowM - startMins;
    if (lateNow > (Number(s.grace_minutes) || 0)) {
      messages.push({
        tone: 'danger',
        icon: 'alert',
        text: `${greet} يا ${first}! الوقت الآن ${timeNow} — لقد تأخرت عن بداية الدوام بـ ${formatMinsAr(lateNow)} ولم تسجل حضورك بعد. سجّل حضورك الآن ولنبدأ العمل فوراً!`,
        action: { label: 'تسجيل الحضور', href: '#/daily' },
      });
    } else {
      messages.push({
        tone: 'info',
        icon: 'spark',
        text: `${greet} يا ${first}! الوقت الآن ${timeNow} — جاهز لبداية قوية اليوم؟ لا تنسَ تسجيل حضورك.`,
        action: { label: 'صفحة يومي', href: '#/daily' },
      });
    }
  }

  // 2. فحص المعاملات الجارية والمستندات الناقصة بالاسم (بما فيها طلبات النواقص من المدير)
  const deals = q.all("SELECT * FROM deals WHERE assigned_to = ? AND status IN ('pending_accept','in_progress') ORDER BY CASE status WHEN 'pending_accept' THEN 0 ELSE 1 END, deadline_at ASC LIMIT 5", userId);
  for (const dl of deals) {
    const label = dl.company || dl.client_name || dl.phone;
    let dlDetails = {};
    try { dlDetails = dl.details_json ? JSON.parse(dl.details_json) : {}; } catch { dlDetails = {}; }
    if (dlDetails.admin_missing_docs && (dlDetails.admin_missing_docs.docs?.length || dlDetails.admin_missing_docs.note)) {
      const reqDocs = (dlDetails.admin_missing_docs.docs || []).join('، ') || dlDetails.admin_missing_docs.note;
      messages.push({
        tone: 'danger',
        icon: 'alert',
        text: `طلب نواقص من المدير: معاملة "${label}" تحتاج مستند: ${reqDocs} — اطلبه من العميل وارفعه الآن!`,
        action: { label: 'استكمال النواقص', href: `#/deal/${dl.id}` },
      });
      continue;
    }
    if (dl.status === 'pending_accept') {
      messages.push({
        tone: 'danger',
        icon: 'briefcase',
        text: `لديك معاملة "${label}" بانتظار الاستلام — اضغط استلام الآن وتواصل مع العميل قبل أن يبرد الطلب.`,
        action: { label: 'افتح المعاملة', href: `#/deal/${dl.id}` },
      });
    } else {
      const m = getDealMissingDocs(dl);
      const daysLeft = dl.deadline_at ? Math.max(0, Math.ceil((new Date(dl.deadline_at) - Date.now()) / 86400000)) : dl.sla_days;
      if (m.missing.length) {
        const topMissing = m.missing.slice(0, 2).join('، ');
        messages.push({
          tone: daysLeft <= 3 ? 'danger' : 'warn',
          icon: 'file',
          text: `معاملة "${label}" لم تجهز بعد (باقي ${daysText(daysLeft)}) — بقي أن تطلب من العميل: ${topMissing}${m.missing.length > 2 ? ` (+${m.missing.length - 2} مستندات أخرى)` : ''}.`,
          action: { label: 'استكمل المعاملة', href: `#/deal/${dl.id}` },
        });
      } else {
        messages.push({
          tone: 'ok',
          icon: 'check',
          text: `معاملة "${label}" مستنداتها مكتملة (باقي ${daysText(daysLeft)}) — راجعها مع المراجع الذكي وارفعها للجهة التمويلية الآن!`,
          action: { label: 'مراجعة ورفع الطلب', href: `#/deal/${dl.id}` },
        });
      }
    }
  }

  // 3. تذكير بعملاء سابقين أو لم يكملوا طلبهم أو متابعات عاجلة
  const { alerts, stats } = computeAlerts(userId, s);
  const repeat = alerts.find((a) => a.kind === 'repeat_financing');
  if (repeat) {
    messages.push({
      tone: 'warn',
      icon: 'spark',
      text: `فرصة ذهبية: ${repeat.text}`,
      action: { label: 'ملف العميل', href: `#/contact/${repeat.contactId}` },
    });
  }
  const reengage = alerts.find((a) => a.kind === 'reengage_unfunded');
  if (reengage) {
    messages.push({
      tone: 'info',
      icon: 'refresh',
      text: `عميل لم يكمل سابقاً: ${reengage.text}`,
      action: { label: 'ملف العميل', href: `#/contact/${reengage.contactId}` },
    });
  }
  const urgentCount = alerts.filter((a) => a.level === 'danger' || a.level === 'warn').length;
  if (urgentCount > 0 && !repeat && !reengage) {
    messages.push({
      tone: 'warn',
      icon: 'bell',
      text: `لديك ${urgentCount} متابعات عاجلة مع عملاء ووسطاء — ابدأ بأول 3 مكالمات الآن لتصنع فرقاً في نتائج اليوم.`,
    });
  }

  // 4. تحفيز وتوجيه تسويقي حسب الوقت والتقدم
  const idea = ideaOfDay(userId, 0);
  if (stats.touches < stats.target) {
    messages.push({
      tone: 'info',
      icon: 'bulb',
      text: `توجيهي التسويقي لك الآن: ${idea.text}`,
      action: { label: 'إعلانات جاهزة', href: '#/tips' },
    });
  } else {
    messages.push({
      tone: 'ok',
      icon: 'star',
      text: `كفو يا ${first}! حققت هدف التواصل اليومي (${stats.touches} تواصل) — استثمر بقية الوقت في إغلاق الصفقات وتجهيز خطة الغد.`,
    });
  }

  return { greet, first, timeNow, messages };
}

/** قاعدة معرفة المعلم التفاعلي (اسأل المرشد في التسويق والمبيعات والاعتراضات) */
const COACH_QA = [
  {
    id: 'high_rate',
    title: 'العميل يقول: «النسبة / الفائدة عالية»',
    keywords: ['فائدة', 'نسبة', 'عالية', 'غالي', 'غالية', 'ارباح', 'مرتفعة'],
    advice: 'لا تدافع عن النسبة كرقم مجرد — حوّل الحديث إلى القسط الشهري مقابل العائد الذي سيجنيه العميل من التوسع بالتمويل، وقارن بين خيارين (أقل فائدة vs أطول مدة سداد).',
    steps: [
      'وافق العميل أولاً: «معك حق، مهم جداً تحسب التكلفة بدقة».',
      'احسب له القسط الشهري الفعلي من حاسبة التمويل في التطبيق.',
      'اسأله: «لو استثمرت مبلغ التمويل في بضاعة/توسع، كم العائد الشهري المتوقع مقارنة بهذا القسط؟»',
      'اذكر ميزة السرعة وعدم اشتراط قوائم مالية في بعض الجهات.',
    ],
    script: 'معك حق يا غالي تحسبها بدقة؛ لكن خلنا نحسبها بالقسط الشهري: قسطك التقريبي بيكون بسيط مقارنة بالعائد اللي بيدخله التمويل على نشاطك، والأهم إننا نرشّح لك أقل جهة فائدة متاحة لوضع منشأتك وبأسرع موافقة بدون تعقيد.',
  },
  {
    id: 'think_about_it',
    title: 'العميل يقول: «بفكر وأرد لك»',
    keywords: ['بفكر', 'أفكر', 'ارد لك', 'أرد لك', 'بعدين', 'لاحقا', 'مشغول'],
    advice: '«بفكر» تعني غالباً أن هناك سؤالاً أو تردداً لم يُحسم بعد. اكتشف العائق بلطف وحدد موعداً دقيقاً للمتابعة.',
    steps: [
      'قل له: «خذ راحتك تماماً، بس عشان أساعدك تقرر بوضوح: هل التردد في المبلغ أم القسط أم المستندات؟»',
      'قدّم دراسة أهلية مجانية بدون التزام.',
      'ثبّت موعد متابعة محدد وسجّله فوراً في التطبيق.',
    ],
    script: 'خذ راحتك تماماً يا أبو فلان، وبإمكاني أرفع لك دراسة أهلية مبدئية مجانية بدون أي التزام عشان تعرف المبلغ والقسط الفعليين قبل ما تقرر. يناسبك أتواصل معك بكرة الساعة 11 صباحاً؟',
  },
  {
    id: 'no_financials',
    title: 'العميل يقول: «ما عندي قوائم مالية»',
    keywords: ['قوائم', 'مالية', 'ميزانية', 'محاسب', 'إقرارات', 'نقاط بيع'],
    advice: 'هذه نقطة قوة وليست عائقاً! لدينا جهات تمول على نقاط البيع (POS) أو الإقرارات الضريبية بدون قوائم مالية.',
    steps: [
      'اسأله فوراً: «هل عندك نقاط بيع (POS) أو إقرارات ضريبية لآخر 12-24 شهراً؟»',
      'افتح أداة الترشيح الإلكتروني في التطبيق وأدخل بياناته لتظهر له الجهات المناسبة فوراً.',
      'أرسل له قائمة المستندات المختصرة عبر واتساب.',
    ],
    script: 'ممتاز إنك بلغتني — أبشرك عندنا جهات تمويل معتمدة تموّل المؤسسات والشركات بناءً على نقاط البيع أو الإقرارات الضريبية بدون الحاجة لقوائم مالية! عطني بس عمر المنشأة وتقريباً مبيعات نقاط البيع وأطلع لك أفضل جهة خلال دقيقتين.',
  },
  {
    id: 'marketing_sectors',
    title: 'كيف أسوّق وأجيب عملاء جدد اليوم؟',
    keywords: ['تسويق', 'عملاء', 'جدد', 'اعلان', 'إعلان', 'مبيعات', 'مقاولات', 'مطاعم'],
    advice: 'ركّز على القطاعات عالية القبول (المطاعم، الصيدليات، التجزئة، المغاسل لنقاط البيع؛ وشركات المقاولات لتمويل الفواتير والمستخلصات).',
    steps: [
      'افتح خرائط قوقل واختر حياً تجارياً، اجمع 20 رقم منشأة في قطاع واحد اليوم.',
      'انشر إعلاناً قصيراً في حالة الواتساب وقروبات أصحاب الأعمال على فيسبوك.',
      'اتصل بآخر 3 عملاء تم تمويلهم واطلب من كل واحد ترشيح صاحب منشأة.',
      'سجّل كل رقم جديد في التطبيق لتصل لهدفك اليومي.',
    ],
    script: 'السلام عليكم، معك [اسمك] من جنان برو للاستشارات التمويلية. نساعد أصحاب المنشآت في الحصول على تمويل سريع يصل لمليون ريال على نقاط البيع أو الإقرارات بدون قوائم مالية. هل تخططون لتوسع قريب نعمل لكم دراسة أهلية مجانية؟',
  },
  {
    id: 'brokers',
    title: 'كيف أستقطب وسطاء وأحافظ على تفاعلهم؟',
    keywords: ['وسيط', 'وسطاء', 'مسوق', 'إحالة', 'شريك', 'عمولة'],
    advice: 'الوسيط هو أسرع مصدر لصفقات مستمرة. حافظ على اتصال سلام كل 3 أيام وأرسل له تحديثات الجهات.',
    steps: [
      'أضف الوسطاء في قسم جهات الاتصال بنوع «وسيط» ليذكّرك المرشد بهم تلقائياً.',
      'أرسل لهم كل أحد ملخصاً قصيراً بشروط الجهات المحدثة.',
      'أبلغ الوسيط فوراً بتقدم أي معاملة من طرفه واشكره عند إغلاق الصفقة.',
    ],
    script: 'السلام عليكم يا غالي 🌹 حبينا نسلم عليك ونسأل عن أخبارك — إذا عندك أي معاملات جديدة (نقاط بيع، إقرارات، مؤسسات، مقاولات، أو رهن عقاري) جاهزين ندرسها ونرشح لك أفضل جهة بأسرع وقت.',
  },
];

function askMentor(question = '', userId, s = getSettings()) {
  const qText = String(question || '').trim();
  const matched = COACH_QA.find((item) => item.id === qText || item.keywords.some((kw) => qText.includes(kw)));
  if (matched) return { matched: true, ...matched };
  const ev = computeEvaluation(userId, tzDate(new Date(), s.timezone), s);
  const idea = ideaOfDay(userId, 0);
  return {
    matched: false,
    title: 'توجيه المرشد الذكي لك الآن',
    advice: `تقييمك الحالي اليوم ${ev.score}/100 (${ev.grade}). ${ev.summary}`,
    steps: ev.improvements.length ? ev.improvements : ['استمر في التواصل مع العملاء الجدد وتحديث حالات المعاملات.'],
    script: `فكرة تسويقية يمكنك تنفيذها الآن: ${idea.text}`,
  };
}

module.exports = {
  computeAlerts, dayStats, computeEvaluation, generateDailyTasks, computeRobotBriefing,
  askMentor, COACH_QA, getDealMissingDocs, tipOfDay, ideaOfDay, TIPS, IDEAS, AD_TEMPLATES,
  tzDate, tzHour, addDays, dayStartIso, daysBetween,
};

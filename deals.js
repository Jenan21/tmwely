'use strict';
/**
 * محرك توزيع المعاملات العشوائي العادل + متابعة المهلة والسحب التلقائي
 * - توزيع عادل + عشوائي: يختار عشوائياً من بين الموظفين الأقل عبئاً حالياً والأقل استلاماً خلال آخر 30 يوماً.
 * - المهلة الأولى عند استلام الموظف: 10 أيام، وتنبيه تلقائي عند بقاء 5 أيام.
 * - عند انتهاء الـ 10 أيام دون إكمال: سحب تلقائي وتحويل المعاملة مع كافة بياناتها وملفاتها لموظف آخر بمهلة 7 أيام وتنبيه فوري.
 */
const crypto = require('crypto');
const { q, logActivity, getSettings } = require('./db');
const A = require('./assistant');

const DAY_MS = 86400000;
const nowIso = () => new Date().toISOString();
const plusDaysIso = (days) => new Date(Date.now() + days * DAY_MS).toISOString();

function dealLabel(d) {
  return [d.company, d.client_name, d.phone].filter(Boolean).slice(0, 2).join(' — ') || `معاملة #${d.id}`;
}

/** اختيار موظف نشط بشكل عادل وعشوائي */
function pickFairRandomEmployee(excludeIds = []) {
  const since30 = new Date(Date.now() - 30 * DAY_MS).toISOString();
  const all = q.all(`
    SELECT u.id, u.full_name, u.username, u.phone,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.status IN ('pending_accept','in_progress')) AS active_load,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.created_at >= ?) AS recent_total
    FROM users u
    WHERE u.role = 'employee' AND u.active = 1 AND u.approval_status = 'approved'
  `, since30);
  if (!all.length) return null;

  const excl = new Set(excludeIds.filter(Boolean).map(Number));
  let pool = all.filter((u) => !excl.has(u.id));
  if (!pool.length) pool = all; // في حال كان هناك موظف واحد فقط

  const minActive = Math.min(...pool.map((u) => u.active_load));
  pool = pool.filter((u) => u.active_load === minActive);
  const minRecent = Math.min(...pool.map((u) => u.recent_total));
  pool = pool.filter((u) => u.recent_total === minRecent);

  const chosen = pool[crypto.randomInt(pool.length)];
  return chosen;
}

/** بيان عدد المعاملات لكل موظف وعدالة التوزيع للمدير */
function getFairnessStats() {
  const since30 = new Date(Date.now() - 30 * DAY_MS).toISOString();
  return q.all(`
    SELECT u.id, u.full_name, u.active,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.status = 'pending_accept') AS pending_count,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.status = 'in_progress') AS in_progress_count,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.status IN ('pending_accept','in_progress')) AS active_load,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.status = 'completed') AS completed_count,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.status != 'cancelled') AS total_count,
      (SELECT COUNT(*) FROM deals d WHERE d.assigned_to = u.id AND d.created_at >= ?) AS recent_total,
      (SELECT MAX(d.accepted_at) FROM deals d WHERE d.assigned_to = u.id AND d.accepted_at IS NOT NULL) AS last_accepted_at,
      (SELECT MAX(d.completed_at) FROM deals d WHERE d.assigned_to = u.id AND d.completed_at IS NOT NULL) AS last_submitted_at
    FROM users u
    WHERE u.role = 'employee' AND u.approval_status = 'approved'
    ORDER BY u.active DESC, active_load ASC, u.full_name ASC
  `, since30);
}

/** إرسال تنبيه فوري موجه لموظف محدد فقط (يظهر فوراً عبر SSE ويُحفظ حتى يطلع عليه) */
function notifyEmployee(userId, title, body, priority, pushAnnouncement, authorId = null) {
  const r = q.run(
    'INSERT INTO announcements(title, body, priority, target_user_id, created_by) VALUES(?, ?, ?, ?, ?)',
    title, body, priority || 'urgent', userId, authorId,
  );
  const ann = q.get('SELECT a.*, u.full_name AS author_name FROM announcements a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = ?', r.lastInsertRowid);
  if (pushAnnouncement && ann) pushAnnouncement(ann);
  return ann;
}

/** سحب المعاملة وتحويلها مع كافة بياناتها وملفاتها لموظف آخر بمهلة 7 أيام */
function reassignDeal(deal, actorId, pushAnnouncement, isAuto = true, forceTargetId = null) {
  const oldEmp = q.get('SELECT id, full_name FROM users WHERE id = ?', deal.assigned_to);
  // نستبعد الموظف الحالي (والسابق إن وجد موظفون آخرون)
  const exclude = [deal.assigned_to, deal.previous_owner_id].filter(Boolean);
  let nextEmp = forceTargetId
    ? q.get("SELECT id, full_name, username, phone FROM users WHERE id = ? AND role = 'employee' AND active = 1", Number(forceTargetId))
    : pickFairRandomEmployee(exclude);

  // لو لم يبقَ غير الموظف السابق نستبعد الحالي فقط
  if (!nextEmp && !forceTargetId) nextEmp = pickFairRandomEmployee([deal.assigned_to]);
  if (!nextEmp || nextEmp.id === deal.assigned_to) return null;

  const at = nowIso();
  const deadline = plusDaysIso(7);
  const label = dealLabel(deal);

  q.run(`
    UPDATE deals SET
      assigned_to = ?, previous_owner_id = ?, previous_owner_name = ?,
      status = 'in_progress', assigned_at = ?, accepted_at = ?,
      deadline_at = ?, sla_days = 7, warning_sent = 0,
      reassigned_count = reassigned_count + 1
    WHERE id = ?`,
    nextEmp.id, oldEmp?.id || null, oldEmp?.full_name || 'موظف سابق',
    at, at, deadline, deal.id,
  );

  // نقل ملكية جهة الاتصال المرتبطة إن وجدت للموظف الجديد
  if (deal.contact_id) {
    q.run('UPDATE contacts SET owner_id = ?, updated_at = ? WHERE id = ?', nextEmp.id, at, deal.contact_id);
  }

  const reason = isAuto ? 'انتهاء المهلة تلقائياً' : 'تحويل يدوي من المدير';
  q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
    deal.id, actorId || null, 'reassigned', `سحب المعاملة من ${oldEmp?.full_name || ''} وتحويلها إلى ${nextEmp.full_name} (${reason}) — مهلة 7 أيام`);
  logActivity(actorId || nextEmp.id, 'deal_reassigned', `تحويل معاملة (${label}) من ${oldEmp?.full_name || ''} إلى ${nextEmp.full_name}`);

  // إشعار فوري للموظف الجديد
  notifyEmployee(
    nextEmp.id,
    `معاملة محوّلة إليك — لديك 7 أيام للاستكمال`,
    `هذه معاملة (${label}) لم يستطع الموظف ${oldEmp?.full_name || ''} إكمالها وقد انتهت مهلته، تم اختيارك لتستكملها وتقدّمها.\n\nلديك 7 أيام للاستكمال — تمت إضافتها فوراً إلى معاملاتك مع كافة ملفاتها وبياناتها وبدأ العد التنازلي الآن.`,
    'urgent',
    pushAnnouncement,
    actorId,
  );

  // إشعار للموظف السابق
  if (oldEmp) {
    notifyEmployee(
      oldEmp.id,
      `تم سحب المعاملة لانتهاء المهلة`,
      `تم سحب معاملة (${label}) ${isAuto ? 'لانتهاء المهلة المحددة دون إكمالها' : 'بواسطة المدير'} وتحويلها مع ملفاتها لموظف آخر.`,
      'normal',
      pushAnnouncement,
      actorId,
    );
  }

  return nextEmp;
}

/** فحص جميع المعاملات النشطة: تنبيه منتصف المدة (5 أيام / 3 أيام) + السحب التلقائي عند انتهاء المهلة */
function processDealTimers(pushAnnouncement) {
  const now = Date.now();
  const active = q.all("SELECT * FROM deals WHERE status = 'in_progress' AND deadline_at IS NOT NULL");
  let warned = 0, reassigned = 0;

  for (const d of active) {
    const msLeft = new Date(d.deadline_at).getTime() - now;
    if (msLeft <= 0) {
      const moved = reassignDeal(d, null, pushAnnouncement, true);
      if (moved) reassigned++;
      continue;
    }
    const daysLeft = msLeft / DAY_MS;
    const warnAt = d.sla_days >= 10 ? 5 : 3;
    if (!d.warning_sent && daysLeft <= warnAt) {
      q.run('UPDATE deals SET warning_sent = 1 WHERE id = ?', d.id);
      const label = dealLabel(d);
      q.run('INSERT INTO deal_history(deal_id, user_id, action, details) VALUES(?, ?, ?, ?)',
        d.id, d.assigned_to, 'warning', `إرسال تنبيه: باقي ${warnAt} أيام على المهلة`);
      notifyEmployee(
        d.assigned_to,
        `تنبيه مهم: باقي ${warnAt} أيام على مهلة المعاملة`,
        `معاملة (${label}): باقي ${warnAt} أيام فقط على انتهاء المهلة.\nإذا لم يتم اكتمال المعاملة سيتم سحبها وإرسالها لموظف آخر تلقائياً، لذلك احرص على إنهائها مكتملة.`,
        'urgent',
        pushAnnouncement,
        null,
      );
      warned++;
    }
  }
  // فحص مرور 90 يوماً على استلام التمويل لأي منشأة لإرسال تنبيه فوري للموظف
  const s = getSettings();
  const repeatDays = Number(s.repeat_financing_days) || 90;
  const fundedRows = q.all("SELECT * FROM contacts WHERE archived = 0 AND status = 'funded' AND funded_at IS NOT NULL AND funded_90_notified = 0");
  let repeatNotified = 0;
  for (const c of fundedRows) {
    const days = A.daysBetween(c.funded_at, s.timezone);
    if (days >= repeatDays) {
      const estName = c.company || c.name;
      q.run('UPDATE contacts SET funded_90_notified = 1 WHERE id = ?', c.id);
      notifyEmployee(
        c.owner_id,
        `فرصة تمويل جديد — مرور ${days} يوماً على التمويل`,
        `لقد مرّ ${days} يوماً على استلام التمويل لـ ${estName}${c.phone ? ` (${c.phone})` : ''}.\n\nلماذا لا تتواصل معه اليوم وتعرض عليه تمويلاً جديداً؟`,
        'normal',
        pushAnnouncement,
      );
      logActivity(c.owner_id, 'repeat_financing_alert', `تنبيه مرور ${days} يوماً على تمويل ${estName}`);
      repeatNotified++;
    }
  }
  // فحص مرور فترة على المنشآت التي لم تستلم التمويل / لم تكتمل ملفاتها (افتراضياً 60 يوماً)
  const reengageDays = Number(s.reengage_unfunded_days) || 60;
  const unfundedRows = q.all("SELECT * FROM contacts WHERE archived = 0 AND status IN ('rejected', 'lost')");
  let reengageNotified = 0;
  for (const c of unfundedRows) {
    const ref = c.last_contact_at || c.updated_at || c.created_at;
    const idleDays = A.daysBetween(ref, s.timezone);
    if (idleDays < reengageDays) continue;
    if (c.reengage_notified_at && A.daysBetween(c.reengage_notified_at, s.timezone) < reengageDays) continue;
    const estName = c.company || c.name;
    const reasonLine = c.incomplete_reason ? `\n• السبب السابق لعدم الإكمال: ${c.incomplete_reason}` : '';
    q.run('UPDATE contacts SET reengage_notified_at = ? WHERE id = ?', nowIso(), c.id);
    notifyEmployee(
      c.owner_id,
      `فرصة إعادة تواصل — ${estName}`,
      `لقد مرّ ${idleDays} يوماً على منشأة ${estName}${c.phone ? ` (${c.phone})` : ''} ولم تستلم تمويلاً.${reasonLine}\n\nلماذا لا تتواصل معها اليوم؟ ربما زال العائق السابق أو ارتفعت إيراداتها وتحتاج تمويلاً الآن!`,
      'normal',
      pushAnnouncement,
    );
    logActivity(c.owner_id, 'reengage_unfunded_alert', `تنبيه إعادة تواصل بعد ${idleDays} يوماً مع ${estName}`);
    reengageNotified++;
  }
  return { warned, reassigned, repeatNotified, reengageNotified };
}

/** حساب الوقت المتبقي بصيغة واضحة للواجهة */
function enrichDeal(d) {
  const out = { ...d };
  if (d.details_json) { try { out.details = JSON.parse(d.details_json); } catch { out.details = {}; } }
  else out.details = {};
  if (d.deadline_at && d.status === 'in_progress') {
    const ms = new Date(d.deadline_at).getTime() - Date.now();
    out.ms_left = ms;
    out.days_left = Math.max(0, Math.ceil(ms / DAY_MS));
    out.hours_left = Math.max(0, Math.ceil(ms / 3600000));
  } else {
    out.ms_left = null; out.days_left = null; out.hours_left = null;
  }
  return out;
}

module.exports = {
  pickFairRandomEmployee, getFairnessStats, notifyEmployee, reassignDeal, processDealTimers, enrichDeal, dealLabel, plusDaysIso,
};

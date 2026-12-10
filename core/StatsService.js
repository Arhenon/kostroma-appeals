// Статистика (US8-AC1..AC3). Расчёты вынесены в чистые функции: их можно
// проверить без БД и переиспользовать в будущем боте/выгрузках.

import { assertCan } from './Permissions.js';
import { FINAL_STATUSES } from './constants.js';

const day = 24 * 60 * 60 * 1000;
const ACTIVE_WORK = ['in_work', 'info_requested', 'answer_preparing', 'forwarded'];
const ts = (v) => (v ? new Date(v).getTime() : null);

const avg = (arr) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null);

function pct(part, total) {
  return total ? Math.round((part / total) * 1000) / 10 : null;
}

// US8-AC1/AC2. Один проход по обращениям и оценкам: на объёмах города этого
// достаточно, а запросы остаются простыми.
export function computeReport(appeals = [], ratings = [], now = new Date()) {
  const nowMs = ts(now);
  const byId = new Map(appeals.map((a) => [a.id, a]));

  const summary = {
    total: appeals.length,
    new: 0,
    in_work: 0,
    overdue: 0,
    closed: 0,
    answered: 0,
  };

  const categoryMap = new Map();
  const executorMap = new Map();
  const weekMap = new Map();
  const monthMap = new Map();
  const responseDays = [];

  const category = (a) => {
    const id = a.category_id ?? 0;
    if (!categoryMap.has(id)) {
      categoryMap.set(id, {
        id, name: a.category_name || '—', total: 0, active: 0, closed: 0, overdue: 0,
      });
    }
    return categoryMap.get(id);
  };
  const executor = (a) => {
    if (!a.executor_id) return null;
    if (!executorMap.has(a.executor_id)) {
      executorMap.set(a.executor_id, {
        id: a.executor_id, name: a.executor_name || `Исполнитель ${a.executor_id}`,
        active: 0, answered: 0, response_days: [], ratings: 0, satisfied: 0,
      });
    }
    return executorMap.get(a.executor_id);
  };

  for (const a of appeals) {
    const cat = category(a);
    cat.total++;
    const exec = executor(a);
    if (a.status === 'new') summary.new++;
    if (a.status === 'answered') summary.answered++;
    if (a.status === 'closed') summary.closed++;
    if (ACTIVE_WORK.includes(a.status)) summary.in_work++;
    if (
      !FINAL_STATUSES.includes(a.status)
      && a.deadline_at && ts(a.deadline_at) < nowMs
    ) {
      summary.overdue++;
      cat.overdue++;
    }
    if (ACTIVE_WORK.includes(a.status)) {
      cat.active++;
      if (exec) exec.active++;
    }
    if (a.status === 'closed') cat.closed++;

    if (a.answered_at) {
      const days = (ts(a.answered_at) - ts(a.created_at)) / day;
      if (Number.isFinite(days) && days >= 0) {
        responseDays.push(days);
        if (exec) {
          exec.answered++;
          exec.response_days.push(days);
        }
      }
    }

    const createdKey = new Date(a.created_at);
    const monthKey = createdKey.toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }).slice(0, 7);
    monthMap.set(monthKey, (monthMap.get(monthKey) || 0) + 1);
    const weekKey = isoWeekKey(createdKey);
    weekMap.set(weekKey, (weekMap.get(weekKey) || 0) + 1);
  }

  // Оценки: общий рейтинг, по категориям и исполнителям (D12).
  const satisfaction = {
    overall: { total: 0, satisfied: 0, percent: null },
    by_category: [],
    by_executor: [],
  };
  const catRatings = new Map();
  const execRatings = new Map();
  for (const r of ratings) {
    satisfaction.overall.total++;
    if (r.value === 'satisfied') satisfaction.overall.satisfied++;
    const appeal = byId.get(r.appeal_id);
    const cid = r.category_id ?? appeal?.category_id ?? 0;
    const eid = r.executor_id ?? appeal?.executor_id ?? null;
    if (!catRatings.has(cid)) catRatings.set(cid, { total: 0, satisfied: 0 });
    const cr = catRatings.get(cid);
    cr.total++;
    if (r.value === 'satisfied') cr.satisfied++;
    if (eid) {
      if (!execRatings.has(eid)) execRatings.set(eid, { total: 0, satisfied: 0 });
      const er = execRatings.get(eid);
      er.total++;
      if (r.value === 'satisfied') er.satisfied++;
    }
  }
  satisfaction.overall.percent = pct(satisfaction.overall.satisfied, satisfaction.overall.total);
  satisfaction.by_category = [...catRatings.entries()].map(([id, v]) => ({
    id,
    name: [...categoryMap.values()].find((c) => c.id === id)?.name || '—',
    total: v.total,
    satisfied: v.satisfied,
    percent: pct(v.satisfied, v.total),
  }));
  satisfaction.by_executor = [...execRatings.entries()].map(([id, v]) => ({
    id,
    name: [...executorMap.values()].find((e) => e.id === id)?.name || `Исполнитель ${id}`,
    total: v.total,
    satisfied: v.satisfied,
    percent: pct(v.satisfied, v.total),
  }));

  const by_executor = [...executorMap.values()].map((e) => ({
    ...e,
    avg_response_days: avg(e.response_days),
    response_days: undefined,
    satisfaction_percent: pct(e.satisfied, e.ratings),
  }));
  // Подтягиваем оценки к нагрузке исполнителей.
  for (const row of by_executor) {
    const er = execRatings.get(row.id);
    row.ratings = er?.total ?? 0;
    row.satisfied = er?.satisfied ?? 0;
    row.satisfaction_percent = pct(row.satisfied, row.ratings);
  }

  return {
    summary: { ...summary, avg_response_days: avg(responseDays) },
    satisfaction,
    by_category: [...categoryMap.values()],
    by_executor,
    dynamics: {
      weeks: [...weekMap.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([key, total]) => ({ key, total })),
      months: [...monthMap.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([key, total]) => ({ key, total })),
    },
  };
}

// Ключ ISO-недели вида 2026-W49. Считаем по UTC: для группировки важна
// стабильность, а не точная граница суток.
export function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const year = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((d - yearStart) / day) + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

// Экранирование CSV: кавычки удваиваются, поле с ; " \n \r берётся в кавычки.
export function csvCell(value) {
  const s = value == null ? '' : String(value);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// rows — массив массивов. BOM нужен Excel, иначе кириллица ломается.
export function toCsv(rows) {
  const body = rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
  return '\uFEFF' + body + '\r\n';
}

// US8-AC3: плоская выгрузка показателей и разрезов.
export function buildStatsCsv(report) {
  const rows = [
    ['Показатель', 'Значение'],
    ['Всего обращений', report.summary.total],
    ['Новых', report.summary.new],
    ['В работе', report.summary.in_work],
    ['Просрочено', report.summary.overdue],
    ['Закрыто', report.summary.closed],
    ['Ответ дан (ожидает оценки)', report.summary.answered],
    ['Средний срок ответа, дней', report.summary.avg_response_days == null ? '' : report.summary.avg_response_days.toFixed(1)],
    ['Удовлетворённость, %', report.satisfaction.overall.percent ?? ''],
    [],
    ['Категория', 'Всего', 'Активных', 'Закрыто', 'Просрочено'],
    ...report.by_category.map((c) => [c.name, c.total, c.active, c.closed, c.overdue]),
    [],
    ['Исполнитель', 'Активных', 'Отвечено', 'Средний срок, дней', 'Оценок', 'Удовлетворённость, %'],
    ...report.by_executor.map((e) => [
      e.name, e.active, e.answered,
      e.avg_response_days == null ? '' : e.avg_response_days.toFixed(1),
      e.ratings, e.satisfaction_percent ?? '',
    ]),
  ];
  return toCsv(rows);
}

export class StatsService {
  constructor({ repo, now = () => new Date() } = {}) {
    if (!repo) throw new Error('StatsService: не передан repo');
    this.repo = repo;
    this.now = now;
  }

  async report(actor) {
    if (!assertCan(actor, 'stats.view')) return { ok: false, error: 'forbidden' };
    const [appeals, ratings] = await Promise.all([
      this.repo.statsAppeals(),
      this.repo.statsRatings(),
    ]);
    return { ok: true, report: computeReport(appeals, ratings, this.now()) };
  }

  async csv(actor) {
    const result = await this.report(actor);
    if (!result.ok) return result;
    return { ok: true, csv: buildStatsCsv(result.report) };
  }
}

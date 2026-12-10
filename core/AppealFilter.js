// Фильтр списка обращений: разбирает query веб-страницы и собирает WHERE.
//
// Алиасы в запросе: a — appeals, c — гражданин (users), cat — categories.

import { STATUSES, ACTIVE_STATUSES } from './constants.js';

export const RANGES = [
  { code: 'month', label: 'Месяц' },
  { code: 'period', label: 'Период' },
  { code: 'all', label: 'За всё время' },
];

const MSK = 'Europe/Moscow';
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

export const intParam = (v) => (/^\d{1,9}$/.test(String(v ?? '')) ? parseInt(v, 10) : null);
export const monthParam = (v) => (/^20\d\d-(0[1-9]|1[0-2])$/.test(String(v ?? '')) ? v : null);
export const dateParam = (v) => {
  if (!/^20\d\d-\d\d-\d\d$/.test(String(v ?? ''))) return null;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d) && d.toISOString().slice(0, 10) === v ? v : null;
};

export const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const ruDate = (d) => d.split('-').reverse().join('.');
export const todayMsk = (date = new Date()) => date.toLocaleDateString('sv-SE', { timeZone: MSK });

export const plural = (n, one, few, many) => {
  const d = n % 10;
  const dd = n % 100;
  return d === 1 && dd !== 11 ? one : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
};

export class AppealFilter {
  constructor(fields = {}) {
    Object.assign(this, {
      status: [],
      category_id: null,
      subcategory_id: null,
      executor_id: null,
      unassigned: false,
      overdue: false,
      search: '',
      range: 'all',
      month: null,
      from: null,
      to: null,
      today: todayMsk(),
    }, fields);
  }

  static fromQuery(query = {}, today = todayMsk()) {
    const status = [].concat(query.status || [])
      .filter((code) => STATUSES.includes(code));
    const range = RANGES.some((r) => r.code === query.range) ? query.range : 'all';
    const month = range === 'month' ? (monthParam(query.month) || today.slice(0, 7)) : null;
    let from = range === 'period' ? dateParam(query.from) : null;
    let to = range === 'period' ? dateParam(query.to) : null;
    if (from && to && from > to) [from, to] = [to, from];

    return new AppealFilter({
      status,
      category_id: intParam(query.category_id),
      subcategory_id: intParam(query.subcategory_id),
      executor_id: intParam(query.executor_id),
      unassigned: query.unassigned === '1',
      overdue: query.overdue === '1',
      search: typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '',
      range, month, from, to, today,
    });
  }

  // now — граница для «просрочено»; передаётся из сервиса, чтобы тест был
  // детерминированным.
  where({ skipStatus = false, now = null } = {}) {
    const where = [];
    const params = [];
    if (this.status.length && !skipStatus) {
      params.push(this.status);
      where.push(`a.status = ANY($${params.length})`);
    }
    if (this.category_id) {
      params.push(this.category_id);
      where.push(`a.category_id = $${params.length}`);
    }
    if (this.subcategory_id) {
      params.push(this.subcategory_id);
      where.push(`a.subcategory_id = $${params.length}`);
    }
    if (this.executor_id) {
      params.push(this.executor_id);
      where.push(`a.executor_id = $${params.length}`);
    }
    if (this.unassigned) where.push('a.executor_id IS NULL');
    if (this.overdue) {
      params.push(now || new Date());
      const p = params.length;
      where.push(`a.deadline_at < $${p}`);
      where.push(`a.status <> ALL($${p + 1})`);
      params.push(['answered', 'closed', 'rejected']);
    }
    if (this.search) {
      params.push(`%${this.search}%`);
      const p = params.length;
      where.push(`(a.reg_number ILIKE $${p} OR c.full_name ILIKE $${p} OR c.name ILIKE $${p} OR a.description ILIKE $${p})`);
    }
    if (this.month) {
      params.push(`${this.month}-01`);
      const p = params.length;
      where.push(`a.created_at >= $${p}::date::timestamp AT TIME ZONE '${MSK}'`);
      where.push(`a.created_at < ($${p}::date + interval '1 month') AT TIME ZONE '${MSK}'`);
    }
    if (this.from) {
      params.push(this.from);
      where.push(`a.created_at >= $${params.length}::date::timestamp AT TIME ZONE '${MSK}'`);
    }
    if (this.to) {
      params.push(this.to);
      where.push(`a.created_at < ($${params.length}::date + 1)::timestamp AT TIME ZONE '${MSK}'`);
    }
    return { sqlWhere: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
  }

  rangeNote() {
    const { month, from, to } = this;
    return month ? `за ${monthLabel(month).toLowerCase()}`
      : from && to ? `с ${ruDate(from)} по ${ruDate(to)}`
        : from ? `с ${ruDate(from)}`
          : to ? `по ${ruDate(to)}`
            : 'за всё время';
  }

  summary(total) {
    return `${total} ${plural(total, 'обращение', 'обращения', 'обращений')} ${this.rangeNote()}`;
  }

  formValues() {
    const { today } = this;
    return {
      status: this.status,
      category_id: this.category_id,
      subcategory_id: this.subcategory_id,
      executor_id: this.executor_id,
      unassigned: this.unassigned,
      overdue: this.overdue,
      q: this.search,
      range: this.range,
      month: this.month || today.slice(0, 7),
      from: this.range === 'period' ? this.from || '' : `${today.slice(0, 7)}-01`,
      to: this.range === 'period' ? this.to || '' : today,
    };
  }

  monthOptions(monthsWithAppeals = []) {
    return [...new Set([this.today.slice(0, 7), this.month, ...monthsWithAppeals])]
      .filter(Boolean).sort().reverse()
      .map((m) => ({ code: m, label: monthLabel(m) }));
  }
}

// Вкладки очередей: одна и та же страница показывает разные наборы статусов.
export const TAB_STATUSES = {
  new: ['new'],
  approval: ['answer_preparing'],
  all: ACTIVE_STATUSES.concat(['answered', 'rejected', 'closed']),
  mine: ['in_work', 'forwarded'],
};

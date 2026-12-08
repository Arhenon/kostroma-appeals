// Фильтр списка заявок в панели: разбирает параметры адреса /tickets?...
// и собирает по ним условие WHERE для PostgreSQL.
// Класс не ходит в базу сам — только готовит текст условия и параметры,
// поэтому проверяется юнит-тестами без PostgreSQL.

export const STATUSES = [
  { code: 'new',       label: 'Новая' },
  { code: 'reviewed',  label: 'Рассмотрена' },
  { code: 'in_work',   label: 'В работе' },
  { code: 'postponed', label: 'Отложена' },
  { code: 'done',      label: 'Выполнена' },
  { code: 'rejected',  label: 'Отклонена' },
];

export const URGENCIES = [
  { code: 'low',      label: 'Низкая' },
  { code: 'normal',   label: 'Обычная' },
  { code: 'high',     label: 'Высокая' },
  { code: 'critical', label: 'Срочно' },
];

// Какие заявки показывать по дате подачи. Страниц по 25 больше нет: для
// аналитики список нужен целиком — за месяц, за период или за всё время.
// У «Весь список» пустой код: без выбора адрес остаётся просто /tickets
export const RANGES = [
  { code: 'month',  label: 'Месяц' },
  { code: 'period', label: 'Период' },
  { code: '',       label: 'Весь список' },
];

// Границы месяца и периода — полночь по Москве. База хранит время в UTC, и заявка,
// поданная 1-го числа в 01:00, иначе попала бы в прошлый месяц
export const MSK = 'Europe/Moscow';
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

// Числовой параметр из адреса. Мусор («abc», «1;drop») превращаем в null, а не
// отдаём в SQL: pg падал на нём ошибкой, которая уходила на страницу
export const intParam = (v) => (/^\d{1,9}$/.test(String(v ?? '')) ? parseInt(v, 10) : null);

// Месяц и даты из адреса — как их отдают <select> и <input type="date">.
// Несуществующие даты (31 февраля) отбрасываем здесь, иначе pg падает на них ошибкой
export const monthParam = (v) => (/^20\d\d-(0[1-9]|1[0-2])$/.test(String(v ?? '')) ? v : null);
export const dateParam = (v) => {
  if (!/^20\d\d-\d\d-\d\d$/.test(String(v ?? ''))) return null;
  const d = new Date(v + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === v ? v : null;
};

export const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const ruDate = (d) => d.split('-').reverse().join('.');

// Сегодня по Москве в виде ГГГГ-ММ-ДД (шведская локаль пишет даты именно так)
export const todayMsk = (date = new Date()) => date.toLocaleDateString('sv-SE', { timeZone: MSK });

// Склонение по числу: plural(5, 'заявка', 'заявки', 'заявок') -> 'заявок'
export const plural = (n, one, few, many) => {
  const d = n % 10, dd = n % 100;
  return d === 1 && dd !== 11 ? one : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
};

export class TicketFilter {
  constructor(fields = {}) {
    Object.assign(this, {
      status: [], unassigned: false,
      building_id: null, group_id: null, executor_id: null, urgency: null, search: '',
      range: '', month: null, from: null, to: null,
      today: todayMsk(),
    }, fields);
  }

  // query — req.query; today — сегодняшняя дата по Москве (ГГГГ-ММ-ДД)
  static fromQuery(query = {}, today = todayMsk()) {
    // Статусы отмечаются флажками, и в адресе их может быть несколько:
    // ?status=new&status=in_work. Один флажок приходит строкой, несколько — массивом
    const status = [].concat(query.status || [])
      .filter(code => STATUSES.some(s => s.code === code));

    // Месяц без выбора — текущий. У периода любая граница может быть пустой:
    // «с 1 сентября» без конца или «по 15 октября» без начала
    const range = RANGES.some(r => r.code && r.code === query.range) ? query.range : '';
    const month = range === 'month' ? (monthParam(query.month) || today.slice(0, 7)) : null;
    let from = range === 'period' ? dateParam(query.from) : null;
    let to   = range === 'period' ? dateParam(query.to) : null;
    if (from && to && from > to) [from, to] = [to, from];

    return new TicketFilter({
      status,
      unassigned:  query.unassigned === '1',
      building_id: intParam(query.building_id),
      group_id:    intParam(query.group_id),
      executor_id: intParam(query.executor_id),
      urgency:     URGENCIES.some(u => u.code === query.urgency) ? query.urgency : null,
      search:      typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '',
      range, month, from, to, today,
    });
  }

  // Условие отбора. Числа на флажках считаются тем же отбором, но без «своего»
  // условия: у флажка «В работе» — сколько заявок в работе при остальных
  // фильтрах, отмечен он сейчас или нет. Отсюда skipStatus и skipUnassigned.
  // В запросе таблица заявок — t, автор — u.
  where({ skipStatus = false, skipUnassigned = false } = {}) {
    const where  = [];
    const params = [];
    if (this.status.length && !skipStatus) {
      params.push(this.status);
      where.push(`t.status = ANY($${params.length})`);
    }
    if (this.unassigned && !skipUnassigned) where.push('t.executor_id IS NULL');
    if (this.building_id) {
      params.push(this.building_id);
      where.push(`t.building_id = $${params.length}`);
    }
    if (this.group_id) {
      params.push(this.group_id);
      where.push(`t.fault_group_id = $${params.length}`);
    }
    if (this.executor_id) {
      params.push(this.executor_id);
      where.push(`t.executor_id = $${params.length}`);
    }
    if (this.urgency) {
      params.push(this.urgency);
      where.push(`t.urgency = $${params.length}`);
    }
    if (this.search) {
      // Строка поиска — это и номер заявки, и кусок комментария или имени автора
      params.push(intParam(this.search) ?? -1);
      const pn = params.length;
      params.push(`%${this.search}%`);
      const pl = params.length;
      where.push(`(t.id = $${pn} OR t.comment ILIKE $${pl} OR u.name ILIKE $${pl})`);
    }
    if (this.month) {
      params.push(`${this.month}-01`);
      const p = params.length;
      where.push(`t.created_at >= $${p}::date::timestamp AT TIME ZONE '${MSK}'`,
                 `t.created_at < ($${p}::date + interval '1 month') AT TIME ZONE '${MSK}'`);
    }
    if (this.from) {
      params.push(this.from);
      where.push(`t.created_at >= $${params.length}::date::timestamp AT TIME ZONE '${MSK}'`);
    }
    if (this.to) {
      params.push(this.to);
      where.push(`t.created_at < ($${params.length}::date + 1)::timestamp AT TIME ZONE '${MSK}'`);
    }
    return { sqlWhere: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
  }

  // Подпись под списком: «за октябрь 2026», «с 01.09.2026 по 15.10.2026», «за всё время»
  rangeNote() {
    const { month, from, to } = this;
    return month ? `за ${monthLabel(month).toLowerCase()}`
      : from && to ? `с ${ruDate(from)} по ${ruDate(to)}`
      : from ? `с ${ruDate(from)}`
      : to ? `по ${ruDate(to)}`
      : 'за всё время';
  }

  // «29 заявок за октябрь 2026»
  summary(total) {
    return `${total} ${plural(total, 'заявка', 'заявки', 'заявок')} ${this.rangeNote()}`;
  }

  // Значения для формы фильтров. Поля невыбранных вариантов (их скрывает CSS)
  // заполнены заранее: переключился на «Период» — и сразу видно этот месяц
  // по сегодня, а не пустой список
  formValues() {
    const { today } = this;
    return {
      status: this.status, unassigned: this.unassigned,
      building_id: this.building_id, group_id: this.group_id, executor_id: this.executor_id,
      urgency: this.urgency, q: this.search, range: this.range,
      month: this.month || today.slice(0, 7),
      from: this.range === 'period' ? this.from || '' : `${today.slice(0, 7)}-01`,
      to:   this.range === 'period' ? this.to || '' : today,
    };
  }

  // Месяцы для выпадающего списка: где есть заявки, плюс текущий (в начале месяца
  // он ещё пуст) и выбранный в адресе. Свежие сверху
  monthOptions(monthsWithTickets = []) {
    return [...new Set([this.today.slice(0, 7), this.month, ...monthsWithTickets])]
      .filter(Boolean).sort().reverse()
      .map(m => ({ code: m, label: monthLabel(m) }));
  }
}

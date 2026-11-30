import { Router } from 'express';
import db from '../../db/index.js';
import { notifyAuthorStatusChange, notifyExecutorNewTicket } from '../../bot/bot.js';

const router = Router();

const STATUSES = [
  { code: 'new',       label: 'Новая' },
  { code: 'reviewed',  label: 'Рассмотрена' },
  { code: 'in_work',   label: 'В работе' },
  { code: 'postponed', label: 'Отложена' },
  { code: 'done',      label: 'Выполнена' },
  { code: 'rejected',  label: 'Отклонена' },
];

const URGENCIES = [
  { code: 'low',      label: 'Низкая' },
  { code: 'normal',   label: 'Обычная' },
  { code: 'high',     label: 'Высокая' },
  { code: 'critical', label: 'Срочно' },
];

// Числовой параметр из адреса. Мусор («abc», «1;drop») превращаем в null, а не
// отдаём в SQL: pg падал на нём ошибкой, которая уходила на страницу
const intParam = (v) => (/^\d{1,9}$/.test(String(v ?? '')) ? parseInt(v, 10) : null);

// Какие заявки показывать по дате подачи. Страниц по 25 больше нет: для
// аналитики список нужен целиком — за месяц, за период или за всё время.
// У «Весь список» пустой код: без выбора адрес остаётся просто /tickets
const RANGES = [
  { code: 'month',  label: 'Месяц' },
  { code: 'period', label: 'Период' },
  { code: '',       label: 'Весь список' },
];

// Границы месяца и периода — полночь по Москве. База хранит время в UTC, и заявка,
// поданная 1-го числа в 01:00, иначе попала бы в прошлый месяц
const MSK = 'Europe/Moscow';
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const ruDate = (d) => d.split('-').reverse().join('.');
// Сегодня по Москве в виде ГГГГ-ММ-ДД (шведская локаль пишет даты именно так)
const todayMsk = () => new Date().toLocaleDateString('sv-SE', { timeZone: MSK });

// Месяц и даты из адреса — как их отдают <select> и <input type="date">.
// Несуществующие даты (31 февраля) отбрасываем здесь, иначе pg падает на них ошибкой
const monthParam = (v) => (/^20\d\d-(0[1-9]|1[0-2])$/.test(String(v ?? '')) ? v : null);
const dateParam = (v) => {
  if (!/^20\d\d-\d\d-\d\d$/.test(String(v ?? ''))) return null;
  const d = new Date(v + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === v ? v : null;
};

const plural = (n, one, few, many) => {
  const d = n % 10, dd = n % 100;
  return d === 1 && dd !== 11 ? one : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
};

// ----- Список заявок (с фильтрами)
router.get('/', async (req, res) => {
  const building_id = intParam(req.query.building_id);
  const group_id    = intParam(req.query.group_id);
  const executor_id = intParam(req.query.executor_id);
  const urgency     = URGENCIES.some(u => u.code === req.query.urgency) ? req.query.urgency : null;
  const search      = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const unassigned  = req.query.unassigned === '1';

  // Статусы отмечаются флажками, и в адресе их может быть несколько:
  // ?status=new&status=in_work. Один флажок приходит строкой, несколько — массивом
  const status = [].concat(req.query.status || [])
    .filter(code => STATUSES.some(s => s.code === code));

  // Месяц без выбора — текущий. У периода любая граница может быть пустой:
  // «с 1 сентября» без конца или «по 15 октября» без начала
  const range = RANGES.some(r => r.code && r.code === req.query.range) ? req.query.range : '';
  const today = todayMsk();
  const month = range === 'month' ? (monthParam(req.query.month) || today.slice(0, 7)) : null;
  let from = range === 'period' ? dateParam(req.query.from) : null;
  let to   = range === 'period' ? dateParam(req.query.to) : null;
  if (from && to && from > to) [from, to] = [to, from];

  // Условия отбора. Числа на флажках считаются тем же отбором, но без «своего»
  // условия: у флажка «В работе» — сколько заявок в работе при остальных
  // фильтрах, отмечен он сейчас или нет
  const buildWhere = ({ skipStatus = false, skipUnassigned = false } = {}) => {
    const where  = [];
    const params = [];
    if (status.length && !skipStatus) {
      params.push(status);
      where.push(`t.status = ANY($${params.length})`);
    }
    if (unassigned && !skipUnassigned) where.push('t.executor_id IS NULL');
    if (building_id) {
      params.push(building_id);
      where.push(`t.building_id = $${params.length}`);
    }
    if (group_id) {
      params.push(group_id);
      where.push(`t.fault_group_id = $${params.length}`);
    }
    if (executor_id) {
      params.push(executor_id);
      where.push(`t.executor_id = $${params.length}`);
    }
    if (urgency) {
      params.push(urgency);
      where.push(`t.urgency = $${params.length}`);
    }
    if (search) {
      params.push(intParam(search) ?? -1);
      const pn = params.length;
      params.push(`%${search}%`);
      const pl = params.length;
      where.push(`(t.id = $${pn} OR t.comment ILIKE $${pl} OR u.name ILIKE $${pl})`);
    }
    if (month) {
      params.push(`${month}-01`);
      const p = params.length;
      where.push(`t.created_at >= $${p}::date::timestamp AT TIME ZONE '${MSK}'`,
                 `t.created_at < ($${p}::date + interval '1 month') AT TIME ZONE '${MSK}'`);
    }
    if (from) {
      params.push(from);
      where.push(`t.created_at >= $${params.length}::date::timestamp AT TIME ZONE '${MSK}'`);
    }
    if (to) {
      params.push(to);
      where.push(`t.created_at < ($${params.length}::date + 1)::timestamp AT TIME ZONE '${MSK}'`);
    }
    return { sqlWhere: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
  };
  const { sqlWhere, params } = buildWhere();
  const byStatus = buildWhere({ skipStatus: true });
  const noExec   = buildWhere({ skipUnassigned: true });

  const sql = `
    SELECT t.*, b.name AS building_name, r.number AS room_number,
           fg.name AS group_name, ft.name AS type_name,
           u.name AS author_name, u.max_id AS author_max_id,
           ex.name AS executor_name
    FROM tickets t
    LEFT JOIN buildings    b  ON b.id = t.building_id
    LEFT JOIN rooms        r  ON r.id = t.room_id
    LEFT JOIN fault_groups fg ON fg.id = t.fault_group_id
    LEFT JOIN fault_types  ft ON ft.id = t.fault_type_id
    LEFT JOIN users        u  ON u.id = t.user_id
    LEFT JOIN users        ex ON ex.id = t.executor_id
    ${sqlWhere}
    ORDER BY t.created_at DESC, t.id DESC
  `;

  const [tickets, buildings, groups, executors, statusRows, unassignedRow, monthRows] = await Promise.all([
    db.many(sql, params),
    db.many('SELECT * FROM buildings ORDER BY name'),
    db.many('SELECT * FROM fault_groups ORDER BY id'),
    // Бывшие исполнители тоже в списке: их заявки должны находиться
    db.many(`SELECT u.id, u.name, u.max_id FROM users u
             WHERE u.role IN ('executor', 'admin') OR EXISTS (SELECT 1 FROM tickets t WHERE t.executor_id = u.id)
             ORDER BY u.name`),
    db.many(`SELECT t.status, COUNT(*)::int AS n FROM tickets t LEFT JOIN users u ON u.id = t.user_id
             ${byStatus.sqlWhere} GROUP BY t.status`, byStatus.params),
    db.one(`SELECT COUNT(*)::int AS n FROM tickets t LEFT JOIN users u ON u.id = t.user_id
            ${noExec.sqlWhere ? noExec.sqlWhere + ' AND' : 'WHERE'} t.executor_id IS NULL`, noExec.params),
    db.many(`SELECT DISTINCT to_char(created_at AT TIME ZONE '${MSK}', 'YYYY-MM') AS m FROM tickets`),
  ]);
  const counts = Object.fromEntries(statusRows.map(r => [r.status, r.n]));
  counts.unassigned = unassignedRow.n;
  const total = tickets.length;

  // В списке месяцев — те, где есть заявки, плюс текущий (в начале месяца он
  // ещё пуст) и выбранный в адресе. Свежие сверху
  const months = [...new Set([today.slice(0, 7), month, ...monthRows.map(r => r.m)])]
    .filter(Boolean).sort().reverse()
    .map(m => ({ code: m, label: monthLabel(m) }));

  // Подпись под списком: «29 заявок за октябрь 2026»
  const rangeNote = month ? `за ${monthLabel(month).toLowerCase()}`
    : from && to ? `с ${ruDate(from)} по ${ruDate(to)}`
    : from ? `с ${ruDate(from)}`
    : to ? `по ${ruDate(to)}`
    : 'за всё время';

  res.render('tickets/list', {
    tickets, statuses: STATUSES, urgencies: URGENCIES, buildings, groups, executors, counts, total,
    ranges: RANGES, months,
    summary: `${total} ${plural(total, 'заявка', 'заявки', 'заявок')} ${rangeNote}`,
    filters: {
      status, unassigned, building_id, group_id, executor_id, urgency, q: search, range,
      // Поля невыбранных вариантов (их скрывает CSS) заполнены заранее: переключился
      // на «Период» — и сразу видно этот месяц по сегодня, а не пустой список
      month: month || today.slice(0, 7),
      from: range === 'period' ? from || '' : `${today.slice(0, 7)}-01`,
      to:   range === 'period' ? to || '' : today,
    },
  });
});

// ----- Карточка заявки
router.get('/:id', async (req, res) => {
  const id = intParam(req.params.id);
  if (!id) return res.status(404).send('Заявка не найдена');

  const t = await db.one(`
    SELECT t.*, b.name AS building_name, r.number AS room_number,
           fg.name AS group_name, ft.name AS type_name,
           u.name AS author_name, u.max_id AS author_max_id, u.category AS author_category,
           ex.name AS executor_name
    FROM tickets t
    LEFT JOIN buildings    b  ON b.id = t.building_id
    LEFT JOIN rooms        r  ON r.id = t.room_id
    LEFT JOIN fault_groups fg ON fg.id = t.fault_group_id
    LEFT JOIN fault_types  ft ON ft.id = t.fault_type_id
    LEFT JOIN users        u  ON u.id  = t.user_id
    LEFT JOIN users        ex ON ex.id = t.executor_id
    WHERE t.id = $1
  `, [id]);

  if (!t) return res.status(404).send('Заявка не найдена');

  const [journal, children, executors, possibleParents, faultGroups, faultTypes] = await Promise.all([
    db.many('SELECT * FROM ticket_journal WHERE ticket_id = $1 ORDER BY id ASC', [id]),

    db.many(`
      SELECT t.id, t.status, t.created_at,
             ft.name AS type_name, fg.name AS group_name
      FROM tickets t
      LEFT JOIN fault_groups fg ON fg.id = t.fault_group_id
      LEFT JOIN fault_types  ft ON ft.id = t.fault_type_id
      WHERE t.parent_id = $1
      ORDER BY t.id
    `, [id]),

    db.many(`
      SELECT u.* FROM users u
      WHERE u.role IN ('executor', 'admin')
      ORDER BY
        CASE WHEN EXISTS (
          SELECT 1 FROM executor_groups eg WHERE eg.user_id = u.id AND eg.group_id = $1
        ) THEN 0 ELSE 1 END,
        u.name
    `, [t.fault_group_id]),

    db.many(`
      SELECT t.id, ft.name AS type_name, fg.name AS group_name, t.status
      FROM tickets t
      LEFT JOIN fault_groups fg ON fg.id = t.fault_group_id
      LEFT JOIN fault_types  ft ON ft.id = t.fault_type_id
      WHERE t.id != $1 AND t.parent_id IS NULL AND t.status NOT IN ('done', 'rejected')
      ORDER BY t.id DESC
      LIMIT 100
    `, [id]),

    db.many('SELECT * FROM fault_groups ORDER BY id'),
    db.many('SELECT id, group_id, name FROM fault_types ORDER BY id'),
  ]);

  res.render('tickets/show', {
    t, journal, children, executors, possibleParents, faultGroups, faultTypes,
    statuses: STATUSES, urgencies: URGENCIES,
  });
});

// ----- Обновление заявки
router.post('/:id/update', async (req, res) => {
  const id = intParam(req.params.id);
  if (!id) return res.status(404).send('Заявка не найдена');
  const t  = await db.one('SELECT * FROM tickets WHERE id = $1', [id]);
  if (!t) return res.status(404).send('Заявка не найдена');

  const { status, urgency, executor_id, parent_id, fault_type_id, comment_add } = req.body;
  const adminLabel = req.session.admin?.login || 'admin';

  const setClauses = [];
  const params     = [];
  let newStatus     = null;
  let statusChanged = false;
  let executorChanged = false;
  let newExecutorId   = undefined;
  // Что поменялось — для всплывающего сообщения после сохранения
  const done = [];

  if (status && status !== t.status && STATUSES.find(s => s.code === status)) {
    params.push(status); setClauses.push(`status = $${params.length}`);
    newStatus = status; statusChanged = true;
    done.push(`статус «${STATUSES.find(s => s.code === status).label}»`);
  }
  if (urgency && urgency !== t.urgency && URGENCIES.find(u => u.code === urgency)) {
    params.push(urgency); setClauses.push(`urgency = $${params.length}`);
    done.push(`срочность «${URGENCIES.find(u => u.code === urgency).label}»`);
  }
  if (executor_id !== undefined) {
    const newEx = executor_id === '' ? null : parseInt(executor_id, 10) || null;
    if (newEx !== t.executor_id) {
      params.push(newEx); setClauses.push(`executor_id = $${params.length}`);
      executorChanged = true; newExecutorId = newEx;
    }
  }
  // Вид неисправности выбирается вместе с группой: группа берётся из вида,
  // чтобы в заявке не оказалось вида из чужой группы
  let newFault = null;
  if (intParam(fault_type_id) && intParam(fault_type_id) !== t.fault_type_id) {
    newFault = await db.one(`
      SELECT ft.id, ft.group_id, ft.name, fg.name AS group_name
      FROM fault_types ft JOIN fault_groups fg ON fg.id = ft.group_id
      WHERE ft.id = $1`, [intParam(fault_type_id)]);
    if (newFault) {
      params.push(newFault.id); setClauses.push(`fault_type_id = $${params.length}`);
      params.push(newFault.group_id); setClauses.push(`fault_group_id = $${params.length}`);
      done.push(`неисправность «${newFault.group_name} · ${newFault.name}»`);
    }
  }
  if (parent_id !== undefined) {
    const newParent = parent_id === '' ? null : parseInt(parent_id, 10) || null;
    if (newParent !== t.parent_id && newParent !== id) {
      params.push(newParent); setClauses.push(`parent_id = $${params.length}`);
      done.push(newParent ? `привязана к заявке №${newParent}` : 'отвязана от родительской заявки');
    }
  }

  if (setClauses.length) {
    setClauses.push('updated_at = CURRENT_TIMESTAMP');
    if (statusChanged && (newStatus === 'done' || newStatus === 'rejected')) {
      setClauses.push('done_at = CURRENT_TIMESTAMP');
    }
    params.push(id);
    await db.run(`UPDATE tickets SET ${setClauses.join(', ')} WHERE id = $${params.length}`, params);
  }

  const insJournal = (tid, lbl, sfrom, sto, msg) => db.run(
    `INSERT INTO ticket_journal (ticket_id, actor_kind, actor_label, status_from, status_to, message)
     VALUES ($1, 'admin', $2, $3, $4, $5)`,
    [tid, lbl, sfrom, sto, msg]
  );

  if (statusChanged) {
    await insJournal(id, adminLabel, t.status, newStatus, null);
    notifyAuthorStatusChange(id).catch(console.error);
    const kids = await db.many('SELECT id, status FROM tickets WHERE parent_id = $1', [id]);
    for (const k of kids) {
      await db.run('UPDATE tickets SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
        [newStatus, k.id]);
      await insJournal(k.id, adminLabel, k.status, newStatus, `Каскад от родительской заявки №${id}`);
      notifyAuthorStatusChange(k.id).catch(console.error);
    }
  }
  if (newFault) {
    await insJournal(id, adminLabel, null, null,
      `Неисправность изменена: ${newFault.group_name} · ${newFault.name}`);
  }
  if (executorChanged) {
    // В истории — имя, а не id: «Назначен исполнитель (id=5)» никому ничего не говорил
    const ex = newExecutorId ? await db.one('SELECT name, max_id FROM users WHERE id = $1', [newExecutorId]) : null;
    const exName = ex ? (ex.name || `MAX ${ex.max_id}`) : null;
    await insJournal(id, adminLabel, null, null,
      exName ? `Назначен исполнитель: ${exName}` : 'Исполнитель снят');
    if (newExecutorId) notifyExecutorNewTicket(id).catch(console.error);
    done.push(exName ? `исполнитель ${exName}` : 'исполнитель снят');
  }
  if (comment_add?.trim()) {
    await insJournal(id, adminLabel, null, null, comment_add.trim());
    done.push('запись добавлена в историю');
  }

  req.session.flash = done.length
    ? 'Сохранено: ' + done.join('; ')
    : 'Изменений нет';
  res.redirect('/tickets/' + id);
});

export default router;

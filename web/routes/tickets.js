import { Router } from 'express';
import db from '../../db/index.js';
import { notifyAuthorStatusChange, notifyExecutorNewTicket } from '../../bot/bot.js';
import { TicketFilter, STATUSES, URGENCIES, RANGES, MSK, intParam } from '../../core/TicketFilter.js';

const router = Router();

// ----- Список заявок (с фильтрами)
// Разбор адреса и условие отбора — в core/TicketFilter.js
router.get('/', async (req, res) => {
  const filter = TicketFilter.fromQuery(req.query);
  const { sqlWhere, params } = filter.where();
  const byStatus = filter.where({ skipStatus: true });
  const noExec   = filter.where({ skipUnassigned: true });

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

  res.render('tickets/list', {
    tickets, statuses: STATUSES, urgencies: URGENCIES, buildings, groups, executors, counts, total,
    ranges: RANGES,
    months: filter.monthOptions(monthRows.map(r => r.m)),
    summary: filter.summary(total),
    filters: filter.formValues(),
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

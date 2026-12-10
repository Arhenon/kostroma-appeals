// Слой доступа к данным. Все SQL-запросы собраны здесь: core-сервисы получают
// repo и не знают, PostgreSQL это или подставной объект в тестах.
//
// createRepo(q) принимает объект с one/many/run. Пул из db/index.js и клиент
// транзакции подходят одинаково, поэтому withTransaction отдаёт сервису тот же
// набор методов, но внутри BEGIN/COMMIT.

import pool, { transaction } from './index.js';
import { EXECUTOR_ACTIVE_STATUSES } from '../core/constants.js';

const ACTIVE_FOR_LOAD = EXECUTOR_ACTIVE_STATUSES;

export function createRepo(q, { transactionRunner = transaction } = {}) {
  const repo = {
    // ---------- Пользователи ----------
    userById: (id) => q.one('SELECT * FROM users WHERE id = $1', [id]),
    userByMaxId: (maxId) => q.one('SELECT * FROM users WHERE max_id = $1', [maxId]),
    userByMaxUsername: (username) => q.one(
      'SELECT * FROM users WHERE LOWER(max_username) = LOWER($1) LIMIT 1', [username]),

    insertUser({ maxId = null, maxUsername = null, name = null, role = 'citizen' } = {}) {
      return q.one(`
        INSERT INTO users (max_id, max_username, name, role, role_assigned_at)
        VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'citizen' THEN NULL ELSE CURRENT_TIMESTAMP END)
        RETURNING *`, [maxId, maxUsername, name, role]);
    },

    updateUserProfile: (id, { fullName, address, phone, email }) => q.one(`
      UPDATE users SET full_name = $2, address = $3, phone = $4, email = $5
      WHERE id = $1 RETURNING *`, [id, fullName, address, phone, email]),

    setConsent: (id, at = new Date()) => q.one(
      'UPDATE users SET consent_at = $2 WHERE id = $1 RETURNING *', [id, at]),
    clearConsent: (id) => q.one(
      'UPDATE users SET consent_at = NULL WHERE id = $1 RETURNING *', [id]),

    setUserRole: (id, role, assignedBy = null) => q.one(`
      UPDATE users SET role = $2, role_assigned_at = CURRENT_TIMESTAMP, role_assigned_by = $3
      WHERE id = $1 RETURNING *`, [id, role, assignedBy]),

    setUserBlocked: (id, blocked) => q.one(
      'UPDATE users SET is_blocked = $2 WHERE id = $1 RETURNING *', [id, blocked]),

    setUserNames: (id, { name, username }) => q.one(`
      UPDATE users SET name = COALESCE($2, name),
        max_username = COALESCE($3, max_username)
      WHERE id = $1 RETURNING *`, [id, name ?? null, username ?? null]),

    usersByRole: (role) => q.many(
      'SELECT * FROM users WHERE role = $1 ORDER BY id', [role]),

    searchUsers({ q: query = '', role = null, limit = 300 } = {}) {
      const params = [];
      const where = [];
      if (query) {
        params.push(`%${query}%`);
        where.push(`(u.name ILIKE $${params.length} OR u.full_name ILIKE $${params.length}
          OR u.max_id ILIKE $${params.length} OR u.max_username ILIKE $${params.length})`);
      }
      if (role) {
        params.push(role);
        where.push(`u.role = $${params.length}`);
      }
      params.push(ACTIVE_FOR_LOAD);
      const loadParam = params.length;
      params.push(limit);
      const limitParam = params.length;
      return q.many(`
        SELECT u.*, w.login AS web_login, w.must_change_password,
          (SELECT COUNT(*)::int FROM appeals a
            WHERE a.executor_id = u.id AND a.status = ANY($${loadParam})) AS active_cnt,
          (SELECT COUNT(*)::int FROM appeals a WHERE a.citizen_id = u.id) AS appeals_cnt
        FROM users u
        LEFT JOIN web_accounts w ON w.user_id = u.id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY
          CASE u.role WHEN 'admin' THEN 0 WHEN 'moderator' THEN 1 WHEN 'executor' THEN 2 ELSE 3 END,
          COALESCE(u.full_name, u.name, u.max_username, u.max_id) NULLS LAST
        LIMIT $${limitParam}`, params);
    },

    // ---------- Веб-учётки ----------
    accountByLogin: (login) => q.one(`
      SELECT w.id AS account_id, w.login, w.password_hash, w.must_change_password,
             u.id, u.max_id, u.max_username, u.name, u.full_name, u.role, u.is_blocked
      FROM web_accounts w JOIN users u ON u.id = w.user_id
      WHERE w.login = $1`, [login]),

    accountById: (accountId) => q.one(`
      SELECT w.id AS account_id, w.login, w.password_hash, w.must_change_password,
             u.id, u.max_id, u.max_username, u.name, u.full_name, u.role, u.is_blocked
      FROM web_accounts w JOIN users u ON u.id = w.user_id
      WHERE w.id = $1`, [accountId]),

    accountByUserId: (userId) => q.one('SELECT * FROM web_accounts WHERE user_id = $1', [userId]),

    upsertWebAccount: ({ userId, login, passwordHash, mustChangePassword = true }) => q.one(`
      INSERT INTO web_accounts (user_id, login, password_hash, must_change_password)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id) DO UPDATE
        SET login = EXCLUDED.login, password_hash = EXCLUDED.password_hash,
            must_change_password = EXCLUDED.must_change_password
      RETURNING id, user_id, login, must_change_password`,
    [userId, login, passwordHash, mustChangePassword]),

    updatePassword: (userId, passwordHash) => q.one(`
      UPDATE web_accounts SET password_hash = $2, must_change_password = false
      WHERE user_id = $1 RETURNING id, user_id, login`, [userId, passwordHash]),

    // ---------- Справочники ----------
    categoriesAll: (activeOnly = false) => q.many(
      `SELECT * FROM categories ${activeOnly ? 'WHERE is_active = true' : ''} ORDER BY sort, id`),

    categoryById: (id) => q.one('SELECT * FROM categories WHERE id = $1', [id]),

    insertCategory: ({ name, sort = 100 }) => q.one(`
      INSERT INTO categories (name, sort) VALUES ($1, $2)
      ON CONFLICT (name) DO NOTHING RETURNING *`, [name, sort]),

    updateCategory: (id, { name, sort }) => q.one(
      'UPDATE categories SET name = $2, sort = $3 WHERE id = $1 RETURNING *', [id, name, sort]),

    setCategoryActive: (id, active) => q.one(
      'UPDATE categories SET is_active = $2 WHERE id = $1 RETURNING *', [id, active]),

    subcategoriesAll: (activeOnly = false) => q.many(`
      SELECT s.*, c.name AS category_name
      FROM subcategories s JOIN categories c ON c.id = s.category_id
      ${activeOnly ? 'WHERE s.is_active = true AND c.is_active = true' : ''}
      ORDER BY c.sort, c.id, s.sort, s.id`),

    subcategoryById: (id) => q.one(`
      SELECT s.*, c.name AS category_name, c.is_active AS category_active
      FROM subcategories s JOIN categories c ON c.id = s.category_id
      WHERE s.id = $1`, [id]),

    insertSubcategory: ({ categoryId, name, sort = 100 }) => q.one(`
      INSERT INTO subcategories (category_id, name, sort) VALUES ($1, $2, $3)
      ON CONFLICT (category_id, name) DO NOTHING RETURNING *`, [categoryId, name, sort]),

    updateSubcategory: (id, { categoryId, name, sort }) => q.one(`
      UPDATE subcategories SET category_id = $2, name = $3, sort = $4
      WHERE id = $1 RETURNING *`, [id, categoryId, name, sort]),

    setSubcategoryActive: (id, active) => q.one(
      'UPDATE subcategories SET is_active = $2 WHERE id = $1 RETURNING *', [id, active]),

    // ---------- Маршрутизация ----------
    executorsActive: () => q.many(`
      SELECT u.id, u.name, u.full_name, u.max_id,
        (SELECT COUNT(*)::int FROM appeals a
          WHERE a.executor_id = u.id AND a.status = ANY($1)) AS active_cnt
      FROM users u
      WHERE u.role = 'executor' AND u.is_blocked = false
      ORDER BY COALESCE(u.full_name, u.name, u.max_id), u.id`, [ACTIVE_FOR_LOAD]),

    executorsForSubcategory: (subcategoryId) => q.many(`
      SELECT u.id, u.name, u.full_name, u.max_id,
        (SELECT COUNT(*)::int FROM appeals a
          WHERE a.executor_id = u.id AND a.status = ANY($2)) AS active_cnt
      FROM subcategory_executors se
      JOIN users u ON u.id = se.executor_id
      WHERE se.subcategory_id = $1 AND se.is_active = true
        AND u.role = 'executor' AND u.is_blocked = false
      ORDER BY active_cnt ASC, u.id ASC`, [subcategoryId, ACTIVE_FOR_LOAD]),

    executorLinks: () => q.many(
      'SELECT subcategory_id, executor_id, is_active, assigned_at FROM subcategory_executors'),

    setRouting: (subcategoryId, executorId, active) => q.one(`
      INSERT INTO subcategory_executors (subcategory_id, executor_id, is_active, assigned_at)
      VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
      ON CONFLICT (subcategory_id, executor_id) DO UPDATE
        SET is_active = EXCLUDED.is_active,
            assigned_at = CASE WHEN EXCLUDED.is_active AND NOT subcategory_executors.is_active
                               THEN CURRENT_TIMESTAMP ELSE subcategory_executors.assigned_at END
      RETURNING *`, [subcategoryId, executorId, active]),

    deactivateExecutorLinks: (executorId) => q.run(
      'UPDATE subcategory_executors SET is_active = false WHERE executor_id = $1 AND is_active = true',
      [executorId]),

    executorLoad: async (executorId) => {
      const row = await q.one(`
        SELECT COUNT(*)::int AS n FROM appeals
        WHERE executor_id = $1 AND status = ANY($2)`, [executorId, ACTIVE_FOR_LOAD]);
      return row?.n ?? 0;
    },

    // ---------- Настройки ----------
    settingsAll: () => q.many('SELECT key, value FROM settings ORDER BY key'),

    async settingsMap() {
      const rows = await q.many('SELECT key, value FROM settings');
      return Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
    },

    updateSetting: (key, value) => q.one(`
      INSERT INTO settings (key, value) VALUES ($1, $2)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING *`, [key, value]),

    insertSettingIfMissing: (key, value) => q.run(`
      INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [key, value]),

    // ---------- Обращения ----------
    async nextRegNumber(year) {
      const row = await q.one(`
        INSERT INTO appeal_counters (year, last) VALUES ($1, 1)
        ON CONFLICT (year) DO UPDATE SET last = appeal_counters.last + 1
        RETURNING last`, [year]);
      const seq = String(row.last).padStart(4, '0');
      return `${year}-${seq}`;
    },

    insertAppeal: (d) => q.one(`
      INSERT INTO appeals (
        reg_number, citizen_id, category_id, subcategory_id, description, address, event_at,
        status, executor_id, deadline_at, first_reaction_due_at, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)
      RETURNING *`,
    [d.regNumber, d.citizenId, d.categoryId, d.subcategoryId, d.description,
      d.address ?? null, d.eventAt ?? null, d.status ?? 'new', d.executorId ?? null,
      d.deadlineAt, d.firstReactionDueAt, d.createdAt ?? new Date()]),

    appealById: (id) => q.one(`
      SELECT a.*,
        c.full_name AS citizen_full_name, c.name AS citizen_name, c.max_id AS citizen_max_id,
        c.max_username AS citizen_username, c.phone AS citizen_phone, c.email AS citizen_email,
        c.address AS citizen_address, c.consent_at AS citizen_consent_at,
        cat.name AS category_name, sc.name AS subcategory_name,
        e.name AS executor_name, e.full_name AS executor_full_name, e.max_id AS executor_max_id
      FROM appeals a
      JOIN users c ON c.id = a.citizen_id
      JOIN categories cat ON cat.id = a.category_id
      JOIN subcategories sc ON sc.id = a.subcategory_id
      LEFT JOIN users e ON e.id = a.executor_id
      WHERE a.id = $1`, [id]),

    listAppeals: ({ whereSql = '', params = [], limit = 500, offset = 0 } = {}) => q.many(`
      SELECT a.*,
        c.full_name AS citizen_full_name, c.name AS citizen_name, c.max_id AS citizen_max_id,
        cat.name AS category_name, sc.name AS subcategory_name,
        e.name AS executor_name, e.full_name AS executor_full_name
      FROM appeals a
      JOIN users c ON c.id = a.citizen_id
      JOIN categories cat ON cat.id = a.category_id
      JOIN subcategories sc ON sc.id = a.subcategory_id
      LEFT JOIN users e ON e.id = a.executor_id
      ${whereSql}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, params),

    // Атомарный переход (D16). Возвращает число затронутых строк: 0 — статус
    // уже другой, сервис отвечает already_processed и ничего не пишет.
    transitionAppeal(id, from, to, extra = {}) {
      const sets = ['status = $3', 'updated_at = CURRENT_TIMESTAMP'];
      const params = [id, from, to];
      const allowed = {
        accepted_at: 'accepted_at',
        info_requested_by: 'info_requested_by',
        reject_reason: 'reject_reason',
        answered_at: 'answered_at',
        closed_at: 'closed_at',
        executor_id: 'executor_id',
        deadline_warned_at: 'deadline_warned_at',
        escalated_at: 'escalated_at',
      };
      for (const [key, column] of Object.entries(allowed)) {
        if (Object.hasOwn(extra, key)) {
          params.push(extra[key]);
          sets.push(`${column} = $${params.length}`);
        }
      }
      return q.run(`
        UPDATE appeals SET ${sets.join(', ')}
        WHERE id = $1 AND status = $2`, params).then((r) => r.rowCount);
    },

    setAppealExecutor: (id, executorId) => q.one(`
      UPDATE appeals SET executor_id = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 RETURNING *`, [id, executorId]),

    // Переназначение на другого исполнителя (D5в): статус forwarded,
    // accepted_at сбрасывается, чтобы новый человек принял работу заново.
    reassignAppeal: (id, executorId) => q.one(`
      UPDATE appeals SET executor_id = $2, status = 'forwarded',
        accepted_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 RETURNING *`, [id, executorId]),

    // Снятие роли: обращение уже forwarded, статус не трогаем — только исполнитель.
    clearAppealExecutor: (id) => q.one(`
      UPDATE appeals SET executor_id = NULL, accepted_at = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 RETURNING *`, [id]),

    // Принятие в работу из in_work: статус не меняется, флаг ставится один раз.
    setAcceptedAt: (id, at = new Date()) => q.one(`
      UPDATE appeals SET accepted_at = COALESCE(accepted_at, $2), updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 RETURNING *`, [id, at]),

    appendDescription: (id, text) => q.one(`
      UPDATE appeals SET description = description || $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 RETURNING *`, [id, text]),

    appealCounts: () => q.many(
      'SELECT status, COUNT(*)::int AS n FROM appeals GROUP BY status'),

    unassignedCount: async () => {
      const row = await q.one(`
        SELECT COUNT(*)::int AS n FROM appeals
        WHERE executor_id IS NULL AND status NOT IN ('rejected', 'answered', 'closed')`);
      return row?.n ?? 0;
    },

    overdueCount: async (now = new Date()) => {
      const row = await q.one(`
        SELECT COUNT(*)::int AS n FROM appeals
        WHERE deadline_at < $1 AND status NOT IN ('rejected', 'answered', 'closed')`, [now]);
      return row?.n ?? 0;
    },

    monthsWithAppeals: () => q.many(
      `SELECT DISTINCT to_char(created_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM') AS m FROM appeals`),

    // ---------- Вложения ----------
    insertAttachment: (d) => q.one(`
      INSERT INTO attachments (owner_type, owner_id, kind, url, max_token, file_name, mime, size_bytes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [d.ownerType, d.ownerId, d.kind ?? 'file', d.url, d.maxToken ?? null,
      d.fileName ?? null, d.mime ?? null, d.sizeBytes ?? null]),

    attachmentsFor: (ownerType, ownerId) => q.many(
      'SELECT * FROM attachments WHERE owner_type = $1 AND owner_id = $2 ORDER BY id',
      [ownerType, ownerId]),

    countAttachments: async (ownerType, ownerId) => {
      const row = await q.one(
        'SELECT COUNT(*)::int AS n FROM attachments WHERE owner_type = $1 AND owner_id = $2',
        [ownerType, ownerId]);
      return row?.n ?? 0;
    },

    appealAttachmentsCount: async (appealId) => {
      const row = await q.one(`
        SELECT COUNT(*)::int AS n FROM attachments
        WHERE (owner_type = 'appeal' AND owner_id = $1)
           OR (owner_type = 'answer' AND owner_id IN (SELECT id FROM answers WHERE appeal_id = $1))`,
      [appealId]);
      return row?.n ?? 0;
    },

    // ---------- Ответы ----------
    insertAnswer: ({ appealId, executorId, text }) => q.one(`
      INSERT INTO answers (appeal_id, executor_id, text, status)
      VALUES ($1, $2, $3, 'pending') RETURNING *`, [appealId, executorId, text]),

    answersForAppeal: (appealId) => q.many(`
      SELECT an.*, u.name AS executor_name, u.full_name AS executor_full_name,
             m.name AS moderator_name, m.full_name AS moderator_full_name
      FROM answers an
      JOIN users u ON u.id = an.executor_id
      LEFT JOIN users m ON m.id = an.moderator_id
      WHERE an.appeal_id = $1 ORDER BY an.id`, [appealId]),

    pendingAnswerFor: (appealId) => q.one(`
      SELECT * FROM answers WHERE appeal_id = $1 AND status = 'pending'
      ORDER BY id DESC LIMIT 1`, [appealId]),

    answerById: (id) => q.one('SELECT * FROM answers WHERE id = $1', [id]),

    setAnswerDecision: (id, status, { moderatorId = null, comment = null, decidedAt = new Date() } = {}) => q.one(`
      UPDATE answers SET status = $2, moderator_id = $3, moderator_comment = $4, decided_at = $5
      WHERE id = $1 RETURNING *`, [id, status, moderatorId, comment, decidedAt]),

    // Массовый возврат висящих ответов при снятии роли исполнителя (US5-AC3).
    returnPendingAnswersOfExecutor: (executorId, comment) => q.run(`
      UPDATE answers SET status = 'returned', moderator_comment = $2, decided_at = CURRENT_TIMESTAMP
      WHERE executor_id = $1 AND status = 'pending'`, [executorId, comment]),

    // ---------- Оценки ----------
    ratingByAppeal: (appealId) => q.one(
      'SELECT * FROM ratings WHERE appeal_id = $1', [appealId]),

    insertRating: ({ appealId, value, comment = null }) => q.one(`
      INSERT INTO ratings (appeal_id, value, comment) VALUES ($1, $2, $3)
      RETURNING *`, [appealId, value, comment]),

    // ---------- Уведомления ----------
    insertNotification: ({ recipientUserId, kind, appealId = null, payload = {} }) => q.one(`
      INSERT INTO notifications (recipient_user_id, kind, appeal_id, payload)
      VALUES ($1, $2, $3, $4) RETURNING *`,
    [recipientUserId, kind, appealId, JSON.stringify(payload)]),

    notificationsForAppeal: (appealId) => q.many(
      'SELECT * FROM notifications WHERE appeal_id = $1 ORDER BY id', [appealId]),

    notificationsAll: () => q.many('SELECT * FROM notifications ORDER BY id'),

    // ---------- Эскалации ----------
    activeDeadlineAppeals: () => q.many(`
      SELECT * FROM appeals
      WHERE status NOT IN ('answered', 'closed', 'rejected', 'approved')
      ORDER BY id`),

    answeredAppeals: () => q.many(
      "SELECT * FROM appeals WHERE status = 'answered' ORDER BY id"),

    markEscalated: (id, at) => q.run(`
      UPDATE appeals SET escalated_at = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND escalated_at IS NULL`, [id, at]).then((r) => r.rowCount),

    markDeadlineWarned: (id, at) => q.run(`
      UPDATE appeals SET deadline_warned_at = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND deadline_warned_at IS NULL`, [id, at]).then((r) => r.rowCount),

    closeAnswered: (id, at) => q.run(`
      UPDATE appeals SET status = 'closed', closed_at = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND status = 'answered'`, [id, at]).then((r) => r.rowCount),

    insertEscalation: ({ appealId, level }) => q.one(
      'INSERT INTO escalations (appeal_id, level) VALUES ($1, $2) RETURNING *',
      [appealId, level]),

    // ---------- Журнал ----------
    insertAudit: (d) => q.one(`
      INSERT INTO audit_log
        (actor_user_id, actor_label, actor_role, action, entity_type, entity_id, details)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [d.actorUserId ?? null, d.actorLabel ?? null, d.actorRole ?? null, d.action,
      d.entityType ?? null, d.entityId ?? null, d.details == null ? null : JSON.stringify(d.details)]),

    auditActions: () => q.many('SELECT DISTINCT action FROM audit_log ORDER BY action'),

    auditForEntity: (entityType, entityId) => q.many(`
      SELECT * FROM audit_log
      WHERE entity_type = $1 AND entity_id = $2
      ORDER BY at ASC, id ASC`, [entityType, entityId]),

    async auditPage({ userId = null, action = null, from = null, to = null, q: query = null, limit = 50, offset = 0 } = {}) {
      const where = [];
      const params = [];
      if (userId) {
        params.push(userId);
        where.push(`al.actor_user_id = $${params.length}`);
      }
      if (action) {
        params.push(action);
        where.push(`al.action = $${params.length}`);
      }
      if (from) {
        params.push(from);
        where.push(`al.at >= $${params.length}::date::timestamp AT TIME ZONE 'Europe/Moscow'`);
      }
      if (to) {
        params.push(to);
        where.push(`al.at < ($${params.length}::date + 1)::timestamp AT TIME ZONE 'Europe/Moscow'`);
      }
      if (query) {
        params.push(`%${query}%`);
        where.push(`(al.actor_label ILIKE $${params.length} OR al.entity_type ILIKE $${params.length})`);
      }
      const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
      const totalRow = await q.one(`SELECT COUNT(*)::int AS n FROM audit_log al ${whereSql}`, params);
      const rows = await q.many(`
        SELECT al.*, u.full_name AS user_full_name, u.name AS user_name
        FROM audit_log al LEFT JOIN users u ON u.id = al.actor_user_id
        ${whereSql}
        ORDER BY al.at DESC, al.id DESC
        LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, params);
      return { rows, total: totalRow?.n ?? 0 };
    },

    // ---------- Статистика ----------
    statsAppeals: () => q.many(`
      SELECT a.id, a.status, a.created_at, a.answered_at, a.closed_at, a.deadline_at,
             a.category_id, cat.name AS category_name,
             a.executor_id, COALESCE(e.full_name, e.name, e.max_id) AS executor_name
      FROM appeals a
      JOIN categories cat ON cat.id = a.category_id
      LEFT JOIN users e ON e.id = a.executor_id`),

    statsRatings: () => q.many(`
      SELECT r.appeal_id, r.value, r.created_at, a.category_id, a.executor_id
      FROM ratings r JOIN appeals a ON a.id = r.appeal_id`),

    // ---------- Транзакции ----------
    withTransaction: (fn) => transactionRunner(async (tx) => fn(createRepo(tx, { transactionRunner }))),
  };

  return repo;
}

// Репозиторий по умолчанию — на общем пуле. Явно экспортируем, чтобы сервисы
// могли использовать его без создания нового пула.
export const repo = createRepo(pool);

export default repo;

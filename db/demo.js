import bcrypt from 'bcryptjs';
import db from './index.js';
import { runSeed, CATEGORIES } from './seed.js';
import { printDbError } from './errors.js';
import { DEFAULT_SETTINGS } from '../core/constants.js';

// Демо-данные: 2 модератора, 5 исполнителей, админ из seed, 6 граждан и
// 30 обращений во всех девяти статусах с историей, ответами и оценками.
// Повторный запуск ничего не дублирует (маркер — MAX ID первого исполнителя).
//
// Запуск: npm run demo. Пароль демо-учёток сотрудников: demo12345.

const STAFF_PASSWORD = 'demo12345';

const MODERATORS = [
  ['900000001', 'Мария Модератор', 'moderator', 'moderator1'],
  ['900000002', 'Сергей Модератор', 'moderator', 'moderator2'],
];

const EXECUTORS = [
  ['900000101', 'Олег Петров', 'executor', 'executor1'],
  ['900000102', 'Ирина Волкова', 'executor', 'executor2'],
  ['900000103', 'Дмитрий Соколов', 'executor', 'executor3'],
  ['900000104', 'Алексей Морозов', 'executor', 'executor4'],
  ['900000105', 'Наталья Орлова', 'executor', 'executor5'],
];

const CITIZENS = [
  ['900000201', 'Анна Смирнова', 'ул. Советская, д. 12, кв. 5', '+79100000001', 'anna@example.ru'],
  ['900000202', 'Елена Васильева', 'пр. Мира, д. 7, кв. 31', '+79100000002', 'elena@example.ru'],
  ['900000203', 'Пётр Иванов', 'ул. Ленина, д. 3, кв. 8', '+79100000003', 'petr@example.ru'],
  ['900000204', 'Кирилл Новиков', 'ул. Козуева, д. 18, кв. 2', '+79100000004', 'kirill@example.ru'],
  ['900000205', 'Мария Кузнецова', 'ул. Шагова, д. 22, кв. 14', '+79100000005', 'maria@example.ru'],
  ['900000206', 'Иван Соколов', 'ул. Дзержинского, д. 9, кв. 6', '+79100000006', 'ivan@example.ru'],
];

const DESCRIPTIONS = [
  'Во дворе дома несколько дней не убирают мусор, контейнерная площадка переполнена.',
  'На пешеходном переходе стёрта разметка, водители не пропускают людей.',
  'В парке сломаны качели на детской площадке, гулять с ребёнком опасно.',
  'Из крана идёт ржавая вода, пить и готовить на ней невозможно.',
  'Во дворе самовольно поставили гараж, он мешает проезду скорой помощи.',
  'На улице вырубают старые деревья без порубочного билета.',
  'Вечером во дворе собирается шумная компания, мешают жителям отдыхать.',
  'В школе не работает отопление, в классах холодно.',
  'Дорога у дома разбита, после дождя невозможно пройти.',
  'На остановке общественного транспорта нет расписания и освещения.',
];

const ANSWERS = [
  'Выполнен выезд на место, мусор вывезен, площадка приведена в порядок.',
  'Разметка нанесена заново, проведена беседа с перевозчиками.',
  'Качели отремонтированы, площадка проверена.',
  'Проведена промывка трубопровода, вода соответствует нормативам.',
  'Направлено предписание о демонтаже незаконной постройки.',
  'Вырубка приостановлена, материалы переданы в надзорный орган.',
];

const STATUS_PLAN = [
  'new', 'new', 'new', 'new',
  'in_work', 'in_work', 'in_work', 'in_work',
  'rejected', 'rejected', 'rejected',
  'info_requested', 'info_requested', 'info_requested',
  'answer_preparing', 'answer_preparing', 'answer_preparing', 'answer_preparing',
  'approved',
  'answered', 'answered', 'answered', 'answered',
  'closed', 'closed', 'closed', 'closed',
  'forwarded', 'forwarded', 'forwarded',
];

const day = 24 * 60 * 60 * 1000;
const now = Date.now();
const at = (daysAgo) => new Date(now - daysAgo * day);

async function upsertUser(maxId, name, role) {
  const row = await db.one(`
    INSERT INTO users (max_id, name, full_name, role, role_assigned_at)
    VALUES ($1, $2, $2, $3, CURRENT_TIMESTAMP)
    ON CONFLICT (max_id) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role
    RETURNING *`, [maxId, name, role]);
  return row;
}

async function grantLogin(user, login) {
  await db.run(`
    INSERT INTO web_accounts (user_id, login, password_hash, must_change_password)
    VALUES ($1, $2, $3, false)
    ON CONFLICT (user_id) DO UPDATE
      SET login = EXCLUDED.login, password_hash = EXCLUDED.password_hash,
          must_change_password = false`,
  [user.id, login, bcrypt.hashSync(STAFF_PASSWORD, 10)]);
}

async function nextNumber(date) {
  const year = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Moscow', year: 'numeric',
  }).format(date));
  const row = await db.one(`
    INSERT INTO appeal_counters (year, last) VALUES ($1, 1)
    ON CONFLICT (year) DO UPDATE SET last = appeal_counters.last + 1
    RETURNING last`, [year]);
  return `${year}-${String(row.last).padStart(4, '0')}`;
}

async function audit(entry) {
  await db.run(`
    INSERT INTO audit_log (actor_user_id, actor_label, actor_role, action, entity_type, entity_id, details, at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
  [entry.actorUserId ?? null, entry.actorLabel ?? null, entry.actorRole ?? null, entry.action,
    entry.entityType ?? null, entry.entityId ?? null,
    entry.details == null ? null : JSON.stringify(entry.details), entry.at ?? new Date()]);
}

async function main() {
  await runSeed();

  if (await db.one("SELECT 1 FROM users WHERE max_id = '900000101'")) {
    console.log('Демо-данные уже есть, ничего не меняю.');
    return;
  }

  const staff = [];
  for (const [maxId, name, role, login] of MODERATORS) {
    const user = await upsertUser(maxId, name, role);
    await grantLogin(user, login);
    staff.push(user);
  }
  const executors = [];
  for (const [maxId, name, role, login] of EXECUTORS) {
    const user = await upsertUser(maxId, name, role);
    await grantLogin(user, login);
    executors.push(user);
  }
  const moderators = staff.filter((u) => u.role === 'moderator');
  const admin = await db.one("SELECT * FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  if (admin) {
    await db.run("UPDATE users SET name = 'Администратор области', full_name = 'Администратор области' WHERE id = $1", [admin.id]);
  }

  const citizens = [];
  for (const [maxId, name, address, phone, email] of CITIZENS) {
    const user = await db.one(`
      INSERT INTO users (max_id, name, full_name, address, phone, email, role, consent_at)
      VALUES ($1,$2,$2,$3,$4,$5,'citizen',CURRENT_TIMESTAMP)
      ON CONFLICT (max_id) DO UPDATE SET full_name = EXCLUDED.full_name
      RETURNING *`, [maxId, name, address, phone, email]);
    citizens.push(user);
  }

  const categories = await db.many('SELECT * FROM categories ORDER BY sort, id');
  const subcategories = await db.many('SELECT * FROM subcategories ORDER BY category_id, sort, id');
  const subById = new Map(subcategories.map((s) => [s.id, s]));

  // Маршрутизация: каждую подкатегорию закрепляем за двумя исполнителями,
  // чтобы роутер выбирал наименее загруженного.
  for (let i = 0; i < subcategories.length; i++) {
    const first = executors[i % executors.length];
    const second = executors[(i + 2) % executors.length];
    for (const executor of [first, second]) {
      await db.run(`
        INSERT INTO subcategory_executors (subcategory_id, executor_id, is_active)
        VALUES ($1, $2, true)
        ON CONFLICT (subcategory_id, executor_id) DO UPDATE SET is_active = true`,
      [subcategories[i].id, executor.id]);
    }
  }

  let created = 0;
  for (let i = 0; i < STATUS_PLAN.length; i++) {
    const status = STATUS_PLAN[i];
    const sub = subcategories[i % subcategories.length];
    const category = categories.find((c) => c.id === sub.category_id);
    const citizen = citizens[i % citizens.length];
    const description = DESCRIPTIONS[i % DESCRIPTIONS.length];
    // Часть активных обращений специально просрочена, чтобы работала эскалация.
    const overdue = ['in_work', 'info_requested', 'forwarded'].includes(status) && i % 6 === 1;
    const createdDaysAgo = overdue ? 38 : 2 + i * 1.3;
    const createdAt = at(createdDaysAgo);
    const deadlineAt = new Date(createdAt.getTime() + DEFAULT_SETTINGS.response_days * day);
    const firstReactionDueAt = new Date(createdAt.getTime() + DEFAULT_SETTINGS.first_reaction_hours * 3600e3);
    const regNumber = await nextNumber(createdAt);

    // Исполнитель: для новых и forwarded его нет, для остальных — из закреплений.
    const executor = ['new', 'forwarded'].includes(status) ? null : executors[i % executors.length];
    const accepted = executor && !['forwarded'].includes(status) ? at(createdDaysAgo - 0.2) : null;
    const answeredAt = ['answered', 'closed'].includes(status) ? at(createdDaysAgo - 3) : null;
    const closedAt = status === 'closed' ? at(createdDaysAgo - 4) : null;

    const appeal = await db.one(`
      INSERT INTO appeals (
        reg_number, citizen_id, category_id, subcategory_id, description, address, event_at,
        status, executor_id, accepted_at, info_requested_by, reject_reason,
        deadline_at, first_reaction_due_at, answered_at, closed_at, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)
      RETURNING *`,
    [regNumber, citizen.id, category.id, sub.id, description, citizen.address,
      at(createdDaysAgo + 0.1), status, executor?.id ?? null, accepted,
      status === 'info_requested' ? (i % 2 ? 'executor' : 'moderator') : null,
      status === 'rejected' ? 'Обращение адресовано другому ведомству' : null,
      deadlineAt, firstReactionDueAt, answeredAt, closedAt, createdAt]);
    created++;

    await audit({
      actorUserId: citizen.id, actorLabel: citizen.full_name, actorRole: 'citizen',
      action: 'appeal.created', entityType: 'appeal', entityId: appeal.id,
      details: { reg_number: regNumber, status: 'new' }, at: createdAt,
    });

    // Журнал смены статусов — чтобы в карточке была видна история.
    const steps = [];
    if (status !== 'new') {
      if (status === 'rejected') steps.push(['new', 'rejected', moderatorName(moderators, i)]);
      else {
        steps.push(['new', 'in_work', moderatorName(moderators, i)]);
        if (status === 'forwarded') steps.push(['in_work', 'forwarded', executor?.full_name || 'система']);
        if (status === 'info_requested') steps.push(['in_work', 'info_requested', executor?.full_name || 'система']);
        if (['answer_preparing', 'approved', 'answered', 'closed'].includes(status)) {
          steps.push(['in_work', 'answer_preparing', executor?.full_name || 'система']);
          if (['approved', 'answered', 'closed'].includes(status)) {
            steps.push(['answer_preparing', 'approved', moderatorName(moderators, i)]);
            steps.push(['approved', 'answered', 'система']);
          }
          if (status === 'closed') steps.push(['answered', 'closed', 'система']);
        }
      }
    }
    let stepAt = createdAt;
    for (const [from, to, label] of steps) {
      stepAt = new Date(stepAt.getTime() + 3 * 3600e3);
      await audit({
        actorUserId: null, actorLabel: label, actorRole: 'system',
        action: 'appeal.status_changed', entityType: 'appeal', entityId: appeal.id,
        details: { from, to, reg_number: regNumber }, at: stepAt,
      });
    }

    // Ответ и решение модератора для соответствующих статусов.
    let answerId = null;
    if (['answer_preparing', 'approved', 'answered', 'closed'].includes(status)) {
      const answerStatus = status === 'answer_preparing' ? 'pending' : 'approved';
      const answer = await db.one(`
        INSERT INTO answers (appeal_id, executor_id, text, status, moderator_id, moderator_comment, created_at, decided_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [appeal.id, executor.id, ANSWERS[i % ANSWERS.length], answerStatus,
        answerStatus === 'approved' ? moderators[i % moderators.length].id : null,
        null,
        new Date(createdAt.getTime() + 2 * day),
        answerStatus === 'approved' ? new Date(createdAt.getTime() + 2.5 * day) : null]);
      answerId = answer.id;
      await db.run(`
        INSERT INTO attachments (owner_type, owner_id, kind, url, file_name)
        VALUES ('answer', $1, 'file', $2, 'response.pdf')`,
      [answer.id, `https://files.example.ru/answers/${answer.id}/response.pdf`]);
    }

    // Вложения обращения.
    if (i % 3 === 0) {
      await db.run(`
        INSERT INTO attachments (owner_type, owner_id, kind, url, file_name, mime)
        VALUES ('appeal', $1, $2, $3, $4, $5)`,
      [appeal.id, i % 2 ? 'photo' : 'file',
        i % 2 ? `https://files.example.ru/appeals/${appeal.id}/photo.jpg` : `https://files.example.ru/appeals/${appeal.id}/act.pdf`,
        i % 2 ? 'photo.jpg' : 'act.pdf', i % 2 ? 'image/jpeg' : 'application/pdf']);
    }

    // Оценка закрытых обращений.
    if (status === 'closed') {
      await db.run(`
        INSERT INTO ratings (appeal_id, value, comment, created_at)
        VALUES ($1,$2,$3,$4)`,
      [appeal.id, i % 3 === 0 ? 'unsatisfied' : 'satisfied',
        i % 3 === 0 ? 'Хотелось бы быстрее' : 'Спасибо, проблему решили',
        new Date(createdAt.getTime() + 3 * day)]);
      await audit({
        actorUserId: citizen.id, actorLabel: citizen.full_name, actorRole: 'citizen',
        action: 'appeal.rated', entityType: 'appeal', entityId: appeal.id,
        details: { value: i % 3 === 0 ? 'unsatisfied' : 'satisfied' },
        at: new Date(createdAt.getTime() + 3 * day),
      });
    }
  }

  const count = async (t) => (await db.one(`SELECT COUNT(*)::int AS n FROM ${t}`)).n;
  console.log(`✓ Демо-данные: пользователей ${await count('users')}, обращений ${await count('appeals')}, `
    + `ответов ${await count('answers')}, оценок ${await count('ratings')}`);
  console.log(`  Веб-вход сотрудников: moderator1/moderator2, executor1…executor5, админ admin (пароль из npm run seed)`);
  console.log(`  Пароль демо-учёток: ${STAFF_PASSWORD}`);
}

function moderatorName(moderators, i) {
  return moderators[i % moderators.length]?.full_name || 'модератор';
}

await main().catch((e) => {
  printDbError(e);
  process.exitCode = 1;
}).finally(() => db.end());

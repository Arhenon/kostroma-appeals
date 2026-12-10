import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import db from './index.js';
import { DEFAULT_SETTINGS } from '../core/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Базовый справочник (D1/6.3): 8 категорий и по 3 подкатегории.
// Названия должны совпадать с постановлением без хвостовых пробелов.
export const CATEGORIES = [
  ['Городские события и инфраструктура', [
    'Общественные мероприятия', 'Городская инфраструктура (прочее)', 'Информирование о событиях',
  ]],
  ['Дороги и транспорт', [
    'Состояние дорожного покрытия', 'Общественный транспорт', 'Дорожные знаки и разметка',
  ]],
  ['Благоустройство и общественные пространства', [
    'Дворы и тротуары', 'Парки и скверы', 'Детские и спортивные площадки',
  ]],
  ['ЖКХ и коммунальные сети', [
    'Отопление и горячая вода', 'Водоснабжение и канализация', 'Вывоз мусора',
  ]],
  ['Строительство и земельные вопросы', [
    'Незаконное строительство', 'Земельные участки', 'Разрешения и согласования',
  ]],
  ['Экология и зелёные насаждения', [
    'Несанкционированные свалки', 'Вырубка и уход за деревьями', 'Загрязнение воздуха и воды',
  ]],
  ['Правонарушения и безопасность', [
    'Нарушение общественного порядка', 'Безопасность во дворах и на дорогах', 'Бесхозные и опасные объекты',
  ]],
  ['Социальная инфраструктура и городские сервисы', [
    'Школы и детские сады', 'Медицинские учреждения', 'Городские сервисы и услуги',
  ]],
];

async function isEmpty(table) {
  const row = await db.one(`SELECT COUNT(*)::int AS c FROM ${table}`);
  return row.c === 0;
}

// Применяет схему и обязательные начальные данные. Вызывается при старте,
// из npm run seed, demo и интеграционных тестов.
export async function runSeed({ log = console } = {}) {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await db.run(schema);

  // Настройки сроков: INSERT ... ON CONFLICT DO NOTHING, чтобы не перетирать
  // значения, изменённые администратором.
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await db.run('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, value]);
  }

  // Категории и подкатегории. Идемпотентно: повторный seed ничего не дублирует.
  for (let i = 0; i < CATEGORIES.length; i++) {
    const [categoryName, subs] = CATEGORIES[i];
    let category = await db.one('SELECT * FROM categories WHERE name = $1', [categoryName]);
    if (!category) {
      category = await db.one(
        'INSERT INTO categories (name, sort) VALUES ($1, $2) RETURNING *', [categoryName, (i + 1) * 10]);
    }
    for (let j = 0; j < subs.length; j++) {
      await db.run(`
        INSERT INTO subcategories (category_id, name, sort) VALUES ($1, $2, $3)
        ON CONFLICT (category_id, name) DO NOTHING`, [category.id, subs[j], (j + 1) * 10]);
    }
  }

  // Первичный администратор (D14). Пароль печатается один раз и в БД не хранится.
  const adminAccount = await db.one("SELECT w.* FROM web_accounts w JOIN users u ON u.id = w.user_id WHERE u.role = 'admin' LIMIT 1");
  if (!adminAccount) {
    const initialMaxId = (process.env.INITIAL_ADMIN_MAX_ID || '').trim() || null;
    let adminUser = initialMaxId ? await db.one('SELECT * FROM users WHERE max_id = $1', [initialMaxId]) : null;
    if (!adminUser) {
      adminUser = await db.one(`
        INSERT INTO users (max_id, name, role, role_assigned_at)
        VALUES ($1, 'Администратор', 'admin', CURRENT_TIMESTAMP)
        RETURNING *`, [initialMaxId]);
    } else {
      adminUser = await db.one(`
        UPDATE users SET role = 'admin', role_assigned_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *`, [adminUser.id]);
    }

    const password = crypto.randomBytes(12).toString('base64url');
    await db.run(`
      INSERT INTO web_accounts (user_id, login, password_hash, must_change_password)
      VALUES ($1, 'admin', $2, true)`, [adminUser.id, bcrypt.hashSync(password, 10)]);
    log.log(`✓ Создана учётка admin. Одноразовый пароль: ${password}`);
    log.log('  После входа панель попросит сменить пароль.');
  }

  if (await isEmpty('categories')) {
    log.log('✓ categories: засеяно');
  }
  return { ok: true };
}

// npm run seed — применить схему и справочники, не запуская сервер.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { printDbError } = await import('./errors.js');
  try {
    await runSeed();
  } catch (e) {
    printDbError(e);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}

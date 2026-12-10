import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { createRepo } from '../../db/repos.js';
import { createServices } from '../../core/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '../../db/schema.sql');

// Интеграционные тесты включаются только при наличии отдельной тестовой БД.
// Иначе весь файл пропускается и npm test остаётся зелёным без PostgreSQL.
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || '';
export const hasDb = Boolean(TEST_DATABASE_URL);

const TABLES = [
  'audit_log', 'escalations', 'notifications', 'ratings', 'answers', 'attachments',
  'appeal_counters', 'appeals', 'subcategory_executors', 'subcategories', 'categories',
  'settings', 'web_accounts', 'users',
];

async function localTransaction(fn, pool) {
  const client = await pool.connect();
  const tx = {
    client,
    one: (sql, p) => client.query(sql, p).then((r) => r.rows[0] ?? null),
    many: (sql, p) => client.query(sql, p).then((r) => r.rows),
    run: (sql, p) => client.query(sql, p),
  };
  try {
    await client.query('BEGIN');
    const result = await fn(tx);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function createTestContext() {
  if (!hasDb) return null;
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  // pg.Pool умеет только query; добавляем те же сокращения, что и в db/index.js.
  const q = {
    one: (sql, p) => pool.query(sql, p).then((r) => r.rows[0] ?? null),
    many: (sql, p) => pool.query(sql, p).then((r) => r.rows),
    run: (sql, p) => pool.query(sql, p),
  };
  const transactionRunner = (fn) => localTransaction(fn, pool);
  const repo = createRepo(q, { transactionRunner });
  const services = createServices({ repo, log: { error() {} } });
  return { pool, repo, services, close: () => pool.end() };
}

// Чистая схема на каждую проверку: DROP + schema.sql. DDL не блокируется
// триггером append-only, поэтому тест может пересоздать журнал между прогонами.
export async function resetDb(pool) {
  await pool.query(`DROP TABLE IF EXISTS ${TABLES.map((t) => `"${t}"`).join(', ')} CASCADE`);
  await pool.query('DROP FUNCTION IF EXISTS audit_log_append_only() CASCADE');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(schema);
}

// Минимальные данные для сценариев: модератор, исполнитель, гражданин,
// категория с подкатегорией, закрепление и настройки сроков.
export async function seedBase(pool, { mustChange = false } = {}) {
  const { rows: [category] } = await pool.query(
    "INSERT INTO categories (name, sort) VALUES ('ЖКХ и коммунальные сети', 10) RETURNING *");
  const { rows: [sub] } = await pool.query(
    "INSERT INTO subcategories (category_id, name, sort) VALUES ($1, 'Водоснабжение и канализация', 10) RETURNING *",
    [category.id]);

  const insertUser = async (maxId, name, role) => (await pool.query(`
    INSERT INTO users (max_id, name, full_name, role, consent_at, address)
    VALUES ($1, $2, $2, $3, CURRENT_TIMESTAMP, 'ул. Тестовая, д. 1')
    RETURNING *`, [maxId, name, role])).rows[0];

  const moderator = await insertUser('700000001', 'Модератор', 'moderator');
  const executor = await insertUser('700000002', 'Исполнитель', 'executor');
  const citizen = await insertUser('700000003', 'Гражданин', 'citizen');
  const admin = await insertUser('700000004', 'Администратор', 'admin');

  await pool.query(
    'INSERT INTO subcategory_executors (subcategory_id, executor_id, is_active) VALUES ($1, $2, true)',
    [sub.id, executor.id]);

  for (const [key, value] of Object.entries({
    response_days: 30, first_reaction_hours: 24, deadline_warn_days: 3, rating_timeout_days: 7,
  })) {
    await pool.query('INSERT INTO settings (key, value) VALUES ($1, $2)', [key, value]);
  }

  // Веб-учётки для HTTP-проверок. Хеш одного пароля на всех — тестовые данные.
  const bcrypt = (await import('bcryptjs')).default;
  const hash = bcrypt.hashSync('test-password-123', 4);
  for (const [user, login, change] of [
    [moderator, 'moderator', mustChange],
    [executor, 'executor', false],
    [admin, 'admin', false],
  ]) {
    await pool.query(`
      INSERT INTO web_accounts (user_id, login, password_hash, must_change_password)
      VALUES ($1, $2, $3, $4)`, [user.id, login, hash, change]);
  }

  return { category, sub, moderator, executor, citizen, admin };
}

export const day = 24 * 60 * 60 * 1000;

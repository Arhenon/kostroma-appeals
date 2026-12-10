import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

// Пул один на процесс. В веб-панели и в таймере эскалации запросы идут
// параллельно, поэтому соединения не удерживаем между операциями.
const pool = new Pool({
  host: process.env.PG_HOST || 'localhost',
  port: Number(process.env.PG_PORT) || 5432,
  user: process.env.PG_USER || 'appeals',
  password: process.env.PG_PASSWORD || '',
  database: process.env.PG_DB || 'appeals',
  // Время из TIMESTAMPTZ pg отдаёт объектом Date; сравнения и форматирование
  // делаем в коде явно с Europe/Moscow.
});

// one(sql, params)  — первая строка или null
// many(sql, params) — массив строк
// run(sql, params)  — выполнить без возврата данных
pool.one = (sql, p) => pool.query(sql, p).then((r) => r.rows[0] ?? null);
pool.many = (sql, p) => pool.query(sql, p).then((r) => r.rows);
pool.run = (sql, p) => pool.query(sql, p);

// Транзакция: fn получает клиент с теми же one/many/run. BEGIN/ROLLBACK
// обязательны для переходов статусов (D16) и связки «согласовано» + «ответ дан».
export async function transaction(fn) {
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

export default pool;

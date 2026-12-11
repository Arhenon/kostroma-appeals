import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './index.js';
import { printDbError } from './errors.js';

// Восстанавливает демонстрационную базу из db/demo-dump.sql.
// Дамп сделан с --inserts, поэтому его можно выполнить обычным запросом pg,
// не требуя psql и не разбирая COPY ... FROM stdin.
//
// Внутри дампа есть DROP ... IF EXISTS: существующие таблицы будут заменены.
// Другие базы в том же PostgreSQL не затрагиваются.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dumpPath = path.join(__dirname, 'demo-dump.sql');

try {
  // Дамп создаёт таблицы с нуля, поэтому сначала очищаем схему. Это удаляет
  // только данные приложения в текущей базе; другие базы PostgreSQL не затрагиваются.
  await db.run('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');

  const sql = fs.readFileSync(dumpPath, 'utf8');
  console.log('Восстанавливаю демо-базу из db/demo-dump.sql ...');
  // Дамп начинается с set_config('search_path', '', false). Возвращаем
  // search_path в public в том же запросе, иначе соединение вернётся в пул
  // с пустой схемой и следующие запросы не найдут таблицы.
  await db.run(sql + '\nSET search_path TO public;\n');

  const stats = await db.many(`
    SELECT status, COUNT(*)::int AS n FROM appeals GROUP BY status ORDER BY status`);
  const users = await db.one('SELECT COUNT(*)::int AS n FROM users');
  const total = stats.reduce((sum, row) => sum + row.n, 0);

  console.log(`✓ Готово: пользователей ${users.n}, обращений ${total}`);
  for (const row of stats) console.log(`  ${row.status}: ${row.n}`);
  console.log('  Админ: admin / AdminDemo2026!');
  console.log('  Сотрудники: moderator1, moderator2, executor1…executor5 / demo12345');
  console.log('  Для страницы /dev/simulate задайте DEV_TOOLS=1 в .env');
} catch (e) {
  printDbError(e);
  process.exitCode = 1;
} finally {
  await db.end();
}

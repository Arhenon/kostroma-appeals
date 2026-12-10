// Понятные сообщения о типичных ошибках подключения к PostgreSQL.
// Стектрейс pg полезен разработчику, но при первом запуске чаще всего причина
// одна из трёх: неверный пароль, нет базы или сервер не поднят.

export function dbErrorMessage(error) {
  const user = process.env.PG_USER || 'appeals';
  const database = process.env.PG_DB || 'appeals';
  const host = process.env.PG_HOST || 'localhost';
  const port = process.env.PG_PORT || '5432';

  switch (error?.code) {
    case '28P01':
      return [
        `PostgreSQL отклонил пароль пользователя «${user}» (${host}:${port}).`,
        'Проверьте PG_USER и PG_PASSWORD в .env.',
        `Если роли ещё нет, создайте её и базу (пароль замените на свой):`,
        `  psql -U postgres -c "CREATE ROLE ${user} LOGIN PASSWORD '<пароль>';"`,
        `  psql -U postgres -c "CREATE DATABASE ${database} OWNER ${user};"`,
      ].join('\n');
    case '3D000':
      return [
        `База данных «${database}» не существует на ${host}:${port}.`,
        `Создайте её: psql -U postgres -c "CREATE DATABASE ${database} OWNER ${user};"`,
        'Затем снова выполните npm run seed.',
      ].join('\n');
    case 'ECONNREFUSED':
    case 'ENOTFOUND':
      return [
        `Не удалось подключиться к PostgreSQL на ${host}:${port}.`,
        'Проверьте, что сервер запущен и PG_HOST/PG_PORT в .env верны.',
        'Если PostgreSQL поднят в Docker, убедитесь, что контейнер запущен и порт проброшен.',
      ].join('\n');
    default:
      return `Ошибка подключения к PostgreSQL: ${error?.message || error}`;
  }
}

export function printDbError(error, log = console) {
  log.error('\n✖ ' + dbErrorMessage(error) + '\n');
}

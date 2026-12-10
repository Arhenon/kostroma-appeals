import { ESCALATION_INTERVAL_MIN, PUBLIC_URL } from './config.js';
import { runSeed } from './db/seed.js';
import { printDbError } from './db/errors.js';
import { createWebApp } from './web/server.js';
import { createServices } from './core/index.js';

const PORT = process.env.PORT || 3000;

// 0) Схема БД и начальные данные. Идемпотентно: повторный запуск ничего не ломает.
// Если база недоступна, не отдаём сырой стектрейс pg, а объясняем, что проверить.
try {
  await runSeed();
} catch (e) {
  printDbError(e);
  process.exit(1);
}

// 1) Сервисы собираются один раз и передаются в веб. Бот этапа 2 будет собирать
// те же сервисы теми же зависимостями — бизнес-логика от транспорта не зависит.
const services = createServices();

// 2) Веб-панель
const app = createWebApp({ services });
app.listen(PORT, () => {
  console.log(`🌐 Панель обращений слушает порт ${PORT}, публичный адрес: ${PUBLIC_URL}`);
});

// 3) Проверка сроков: просрочки, предупреждение о приближении дедлайна и
// автозакрытие обращений, по которым гражданин не поставил оценку.
// Запускаем сразу и дальше по интервалу; now передаём параметром — так сервис
// остаётся детерминированным в тестах.
async function runEscalation() {
  try {
    await services.escalation.run(new Date());
  } catch (e) {
    console.error('Проверка сроков не удалась:', e?.message || e);
  }
}
runEscalation();
const escalationTimer = setInterval(runEscalation, ESCALATION_INTERVAL_MIN * 60_000);
escalationTimer.unref();

// Фоновые уведомления в БД не должны ронять процесс, если запись не удалась:
// сервис уже залогировал ошибку, а основной бизнес-переход выполнен.
process.on('unhandledRejection', (e) => console.error('Необработанная ошибка:', e));

process.on('SIGINT', () => {
  console.log('\nЗавершение...');
  process.exit(0);
});
process.on('SIGTERM', () => process.exit(0));

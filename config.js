import 'dotenv/config';

// Публичный адрес панели. Из него проверяем, идёт ли приложение по HTTPS
// (флаг secure у куки и HSTS), и сверяем Origin при защите от CSRF.
export const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`)
  .replace(/\/+$/, '');

// Только для страницы-симулятора подачи обращения. По умолчанию выключено:
// в боевом контуре лишних форм быть не должно.
export const DEV_TOOLS = process.env.DEV_TOOLS === '1';

// Как часто запускать проверку сроков. В тестах EscalationService получает
// now параметром, поэтому таймер влияет только на работающее приложение.
export const ESCALATION_INTERVAL_MIN = Math.max(1, Number(process.env.ESCALATION_INTERVAL_MIN) || 10);

// Все даты и границы периодов считаем по Москве, а не по часовому поясу сервера.
export const TIME_ZONE = 'Europe/Moscow';

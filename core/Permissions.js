// Права ролей. Чистая функция без БД: её можно проверить табличным тестом,
// а сервисы и веб обязаны спрашивать именно её, а не сравнивать роли вручную.

import { ROLES } from './constants.js';

// Каждое действие — отдельный код. Список намеренно плоский: легче проверять
// таблицей «роль × действие» и не придумывать иерархию ролей.
export const ACTIONS = [
  'appeal.create',
  'appeal.supplement',
  'appeal.view_own',
  'appeal.rate',
  'appeal.view_all',
  'appeal.view',
  'moderation.approve',
  'moderation.reject',
  'moderation.request_info',
  'answer.approve',
  'answer.return',
  'executor.view_own',
  'executor.accept',
  'executor.answer',
  'executor.request_info',
  'executor.forward',
  'appeal.assign',
  'users.manage',
  'refs.manage',
  'routing.manage',
  'settings.manage',
  'stats.view',
  'audit.view',
  'pd.view',
  'pd.change',
  'pd.delete',
  'dev.simulate',
];

const BY_ROLE = {
  citizen: [
    'appeal.create',
    'appeal.supplement',
    'appeal.view_own',
    'appeal.view',
    'appeal.rate',
  ],
  moderator: [
    'appeal.view_all',
    'appeal.view',
    'moderation.approve',
    'moderation.reject',
    'moderation.request_info',
    'answer.approve',
    'answer.return',
    'pd.view',
  ],
  executor: [
    'appeal.view',
    'executor.view_own',
    'executor.accept',
    'executor.answer',
    'executor.request_info',
    'executor.forward',
  ],
  admin: [
    'appeal.view_all',
    'appeal.view',
    'appeal.assign',
    'users.manage',
    'refs.manage',
    'routing.manage',
    'settings.manage',
    'stats.view',
    'audit.view',
    'pd.view',
    'pd.change',
    'pd.delete',
    'dev.simulate',
  ],
};

// Права на карточку обращения зависят не только от роли, но и от того, чьё
// это обращение. ctx необязателен: для операций над своим обращением сервис
// сам проверит владельца, а здесь закрываем чтение чужого.
export function can(user, action, ctx = {}) {
  if (!user || !ROLES.includes(user.role)) return false;
  // Блокировка — не «потерять одну кнопку», а полный запрет ролевых функций (D13).
  if (user.is_blocked) return false;
  if (!BY_ROLE[user.role]?.includes(action)) return false;

  const appeal = ctx.appeal;
  if (!appeal) return true;

  if (action === 'appeal.view') {
    if (user.role === 'moderator' || user.role === 'admin') return true;
    if (user.role === 'executor') return appeal.executor_id === user.id;
    if (user.role === 'citizen') return appeal.citizen_id === user.id;
    return false;
  }

  // Исполнитель действует только по назначенным ему обращениям. Для forwarded
  // без исполнителя отдельного права нет: принять может лишь назначенный.
  if (user.role === 'executor' && action.startsWith('executor.')) {
    return appeal.executor_id === user.id;
  }

  return true;
}

// Короткая проверка для сервисов: если права нет — возвращаем единый код.
export function assertCan(user, action, ctx = {}) {
  return can(user, action, ctx);
}

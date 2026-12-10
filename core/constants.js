// Роли, статусы и сроки в одном месте. Константы — единственный источник
// истины: их используют Permissions, AppealWorkflow, сервисы, веб и тесты.
// Поэтому код статуса нигде не пишется строкой без повода.

export const ROLES = ['citizen', 'moderator', 'executor', 'admin'];

export const ROLE_LABEL = {
  citizen: 'Гражданин',
  moderator: 'Модератор',
  executor: 'Исполнитель',
  admin: 'Администратор',
};

// Девять статусов обращения. approved — технический: он живёт только внутри
// транзакции согласования и сразу переходит в answered, но в матрице переходов
// и журнале он есть отдельной строкой.
export const STATUSES = [
  'new', 'in_work', 'rejected', 'info_requested', 'answer_preparing',
  'approved', 'answered', 'closed', 'forwarded',
];

export const STATUS_LABEL = {
  new: 'Новое',
  in_work: 'В работе',
  rejected: 'Отклонено',
  info_requested: 'Запрошена информация',
  answer_preparing: 'Ответ готовится',
  approved: 'Согласовано',
  answered: 'Ответ дан',
  closed: 'Закрыто',
  forwarded: 'Переадресовано',
};

// Статусы, в которых обращение считается активной работой. Именно по ним
// считается нагрузка исполнителя и отбираются просрочки.
export const ACTIVE_STATUSES = ['new', 'in_work', 'info_requested', 'answer_preparing', 'forwarded'];

// Активные обращения конкретного исполнителя: new сюда не попадает, потому
// что new ещё не назначено никому.
export const EXECUTOR_ACTIVE_STATUSES = ['in_work', 'info_requested', 'answer_preparing', 'forwarded'];

// Закрытые и завершённые: по ним не эскалируем и не считаем нагрузку.
export const FINAL_STATUSES = ['rejected', 'answered', 'closed'];

// Значения ответа и оценки.
export const ANSWER_STATUSES = ['pending', 'approved', 'returned'];
export const RATING_VALUES = ['satisfied', 'unsatisfied'];

// Настройки по умолчанию (D6-D9). Значения из /settings перекрывают их только
// для новых обращений.
export const DEFAULT_SETTINGS = {
  response_days: 30,
  first_reaction_hours: 24,
  deadline_warn_days: 3,
  rating_timeout_days: 7,
};

export const SETTING_LABELS = {
  response_days: 'Срок ответа, календарных дней',
  first_reaction_hours: 'Срок первой реакции, часов',
  deadline_warn_days: 'Предупреждать о дедлайне, дней',
  rating_timeout_days: 'Закрывать без оценки через, дней',
};

// Подпись актора для журнала и истории: ФИО, имя, логин, MAX ID или «система».
export const actorLabel = (user) => user?.full_name || user?.name
  || user?.login || (user?.max_id ? `MAX ${user.max_id}` : 'система');

export const STATUS_COLOR = {
  new: 'blue',
  in_work: 'amber',
  rejected: 'red',
  info_requested: 'violet',
  answer_preparing: 'cyan',
  approved: 'green',
  answered: 'green',
  closed: 'gray',
  forwarded: 'orange',
};

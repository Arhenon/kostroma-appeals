// Машина состояний обращения. Здесь описаны все девять статусов и полная
// матрица переходов, включая системные.
// Класс не ходит в БД: его задача — сказать, допустим ли переход и кто его
// может сделать.

import { STATUSES, STATUS_LABEL, ACTIVE_STATUSES, FINAL_STATUSES } from './constants.js';

// Разрешённые переходы: from -> to -> набор акторов.
// Акторы: moderator, executor, admin, system. Админ не модерирует (D3),
// поэтому его участие есть только в переназначении (in_work -> forwarded).
export const TRANSITIONS = {
  new: {
    in_work: ['moderator'],
    rejected: ['moderator'],
    info_requested: ['moderator'],
  },
  info_requested: {
    // Возврат после дополнения гражданином — системный переход (D4).
    new: ['system'],
    in_work: ['system'],
    // Снятие роли исполнителя переводит активное обращение в forwarded.
    forwarded: ['system'],
  },
  in_work: {
    info_requested: ['executor'],
    answer_preparing: ['executor'],
    // Отклонение непрофильного исполнителем, переназначение админом
    // и снятие роли — все ведут в forwarded.
    forwarded: ['executor', 'admin', 'system'],
  },
  forwarded: {
    in_work: ['executor'],
  },
  answer_preparing: {
    in_work: ['moderator'],
    approved: ['moderator'],
    forwarded: ['system'],
  },
  approved: {
    answered: ['system'],
  },
  answered: {
    closed: ['system'],
  },
  rejected: {},
  closed: {},
};

export class AppealWorkflow {
  // Разрешён ли переход. actor — код роли или 'system'.
  static can(from, to, actor) {
    if (!STATUSES.includes(from) || !STATUSES.includes(to)) return false;
    return Boolean(TRANSITIONS[from]?.[to]?.includes(actor));
  }

  static transitionActors(from, to) {
    return TRANSITIONS[from]?.[to] || [];
  }

  static label(status) {
    return STATUS_LABEL[status] || status;
  }

  static isActive(status) {
    return ACTIVE_STATUSES.includes(status);
  }

  static isFinal(status) {
    return FINAL_STATUSES.includes(status);
  }

  // Переходы, доступные роли из текущего статуса. Нужны карточке, чтобы
  // показать только допустимые кнопки; сервер всё равно проверит ещё раз.
  static nextFor(status, role) {
    return Object.keys(TRANSITIONS[status] || {})
      .filter((to) => TRANSITIONS[status][to].includes(role))
      .map((to) => ({ to, label: STATUS_LABEL[to] }));
  }

  // Полная матрица — для теста и для документации. Массив пар from/to,
  // где переход вообще возможен хотя бы одним актором.
  static matrix() {
    const result = [];
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        const actors = TRANSITIONS[from]?.[to];
        if (actors?.length) result.push({ from, to, actors });
      }
    }
    return result;
  }
}

// Сквозная проверка матрицы 9×9: forbidden — всё, чего нет в TRANSITIONS.
// Экспортируем отдельно, чтобы тест мог пройти по всем 81 паре.
export function isTransitionAllowed(from, to, actor) {
  return AppealWorkflow.can(from, to, actor);
}

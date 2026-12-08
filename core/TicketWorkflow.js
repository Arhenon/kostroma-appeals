// Статусы заявки и что с ними может делать исполнитель из бота.
//
// Как и ExecutorAssigner, класс работает через repo и не знает про базу и MAX:
//   ticketById(id)                   -> заявка с полями id, status, executor_id, ... | null
//   setStatus(status, ticketId)
//   insJournal(ticketId, actorKind, actorLabel, statusFrom, statusTo, message)
// notifyAuthor(ticketId) — уведомление заявителю о смене статуса (в боте — сообщение в MAX).

export const STATUS_LABEL = {
  new: '🆕 Новая', reviewed: '👀 Рассмотрена', in_work: '🔧 В работе',
  done: '✅ Выполнена', rejected: '❌ Отклонена', postponed: '⏸️ Отложена',
};

// Статусы, которые исполнитель ставит одной кнопкой «Сменить статус».
// 'new' в списке нет: вернуть заявку в необработанные может только панель.
// 'postponed' тоже нет — отложение всегда идёт через кнопку «Отложить (причина)»
// на карточке заявки, чтобы в журнале осталось объяснение, а не голый статус.
export const EXEC_STATUSES = ['reviewed', 'in_work', 'done', 'rejected'];

// Всё, что исполнитель вообще может выставить из бота: кнопки плюс отложение с причиной
export const EXECUTOR_ALLOWED = [...EXEC_STATUSES, 'postponed'];

// Закрытые заявки: у них проставляется done_at и они пропадают из списка исполнителя
export const CLOSED_STATUSES = ['done', 'rejected'];

export class TicketWorkflow {
  constructor({ repo, notifyAuthor = null } = {}) {
    if (!repo) throw new Error('TicketWorkflow: не передан repo');
    this.repo = repo;
    this.notifyAuthor = notifyAuthor;
  }

  static label(status) {
    return STATUS_LABEL[status] || status;
  }

  static isClosed(status) {
    return CLOSED_STATUSES.includes(status);
  }

  // Какие статусы показать на клавиатуре «Сменить статус»: все кнопочные, кроме текущего
  static executorChoices(current) {
    return EXEC_STATUSES.filter(code => code !== current);
  }

  // Разбор кнопки exec_set_<статус>_<номер>. Код статуса сам содержит подчёркивание
  // (in_work), поэтому отрезаем только хвостовой номер заявки, а не делим по всем '_'.
  static parseSetStatusPayload(payload) {
    if (typeof payload !== 'string' || !payload.startsWith('exec_set_')) return null;
    const m = payload.slice('exec_set_'.length).match(/^(.+)_(\d+)$/);
    if (!m || !EXEC_STATUSES.includes(m[1])) return null;
    return { status: m[1], ticketId: parseInt(m[2], 10) };
  }

  // Заявку видит и меняет только назначенный на неё исполнитель
  async ticketOf(user, ticketId) {
    const t = await this.repo.ticketById(ticketId);
    return t && user && t.executor_id === user.id ? t : null;
  }

  // Исполнитель меняет статус своей заявки.
  //   rejectSame — не трогать заявку, если статус и так такой (кнопка «Сменить статус»)
  // Возвращает { ok: true, ticket, from, to } или { ok: false, error }, где error:
  //   'bad_status'  — такой статус исполнителю ставить нельзя;
  //   'not_yours'   — заявки нет или она закреплена не за ним;
  //   'same_status' — статус уже такой (только при rejectSame).
  async executorSetStatus(user, ticketId, to, message, { rejectSame = false } = {}) {
    if (!EXECUTOR_ALLOWED.includes(to)) return { ok: false, error: 'bad_status' };

    const t = await this.ticketOf(user, ticketId);
    if (!t) return { ok: false, error: 'not_yours' };
    if (rejectSame && t.status === to) return { ok: false, error: 'same_status', ticket: t };

    // Прежний статус запоминаем до записи: объект заявки мог прийти «живым»
    // и поменяться вместе с базой, тогда в журнале было бы «отложена -> отложена»
    const from = t.status;
    await this.repo.setStatus(to, ticketId);
    await this.repo.insJournal(ticketId, 'executor', actorLabel(user), from, to, message);
    this.#notify(ticketId);
    return { ok: true, ticket: t, from, to };
  }

  // Сообщение исполнителя администратору: статус не меняется, остаётся запись в журнале
  async executorMessage(user, ticketId, text) {
    const t = await this.ticketOf(user, ticketId);
    if (!t) return { ok: false, error: 'not_yours' };
    await this.repo.insJournal(ticketId, 'executor', actorLabel(user), null, null,
      `Сообщение исполнителя: ${text}`);
    return { ok: true, ticket: t };
  }

  // Уведомление заявителю не должно ронять смену статуса: она уже в базе
  #notify(ticketId) {
    if (!this.notifyAuthor) return;
    Promise.resolve()
      .then(() => this.notifyAuthor(ticketId))
      .catch(() => {});
  }
}

// В журнале исполнитель подписан именем, а если его нет — id в MAX
export const actorLabel = (user) => user.name || user.max_id;

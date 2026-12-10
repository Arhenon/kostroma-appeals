// Outbox-уведомления (D17). Порт Notifier один: этап 1 пишет строки в
// notifications, бот этапа 2 прочитает sent_at IS NULL и доставит в MAX.
//
// Ошибка записи не откатывает бизнес-операцию: сервис уже сменил статус,
// а уведомление можно пересоздать/доставить позже.

export class OutboxNotifier {
  constructor({ repo, log = console } = {}) {
    if (!repo) throw new Error('OutboxNotifier: не передан repo');
    this.repo = repo;
    this.log = log;
  }

  // recipientUserId — конкретный человек, role — все незаблокированные
  // пользователи роли. Возвращает число созданных строк.
  async notify({ recipientUserId = null, role = null, kind, appealId = null, payload = {} }) {
    try {
      if (role) {
        const users = await this.repo.usersByRole(role);
        let n = 0;
        for (const user of users) {
          if (user.is_blocked) continue;
          await this.repo.insertNotification({
            recipientUserId: user.id,
            kind,
            appealId,
            payload,
          });
          n++;
        }
        return n;
      }
      if (!recipientUserId) return 0;
      await this.repo.insertNotification({ recipientUserId, kind, appealId, payload });
      return 1;
    } catch (e) {
      this.log.error?.('Уведомление не записано в outbox:', e?.message || e);
      return 0;
    }
  }
}

// Удобный набор видов уведомлений, чтобы не рассыпать строки по сервисам.
export const NOTIFY = {
  REGISTERED: 'registered',
  NEW_APPEAL: 'new_appeal',
  STATUS_CHANGED: 'status_changed',
  ASSIGNED: 'assigned',
  ANSWER_TO_APPROVE: 'answer_to_approve',
  ANSWER_READY: 'answer_ready',
  RATE_REQUEST: 'rate_request',
  ANSWER_RETURNED: 'answer_returned',
  DEADLINE_SOON: 'deadline_soon',
  NEEDS_ASSIGNMENT: 'needs_assignment',
  ESCALATION: 'escalation',
  SYSTEM_ERROR: 'system_error',
};

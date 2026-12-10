// Эскалация сроков и автозакрытие (US7-AC5). now передаётся параметром,
// поэтому поведение детерминировано в тестах; таймер в index.js лишь вызывает
// run(new Date()) по расписанию.
//
// Все флаги (escalated_at, deadline_warned_at) выставляются атомарно условием
// «поле ещё NULL»: повторный или параллельный запуск не создаст дублей.

import { DEFAULT_SETTINGS, actorLabel } from './constants.js';
import { NOTIFY } from './Notifier.js';

const day = 24 * 60 * 60 * 1000;

export class EscalationService {
  constructor({ repo, notifier, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('EscalationService: не передан repo');
    this.repo = repo;
    this.notifier = notifier;
    this.audit = audit;
    this.now = now;
  }

  async run(now = this.now()) {
    const settings = { ...DEFAULT_SETTINGS, ...(await this.repo.settingsMap()) };
    const result = { escalated: 0, warned: 0, closed: 0 };

    // 1) Просрочка. posted в escalations — отдельно исполнитель и админ.
    const active = await this.repo.activeDeadlineAppeals();
    for (const appeal of active) {
      if (!appeal.escalated_at && appeal.deadline_at && new Date(appeal.deadline_at) < now) {
        const marked = await this.repo.markEscalated(appeal.id, now);
        if (!marked) continue; // параллельный запуск уже обработал
        result.escalated++;

        if (appeal.executor_id) {
          await this.repo.insertEscalation({ appealId: appeal.id, level: 'executor' });
          await this.notifier?.notify({
            recipientUserId: appeal.executor_id,
            kind: NOTIFY.ESCALATION,
            appealId: appeal.id,
            payload: { reg_number: appeal.reg_number, reason: 'deadline_exceeded' },
          });
        }
        await this.repo.insertEscalation({ appealId: appeal.id, level: 'admin' });
        await this.notifier?.notify({
          role: 'admin',
          kind: NOTIFY.ESCALATION,
          appealId: appeal.id,
          payload: { reg_number: appeal.reg_number, reason: 'deadline_exceeded', executor_id: appeal.executor_id },
        });
        await this.audit?.write({
          actorUserId: null,
          actorLabel: 'система',
          actorRole: 'system',
          action: 'appeal.escalated',
          entityType: 'appeal',
          entityId: appeal.id,
          details: { reg_number: appeal.reg_number, deadline_at: appeal.deadline_at },
        });
      }

      // 2) Приближение срока. Предупреждаем только назначенного исполнителя:
      // без него предупреждать некого, флаг не ставим — назначат позже.
      const warnBefore = Number(settings.deadline_warn_days) * day;
      if (
        appeal.executor_id && !appeal.deadline_warned_at && !appeal.escalated_at
        && appeal.deadline_at
        && new Date(appeal.deadline_at).getTime() - warnBefore <= now.getTime()
        && new Date(appeal.deadline_at) >= now
      ) {
        const marked = await this.repo.markDeadlineWarned(appeal.id, now);
        if (marked) {
          result.warned++;
          await this.notifier?.notify({
            recipientUserId: appeal.executor_id,
            kind: NOTIFY.DEADLINE_SOON,
            appealId: appeal.id,
            payload: { reg_number: appeal.reg_number, deadline_at: appeal.deadline_at },
          });
        }
      }
    }

    // 3) Автозакрытие без оценки (D9).
    const answered = await this.repo.answeredAppeals();
    const timeout = Number(settings.rating_timeout_days) * day;
    for (const appeal of answered) {
      if (appeal.answered_at && new Date(appeal.answered_at).getTime() + timeout <= now.getTime()) {
        const closed = await this.repo.closeAnswered(appeal.id, now);
        if (!closed) continue;
        result.closed++;
        await this.audit?.statusChanged({
          actor: { id: null, role: 'system', name: 'система' },
          appeal,
          from: 'answered',
          to: 'closed',
          comment: 'автозакрытие по таймауту оценки',
        });
      }
    }

    return result;
  }
}

// Подпись системного актора для журнала. Экспортируем для тестов и других
// сервисов, которые пишут системные действия.
export const systemLabel = actorLabel({ name: 'система' });

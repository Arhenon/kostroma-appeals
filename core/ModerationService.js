// Модерация (US2): очередь новых, одобрение с маршрутизацией, отклонение,
// запрос дополнения. Все переходы атомарны по ожидаемому статусу (D16):
// два модератора, нажавшие «Одобрить» одновременно, не создадут дублей.

import { assertCan } from './Permissions.js';
import { actorLabel } from './constants.js';
import { AppealFilter, TAB_STATUSES } from './AppealFilter.js';
import { NOTIFY } from './Notifier.js';

const forbidden = () => ({ ok: false, error: 'forbidden' });

export class ModerationService {
  constructor({ repo, router, notifier, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('ModerationService: не передан repo');
    this.repo = repo;
    this.router = router;
    this.notifier = notifier;
    this.audit = audit;
    this.now = now;
  }

  // Очередь: tab = new | approval | all. Фильтры категории/подкатегории/периода
  // применяются поверх вкладки (US2-AC5).
  async queue(actor, query = {}, { tab = 'new' } = {}) {
    const isModerator = assertCan(actor, 'moderation.approve');
    const isAdmin = assertCan(actor, 'stats.view');
    if (!isModerator && !isAdmin) return forbidden();

    const filter = AppealFilter.fromQuery(query);
    const tabStatuses = TAB_STATUSES[tab] || TAB_STATUSES.new;
    // Вкладка задаёт статусы; явно выбранные в фильтре статусы уточняют её.
    const statuses = filter.status.length
      ? filter.status.filter((s) => tabStatuses.includes(s))
      : tabStatuses;
    const activeFilter = statuses.length ? new AppealFilter({ ...filter, status: statuses }) : filter;

    const { sqlWhere, params } = activeFilter.where({ now: this.now() });
    const rows = await this.repo.listAppeals({ whereSql: sqlWhere, params });
    const counts = await this.counts(actor);
    return {
      ok: true,
      appeals: rows,
      filter: activeFilter,
      counts,
      months: activeFilter.monthOptions((await this.repo.monthsWithAppeals()).map((r) => r.m)),
    };
  }

  async counts(actor) {
    // Счётчики навигации: новые, на согласовании, без исполнителя, просрочено.
    const counts = { new: 0, approval: 0, unassigned: 0, overdue: 0 };
    if (!assertCan(actor, 'moderation.approve') && !assertCan(actor, 'stats.view')) return counts;
    const rows = await this.repo.appealCounts();
    for (const r of rows) {
      if (r.status === 'new') counts.new = r.n;
      if (r.status === 'answer_preparing') counts.approval = r.n;
    }
    counts.unassigned = await this.repo.unassignedCount();
    counts.overdue = await this.repo.overdueCount(this.now());
    return counts;
  }

  // US2-AC2 + US6-AC3/AC4.
  async approve(actor, appealId) {
    if (!assertCan(actor, 'moderation.approve')) return forbidden();
    const id = Number(appealId);
    const before = await this.repo.appealById(id);
    if (!before) return { ok: false, error: 'not_found' };
    if (before.status !== 'new') return { ok: false, error: 'already_processed' };

    // Выбираем исполнителя до транзакции; закрепление делаем уже после
    // успешного перехода, чтобы при гонке не назначить никому.
    const executor = await this.router.pick(before.subcategory_id);

    const changed = await this.repo.withTransaction(async (tx) => {
      const n = await tx.transitionAppeal(id, 'new', 'in_work');
      if (!n) return false;
      if (executor) await tx.setAppealExecutor(id, executor.id);
      return true;
    });
    if (!changed) return { ok: false, error: 'already_processed' };

    await this.audit?.statusChanged({ actor, appeal: before, from: 'new', to: 'in_work' });
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: executor ? 'appeal.assigned' : 'appeal.needs_assignment',
      entityType: 'appeal',
      entityId: id,
      details: { executor_id: executor?.id ?? null },
    });

    await this.notifier?.notify({
      recipientUserId: before.citizen_id,
      kind: NOTIFY.STATUS_CHANGED,
      appealId: id,
      payload: { status: 'in_work', reg_number: before.reg_number },
    });

    if (executor) {
      await this.notifier?.notify({
        recipientUserId: executor.id,
        kind: NOTIFY.ASSIGNED,
        appealId: id,
        payload: { reg_number: before.reg_number, status: 'in_work' },
      });
    } else {
      await this.notifier?.notify({
        role: 'admin',
        kind: NOTIFY.NEEDS_ASSIGNMENT,
        appealId: id,
        payload: { reg_number: before.reg_number, reason: 'no_executor_for_subcategory' },
      });
    }

    return { ok: true, executor, appeal: await this.repo.appealById(id) };
  }

  // US2-AC3.
  async reject(actor, appealId, reason) {
    if (!assertCan(actor, 'moderation.reject')) return forbidden();
    const cleanReason = String(reason ?? '').trim();
    if (!cleanReason) {
      return { ok: false, error: 'reason_required', fieldErrors: { reason: 'Укажите причину отклонения' } };
    }
    const id = Number(appealId);
    const before = await this.repo.appealById(id);
    if (!before) return { ok: false, error: 'not_found' };
    if (before.status !== 'new') return { ok: false, error: 'already_processed' };

    const changed = await this.repo.withTransaction(async (tx) => {
      const n = await tx.transitionAppeal(id, 'new', 'rejected', { reject_reason: cleanReason });
      return n > 0;
    });
    if (!changed) return { ok: false, error: 'already_processed' };

    await this.audit?.statusChanged({ actor, appeal: before, from: 'new', to: 'rejected', comment: cleanReason });
    await this.notifier?.notify({
      recipientUserId: before.citizen_id,
      kind: NOTIFY.STATUS_CHANGED,
      appealId: id,
      payload: { status: 'rejected', reason: cleanReason, reg_number: before.reg_number },
    });
    return { ok: true, appeal: await this.repo.appealById(id) };
  }

  // US2-AC4.
  async requestInfo(actor, appealId, comment) {
    if (!assertCan(actor, 'moderation.request_info')) return forbidden();
    const clean = String(comment ?? '').trim();
    if (!clean) {
      return { ok: false, error: 'comment_required', fieldErrors: { comment: 'Напишите, что нужно уточнить' } };
    }
    const id = Number(appealId);
    const before = await this.repo.appealById(id);
    if (!before) return { ok: false, error: 'not_found' };
    if (before.status !== 'new') return { ok: false, error: 'already_processed' };

    const changed = await this.repo.withTransaction(async (tx) => {
      const n = await tx.transitionAppeal(id, 'new', 'info_requested', { info_requested_by: 'moderator' });
      return n > 0;
    });
    if (!changed) return { ok: false, error: 'already_processed' };

    await this.audit?.statusChanged({ actor, appeal: before, from: 'new', to: 'info_requested', comment: clean });
    await this.notifier?.notify({
      recipientUserId: before.citizen_id,
      kind: NOTIFY.STATUS_CHANGED,
      appealId: id,
      payload: { status: 'info_requested', question: clean, reg_number: before.reg_number },
    });
    return { ok: true, appeal: await this.repo.appealById(id) };
  }

  // Карточка доступна модератору/админу; чтение ПД логируется (US8-AC5).
  async getCard(actor, appealId) {
    const appeal = await this.repo.appealById(Number(appealId));
    if (!appeal) return { ok: false, error: 'not_found' };
    if (!assertCan(actor, 'appeal.view', { appeal })) return forbidden();
    await this.audit?.pdViewed({ actor, entityType: 'appeal', entityId: appeal.id, label: appeal.reg_number });
    const [attachments, answers, journal, rating] = await Promise.all([
      this.repo.attachmentsFor('appeal', appeal.id),
      this.repo.answersForAppeal(appeal.id),
      this.repo.auditForEntity('appeal', appeal.id),
      this.repo.ratingByAppeal(appeal.id),
    ]);
    return { ok: true, appeal, attachments, answers, journal, rating };
  }
}

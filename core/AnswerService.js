// Согласование ответа (US3). Два перехода answer_preparing → approved → answered
// выполняются одной транзакцией: пользователь не увидит промежуточный approved,
// а в журнале останутся обе записи.

import { assertCan } from './Permissions.js';
import { actorLabel } from './constants.js';
import { NOTIFY } from './Notifier.js';

const forbidden = () => ({ ok: false, error: 'forbidden' });
class AlreadyProcessed extends Error {}

export class AnswerService {
  constructor({ repo, notifier, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('AnswerService: не передан repo');
    this.repo = repo;
    this.notifier = notifier;
    this.audit = audit;
    this.now = now;
  }

  // US3-AC2.
  async approve(actor, appealId) {
    if (!assertCan(actor, 'answer.approve')) return forbidden();
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (appeal.status !== 'answer_preparing') {
      return { ok: false, error: appeal.status === 'answered' ? 'already_processed' : 'not_active' };
    }
    const pending = await this.repo.pendingAnswerFor(id);
    if (!pending) return { ok: false, error: 'not_found' };

    const now = this.now();
    try {
      await this.repo.withTransaction(async (tx) => {
        const first = await tx.transitionAppeal(id, 'answer_preparing', 'approved');
        if (!first) throw new AlreadyProcessed();
        await tx.setAnswerDecision(pending.id, 'approved', {
          moderatorId: actor.id, comment: null, decidedAt: now,
        });
        const second = await tx.transitionAppeal(id, 'approved', 'answered', { answered_at: now });
        if (!second) throw new AlreadyProcessed();
      });
    } catch (e) {
      if (e instanceof AlreadyProcessed) return { ok: false, error: 'already_processed' };
      throw e;
    }

    // Две записи журнала — по одной на каждый переход, как требует US3-AC2.
    await this.audit?.statusChanged({ actor, appeal, from: 'answer_preparing', to: 'approved' });
    await this.audit?.statusChanged({ actor, appeal, from: 'approved', to: 'answered' });
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'answer.approved',
      entityType: 'appeal',
      entityId: id,
      details: { answer_id: pending.id, reg_number: appeal.reg_number },
    });

    await this.notifier?.notify({
      recipientUserId: appeal.citizen_id,
      kind: NOTIFY.ANSWER_READY,
      appealId: id,
      payload: { reg_number: appeal.reg_number, answer_id: pending.id },
    });
    await this.notifier?.notify({
      recipientUserId: appeal.citizen_id,
      kind: NOTIFY.RATE_REQUEST,
      appealId: id,
      payload: { reg_number: appeal.reg_number },
    });

    return { ok: true, appeal: await this.repo.appealById(id) };
  }

  // US3-AC3.
  async returnForRevision(actor, appealId, comment) {
    if (!assertCan(actor, 'answer.return')) return forbidden();
    const clean = String(comment ?? '').trim();
    if (!clean) {
      return { ok: false, error: 'comment_required', fieldErrors: { comment: 'Напишите комментарий исполнителю' } };
    }
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (appeal.status !== 'answer_preparing') return { ok: false, error: 'not_active' };
    const pending = await this.repo.pendingAnswerFor(id);
    if (!pending) return { ok: false, error: 'not_found' };

    let changed = false;
    try {
      changed = await this.repo.withTransaction(async (tx) => {
        const n = await tx.transitionAppeal(id, 'answer_preparing', 'in_work');
        if (!n) throw new AlreadyProcessed();
        await tx.setAnswerDecision(pending.id, 'returned', {
          moderatorId: actor.id, comment: clean, decidedAt: this.now(),
        });
        return true;
      });
    } catch (e) {
      if (e instanceof AlreadyProcessed) return { ok: false, error: 'already_processed' };
      throw e;
    }
    if (!changed) return { ok: false, error: 'already_processed' };

    await this.audit?.statusChanged({ actor, appeal, from: 'answer_preparing', to: 'in_work', comment: clean });
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'answer.returned',
      entityType: 'appeal',
      entityId: id,
      details: { answer_id: pending.id, comment: clean, reg_number: appeal.reg_number },
    });

    if (appeal.executor_id) {
      await this.notifier?.notify({
        recipientUserId: appeal.executor_id,
        kind: NOTIFY.ANSWER_RETURNED,
        appealId: id,
        payload: { reg_number: appeal.reg_number, comment: clean },
      });
    }
    return { ok: true, appeal: await this.repo.appealById(id) };
  }
}

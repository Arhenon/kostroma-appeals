// Оценка ответа (US3-AC4). Оценить может только автор обращения, только в
// статусе answered и только один раз; успешная оценка закрывает обращение.

import { assertCan } from './Permissions.js';
import { actorLabel, RATING_VALUES } from './constants.js';

class AlreadyRated extends Error {}

export class RatingService {
  constructor({ repo, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('RatingService: не передан repo');
    this.repo = repo;
    this.audit = audit;
    this.now = now;
  }

  async submit(actor, { appealId, value, comment = null } = {}) {
    if (!assertCan(actor, 'appeal.rate')) return { ok: false, error: 'forbidden' };
    if (!RATING_VALUES.includes(value)) {
      return { ok: false, error: 'invalid_value', fieldErrors: { value: 'Оценка: satisfied или unsatisfied' } };
    }
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (appeal.citizen_id !== actor.id) return { ok: false, error: 'forbidden' };
    if (appeal.status !== 'answered') return { ok: false, error: 'not_active' };

    const existing = await this.repo.ratingByAppeal(id);
    if (existing) return { ok: false, error: 'already_rated' };

    const now = this.now();
    try {
      await this.repo.withTransaction(async (tx) => {
        await tx.insertRating({ appealId: id, value, comment: comment || null });
        const n = await tx.transitionAppeal(id, 'answered', 'closed', { closed_at: now });
        if (!n) throw new AlreadyRated();
      });
    } catch (e) {
      if (e instanceof AlreadyRated) return { ok: false, error: 'already_rated' };
      throw e;
    }

    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'appeal.rated',
      entityType: 'appeal',
      entityId: id,
      details: { value, comment: comment || null, reg_number: appeal.reg_number },
    });
    await this.audit?.statusChanged({ actor, appeal, from: 'answered', to: 'closed' });

    return { ok: true, appeal: await this.repo.appealById(id) };
  }
}

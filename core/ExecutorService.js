// Кабинет исполнителя (US4). Те же методы будет вызывать бот этапа 2, поэтому
// здесь нет ни одного обращения к req/res. Исполнитель видит и меняет только
// свои обращения; проверка владельца идёт и в Permissions, и в SQL-переходе.

import { assertCan } from './Permissions.js';
import { actorLabel } from './constants.js';
import { AppealFilter } from './AppealFilter.js';
import { normalizeAttachment, ATTACHMENTS_MAX } from './Validators.js';
import { NOTIFY } from './Notifier.js';

const forbidden = () => ({ ok: false, error: 'forbidden' });

class AlreadyProcessed extends Error {}

export class ExecutorService {
  constructor({ repo, notifier, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('ExecutorService: не передан repo');
    this.repo = repo;
    this.notifier = notifier;
    this.audit = audit;
    this.now = now;
  }

  // US4-AC1 + US4-AC6.
  async listMine(actor, query = {}) {
    if (!assertCan(actor, 'executor.view_own')) return forbidden();
    const filter = AppealFilter.fromQuery(query);
    filter.executor_id = actor.id;
    // Явно выбранный статус уточняет список, но только из разрешённых этой
    // вкладке: «Новые» в кабинете исполнителя не показываем.
    const requested = filter.status.filter((s) => ['in_work', 'forwarded'].includes(s));
    filter.status = requested.length ? requested : ['in_work', 'forwarded'];
    const { sqlWhere, params } = filter.where({ now: this.now() });
    const appeals = await this.repo.listAppeals({ whereSql: sqlWhere, params });
    const load = await this.repo.executorLoad(actor.id);
    return { ok: true, appeals, filter, load };
  }

  async load(actor) {
    if (!assertCan(actor, 'executor.view_own')) return forbidden();
    return { ok: true, load: await this.repo.executorLoad(actor.id) };
  }

  // US4-AC2. forwarded → in_work либо in_work без смены статуса; accepted_at
  // ставится один раз и пишется запись в журнал.
  async accept(actor, appealId) {
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (!assertCan(actor, 'executor.accept', { appeal })) return forbidden();
    if (!['forwarded', 'in_work'].includes(appeal.status)) {
      return { ok: false, error: 'not_active' };
    }

    const now = this.now();
    let changed = false;
    if (appeal.status === 'forwarded') {
      changed = (await this.repo.withTransaction((tx) =>
        tx.transitionAppeal(id, 'forwarded', 'in_work', { accepted_at: now }))) > 0;
      if (!changed) return { ok: false, error: 'already_processed' };
    } else {
      await this.repo.setAcceptedAt(id, now);
      changed = true;
    }

    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'appeal.accepted',
      entityType: 'appeal',
      entityId: id,
      details: { from: appeal.status, to: 'in_work', reg_number: appeal.reg_number },
    });
    if (appeal.status === 'forwarded') {
      await this.notifier?.notify({
        recipientUserId: appeal.citizen_id,
        kind: NOTIFY.STATUS_CHANGED,
        appealId: id,
        payload: { status: 'in_work', reg_number: appeal.reg_number },
      });
    }
    return { ok: true, appeal: await this.repo.appealById(id), changed };
  }

  // US4-AC3. Текст обязателен, до 5 файлов; создаётся pending-ответ и
  // обращение уходит в answer_preparing.
  async prepareAnswer(actor, { appealId, text = '', attachments = [] } = {}) {
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (!assertCan(actor, 'executor.answer', { appeal })) return forbidden();
    if (appeal.status !== 'in_work') return { ok: false, error: 'not_active' };

    const cleanText = String(text ?? '').trim();
    if (!cleanText) {
      return { ok: false, error: 'answer_text_required', fieldErrors: { text: 'Напишите текст ответа' } };
    }
    const normalized = (Array.isArray(attachments) ? attachments : []).map(normalizeAttachment).filter(Boolean);
    if (normalized.length > ATTACHMENTS_MAX) {
      return { ok: false, error: 'too_many_attachments', fieldErrors: { attachments: `Не больше ${ATTACHMENTS_MAX} файлов` } };
    }

    let answer;
    try {
      answer = await this.repo.withTransaction(async (tx) => {
        const created = await tx.insertAnswer({ appealId: id, executorId: actor.id, text: cleanText });
        for (const a of normalized) {
          await tx.insertAttachment({ ownerType: 'answer', ownerId: created.id, ...a });
        }
        const n = await tx.transitionAppeal(id, 'in_work', 'answer_preparing');
        if (!n) throw new AlreadyProcessed();
        return created;
      });
    } catch (e) {
      if (e instanceof AlreadyProcessed) return { ok: false, error: 'already_processed' };
      throw e;
    }

    await this.audit?.statusChanged({ actor, appeal, from: 'in_work', to: 'answer_preparing' });
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'answer.sent',
      entityType: 'appeal',
      entityId: id,
      details: { answer_id: answer.id, attachments: normalized.length, reg_number: appeal.reg_number },
    });
    await this.notifier?.notify({
      role: 'moderator',
      kind: NOTIFY.ANSWER_TO_APPROVE,
      appealId: id,
      payload: { reg_number: appeal.reg_number, answer_id: answer.id },
    });

    return { ok: true, answer, appeal: await this.repo.appealById(id) };
  }

  // US4-AC4.
  async requestInfo(actor, appealId, comment) {
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (!assertCan(actor, 'executor.request_info', { appeal })) return forbidden();
    if (appeal.status !== 'in_work') return { ok: false, error: 'not_active' };

    const clean = String(comment ?? '').trim();
    if (!clean) {
      return { ok: false, error: 'comment_required', fieldErrors: { comment: 'Напишите, что нужно уточнить' } };
    }
    const changed = (await this.repo.withTransaction((tx) =>
      tx.transitionAppeal(id, 'in_work', 'info_requested', { info_requested_by: 'executor' }))) > 0;
    if (!changed) return { ok: false, error: 'already_processed' };

    await this.audit?.statusChanged({ actor, appeal, from: 'in_work', to: 'info_requested', comment: clean });
    await this.notifier?.notify({
      recipientUserId: appeal.citizen_id,
      kind: NOTIFY.STATUS_CHANGED,
      appealId: id,
      payload: { status: 'info_requested', question: clean, reg_number: appeal.reg_number },
    });
    return { ok: true, appeal: await this.repo.appealById(id) };
  }

  // US4-AC5. Непрофильное обращение возвращается в пул администратора.
  async forward(actor, appealId, reason) {
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (!assertCan(actor, 'executor.forward', { appeal })) return forbidden();
    if (appeal.status !== 'in_work') return { ok: false, error: 'not_active' };

    const clean = String(reason ?? '').trim();
    if (!clean) {
      return { ok: false, error: 'reason_required', fieldErrors: { reason: 'Укажите причину' } };
    }
    const changed = (await this.repo.withTransaction((tx) =>
      tx.transitionAppeal(id, 'in_work', 'forwarded', {
        executor_id: null, accepted_at: null,
      }))) > 0;
    if (!changed) return { ok: false, error: 'already_processed' };

    await this.audit?.statusChanged({ actor, appeal, from: 'in_work', to: 'forwarded', comment: clean });
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'appeal.forwarded',
      entityType: 'appeal',
      entityId: id,
      details: { reason: clean, reg_number: appeal.reg_number },
    });
    await this.notifier?.notify({
      role: 'admin', kind: NOTIFY.NEEDS_ASSIGNMENT, appealId: id,
      payload: { reg_number: appeal.reg_number, reason: clean },
    });
    await this.notifier?.notify({
      recipientUserId: appeal.citizen_id, kind: NOTIFY.STATUS_CHANGED, appealId: id,
      payload: { status: 'forwarded', reg_number: appeal.reg_number },
    });
    return { ok: true, appeal: await this.repo.appealById(id) };
  }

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

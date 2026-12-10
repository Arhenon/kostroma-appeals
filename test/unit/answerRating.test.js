import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AnswerService } from '../../core/AnswerService.js';
import { RatingService } from '../../core/RatingService.js';
import { makeRepo, makeNotifier, makeAudit, baseAppeal, moderator, executor, citizen } from './helpers.js';

const NOW = new Date('2026-01-06T12:00:00Z');

function answerSetup(appeal = baseAppeal({ status: 'answer_preparing', executor_id: 3 }), overrides = {}) {
  const repo = makeRepo({ appealById: async () => appeal, ...overrides });
  const notifier = makeNotifier();
  const audit = makeAudit();
  const service = new AnswerService({ repo, notifier, audit, now: () => NOW });
  return { repo, notifier, audit, service };
}

describe('US3-AC2: согласование ответа одной транзакцией', () => {
  it('два перехода approved → answered, решение модератора и два уведомления гражданину', async () => {
    const { repo, notifier, audit, service } = answerSetup();
    const result = await service.approve(moderator(), 10);
    assert.equal(result.ok, true);

    const transitions = repo.calls.filter((c) => c[0] === 'transitionAppeal');
    assert.equal(transitions.length, 2);
    assert.deepEqual(transitions[0].slice(2, 4), ['answer_preparing', 'approved']);
    assert.deepEqual(transitions[1].slice(2, 4), ['approved', 'answered']);
    assert.ok(transitions[1][4].answered_at instanceof Date);

    const decision = repo.calls.find((c) => c[0] === 'setAnswerDecision');
    assert.equal(decision[2], 'approved');
    assert.equal(decision[3].moderatorId, 2);

    assert.ok(notifier.kinds().includes('answer_ready'));
    assert.ok(notifier.kinds().includes('rate_request'));
    // Промежуточный approved гражданину отдельным status_changed не уходит.
    assert.equal(notifier.calls.filter((c) => c.kind === 'status_changed').length, 0);

    assert.equal(audit.actions().filter((a) => a === 'appeal.status_changed').length, 2);
    assert.ok(audit.actions().includes('answer.approved'));
  });

  it('гонка: если статус уже не answer_preparing, ответ already_processed', async () => {
    const { notifier, service } = answerSetup(
      baseAppeal({ status: 'answered', executor_id: 3 }),
    );
    assert.equal((await service.approve(moderator(), 10)).error, 'already_processed');
    assert.equal(notifier.calls.length, 0);
  });

  it('исполнитель и админ не могут согласовать ответ', async () => {
    const { service } = answerSetup();
    assert.equal((await service.approve(executor(), 10)).error, 'forbidden');
    assert.equal((await service.approve({ id: 4, role: 'admin', is_blocked: false }, 10)).error, 'forbidden');
  });
});

describe('US3-AC3: возврат ответа на доработку', () => {
  it('без комментария запрещено', async () => {
    const { service } = answerSetup();
    assert.equal((await service.returnForRevision(moderator(), 10, '  ')).error, 'comment_required');
  });

  it('с комментарием возвращает в in_work, ответ returned, исполнителю answer_returned', async () => {
    const { repo, notifier, audit, service } = answerSetup();
    const result = await service.returnForRevision(moderator(), 10, 'Добавьте сроки');
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'transitionAppeal' && c[3] === 'in_work'));
    const decision = repo.calls.find((c) => c[0] === 'setAnswerDecision');
    assert.equal(decision[2], 'returned');
    assert.equal(decision[3].comment, 'Добавьте сроки');
    const notify = notifier.calls.find((c) => c.kind === 'answer_returned');
    assert.equal(notify.recipientUserId, 3);
    assert.ok(audit.actions().includes('answer.returned'));
  });
});

describe('US3-AC5: решение модератора записывается в audit_log', () => {
  it('согласование оставляет записи answer.approved и двух переходов', async () => {
    const { audit, service } = answerSetup();
    await service.approve(moderator(), 10);
    assert.ok(audit.actions().includes('answer.approved'));
    assert.equal(audit.actions().filter((a) => a === 'appeal.status_changed').length, 2);
  });
});

describe('US3-AC4: оценка ответа гражданином', () => {
  function ratingSetup(appeal = baseAppeal({ status: 'answered' }), overrides = {}) {
    const repo = makeRepo({ appealById: async () => appeal, ...overrides });
    const audit = makeAudit();
    const service = new RatingService({ repo, audit, now: () => NOW });
    return { repo, audit, service };
  }

  it('успешная оценка закрывает обращение и пишет журнал', async () => {
    const { repo, audit, service } = ratingSetup();
    const result = await service.submit(citizen(), { appealId: 10, value: 'satisfied', comment: 'Спасибо' });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'insertRating' && c[1].value === 'satisfied'));
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.deepEqual(transition.slice(2, 4), ['answered', 'closed']);
    assert.ok(transition[4].closed_at instanceof Date);
    assert.ok(audit.actions().includes('appeal.rated'));
  });

  it('повторная оценка запрещена', async () => {
    const { service } = ratingSetup(baseAppeal({ status: 'answered' }), {
      ratingByAppeal: async () => ({ appeal_id: 10, value: 'satisfied' }),
    });
    assert.equal((await service.submit(citizen(), { appealId: 10, value: 'unsatisfied' })).error, 'already_rated');
  });

  it('оценить можно только answered и только своё', async () => {
    const { service } = ratingSetup(baseAppeal({ status: 'in_work' }));
    assert.equal((await service.submit(citizen(), { appealId: 10, value: 'satisfied' })).error, 'not_active');
    const foreign = ratingSetup(baseAppeal({ status: 'answered', citizen_id: 999 })).service;
    assert.equal((await foreign.submit(citizen(), { appealId: 10, value: 'satisfied' })).error, 'forbidden');
  });

  it('недопустимое значение оценки отклоняется', async () => {
    const { service } = ratingSetup();
    assert.equal((await service.submit(citizen(), { appealId: 10, value: 'ok' })).error, 'invalid_value');
  });
});

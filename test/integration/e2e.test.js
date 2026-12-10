import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { hasDb, createTestContext, resetDb, seedBase } from './setup.js';

// Сквозной сценарий: создание → модерация → маршрутизация → ответ →
// согласование → оценка → закрытие. Проверяются статусы, номер, outbox и журнал.
describe('E2E: полный жизненный цикл обращения', { skip: !hasDb }, () => {
  let ctx;
  let base;

  before(async () => {
    ctx = await createTestContext();
    await resetDb(ctx.pool);
    base = await seedBase(ctx.pool);
  });
  after(async () => { await ctx?.close(); });

  it('проходит весь путь и оставляет след в outbox и audit_log', async () => {
    const { services, repo } = ctx;

    // 1) Гражданин подаёт обращение.
    const created = await services.appeals.create(base.citizen, {
      description: 'Из крана идёт ржавая вода',
      subcategoryId: base.sub.id,
    });
    assert.equal(created.ok, true);
    const appeal = created.appeal;
    assert.match(appeal.reg_number, /^2026-\d{4}$/);
    assert.equal(appeal.status, 'new');
    assert.ok(appeal.deadline_at > appeal.created_at);

    // 2) Модератор одобряет — роутер назначает исполнителя.
    const approved = await services.moderation.approve(base.moderator, appeal.id);
    assert.equal(approved.ok, true);
    assert.equal(approved.executor.id, base.executor.id);

    // 3) Исполнитель принимает и готовит ответ.
    const accepted = await services.executor.accept(base.executor, appeal.id);
    assert.equal(accepted.ok, true);
    const answered = await services.executor.prepareAnswer(base.executor, {
      appealId: appeal.id, text: 'Промыли трубопровод, вода чистая',
    });
    assert.equal(answered.ok, true);

    let row = await repo.appealById(appeal.id);
    assert.equal(row.status, 'answer_preparing');

    // 4) Модератор согласует — answered, модератор и дата решения сохранены.
    const moder = await services.answers.approve(base.moderator, appeal.id);
    assert.equal(moder.ok, true);
    row = await repo.appealById(appeal.id);
    assert.equal(row.status, 'answered');
    assert.ok(row.answered_at);
    const answer = await repo.pendingAnswerFor(appeal.id);
    assert.equal(answer, null);
    const answers = await repo.answersForAppeal(appeal.id);
    assert.equal(answers[0].status, 'approved');
    assert.equal(answers[0].moderator_id, base.moderator.id);

    // 5) Гражданин ставит оценку — обращение закрывается.
    const rated = await services.ratings.submit(base.citizen, {
      appealId: appeal.id, value: 'satisfied', comment: 'Спасибо',
    });
    assert.equal(rated.ok, true);
    row = await repo.appealById(appeal.id);
    assert.equal(row.status, 'closed');
    assert.ok(row.closed_at);
    assert.equal((await repo.ratingByAppeal(appeal.id)).value, 'satisfied');

    // 6) Outbox: набор видов уведомлений за весь путь.
    const notifications = await repo.notificationsForAppeal(appeal.id);
    const kinds = new Set(notifications.map((n) => n.kind));
    for (const kind of ['registered', 'new_appeal', 'status_changed', 'assigned',
      'answer_to_approve', 'answer_ready', 'rate_request']) {
      assert.ok(kinds.has(kind), `нет уведомления ${kind}`);
    }
    assert.ok(notifications.every((n) => n.sent_at === null));

    // 7) Журнал: создание, переходы и оценка.
    const journal = await repo.auditForEntity('appeal', appeal.id);
    const actions = journal.map((j) => j.action);
    for (const action of ['appeal.created', 'appeal.status_changed', 'appeal.accepted',
      'answer.sent', 'answer.approved', 'appeal.rated']) {
      assert.ok(actions.includes(action), `нет записи ${action}`);
    }
  });
});

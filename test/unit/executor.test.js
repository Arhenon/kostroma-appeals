import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ExecutorService } from '../../core/ExecutorService.js';
import { makeRepo, makeNotifier, makeAudit, baseAppeal, executor, moderator } from './helpers.js';

function setup(appeal = baseAppeal(), overrides = {}) {
  const repo = makeRepo({ appealById: async () => appeal, ...overrides });
  const notifier = makeNotifier();
  const audit = makeAudit();
  const service = new ExecutorService({
    repo, notifier, audit, now: () => new Date('2026-01-05T10:00:00Z'),
  });
  return { repo, notifier, audit, service };
}

describe('US4-AC1: список назначенных обращений', () => {
  it('исполнитель видит только in_work и forwarded, только свои', async () => {
    let captured = null;
    const { service } = setup(baseAppeal(), {
      listAppeals: async (p) => { captured = p; return [baseAppeal({ status: 'in_work', executor_id: 3 })]; },
      executorLoad: async () => 2,
    });
    const result = await service.listMine(executor(), { status: 'new' });
    assert.equal(result.ok, true);
    assert.equal(result.load, 2);
    assert.deepEqual(captured.params[0], ['in_work', 'forwarded']);
    assert.equal(captured.params[1], 3);
  });

  it('US4-AC6: нагрузка исполнителя возвращается числом', async () => {
    const { service } = setup(baseAppeal(), { executorLoad: async () => 7 });
    assert.deepEqual(await service.load(executor()), { ok: true, load: 7 });
  });
});

describe('US4-AC2: принятие в работу', () => {
  it('forwarded → in_work, accepted_at и журнал', async () => {
    const appeal = baseAppeal({ status: 'forwarded', executor_id: 3 });
    const { repo, notifier, audit, service } = setup(appeal);
    const result = await service.accept(executor(), 10);
    assert.equal(result.ok, true);
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.equal(transition[3], 'in_work');
    assert.ok(transition[4].accepted_at instanceof Date);
    assert.ok(audit.actions().includes('appeal.accepted'));
    assert.ok(notifier.kinds().includes('status_changed'));
  });

  it('in_work остаётся in_work, но accepted_at фиксируется', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3, accepted_at: null });
    const { repo, service } = setup(appeal);
    const result = await service.accept(executor(), 10);
    assert.equal(result.ok, true);
    assert.equal(repo.calls.filter((c) => c[0] === 'transitionAppeal').length, 0);
    assert.ok(repo.calls.some((c) => c[0] === 'setAcceptedAt' && c[1] === 10));
  });

  it('чужое обращение принять нельзя', async () => {
    const appeal = baseAppeal({ status: 'forwarded', executor_id: 99 });
    const { service } = setup(appeal);
    assert.equal((await service.accept(executor(), 10)).error, 'forbidden');
  });

  it('US4-AC2: повторное принятие после гонки — already_processed', async () => {
    const appeal = baseAppeal({ status: 'forwarded', executor_id: 3 });
    const { service } = setup(appeal, { transitionAppeal: async () => 0 });
    assert.equal((await service.accept(executor(), 10)).error, 'already_processed');
  });
});

describe('US4-AC3: подготовка ответа', () => {
  it('пустой текст не принимается', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { service } = setup(appeal);
    const result = await service.prepareAnswer(executor(), { appealId: 10, text: '  ' });
    assert.equal(result.error, 'answer_text_required');
  });

  it('создаёт pending-ответ, переводит в answer_preparing и уведомляет модераторов', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { repo, notifier, service } = setup(appeal);
    const result = await service.prepareAnswer(executor(), { appealId: 10, text: 'Всё починили' });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'insertAnswer' && c[1].text === 'Всё починили'));
    assert.ok(repo.calls.some((c) => c[0] === 'transitionAppeal' && c[3] === 'answer_preparing'));
    assert.ok(notifier.calls.some((c) => c.kind === 'answer_to_approve' && c.role === 'moderator'));
  });

  it('больше пяти вложений отклоняется', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { service } = setup(appeal);
    const attachments = Array.from({ length: 6 }, (_, i) => ({ url: `https://x/${i}` }));
    const result = await service.prepareAnswer(executor(), { appealId: 10, text: 'x', attachments });
    assert.equal(result.error, 'too_many_attachments');
  });
});

describe('US4-AC4: запрос уточнения у гражданина', () => {
  it('без комментария — ошибка', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { service } = setup(appeal);
    assert.equal((await service.requestInfo(executor(), 10, '')).error, 'comment_required');
  });

  it('ставит info_requested_by=executor и уведомляет гражданина', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { repo, notifier, service } = setup(appeal);
    const result = await service.requestInfo(executor(), 10, 'Какой подъезд?');
    assert.equal(result.ok, true);
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.equal(transition[3], 'info_requested');
    assert.equal(transition[4].info_requested_by, 'executor');
    assert.equal(notifier.calls.find((c) => c.kind === 'status_changed').payload.question, 'Какой подъезд?');
  });
});

describe('US4-AC5: отклонение непрофильного обращения', () => {
  it('без причины — ошибка', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { service } = setup(appeal);
    assert.equal((await service.forward(executor(), 10, ' ')).error, 'reason_required');
  });

  it('с причиной — forwarded без исполнителя и accepted_at, админу needs_assignment', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { repo, notifier, audit, service } = setup(appeal);
    const result = await service.forward(executor(), 10, 'Это не наша зона');
    assert.equal(result.ok, true);
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.equal(transition[3], 'forwarded');
    assert.equal(transition[4].executor_id, null);
    assert.equal(transition[4].accepted_at, null);
    assert.ok(notifier.calls.some((c) => c.kind === 'needs_assignment' && c.role === 'admin'));
    assert.ok(notifier.calls.some((c) => c.kind === 'status_changed' && c.recipientUserId === 1));
    assert.ok(audit.actions().includes('appeal.forwarded'));
  });

  it('модератор не может действовать как исполнитель', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3 });
    const { service } = setup(appeal);
    assert.equal((await service.forward(moderator(), 10, 'x')).error, 'forbidden');
  });
});

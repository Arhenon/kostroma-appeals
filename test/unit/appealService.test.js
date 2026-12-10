import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { AppealService, computeDeadlines } from '../../core/AppealService.js';
import { makeRepo, makeNotifier, makeAudit, citizen, baseAppeal } from './helpers.js';

const NOW = new Date('2026-01-01T10:00:00Z');

function setup(overrides = {}) {
  const repo = makeRepo({ userById: async () => citizen(), ...overrides });
  const notifier = makeNotifier();
  const audit = makeAudit();
  const service = new AppealService({ repo, notifier, audit, now: () => NOW });
  return { repo, notifier, audit, service };
}

describe('US1-AC2: без согласия обращение не создаётся', () => {
  it('citizen без consent_at получает consent_required и ничего не пишется', async () => {
    const { repo, notifier, service } = setup({
      userById: async () => citizen({ consent_at: null }),
    });
    const result = await service.create(citizen(), { description: 'текст', subcategoryId: 2 });
    assert.deepEqual(result, { ok: false, error: 'consent_required' });
    assert.equal(repo.calls.filter((c) => c[0] === 'insertAppeal').length, 0);
    assert.equal(notifier.calls.length, 0);
  });

  it('заблокированный гражданин тоже не может подать', async () => {
    const { service } = setup({ userById: async () => citizen({ is_blocked: true }) });
    const result = await service.create(citizen({ is_blocked: true }), { description: 'текст', subcategoryId: 2 });
    assert.equal(result.error, 'forbidden');
  });
});

describe('US1-AC4: описание, вложения, подкатегория и адрес', () => {
  it('пустое описание отклоняется с ошибкой поля', async () => {
    const { service } = setup({ userById: async () => citizen() });
    const result = await service.create(citizen(), { description: '   ', subcategoryId: 2 });
    assert.equal(result.error, 'validation_failed');
    assert.ok(result.fieldErrors.description);
  });

  it('неактивная подкатегория недоступна', async () => {
    const { service } = setup({
      userById: async () => citizen(),
      subcategoryById: async (id) => ({ id, category_id: 1, name: 'x', is_active: false, category_active: true }),
    });
    const result = await service.create(citizen(), { description: 'текст', subcategoryId: 2 });
    assert.equal(result.error, 'subcategory_required');
  });

  it('больше пяти вложений отклоняется', async () => {
    const { service } = setup({ userById: async () => citizen() });
    const attachments = Array.from({ length: 6 }, (_, i) => ({ url: `https://x/${i}` }));
    const result = await service.create(citizen(), { description: 'текст', subcategoryId: 2, attachments });
    assert.equal(result.error, 'too_many_attachments');
  });

  it('адрес берётся из профиля, если не передан явно', async () => {
    const { repo, service } = setup({ userById: async () => citizen({ address: 'профиль, д. 5' }) });
    const result = await service.create(citizen(), { description: 'текст', subcategoryId: 2 });
    assert.equal(result.ok, true);
    const inserted = repo.calls.find((c) => c[0] === 'insertAppeal')[1];
    assert.equal(inserted.address, 'профиль, д. 5');
    assert.equal(inserted.categoryId, 1);
  });
});

describe('US1-AC5: номер, статус, сроки, журнал и outbox при создании', () => {
  it('создаёт обращение new с номером ГГГГ-NNNN и сроками из настроек', async () => {
    const { repo, notifier, audit, service } = setup();
    const result = await service.create(citizen(), {
      description: '  Течёт кран  ', subcategoryId: 2,
    });
    assert.equal(result.ok, true);
    assert.equal(result.appeal.reg_number, '2026-0001');

    const inserted = repo.calls.find((c) => c[0] === 'insertAppeal')[1];
    assert.equal(inserted.description, 'Течёт кран');
    assert.equal(inserted.status, 'new');
    assert.equal(inserted.deadlineAt.toISOString(), '2026-01-31T10:00:00.000Z');
    assert.equal(inserted.firstReactionDueAt.toISOString(), '2026-01-02T10:00:00.000Z');

    assert.ok(audit.calls.some((e) => e.action === 'appeal.created' && e.entityId === 10));
    assert.deepEqual(notifier.kinds().sort(), ['new_appeal', 'registered']);
    assert.equal(notifier.calls.find((c) => c.kind === 'registered').recipientUserId, 1);
    assert.equal(notifier.calls.find((c) => c.kind === 'new_appeal').role, 'moderator');
  });

  it('computeDeadlines считает от переданного now и не зависит от старых записей', () => {
    const d = computeDeadlines({ response_days: 10, first_reaction_hours: 2 }, NOW);
    assert.equal(d.deadlineAt.toISOString(), '2026-01-11T10:00:00.000Z');
    assert.equal(d.firstReactionDueAt.toISOString(), '2026-01-01T12:00:00.000Z');
  });
});

describe('US1: дополнение обращения возвращает его по D4', () => {
  it('после запроса модератора обращение возвращается в new', async () => {
    const appeal = baseAppeal({ status: 'info_requested', info_requested_by: 'moderator', citizen_id: 1 });
    const { repo, notifier, service } = setup({ appealById: async () => appeal });
    const result = await service.supplement(citizen(), { appealId: appeal.id, text: 'Дополняю' });
    assert.equal(result.ok, true);
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.deepEqual(transition.slice(1, 4), [10, 'info_requested', 'new']);
    assert.ok(notifier.kinds().includes('new_appeal'));
  });

  it('после запроса исполнителя обращение возвращается в in_work', async () => {
    const appeal = baseAppeal({
      status: 'info_requested', info_requested_by: 'executor', citizen_id: 1, executor_id: 3,
    });
    const { repo, notifier, service } = setup({ appealById: async () => appeal });
    const result = await service.supplement(citizen(), { appealId: appeal.id, text: 'Дополняю' });
    assert.equal(result.ok, true);
    const transition = repo.calls.find((c) => c[0] === 'transitionAppeal');
    assert.deepEqual(transition.slice(1, 4), [10, 'info_requested', 'in_work']);
    assert.ok(notifier.kinds().includes('assigned'));
  });

  it('чужое обращение дополнить нельзя', async () => {
    const appeal = baseAppeal({ status: 'info_requested', citizen_id: 999 });
    const { service } = setup({ appealById: async () => appeal });
    const result = await service.supplement(citizen(), { appealId: appeal.id, text: 'x' });
    assert.equal(result.error, 'not_yours');
  });
});

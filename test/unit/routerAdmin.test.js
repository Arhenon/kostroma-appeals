import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AppealRouter } from '../../core/AppealRouter.js';
import { AdminService, buildRoutingMatrix } from '../../core/AdminService.js';
import { makeRepo, makeNotifier, makeAudit, baseAppeal, admin, executor } from './helpers.js';

describe('US6-AC3: роутер выбирает наименее загруженного, при равенстве — меньший id', () => {
  it('из двух закреплённых берёт с меньшей нагрузкой', async () => {
    const repo = makeRepo({
      executorsForSubcategory: async () => [
        { id: 5, active_cnt: 1 }, { id: 3, active_cnt: 4 },
      ],
    });
    const router = new AppealRouter({ repo });
    const picked = await router.pick(2);
    assert.equal(picked.id, 5);
  });

  it('при равной нагрузке выбирает меньший executor_id', async () => {
    const repo = makeRepo({
      executorsForSubcategory: async () => [
        { id: 2, active_cnt: 2 }, { id: 7, active_cnt: 2 },
      ].sort((a, b) => a.active_cnt - b.active_cnt || a.id - b.id),
    });
    const picked = await new AppealRouter({ repo }).pick(2);
    assert.equal(picked.id, 2);
  });

  it('US6-AC4: без активных закреплений возвращает null', async () => {
    assert.equal(await new AppealRouter({ repo: makeRepo() }).pick(2), null);
    assert.equal(await new AppealRouter({ repo: makeRepo() }).pick(null), null);
  });

  it('assign закрепляет выбранного исполнителя за обращением', async () => {
    const repo = makeRepo({ executorsForSubcategory: async () => [{ id: 5, active_cnt: 0 }] });
    await new AppealRouter({ repo }).assign(10, 2);
    assert.ok(repo.calls.some((c) => c[0] === 'setAppealExecutor' && c[1] === 10 && c[2] === 5));
  });
});

function adminSetup(appeal = baseAppeal(), overrides = {}) {
  const repo = makeRepo({
    appealById: async () => appeal,
    userById: async () => ({ id: 5, role: 'executor', is_blocked: false, name: 'Исполнитель' }),
    ...overrides,
  });
  const notifier = makeNotifier();
  const audit = makeAudit();
  const service = new AdminService({ repo, notifier, audit });
  return { repo, notifier, audit, service };
}

describe('US6-AC1: матрица маршрутизации', () => {
  it('собирает активные связи подкатегорий и исполнителей', () => {
    const executors = [{ id: 1 }, { id: 2 }];
    const subcategories = [{ id: 10 }, { id: 11 }];
    const links = [
      { subcategory_id: 10, executor_id: 1, is_active: true },
      { subcategory_id: 10, executor_id: 2, is_active: false },
      { subcategory_id: 11, executor_id: 2, is_active: true },
    ];
    const m = buildRoutingMatrix(executors, subcategories, links);
    assert.equal(m.executors.length, 2);
    assert.equal(m.subcategories.length, 2);
    assert.ok(m.active.has('10:1'));
    assert.ok(!m.active.has('10:2'));
    assert.ok(m.active.has('11:2'));
  });
});

describe('US6-AC2 и US6-AC5: закрепление и открепление исполнителя', () => {
  it('закрепляет связь is_active=true', async () => {
    const { repo, audit, service } = adminSetup();
    const result = await service.setRouting(admin(), { subcategoryId: 2, executorId: 3, active: true });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'setRouting' && c[3] === true));
    assert.ok(audit.actions().includes('routing.attached'));
  });

  it('открепление ставит is_active=false, строку не удаляет', async () => {
    const { repo, audit, service } = adminSetup();
    const result = await service.setRouting(admin(), { subcategoryId: 2, executorId: 3, active: false });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'setRouting' && c[3] === false));
    assert.ok(audit.actions().includes('routing.detached'));
  });

  it('неадмин не может менять маршрутизацию', async () => {
    const { service } = adminSetup();
    assert.equal((await service.setRouting(executor(), { subcategoryId: 2, executorId: 3, active: true })).error, 'forbidden');
  });
});

describe('US6-AC6: назначение и переназначение по D5', () => {
  const target = { id: 5, role: 'executor', is_blocked: false, name: 'Новый' };

  it('первичное назначение на in_work статус не меняет', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: null });
    const { repo, notifier, service } = adminSetup(appeal, { userById: async () => target });
    const result = await service.assignExecutor(admin(), { appealId: 10, executorId: 5 });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'setAppealExecutor' && c[2] === 5));
    assert.equal(repo.calls.filter((c) => c[0] === 'reassignAppeal').length, 0);
    assert.ok(notifier.kinds().includes('assigned'));
    assert.ok(!notifier.kinds().includes('status_changed'));
  });

  it('назначение на forwarded без исполнителя оставляет forwarded', async () => {
    const appeal = baseAppeal({ status: 'forwarded', executor_id: null });
    const { repo, service } = adminSetup(appeal, { userById: async () => target });
    await service.assignExecutor(admin(), { appealId: 10, executorId: 5 });
    assert.ok(repo.calls.some((c) => c[0] === 'setAppealExecutor'));
    assert.equal(repo.calls.filter((c) => c[0] === 'reassignAppeal').length, 0);
  });

  it('переназначение на другого исполнителя ставит forwarded и сбрасывает accepted_at', async () => {
    const appeal = baseAppeal({ status: 'in_work', executor_id: 3, accepted_at: new Date() });
    const { repo, notifier, service } = adminSetup(appeal, { userById: async () => target });
    const result = await service.assignExecutor(admin(), { appealId: 10, executorId: 5 });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'reassignAppeal' && c[2] === 5));
    assert.ok(notifier.calls.some((c) => c.kind === 'assigned' && c.recipientUserId === 5));
    assert.ok(notifier.calls.some((c) => c.kind === 'status_changed' && c.payload.status === 'forwarded'));
  });

  it('модератор не может назначать исполнителя', async () => {
    const { service } = adminSetup();
    assert.equal((await service.assignExecutor({ id: 2, role: 'moderator', is_blocked: false }, { appealId: 10, executorId: 5 })).error, 'forbidden');
  });

  it('неактивный исполнитель отклоняется', async () => {
    const { service } = adminSetup(baseAppeal({ status: 'in_work' }), {
      userById: async () => ({ id: 5, role: 'executor', is_blocked: true }),
    });
    assert.equal((await service.assignExecutor(admin(), { appealId: 10, executorId: 5 })).error, 'invalid_value');
  });
});

describe('US7-AC6: настройки сроков применяются администратором', () => {
  it('сохраняет четыре значения и логирует изменение', async () => {
    const { repo, audit, service } = adminSetup();
    const result = await service.updateSettings(admin(), {
      response_days: 45, first_reaction_hours: 12, deadline_warn_days: 5, rating_timeout_days: 10,
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      repo.calls.filter((c) => c[0] === 'updateSetting').map((c) => [c[1], c[2]]),
      [['response_days', 45], ['first_reaction_hours', 12], ['deadline_warn_days', 5], ['rating_timeout_days', 10]],
    );
    assert.ok(audit.actions().includes('settings.changed'));
  });

  it('значение <= 0 отклоняется без записи', async () => {
    const { repo, service } = adminSetup();
    const result = await service.updateSettings(admin(), {
      response_days: 0, first_reaction_hours: 24, deadline_warn_days: 3, rating_timeout_days: 7,
    });
    assert.equal(result.error, 'validation_failed');
    assert.equal(repo.calls.filter((c) => c[0] === 'updateSetting').length, 0);
  });
});

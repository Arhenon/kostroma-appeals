import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { UserDirectory } from '../../core/UserDirectory.js';
import { makeRepo, makeNotifier, makeAudit, admin, executor, baseAppeal } from './helpers.js';

function setup(overrides = {}) {
  const repo = makeRepo(overrides);
  const notifier = makeNotifier();
  const audit = makeAudit();
  return { repo, notifier, audit, service: new UserDirectory({ repo, notifier, audit }) };
}

describe('US5-AC1: новый пользователь получает роль citizen', () => {
  it('findOrCreateByMaxId создаёт гражданина и возвращает created=true', async () => {
    const { service } = setup({ userByMaxId: async () => null });
    const result = await service.findOrCreateByMaxId('900000777', { name: 'Новый', username: '@new' });
    assert.equal(result.ok, true);
    assert.equal(result.created, true);
    assert.equal(result.user.role, 'citizen');
    assert.equal(result.user.max_id, '900000777');
  });

  it('повторный вызов находит существующего и не создаёт дубль', async () => {
    const existing = { id: 7, max_id: '900000777', role: 'citizen', name: 'Есть', max_username: 'new' };
    const { repo, service } = setup({ userByMaxId: async () => existing });
    const result = await service.findOrCreateByMaxId('900000777');
    assert.equal(result.created, false);
    assert.equal(repo.calls.filter((c) => c[0] === 'insertUser').length, 0);
  });

  it('нецифровой MAX ID отклоняется', async () => {
    const { service } = setup();
    assert.equal((await service.findOrCreateByMaxId('abc')).error, 'invalid_value');
  });
});

describe('US5-AC2: админ назначает роль по MAX ID или нику', () => {
  it('по MAX ID создаёт заготовку и сохраняет роль с автором', async () => {
    const { repo, audit, service } = setup({ userByMaxId: async () => null });
    const result = await service.setRole(admin(), { maxId: '900000123', role: 'moderator' });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'insertUser' && c[1].maxId === '900000123'));
    const saved = repo.calls.find((c) => c[0] === 'setUserRole');
    assert.deepEqual(saved.slice(1), [99, 'moderator', 4]);
    assert.ok(audit.actions().includes('user.role_changed'));
  });

  it('несуществующий ник даёт понятную ошибку', async () => {
    const { service } = setup({ userByMaxUsername: async () => null });
    const result = await service.setRole(admin(), { username: 'nobody', role: 'executor' });
    assert.deepEqual(result, { ok: false, error: 'nickname_not_found' });
  });

  it('неизвестная роль отклоняется', async () => {
    const { service } = setup();
    assert.equal((await service.setRole(admin(), { maxId: '1', role: 'root' })).error, 'invalid_value');
  });

  it('неадмин не может менять роли', async () => {
    const { service } = setup();
    assert.equal((await service.setRole(executor(), { maxId: '1', role: 'admin' })).error, 'forbidden');
  });
});

describe('US5-AC3: снятие роли исполнителя не теряет обращения', () => {
  it('деактивирует закрепления, переводит активные в forwarded и уведомляет админа', async () => {
    const active = [
      baseAppeal({ id: 10, status: 'in_work', executor_id: 3 }),
      baseAppeal({ id: 11, status: 'answer_preparing', executor_id: 3 }),
      baseAppeal({ id: 12, status: 'forwarded', executor_id: 3 }),
    ];
    const { repo, notifier, service } = setup({
      userById: async () => ({ ...executor(), max_id: '300' }),
      listAppeals: async () => active,
    });
    const result = await service.setRole(admin(), { userId: 3, role: 'citizen' });
    assert.equal(result.ok, true);
    assert.deepEqual(result.affectedAppealIds, [10, 11, 12]);
    assert.ok(repo.calls.some((c) => c[0] === 'deactivateExecutorLinks' && c[1] === 3));
    assert.ok(repo.calls.some((c) => c[0] === 'clearAppealExecutor' && c[1] === 12));
    assert.ok(repo.calls.some((c) => c[0] === 'returnPendingAnswersOfExecutor'));
    const transitions = repo.calls.filter((c) => c[0] === 'transitionAppeal');
    assert.equal(transitions.length, 2);
    for (const t of transitions) {
      assert.equal(t[3], 'forwarded');
      assert.equal(t[4].executor_id, null);
      assert.equal(t[4].accepted_at, null);
    }
    assert.ok(notifier.kinds().includes('needs_assignment'));
  });
});

describe('US5-AC4: блокировка и разблокировка', () => {
  it('блокировка сохраняется и пишется в журнал', async () => {
    const { repo, audit, service } = setup({
      userById: async () => ({ ...executor(), max_id: '300' }),
    });
    const result = await service.setBlocked(admin(), { userId: 3, blocked: true });
    assert.equal(result.ok, true);
    assert.ok(repo.calls.some((c) => c[0] === 'setUserBlocked' && c[2] === true));
    assert.ok(audit.actions().includes('user.blocked'));
  });
});

describe('US5-AC6: поиск пользователей и выдача веб-доступа', () => {
  it('поиск доступен только админу и передаёт фильтры', async () => {
    const { repo, service } = setup({ searchUsers: async (p) => { repo.calls.push(['searchUsers', p]); return [{ id: 1 }]; } });
    const ok = await service.search(admin(), { q: 'Иван', role: 'executor' });
    assert.equal(ok.ok, true);
    assert.deepEqual(repo.calls.find((c) => c[0] === 'searchUsers')[1], { q: 'Иван', role: 'executor' });
    assert.equal((await service.search(executor(), {})).error, 'forbidden');
  });

  it('выдаёт одноразовый пароль и сохраняет только хеш', async () => {
    const { repo, audit, service } = setup({ userById: async () => ({ ...executor(), max_id: '300' }) });
    const result = await service.grantWebAccess(admin(), { userId: 3, login: 'exec.one' });
    assert.equal(result.ok, true);
    assert.equal(result.login, 'exec.one');
    assert.ok(result.password.length >= 8);
    const saved = repo.calls.find((c) => c[0] === 'upsertWebAccount')[1];
    assert.notEqual(saved.passwordHash, result.password);
    assert.match(saved.passwordHash, /^\$2/);
    assert.equal(saved.mustChangePassword, true);
    assert.ok(audit.actions().includes('user.web_access_granted'));
  });

  it('некорректный логин отклоняется', async () => {
    const { service } = setup({ userById: async () => executor() });
    const result = await service.grantWebAccess(admin(), { userId: 3, login: 'плохой логин!' });
    assert.equal(result.error, 'validation_failed');
  });
});

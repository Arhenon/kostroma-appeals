import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OutboxNotifier } from '../../core/Notifier.js';
import { makeRepo } from './helpers.js';

describe('US7-AC4: уведомление роли создаёт строку каждому незаблокированному', () => {
  it('заблокированный пользователь строку в outbox не получает', async () => {
    const repo = makeRepo({
      usersByRole: async () => [
        { id: 1, role: 'admin', is_blocked: false },
        { id: 2, role: 'admin', is_blocked: true },
        { id: 3, role: 'admin', is_blocked: false },
      ],
    });
    const notifier = new OutboxNotifier({ repo });
    const count = await notifier.notify({
      role: 'admin', kind: 'system_error', payload: { message: 'сбой' },
    });
    assert.equal(count, 2);
    assert.deepEqual(
      repo.calls.filter((c) => c[0] === 'insertNotification').map((c) => c[1].recipientUserId),
      [1, 3],
    );
  });

  it('ошибка записи не пробрасывается наружу', async () => {
    const errors = [];
    const repo = makeRepo({
      insertNotification: async () => { throw new Error('outbox недоступен'); },
    });
    const notifier = new OutboxNotifier({ repo, log: { error: (...a) => errors.push(a.join(' ')) } });
    const count = await notifier.notify({ recipientUserId: 1, kind: 'registered' });
    assert.equal(count, 0);
    assert.equal(errors.length, 1);
  });
});

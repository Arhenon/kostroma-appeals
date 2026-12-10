import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { can, ACTIONS } from '../../core/Permissions.js';
import { ROLES } from '../../core/constants.js';

// Табличный тест: ожидаемый набор прав по ролям. Любое расхождение — падение,
// чтобы забытое право не «потерялось» между сервисом и UI.
const EXPECTED = {
  citizen: ['appeal.create', 'appeal.supplement', 'appeal.view_own', 'appeal.view', 'appeal.rate'],
  moderator: [
    'appeal.view_all', 'appeal.view', 'moderation.approve', 'moderation.reject',
    'moderation.request_info', 'answer.approve', 'answer.return', 'pd.view',
  ],
  executor: [
    'appeal.view', 'executor.view_own', 'executor.accept', 'executor.answer',
    'executor.request_info', 'executor.forward',
  ],
  admin: [
    'appeal.view_all', 'appeal.view', 'appeal.assign', 'users.manage', 'refs.manage',
    'routing.manage', 'settings.manage', 'stats.view', 'audit.view', 'pd.view',
    'pd.change', 'pd.delete', 'dev.simulate',
  ],
};

const user = (role) => ({ id: 1, role, is_blocked: false });

describe('US5-AC5: права ролей проверяются таблицей «роль × действие»', () => {
  it('каждая пара роль × действие совпадает с матрицей', () => {
    for (const role of ROLES) {
      for (const action of ACTIONS) {
        const expected = EXPECTED[role].includes(action);
        assert.equal(can(user(role), action), expected, `${role} × ${action}`);
      }
    }
  });

  it('неизвестная роль и отсутствие пользователя запрещают всё', () => {
    for (const action of ACTIONS) {
      assert.equal(can(null, action), false, action);
      assert.equal(can({ role: 'hacker' }, action), false, action);
    }
  });
});

describe('US5-AC4: блокировка закрывает все ролевые функции', () => {
  it('заблокированный пользователь не получает ни одного права любой роли', () => {
    for (const role of ROLES) {
      const blocked = { id: 1, role, is_blocked: true };
      for (const action of ACTIONS) {
        assert.equal(can(blocked, action), false, `${role} × ${action}`);
      }
    }
  });
});

describe('Права на карточку обращения зависят от владельца', () => {
  it('исполнитель видит и меняет только своё обращение', () => {
    const ex = { id: 3, role: 'executor', is_blocked: false };
    assert.equal(can(ex, 'appeal.view', { appeal: { executor_id: 3 } }), true);
    assert.equal(can(ex, 'appeal.view', { appeal: { executor_id: 4 } }), false);
    assert.equal(can(ex, 'executor.answer', { appeal: { executor_id: 4 } }), false);
  });

  it('гражданин видит только своё обращение', () => {
    const c = { id: 1, role: 'citizen', is_blocked: false };
    assert.equal(can(c, 'appeal.view', { appeal: { citizen_id: 1 } }), true);
    assert.equal(can(c, 'appeal.view', { appeal: { citizen_id: 2 } }), false);
  });

  it('модератор и админ читают любое обращение, но админ не модерирует', () => {
    const m = { id: 2, role: 'moderator', is_blocked: false };
    const a = { id: 4, role: 'admin', is_blocked: false };
    assert.equal(can(m, 'appeal.view', { appeal: { executor_id: 99 } }), true);
    assert.equal(can(a, 'appeal.view', { appeal: { executor_id: 99 } }), true);
    assert.equal(can(a, 'moderation.approve'), false);
    assert.equal(can(a, 'answer.approve'), false);
  });
});

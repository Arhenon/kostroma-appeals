// Справочник пользователей: поиск/создание по MAX ID, роли, блокировка,
// выдача веб-доступа. Метод findOrCreateByMaxId — точка входа будущего бота (8.3).

import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { can, assertCan } from './Permissions.js';
import { ROLES, actorLabel } from './constants.js';
import { normalizeMaxId, normalizeMaxUsername, normalizePhone } from './Validators.js';
import { NOTIFY } from './Notifier.js';

const forbidden = () => ({ ok: false, error: 'forbidden' });

export class UserDirectory {
  constructor({ repo, notifier = null, audit, now = () => new Date(), log = console } = {}) {
    if (!repo) throw new Error('UserDirectory: не передан repo');
    this.repo = repo;
    this.notifier = notifier;
    this.audit = audit;
    this.now = now;
    this.log = log;
  }

  // Бот вызывает без актора: новый человек всегда получает роль citizen.
  async findOrCreateByMaxId(maxId, { name = null, username = null } = {}) {
    const normalized = normalizeMaxId(maxId);
    if (!normalized) return { ok: false, error: 'invalid_value', fieldErrors: { max_id: 'Некорректный MAX ID' } };

    const existing = await this.repo.userByMaxId(normalized);
    if (existing) {
      // Имя и ник могли появиться позже — дополняем пустые поля, не затирая
      // то, что администратор уже указал.
      if ((!existing.name && name) || (!existing.max_username && username)) {
        const updated = await this.repo.setUserNames(existing.id, {
          name: existing.name || name,
          username: existing.max_username || username,
        });
        return { ok: true, user: updated, created: false };
      }
      return { ok: true, user: existing, created: false };
    }

    const user = await this.repo.insertUser({
      maxId: normalized,
      maxUsername: normalizeMaxUsername(username),
      name,
      role: 'citizen',
    });
    return { ok: true, user, created: true };
  }

  async findById(id) {
    return this.repo.userById(id);
  }

  async search(actor, { q = '', role = null } = {}) {
    if (!assertCan(actor, 'users.manage')) return forbidden();
    const users = await this.repo.searchUsers({ q, role: ROLES.includes(role) ? role : null });
    return { ok: true, users };
  }

  // US5-AC2/US5-AC3/US5-AC6. Роль назначается по id, MAX ID или нику.
  async setRole(actor, { userId = null, maxId = null, username = null, role } = {}) {
    if (!assertCan(actor, 'users.manage')) return forbidden();
    if (!ROLES.includes(role)) {
      return { ok: false, error: 'invalid_value', fieldErrors: { role: 'Неизвестная роль' } };
    }

    let target = null;
    if (userId) target = await this.repo.userById(Number(userId));
    else if (maxId) {
      const normalized = normalizeMaxId(maxId);
      if (!normalized) {
        return { ok: false, error: 'validation_failed', fieldErrors: { max_id: 'MAX ID — это цифры' } };
      }
      target = await this.repo.userByMaxId(normalized);
      // Заготовка: человек ещё не запускал бота, но админ уже знает его MAX ID.
      if (!target) {
        target = await this.repo.insertUser({ maxId: normalized, role: 'citizen' });
      }
    } else if (username) {
      const normalized = normalizeMaxUsername(username);
      if (!normalized) return { ok: false, error: 'invalid_value' };
      target = await this.repo.userByMaxUsername(normalized);
      if (!target) return { ok: false, error: 'nickname_not_found' };
    } else {
      return { ok: false, error: 'invalid_value' };
    }
    if (!target) return { ok: false, error: 'not_found' };

    const oldRole = target.role;
    const affectedAppealIds = [];

    // Снятие роли исполнителя: открепляем подкатегории и не теряем активные
    // обращения — они уходят в forwarded без исполнителя (US5-AC3).
    if (oldRole === 'executor' && role !== 'executor') {
      await this.repo.withTransaction(async (tx) => {
        await tx.deactivateExecutorLinks(target.id);
        const appeals = await tx.listAppeals({ whereSql: `WHERE a.executor_id = $1
          AND a.status = ANY($2)`, params: [target.id, ['in_work', 'forwarded', 'info_requested', 'answer_preparing']] });
        for (const appeal of appeals) {
          if (appeal.status === 'forwarded') {
            // Уже переадресовано: статус не меняем, но снимаем исполнителя.
            await tx.clearAppealExecutor(appeal.id);
            affectedAppealIds.push(appeal.id);
            continue;
          }
          const n = await tx.transitionAppeal(appeal.id, appeal.status, 'forwarded', {
            executor_id: null, accepted_at: null,
          });
          if (n) affectedAppealIds.push(appeal.id);
        }
        await tx.returnPendingAnswersOfExecutor(target.id, 'Исполнитель лишён роли, ответ возвращён системе');
      });
    }

    const user = await this.repo.setUserRole(target.id, role, actor.id);
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'user.role_changed',
      entityType: 'user',
      entityId: user.id,
      details: { from: oldRole, to: role, max_id: user.max_id },
    });

    if (affectedAppealIds.length && this.notifier) {
      await this.notifier.notify({
        role: 'admin',
        kind: NOTIFY.NEEDS_ASSIGNMENT,
        payload: { reason: 'executor_role_removed', executor_id: target.id, appeals: affectedAppealIds },
      });
    }

    return { ok: true, user, affectedAppealIds };
  }

  // US5-AC4. Блокировка действует сразу, потому что веб и сервисы перечитывают
  // пользователя из БД на каждом действии.
  async setBlocked(actor, { userId, blocked }) {
    if (!assertCan(actor, 'users.manage')) return forbidden();
    const target = await this.repo.userById(Number(userId));
    if (!target) return { ok: false, error: 'not_found' };
    const user = await this.repo.setUserBlocked(target.id, Boolean(blocked));
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: blocked ? 'user.blocked' : 'user.unblocked',
      entityType: 'user',
      entityId: user.id,
      details: { max_id: user.max_id, role: user.role },
    });
    return { ok: true, user };
  }

  // US5-AC6, D15: одноразовый пароль показывается один раз и в БД не хранится.
  async grantWebAccess(actor, { userId, login, password = null } = {}) {
    if (!assertCan(actor, 'users.manage')) return forbidden();
    const target = await this.repo.userById(Number(userId));
    if (!target) return { ok: false, error: 'not_found' };

    const cleanLogin = String(login ?? '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,64}$/.test(cleanLogin)) {
      return {
        ok: false,
        error: 'validation_failed',
        fieldErrors: { login: 'Логин: 3–64 символа, латиница, цифры, точка, дефис, подчёркивание' },
      };
    }

    const generated = password || crypto.randomBytes(9).toString('base64url');
    const account = await this.repo.upsertWebAccount({
      userId: target.id,
      login: cleanLogin,
      passwordHash: bcrypt.hashSync(generated, 10),
      mustChangePassword: true,
    });

    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'user.web_access_granted',
      entityType: 'user',
      entityId: target.id,
      details: { login: cleanLogin },
    });

    return { ok: true, account, login: cleanLogin, password: generated };
  }

  // Используется при регистрации гражданина в боте: профиль дополняется без
  // потери уже введённых значений.
  async updateProfile(userId, { fullName, address, phone, email }) {
    const user = await this.repo.userById(userId);
    if (!user) return { ok: false, error: 'not_found' };
    const normalizedPhone = phone ? normalizePhone(phone) : null;
    const updated = await this.repo.updateUserProfile(userId, {
      fullName: fullName ?? user.full_name,
      address: address ?? user.address,
      phone: normalizedPhone ?? user.phone,
      email: email ?? user.email,
    });
    return { ok: true, user: updated };
  }
}

// Переиспользуется веб-маршрутами для проверки права на управление людьми.
export const canManageUsers = (user) => can(user, 'users.manage');

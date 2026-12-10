// Административные операции: назначение исполнителя (D5), настройки сроков
// (US7-AC6), маршрутизация (US6), справочники категорий/подкатегорий (D1).
// Админ не модерирует: approve/reject/согласование живут в других сервисах.

import { assertCan } from './Permissions.js';
import { actorLabel } from './constants.js';
import { validateSettings } from './Validators.js';
import { NOTIFY } from './Notifier.js';

const forbidden = () => ({ ok: false, error: 'forbidden' });

// Матрица «подкатегория × исполнитель» для страницы /routing. Активные связи
// собираются в Set вида "subcategoryId:executorId" — шаблон проверяет членство.
export function buildRoutingMatrix(executors, subcategories, links) {
  const active = new Set(
    links.filter((l) => l.is_active).map((l) => `${l.subcategory_id}:${l.executor_id}`),
  );
  return { executors, subcategories, active };
}

export class AdminService {
  constructor({ repo, notifier, audit, now = () => new Date() } = {}) {
    if (!repo) throw new Error('AdminService: не передан repo');
    this.repo = repo;
    this.notifier = notifier;
    this.audit = audit;
    this.now = now;
  }

  // US6-AC6 / D5.
  async assignExecutor(actor, { appealId, executorId }) {
    if (!assertCan(actor, 'appeal.assign')) return forbidden();
    const id = Number(appealId);
    const appeal = await this.repo.appealById(id);
    if (!appeal) return { ok: false, error: 'not_found' };
    if (!['in_work', 'forwarded'].includes(appeal.status)) return { ok: false, error: 'not_active' };

    const executor = await this.repo.userById(Number(executorId));
    if (!executor || executor.role !== 'executor' || executor.is_blocked) {
      return { ok: false, error: 'invalid_value', fieldErrors: { executor_id: 'Выберите активного исполнителя' } };
    }
    if (appeal.executor_id === executor.id) return { ok: true, unchanged: true, appeal };

    let updated;
    if (!appeal.executor_id) {
      // Первичное назначение: статус не меняется (D5б/г).
      updated = await this.repo.setAppealExecutor(id, executor.id);
    } else {
      // Переназначение с одного исполнителя на другого: всегда forwarded (D5в).
      updated = await this.repo.reassignAppeal(id, executor.id);
    }

    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: appeal.executor_id ? 'appeal.reassigned' : 'appeal.assigned',
      entityType: 'appeal',
      entityId: id,
      details: {
        from_executor: appeal.executor_id,
        to_executor: executor.id,
        status_from: appeal.status,
        status_to: updated.status,
        reg_number: appeal.reg_number,
      },
    });

    await this.notifier?.notify({
      recipientUserId: executor.id,
      kind: NOTIFY.ASSIGNED,
      appealId: id,
      payload: { reg_number: appeal.reg_number, status: updated.status },
    });
    // Гражданину сообщаем только если статус действительно стал forwarded.
    if (updated.status !== appeal.status) {
      await this.notifier?.notify({
        recipientUserId: appeal.citizen_id,
        kind: NOTIFY.STATUS_CHANGED,
        appealId: id,
        payload: { status: updated.status, reg_number: appeal.reg_number },
      });
    }

    return { ok: true, appeal: updated };
  }

  // US7-AC6. Значения > 0, применяются только к новым обращениям (D10).
  async updateSettings(actor, input = {}) {
    if (!assertCan(actor, 'settings.manage')) return forbidden();
    const validation = validateSettings(input);
    if (!validation.ok) {
      return { ok: false, error: 'validation_failed', fieldErrors: validation.fieldErrors };
    }
    for (const [key, value] of Object.entries(validation.value)) {
      await this.repo.updateSetting(key, value);
    }
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: 'settings.changed',
      entityType: 'settings',
      entityId: null,
      details: validation.value,
    });
    return { ok: true, settings: await this.repo.settingsMap() };
  }

  // US6-AC2/AC5.
  async setRouting(actor, { subcategoryId, executorId, active }) {
    if (!assertCan(actor, 'routing.manage')) return forbidden();
    const sub = await this.repo.subcategoryById(Number(subcategoryId));
    if (!sub) return { ok: false, error: 'not_found' };
    const executor = await this.repo.userById(Number(executorId));
    if (!executor || executor.role !== 'executor') {
      return { ok: false, error: 'invalid_value', fieldErrors: { executor_id: 'Нужен исполнитель' } };
    }
    const link = await this.repo.setRouting(sub.id, executor.id, Boolean(active));
    await this.audit?.write({
      actorUserId: actor.id,
      actorLabel: actorLabel(actor),
      actorRole: actor.role,
      action: active ? 'routing.attached' : 'routing.detached',
      entityType: 'subcategory',
      entityId: sub.id,
      details: { executor_id: executor.id },
    });
    return { ok: true, link };
  }

  // ---------- Справочники ----------
  async addCategory(actor, { name, sort = 100 }) {
    if (!assertCan(actor, 'refs.manage')) return forbidden();
    const clean = String(name ?? '').trim();
    if (!clean) return { ok: false, error: 'validation_failed', fieldErrors: { name: 'Введите название' } };
    const category = await this.repo.insertCategory({ name: clean, sort: Number(sort) || 100 });
    if (!category) return { ok: false, error: 'invalid_value', fieldErrors: { name: 'Такая категория уже есть' } };
    await this.audit?.write({
      actorUserId: actor.id, actorLabel: actorLabel(actor), actorRole: actor.role,
      action: 'refs.category_added', entityType: 'category', entityId: category.id, details: { name: clean },
    });
    return { ok: true, category };
  }

  async renameCategory(actor, { id, name, sort }) {
    if (!assertCan(actor, 'refs.manage')) return forbidden();
    const clean = String(name ?? '').trim();
    if (!clean) return { ok: false, error: 'validation_failed', fieldErrors: { name: 'Введите название' } };
    const category = await this.repo.updateCategory(Number(id), { name: clean, sort: Number(sort) || 100 });
    if (!category) return { ok: false, error: 'not_found' };
    await this.audit?.write({
      actorUserId: actor.id, actorLabel: actorLabel(actor), actorRole: actor.role,
      action: 'refs.category_renamed', entityType: 'category', entityId: category.id, details: { name: clean },
    });
    return { ok: true, category };
  }

  async setCategoryActive(actor, { id, active }) {
    if (!assertCan(actor, 'refs.manage')) return forbidden();
    const category = await this.repo.setCategoryActive(Number(id), Boolean(active));
    if (!category) return { ok: false, error: 'not_found' };
    await this.audit?.write({
      actorUserId: actor.id, actorLabel: actorLabel(actor), actorRole: actor.role,
      action: 'refs.category_visibility', entityType: 'category', entityId: category.id,
      details: { active: Boolean(active) },
    });
    return { ok: true, category };
  }

  async addSubcategory(actor, { categoryId, name, sort = 100 }) {
    if (!assertCan(actor, 'refs.manage')) return forbidden();
    const clean = String(name ?? '').trim();
    if (!clean) return { ok: false, error: 'validation_failed', fieldErrors: { name: 'Введите название' } };
    const category = await this.repo.categoryById(Number(categoryId));
    if (!category) return { ok: false, error: 'not_found' };
    const sub = await this.repo.insertSubcategory({
      categoryId: category.id, name: clean, sort: Number(sort) || 100,
    });
    if (!sub) return { ok: false, error: 'invalid_value', fieldErrors: { name: 'Такая подкатегория уже есть' } };
    await this.audit?.write({
      actorUserId: actor.id, actorLabel: actorLabel(actor), actorRole: actor.role,
      action: 'refs.subcategory_added', entityType: 'subcategory', entityId: sub.id,
      details: { name: clean, category_id: category.id },
    });
    return { ok: true, subcategory: sub };
  }

  async renameSubcategory(actor, { id, categoryId, name, sort }) {
    if (!assertCan(actor, 'refs.manage')) return forbidden();
    const clean = String(name ?? '').trim();
    if (!clean) return { ok: false, error: 'validation_failed', fieldErrors: { name: 'Введите название' } };
    const sub = await this.repo.updateSubcategory(Number(id), {
      categoryId: Number(categoryId), name: clean, sort: Number(sort) || 100,
    });
    if (!sub) return { ok: false, error: 'not_found' };
    await this.audit?.write({
      actorUserId: actor.id, actorLabel: actorLabel(actor), actorRole: actor.role,
      action: 'refs.subcategory_renamed', entityType: 'subcategory', entityId: sub.id, details: { name: clean },
    });
    return { ok: true, subcategory: sub };
  }

  async setSubcategoryActive(actor, { id, active }) {
    if (!assertCan(actor, 'refs.manage')) return forbidden();
    const sub = await this.repo.setSubcategoryActive(Number(id), Boolean(active));
    if (!sub) return { ok: false, error: 'not_found' };
    await this.audit?.write({
      actorUserId: actor.id, actorLabel: actorLabel(actor), actorRole: actor.role,
      action: 'refs.subcategory_visibility', entityType: 'subcategory', entityId: sub.id,
      details: { active: Boolean(active) },
    });
    return { ok: true, subcategory: sub };
  }
}

// Аудит действий. Единая точка записи в audit_log: сервисы не пишут SQL,
// а журнал нельзя удалить или изменить — это гарантирует триггер в схеме.
//
// Ошибка журналирования не должна отменять уже выполненное действие: она
// логируется в консоль, но бизнес-операция считается успешной.

// Пагинация журнала. Вынесена отдельно, чтобы проверить границы без БД:
// страницы нумеруются с 1, пустой журнал — одна страница.
export function pagination(total, perPage = 50, page = 1) {
  const per = Math.max(1, Number(perPage) || 50);
  const pages = Math.max(1, Math.ceil(Number(total) / per));
  const current = Math.min(Math.max(1, Number(page) || 1), pages);
  return { total: Number(total) || 0, perPage: per, pages, page: current, offset: (current - 1) * per };
}

export class AuditLog {
  constructor({ repo, log = console } = {}) {
    if (!repo) throw new Error('AuditLog: не передан repo');
    this.repo = repo;
    this.log = log;
  }

  async write({
    actorUserId = null,
    actorLabel = null,
    actorRole = null,
    action,
    entityType = null,
    entityId = null,
    details = null,
  }) {
    try {
      await this.repo.insertAudit({
        actorUserId,
        actorLabel,
        actorRole,
        action,
        entityType,
        entityId,
        details,
      });
      return true;
    } catch (e) {
      // append-only и доступ к ПД важны, но падение журнала не должно
      // превращать успешное согласование в ошибку для пользователя.
      this.log.error?.('Не удалось записать audit_log:', e?.message || e);
      return false;
    }
  }

  // Удобные обёртки для самых частых записей — меньше повторов в сервисах.
  statusChanged({ actor, appeal, from, to, comment = null }) {
    return this.write({
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.full_name || actor?.name || actor?.login || null,
      actorRole: actor?.role ?? 'system',
      action: 'appeal.status_changed',
      entityType: 'appeal',
      entityId: appeal.id,
      details: { from, to, comment, reg_number: appeal.reg_number },
    });
  }

  pdViewed({ actor, entityType, entityId, label = null }) {
    return this.write({
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.full_name || actor?.name || actor?.login || null,
      actorRole: actor?.role ?? null,
      action: 'pd.viewed',
      entityType,
      entityId,
      details: label ? { label } : null,
    });
  }

  pdChanged({ actor, entityType, entityId, fields = [] }) {
    return this.write({
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.full_name || actor?.name || actor?.login || null,
      actorRole: actor?.role ?? null,
      action: 'pd.changed',
      entityType,
      entityId,
      details: { fields },
    });
  }

  pdDeleted({ actor, entityType, entityId, label = null }) {
    return this.write({
      actorUserId: actor?.id ?? null,
      actorLabel: actor?.full_name || actor?.name || actor?.login || null,
      actorRole: actor?.role ?? null,
      action: 'pd.deleted',
      entityType,
      entityId,
      details: label ? { label } : null,
    });
  }
}

// Автоназначение исполнителя на новую заявку.
//
// Порядок один для всех заявок:
//   1) исполнитель вида неисправности (Справочники → Виды неисправностей);
//   2) если у вида он не указан — исполнитель, закреплённый за группой
//      неисправности (Пользователи → Группы); если их несколько — наименее загруженный;
//   3) нет ни там, ни там — заявка остаётся новой без исполнителя.
// Раньше группа шла первой, и заявки по видам с указанным исполнителем всё равно
// уходили на группу: в группах людей не убирали, а более точная настройка вида
// не срабатывала. Вид — частный случай группы, поэтому он и главнее.
//
// Класс не знает ни про PostgreSQL, ни про MAX: запросы к базе приходят в repo,
// уведомление исполнителю — в onAssigned. Поэтому его можно проверить юнит-тестами
// с подставными объектами.
//
// repo:
//   executorForType(typeId)    -> { id, max_id, name, role } | null
//   executorsForGroup(groupId) -> [{ id, max_id, name, role, active_cnt }, ...]
//                                 (уже отсортированы: сначала исполнители, потом наименее загруженные)
//   setExecutor(executorId, ticketId)
//   insJournal(ticketId, actorKind, actorLabel, statusFrom, statusTo, message)
export class ExecutorAssigner {
  constructor({ repo, onAssigned = null, log = console } = {}) {
    if (!repo) throw new Error('ExecutorAssigner: не передан repo');
    this.repo = repo;
    this.onAssigned = onAssigned;
    this.log = log;
  }

  // Только выбор, без записи в базу. Возвращает { executor, reason } или null.
  async pick(groupId, typeId) {
    if (typeId) {
      const executor = await this.repo.executorForType(typeId);
      if (executor) return { executor, reason: 'по виду неисправности' };
    }
    if (groupId) {
      const [executor] = await this.repo.executorsForGroup(groupId);
      if (executor) return { executor, reason: 'по группе' };
    }
    return null;
  }

  // Выбирает исполнителя, закрепляет за заявкой, пишет в журнал и шлёт уведомление.
  // Возвращает исполнителя или null — тогда заявку распределит администратор.
  async assign(ticketId, groupId, typeId) {
    const picked = await this.pick(groupId, typeId);
    if (!picked) return null;
    const { executor, reason } = picked;

    await this.repo.setExecutor(executor.id, ticketId);
    await this.repo.insJournal(ticketId, 'system', 'автоназначение', null, null,
      `Исполнитель назначен ${reason}: ${executor.name || executor.max_id}`);

    // Не ждём отправки: недоступный MAX не должен ронять создание заявки —
    // назначение уже в базе, исполнитель увидит заявку в своём списке.
    if (this.onAssigned) {
      Promise.resolve()
        .then(() => this.onAssigned(ticketId, executor))
        .catch(e => this.log.error('Уведомление исполнителю не ушло:', e?.message || e));
    }
    return executor;
  }
}

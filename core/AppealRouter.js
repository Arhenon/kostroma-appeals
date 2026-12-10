// Автоназначение исполнителя по подкатегории (US6-AC2..AC4).
//
// Если за подкатегорией закреплено несколько активных исполнителей, берём
// наименее загруженного; при равенстве — с меньшим id. Порядок задаёт SQL в
// repo.executorsForSubcategory, поэтому класс остаётся простым и тестируемым.

export class AppealRouter {
  constructor({ repo, notify = null, audit = null, log = console } = {}) {
    if (!repo) throw new Error('AppealRouter: не передан repo');
    this.repo = repo;
    this.notify = notify;
    this.audit = audit;
    this.log = log;
  }

  // Только выбор, без записи. Возвращает исполнителя или null.
  async pick(subcategoryId) {
    if (!subcategoryId) return null;
    const [executor] = await this.repo.executorsForSubcategory(subcategoryId);
    return executor || null;
  }

  // Выбирает и закрепляет исполнителя за обращением. Возвращает исполнителя
  // или null, если закреплённых нет — тогда назначает администратор.
  async assign(appealId, subcategoryId) {
    const executor = await this.pick(subcategoryId);
    if (!executor) return null;
    await this.repo.setAppealExecutor(appealId, executor.id);
    return executor;
  }
}

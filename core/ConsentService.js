// Согласие на обработку персональных данных (US1-AC1/AC2). Диалог ведёт бот,
// сервис фиксирует только факт согласия — без него обращение не создаётся.

export class ConsentService {
  constructor({ repo, now = () => new Date() } = {}) {
    if (!repo) throw new Error('ConsentService: не передан repo');
    this.repo = repo;
    this.now = now;
  }

  async accept(userId) {
    const user = await this.repo.userById(userId);
    if (!user) return { ok: false, error: 'not_found' };
    const updated = await this.repo.setConsent(userId, this.now());
    return { ok: true, user: updated };
  }

  // Отказ не стирает прежнее согласие насильно: если человек уже соглашался,
  // его воля зафиксирована. decline просто ничего не записывает.
  async decline(userId) {
    const user = await this.repo.userById(userId);
    if (!user) return { ok: false, error: 'not_found' };
    return { ok: true, user };
  }

  async hasConsent(userId) {
    const user = await this.repo.userById(userId);
    return Boolean(user?.consent_at);
  }
}

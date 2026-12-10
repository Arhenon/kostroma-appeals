// Общие подставные объекты для юнит-тестов. Никакой БД и сети: сервисы
// получают repo с нужными методами, а вызовы записываются в calls.

export function makeNotifier() {
  return {
    calls: [],
    async notify(message) {
      this.calls.push(message);
      return 1;
    },
    kinds() {
      return this.calls.map((c) => c.kind);
    },
  };
}

export function makeAudit() {
  return {
    calls: [],
    async write(entry) {
      this.calls.push(entry);
      return true;
    },
    async statusChanged(entry) {
      this.calls.push({ ...entry, action: 'appeal.status_changed' });
    },
    async pdViewed(entry) {
      this.calls.push({ ...entry, action: 'pd.viewed' });
    },
    actions() {
      return this.calls.map((c) => c.action);
    },
  };
}

export const citizen = (overrides = {}) => ({
  id: 1,
  max_id: '100',
  name: 'Гражданин',
  full_name: 'Иванов Иван Иванович',
  role: 'citizen',
  is_blocked: false,
  consent_at: new Date('2026-01-01T00:00:00Z'),
  address: 'ул. Советская, д. 1',
  phone: '+79000000000',
  email: 'citizen@example.ru',
  ...overrides,
});

export const moderator = (overrides = {}) => ({ id: 2, role: 'moderator', name: 'Модератор', ...overrides });
export const executor = (overrides = {}) => ({ id: 3, role: 'executor', name: 'Исполнитель', ...overrides });
export const admin = (overrides = {}) => ({ id: 4, role: 'admin', name: 'Админ', ...overrides });

export const baseAppeal = (overrides = {}) => ({
  id: 10,
  reg_number: '2026-0010',
  citizen_id: 1,
  category_id: 1,
  subcategory_id: 2,
  category_name: 'Категория',
  subcategory_name: 'Подкатегория',
  description: 'Описание проблемы',
  status: 'new',
  executor_id: null,
  accepted_at: null,
  info_requested_by: null,
  reject_reason: null,
  deadline_at: new Date('2026-02-01T00:00:00Z'),
  first_reaction_due_at: new Date('2026-01-02T00:00:00Z'),
  answered_at: null,
  closed_at: null,
  created_at: new Date('2026-01-01T00:00:00Z'),
  citizen_full_name: 'Иванов Иван Иванович',
  ...overrides,
});

// repo по умолчанию: методы-заглушки. withTransaction выполняет cb на том же
// объекте, поэтому тест видит те же вызовы, что и сервис.
export function makeRepo(overrides = {}) {
  const repo = {
    calls: [],
    async userById() { return null; },
    async userByMaxId() { return null; },
    async userByMaxUsername() { return null; },
    async insertUser(data) {
      this.calls.push(['insertUser', data]);
      return {
        id: 99,
        role: data.role || 'citizen',
        is_blocked: false,
        max_id: data.maxId ?? null,
        max_username: data.maxUsername ?? null,
        name: data.name ?? null,
        ...data,
      };
    },
    async setUserNames(id, data) {
      this.calls.push(['setUserNames', id, data]);
      return { id, ...data };
    },
    async setUserRole(id, role, by) {
      this.calls.push(['setUserRole', id, role, by]);
      return { id, role, is_blocked: false, max_id: '100' };
    },
    async setUserBlocked(id, blocked) {
      this.calls.push(['setUserBlocked', id, blocked]);
      return { id, is_blocked: blocked };
    },
    async setConsent(id, at) { this.calls.push(['setConsent', id, at]); return { id, consent_at: at }; },
    async clearConsent(id) { return { id, consent_at: null }; },
    async updateUserProfile(id, data) { this.calls.push(['updateUserProfile', id, data]); return { id, ...data }; },
    async usersByRole(role) { return [{ id: 5, role, is_blocked: false }]; },
    async searchUsers(params) { this.calls.push(['searchUsers', params]); return []; },
    async upsertWebAccount(data) {
      this.calls.push(['upsertWebAccount', data]);
      return { id: 7, user_id: data.userId, login: data.login, must_change_password: true };
    },
    async accountByLogin() { return null; },
    async accountById() { return null; },
    async updatePassword() { return { id: 1 }; },
    async categoriesAll() { return []; },
    async categoryById(id) { return { id, name: 'Категория', is_active: true }; },
    async subcategoriesAll() { return []; },
    async subcategoryById(id) {
      return { id, category_id: 1, name: 'Подкатегория', is_active: true, category_active: true, category_name: 'Категория' };
    },
    async insertCategory(data) { return { id: 1, ...data }; },
    async updateCategory(id, data) { return { id, ...data }; },
    async setCategoryActive(id, active) { return { id, is_active: active }; },
    async insertSubcategory(data) { return { id: 2, ...data }; },
    async updateSubcategory(id, data) { return { id, ...data }; },
    async setSubcategoryActive(id, active) { return { id, is_active: active }; },
    async executorsActive() { return []; },
    async executorsForSubcategory() { return []; },
    async executorLinks() { return []; },
    async setRouting(subId, execId, active) {
      this.calls.push(['setRouting', subId, execId, active]);
      return { subcategory_id: subId, executor_id: execId, is_active: active };
    },
    async deactivateExecutorLinks(id) { this.calls.push(['deactivateExecutorLinks', id]); },
    async executorLoad() { return 0; },
    async settingsMap() { return { response_days: 30, first_reaction_hours: 24, deadline_warn_days: 3, rating_timeout_days: 7 }; },
    async settingsAll() { return []; },
    async updateSetting(key, value) { this.calls.push(['updateSetting', key, value]); return { key, value }; },
    async insertSettingIfMissing() {},
    async nextRegNumber(year) { this.calls.push(['nextRegNumber', year]); return `${year}-0001`; },
    async insertAppeal(data) {
      this.calls.push(['insertAppeal', data]);
      return baseAppeal({
        id: 10, reg_number: data.regNumber, citizen_id: data.citizenId,
        category_id: data.categoryId, subcategory_id: data.subcategoryId,
        description: data.description, status: data.status,
        deadline_at: data.deadlineAt, first_reaction_due_at: data.firstReactionDueAt,
      });
    },
    async appealById(id) { return baseAppeal({ id }); },
    async listAppeals(params) { this.calls.push(['listAppeals', params]); return []; },
    async transitionAppeal(id, from, to, extra) {
      this.calls.push(['transitionAppeal', id, from, to, extra]);
      return 1;
    },
    async setAppealExecutor(id, executorId) {
      this.calls.push(['setAppealExecutor', id, executorId]);
      return baseAppeal({ id, executor_id: executorId, status: 'in_work' });
    },
    async reassignAppeal(id, executorId) {
      this.calls.push(['reassignAppeal', id, executorId]);
      return baseAppeal({ id, executor_id: executorId, status: 'forwarded' });
    },
    async setAcceptedAt(id, at) { this.calls.push(['setAcceptedAt', id, at]); return baseAppeal({ id }); },
    async appendDescription(id, text) { this.calls.push(['appendDescription', id, text]); return baseAppeal({ id }); },
    async clearAppealExecutor(id) {
      this.calls.push(['clearAppealExecutor', id]);
      return baseAppeal({ id, status: 'forwarded', executor_id: null, accepted_at: null });
    },
    async appealCounts() { return []; },
    async unassignedCount() { return 0; },
    async overdueCount() { return 0; },
    async monthsWithAppeals() { return []; },
    async insertAttachment(data) { this.calls.push(['insertAttachment', data]); return { id: 1, ...data }; },
    async attachmentsFor() { return []; },
    async countAttachments() { return 0; },
    async appealAttachmentsCount() { return 0; },
    async insertAnswer(data) { this.calls.push(['insertAnswer', data]); return { id: 21, status: 'pending', ...data }; },
    async answersForAppeal() { return []; },
    async pendingAnswerFor() {
      return { id: 21, appeal_id: 10, executor_id: 3, status: 'pending', text: 'Ответ' };
    },
    async answerById(id) { return { id, status: 'pending' }; },
    async setAnswerDecision(id, status, data) {
      this.calls.push(['setAnswerDecision', id, status, data]);
      return { id, status };
    },
    async returnPendingAnswersOfExecutor(execId, comment) {
      this.calls.push(['returnPendingAnswersOfExecutor', execId, comment]);
    },
    async ratingByAppeal() { return null; },
    async insertRating(data) { this.calls.push(['insertRating', data]); return { id: 1, ...data }; },
    async insertNotification(data) { this.calls.push(['insertNotification', data]); return { id: 1, ...data }; },
    async notificationsForAppeal() { return []; },
    async notificationsAll() { return []; },
    async activeDeadlineAppeals() { return []; },
    async answeredAppeals() { return []; },
    async markEscalated() { return 1; },
    async markDeadlineWarned() { return 1; },
    async closeAnswered() { return 1; },
    async insertEscalation(data) { this.calls.push(['insertEscalation', data]); return { id: 1, ...data }; },
    async insertAudit(data) { this.calls.push(['insertAudit', data]); return { id: 1, ...data }; },
    async auditActions() { return []; },
    async auditForEntity() { return []; },
    async auditPage() { return { rows: [], total: 0 }; },
    async statsAppeals() { return []; },
    async statsRatings() { return []; },
    ...overrides,
  };
  repo.withTransaction = overrides.withTransaction || (async (fn) => fn(repo));
  return repo;
}

// Уведомление/аудит уходят синхронно, но некоторые сервисы пишут после
// транзакции — этот helper полезен, если тест проверяет порядок.
export const tick = () => new Promise((resolve) => setImmediate(resolve));

# Трассируемость критериев

Каждый критерий без пометки `[BOT]` назван в тесте; проверка автоматическая —
`npm run test:trace`. Критерии `[BOT]` относятся к диалогу этапа 2, но их
серверная часть реализована и покрыта тестами там, где это применимо.

| Критерий | Тест | Модуль |
|---|---|---|
| US1-AC1 | `test/unit/consentProfile.test.js` | `core/ConsentService.js` |
| US1-AC2 | `test/unit/appealService.test.js` | `core/AppealService.js` |
| US1-AC3 | `test/unit/validators.test.js`, `test/unit/consentProfile.test.js` | `core/Validators.js`, `core/CitizenProfileService.js` |
| US1-AC4 | `test/unit/appealService.test.js`, `test/unit/validators.test.js` | `core/AppealService.js` |
| US1-AC5 | `test/unit/appealService.test.js`, `test/integration/e2e.test.js` | `core/AppealService.js` |
| US2-AC1 | `test/unit/moderation.test.js` | `core/ModerationService.js` |
| US2-AC2 | `test/unit/moderation.test.js` | `core/ModerationService.js` |
| US2-AC3 | `test/unit/moderation.test.js` | `core/ModerationService.js` |
| US2-AC4 | `test/unit/moderation.test.js` | `core/ModerationService.js` |
| US2-AC5 | `test/unit/appealFilter.test.js` | `core/AppealFilter.js` |
| US3-AC1 | `test/unit/moderation.test.js` | `core/ModerationService.js` |
| US3-AC2 | `test/unit/answerRating.test.js` | `core/AnswerService.js` |
| US3-AC3 | `test/unit/answerRating.test.js` | `core/AnswerService.js` |
| US3-AC4 | `test/unit/answerRating.test.js` | `core/RatingService.js` |
| US3-AC5 | `test/unit/answerRating.test.js` | `core/AnswerService.js`, `core/AuditLog.js` |
| US4-AC1 | `test/unit/executor.test.js` | `core/ExecutorService.js` |
| US4-AC2 | `test/unit/executor.test.js` | `core/ExecutorService.js` |
| US4-AC3 | `test/unit/executor.test.js` | `core/ExecutorService.js` |
| US4-AC4 | `test/unit/executor.test.js` | `core/ExecutorService.js` |
| US4-AC5 | `test/unit/executor.test.js` | `core/ExecutorService.js` |
| US4-AC6 | `test/unit/executor.test.js` | `core/ExecutorService.js` |
| US4-AC7 | `test/unit/escalation.test.js` | `core/EscalationService.js` |
| US5-AC1 | `test/unit/userDirectory.test.js` | `core/UserDirectory.js` |
| US5-AC2 | `test/unit/userDirectory.test.js` | `core/UserDirectory.js` |
| US5-AC3 | `test/unit/userDirectory.test.js` | `core/UserDirectory.js` |
| US5-AC4 | `test/unit/permissions.test.js`, `test/integration/db.test.js` | `core/Permissions.js`, `web/server.js` |
| US5-AC5 | `test/unit/permissions.test.js`, `test/integration/db.test.js` | `core/Permissions.js`, `web/server.js` |
| US5-AC6 | `test/unit/userDirectory.test.js` | `core/UserDirectory.js` |
| US6-AC1 | `test/unit/routerAdmin.test.js` | `core/AdminService.js` |
| US6-AC2 | `test/unit/routerAdmin.test.js` | `core/AdminService.js` |
| US6-AC3 | `test/unit/routerAdmin.test.js` | `core/AppealRouter.js` |
| US6-AC4 | `test/unit/routerAdmin.test.js`, `test/unit/moderation.test.js` | `core/AppealRouter.js`, `core/ModerationService.js` |
| US6-AC5 | `test/unit/routerAdmin.test.js` | `core/AdminService.js` |
| US6-AC6 | `test/unit/routerAdmin.test.js` | `core/AdminService.js` |
| US7-AC1 | `test/unit/notifications.test.js` | `core/ModerationService.js` |
| US7-AC2 | `test/unit/notifications.test.js` | `core/AppealService.js`, `core/ExecutorService.js` |
| US7-AC3 | `test/unit/notifications.test.js`, `test/unit/escalation.test.js` | `core/AdminService.js`, `core/AnswerService.js`, `core/EscalationService.js` |
| US7-AC4 | `test/unit/notifier.test.js`, `test/unit/escalation.test.js` | `core/Notifier.js`, `core/EscalationService.js` |
| US7-AC5 | `test/unit/escalation.test.js` | `core/EscalationService.js` |
| US7-AC6 | `test/unit/routerAdmin.test.js` | `core/AdminService.js` |
| US8-AC1 | `test/unit/stats.test.js` | `core/StatsService.js` |
| US8-AC2 | `test/unit/stats.test.js` | `core/StatsService.js` |
| US8-AC3 | `test/unit/stats.test.js` | `core/StatsService.js` |
| US8-AC4 | `test/unit/stats.test.js` | `core/AuditLog.js`, `web/routes/audit.js` |
| US8-AC5 | `test/unit/audit.test.js`, `test/unit/moderation.test.js` | `core/AuditLog.js` |
| US8-AC6 | `test/unit/stats.test.js`, `test/integration/db.test.js` | `db/schema.sql`, `core/AuditLog.js` |

## Сквозные проверки

- `test/integration/e2e.test.js` — создание → модерация → маршрутизация → ответ →
  согласование → оценка → закрытие, включая outbox и audit_log.
- `test/integration/db.test.js` — схема, параллельные номера, гонка модераторов,
  триггер append-only, HTTP-права, блокировка, обязательная смена пароля.

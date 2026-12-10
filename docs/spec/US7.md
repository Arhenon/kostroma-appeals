# US7. Уведомления, эскалация и сроки

Уведомления складываются в таблицу `notifications` через `OutboxNotifier`
(Transactional Outbox, D17).

- **US7-AC1** Гражданину уходит `status_changed` при переводах в `in_work`,
  `forwarded`, `rejected`, `info_requested`.
- **US7-AC2** Модераторам: `new_appeal`, `answer_to_approve`.
- **US7-AC3** Исполнителю: `assigned`, `answer_returned`, `deadline_soon`.
- **US7-AC4** Админу: `needs_assignment`, `escalation`, `system_error`.
- **US7-AC5** `EscalationService.run(now)`:
  1) просрочка (`deadline_at < now`, активный статус, `escalated_at IS NULL`) —
     уведомления исполнителю и админу, `escalations`, `audit_log`, `escalated_at`;
  2) приближение (`deadline_at - warn_days <= now <= deadline_at`, активный статус,
     `deadline_warned_at IS NULL`) — `deadline_soon` и флаг;
  3) автозакрытие (`answered_at + rating_timeout_days <= now`) — `closed`.
  Запускается в `index.js` по `ESCALATION_INTERVAL_MIN`, `now` передаётся параметром.
- **US7-AC6** Админ меняет сроки на `/settings`; значения > 0, применяются к новым
  обращениям (D10).

## Given / When / Then

**US7-AC1.** Дано: переход в `in_work`. Когда он выполнен. Тогда в outbox
есть `status_changed` гражданину.

**US7-AC2.** Дано: создание обращения или ответ исполнителя. Когда операция
выполнена. Тогда модераторам записаны `new_appeal` или `answer_to_approve`.

**US7-AC3.** Дано: назначение или возврат ответа. Когда операция выполнена. Тогда
исполнителю записаны `assigned`/`answer_returned`; при приближении срока — `deadline_soon`.

**US7-AC4.** Дано: нет исполнителя или просрочка. Когда операция/эскалация
выполнена. Тогда админу записаны `needs_assignment`/`escalation`.

**US7-AC5.** Дано: просроченное обращение. Когда `run(now)` вызван. Тогда
эскалация записана один раз, повторный вызов ничего не дублирует. Дано: `answered`
старше таймаута. Когда `run(now)`. Тогда `closed`.

**US7-AC6.** Дано: админ меняет `response_days`. Когда создаётся новое обращение.
Тогда срок считается по новому значению; старое обращение не пересчитывается.

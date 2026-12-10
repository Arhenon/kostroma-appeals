# Стыковка с ботом MAX (этап 2)

## Сервисы

Вся бизнес-логика — в `core/*Service.js`. Веб-маршруты только разбирают ввод,
вызывают сервис и рендерят результат. Бот этапа 2 собирает те же сервисы через
`createServices()` и вызывает те же методы.

Сигнатуры: `method(actor, input, deps)`, где `actor` — объект пользователя
(`id`, `role`, `is_blocked`), `deps` по умолчанию берутся из `createServices()`
(`repo`, `notifier`, `now`).

Успех: `{ ok: true, ... }`. Ошибка: `{ ok: false, error: '<код>', fieldErrors? }`.

## Коды ошибок

| Код | Когда |
|---|---|
| `forbidden` | нет права или пользователь заблокирован |
| `unauthorized` | нет актора |
| `consent_required` | нет согласия на обработку ПД |
| `not_found` | объект не существует |
| `not_yours` | обращение назначено другому исполнителю |
| `validation_failed` | ошибки полей, подробности в `fieldErrors` |
| `reason_required` | не указана причина отклонения |
| `comment_required` | не указан обязательный комментарий |
| `answer_text_required` | пустой текст ответа |
| `too_many_attachments` | больше 5 файлов |
| `subcategory_required` | нет/неактивна подкатегория |
| `already_processed` | ожидаемый статус не совпал (D16) |
| `already_rated` | повторная оценка |
| `already_assigned` | исполнитель уже назначен на эту операцию |
| `invalid_value` | значение вне допустимого набора |
| `nickname_not_found` | пользователь с таким ником ещё не запускал бота |
| `rate_required` | попытка настроек <= 0 |
| `not_active` | действие недоступно в текущем статусе |

## Уведомления

Порт `notify({ recipientUserId | role, kind, appealId, payload })`.

| Вид | Кому |
|---|---|
| `registered` | гражданину |
| `new_appeal` | роли `moderator` |
| `status_changed` | гражданину |
| `assigned` | исполнителю |
| `answer_to_approve` | роли `moderator` |
| `answer_ready` | гражданину |
| `rate_request` | гражданину |
| `answer_returned` | исполнителю |
| `deadline_soon` | исполнителю |
| `needs_assignment` | роли `admin` |
| `escalation` | роли `admin` |
| `system_error` | роли `admin` |

## Формат outbox

Таблица `notifications`:

- `recipient_user_id` — конкретный получатель;
- `kind` — вид уведомления;
- `appeal_id` — обращение или NULL;
- `payload` — JSONB с данными для шаблона (`status`, `reason`, `question`, ...);
- `created_at`, `sent_at` (NULL — не доставлено), `attempts`, `last_error`.

Этап 1 только пишет строки. Бот этапа 2 читает `WHERE sent_at IS NULL`,
доставляет в MAX и проставляет `sent_at`; при ошибке увеличивает `attempts` и
пишет `last_error`.

Если при указании `role` у роли нет незаблокированных пользователей, строки не
создаются: доставлять некому. Ошибка записи уведомления логируется и не откатывает
бизнес-операцию.

-- Схема системы обращений граждан Костромской области.
-- Идемпотентна: CREATE TABLE IF NOT EXISTS + CREATE INDEX IF NOT EXISTS.
-- Все отметки времени — TIMESTAMPTZ; приложение считает даты по Europe/Moscow.

-- =================== Пользователи и веб-учётки ===================

CREATE TABLE IF NOT EXISTS users (
  id               SERIAL PRIMARY KEY,
  -- NULL допустим только для первичного администратора, пока не известен MAX ID.
  max_id           TEXT UNIQUE,
  max_username     TEXT,
  name             TEXT,
  role             TEXT NOT NULL DEFAULT 'citizen'
                   CHECK (role IN ('citizen', 'moderator', 'executor', 'admin')),
  is_blocked       BOOLEAN NOT NULL DEFAULT false,
  role_assigned_at TIMESTAMPTZ,
  role_assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  -- Профиль гражданина (US1-AC3)
  full_name        TEXT,
  address          TEXT,
  phone            TEXT,
  email            TEXT,
  consent_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_max_username ON users(max_username);

CREATE TABLE IF NOT EXISTS web_accounts (
  id                   SERIAL PRIMARY KEY,
  user_id              INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  login                TEXT NOT NULL UNIQUE,
  password_hash        TEXT NOT NULL,
  -- Одноразовый пароль: пока true, доступны только /password и /logout (D15).
  must_change_password BOOLEAN NOT NULL DEFAULT true,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- =================== Справочники ===================

CREATE TABLE IF NOT EXISTS categories (
  id        SERIAL PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  sort      INTEGER NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS subcategories (
  id          SERIAL PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  sort        INTEGER NOT NULL DEFAULT 100,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (category_id, name)
);

CREATE INDEX IF NOT EXISTS idx_subcategories_category ON subcategories(category_id);

-- Закрепление подкатегории за исполнителем. Открепление = is_active = false:
-- строка остаётся историей (US6-AC5), поэтому вместо DELETE обновляем флаг.
CREATE TABLE IF NOT EXISTS subcategory_executors (
  subcategory_id INTEGER NOT NULL REFERENCES subcategories(id) ON DELETE CASCADE,
  executor_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  assigned_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (subcategory_id, executor_id)
);

CREATE INDEX IF NOT EXISTS idx_subcat_executors_executor ON subcategory_executors(executor_id);

-- =================== Обращения ===================

CREATE TABLE IF NOT EXISTS appeals (
  id                  SERIAL PRIMARY KEY,
  reg_number          TEXT NOT NULL UNIQUE,
  citizen_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category_id         INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  subcategory_id      INTEGER NOT NULL REFERENCES subcategories(id) ON DELETE RESTRICT,
  description         TEXT NOT NULL
                      CHECK (char_length(description) <= 2000),
  address             TEXT,
  event_at            TIMESTAMPTZ,
  status              TEXT NOT NULL DEFAULT 'new'
                      CHECK (status IN ('new', 'in_work', 'rejected', 'info_requested',
                                        'answer_preparing', 'approved', 'answered',
                                        'closed', 'forwarded')),
  executor_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  accepted_at         TIMESTAMPTZ,
  info_requested_by   TEXT CHECK (info_requested_by IN ('moderator', 'executor')),
  reject_reason       TEXT,
  deadline_at         TIMESTAMPTZ,
  first_reaction_due_at TIMESTAMPTZ,
  deadline_warned_at  TIMESTAMPTZ,
  escalated_at        TIMESTAMPTZ,
  answered_at         TIMESTAMPTZ,
  closed_at           TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_appeals_status ON appeals(status);
CREATE INDEX IF NOT EXISTS idx_appeals_executor ON appeals(executor_id);
CREATE INDEX IF NOT EXISTS idx_appeals_citizen ON appeals(citizen_id);
CREATE INDEX IF NOT EXISTS idx_appeals_created ON appeals(created_at);
CREATE INDEX IF NOT EXISTS idx_appeals_deadline ON appeals(deadline_at);

-- Счётчик регистрационных номеров по годам. Увеличение и чтение идут в одной
-- транзакции с вставкой обращения, поэтому номера не пересекаются.
CREATE TABLE IF NOT EXISTS appeal_counters (
  year INTEGER PRIMARY KEY,
  last INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS attachments (
  id         SERIAL PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('appeal', 'answer')),
  owner_id   INTEGER NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'file' CHECK (kind IN ('photo', 'video', 'file')),
  url        TEXT NOT NULL,
  max_token  TEXT,
  file_name  TEXT,
  mime       TEXT,
  size_bytes BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_attachments_owner ON attachments(owner_type, owner_id);

CREATE TABLE IF NOT EXISTS answers (
  id                SERIAL PRIMARY KEY,
  appeal_id         INTEGER NOT NULL REFERENCES appeals(id) ON DELETE CASCADE,
  executor_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  text              TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'returned')),
  moderator_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  moderator_comment TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_answers_appeal ON answers(appeal_id);
CREATE INDEX IF NOT EXISTS idx_answers_status ON answers(status);

CREATE TABLE IF NOT EXISTS ratings (
  appeal_id  INTEGER PRIMARY KEY REFERENCES appeals(id) ON DELETE CASCADE,
  value      TEXT NOT NULL CHECK (value IN ('satisfied', 'unsatisfied')),
  comment    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- =================== Настройки и уведомления ===================

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id                SERIAL PRIMARY KEY,
  recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind              TEXT NOT NULL,
  appeal_id         INTEGER REFERENCES appeals(id) ON DELETE SET NULL,
  payload           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- sent_at = NULL — ещё не выгружено ботом этапа 2.
  sent_at           TIMESTAMPTZ,
  attempts          INTEGER NOT NULL DEFAULT 0,
  last_error        TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_sent ON notifications(sent_at);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_user_id);

CREATE TABLE IF NOT EXISTS escalations (
  id         SERIAL PRIMARY KEY,
  appeal_id  INTEGER NOT NULL REFERENCES appeals(id) ON DELETE CASCADE,
  level      TEXT NOT NULL CHECK (level IN ('executor', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_escalations_appeal ON escalations(appeal_id);

-- =================== Журнал действий ===================

CREATE TABLE IF NOT EXISTS audit_log (
  id            SERIAL PRIMARY KEY,
  at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- NULL допустим для неудачных попыток входа: актора ещё нет.
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_label   TEXT,
  actor_role    TEXT,
  action        TEXT NOT NULL,
  entity_type   TEXT,
  entity_id     INTEGER,
  details       JSONB
);

CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);

-- Append-only: журнал нельзя ни изменить, ни удалить. Триггер бросает
-- исключение на UPDATE и DELETE, поэтому даже прямой SQL из панели БД
-- не перепишет историю (US8-AC6).
CREATE OR REPLACE FUNCTION audit_log_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log append-only: изменение и удаление запрещены';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_append_only ON audit_log;
CREATE TRIGGER trg_audit_log_append_only
BEFORE UPDATE OR DELETE ON audit_log
FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();

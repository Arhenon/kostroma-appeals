// Валидаторы ввода. Возвращают нормализованное значение и ошибки по полям,
// чтобы бот и веб показывали одинаковые сообщения. Никаких исключений:
// сервис сам решает, вернуть validation_failed или продолжить.

export const DESCRIPTION_MAX = 2000;
export const ATTACHMENTS_MAX = 5;

// MAX ID — строка цифр. Ведущие нули не трогаем: это идентификатор, не число.
export const normalizeMaxId = (value) => {
  const s = String(value ?? '').trim();
  return /^\d{1,20}$/.test(s) ? s : null;
};

export const normalizeMaxUsername = (value) => {
  const s = String(value ?? '').trim().replace(/^@/, '');
  return s && s.length <= 64 ? s : null;
};

export const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value ?? '').trim());

// Телефон приводим к +7XXXXXXXXXX. Принимаем +7, 8, 7 и просто 10 цифр,
// с пробелами, скобками и дефисами: граждане пишут как привыкли.
export function normalizePhone(value) {
  const digits = String(value ?? '').replace(/[^\d]/g, '');
  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) {
    return '+7' + digits.slice(1);
  }
  if (digits.length === 10) return '+7' + digits;
  return null;
}

export const isPositiveInt = (value) => /^\d{1,9}$/.test(String(value ?? '')) && Number(value) > 0;

// Профиль гражданина (US1-AC3). full_name обязателен, остальное — если задано.
export function validateProfile(input = {}) {
  const fieldErrors = {};
  const value = {
    fullName: String(input.full_name ?? input.fullName ?? '').trim(),
    address: String(input.address ?? '').trim(),
    phone: null,
    email: String(input.email ?? '').trim(),
  };

  if (!value.fullName) fieldErrors.full_name = 'Укажите ФИО';
  else if (value.fullName.length > 200) fieldErrors.full_name = 'ФИО слишком длинное';

  if (value.address.length > 500) fieldErrors.address = 'Адрес слишком длинный';

  const rawPhone = String(input.phone ?? '').trim();
  if (rawPhone) {
    value.phone = normalizePhone(rawPhone);
    if (!value.phone) fieldErrors.phone = 'Телефон должен содержать 10 или 11 цифр';
  }

  if (value.email && !isEmail(value.email)) {
    fieldErrors.email = 'Некорректный email';
  }

  return { ok: Object.keys(fieldErrors).length === 0, value, fieldErrors };
}

// Вход создания обращения (US1-AC4). Согласие и профиль проверяет сервис:
// здесь только поля, которые пришли вместе с обращением.
export function validateAppealInput(input = {}) {
  const fieldErrors = {};
  const description = String(input.description ?? '').trim();
  if (!description) fieldErrors.description = 'Опишите проблему';
  else if (description.length > DESCRIPTION_MAX) {
    fieldErrors.description = `Описание — не длиннее ${DESCRIPTION_MAX} символов`;
  }

  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  if (attachments.length > ATTACHMENTS_MAX) {
    fieldErrors.attachments = `Не больше ${ATTACHMENTS_MAX} файлов`;
  }

  const kind = input.kind ?? 'photo';
  if (!['photo', 'video', 'file'].includes(kind)) fieldErrors.kind = 'Неизвестный тип вложения';

  return {
    ok: Object.keys(fieldErrors).length === 0,
    value: { description, attachments, subcategoryId: input.subcategoryId ?? input.subcategory_id ?? null },
    fieldErrors,
  };
}

// Настройки сроков (US7-AC6): все значения — целые положительные числа.
export function validateSettings(input = {}) {
  const fieldErrors = {};
  const value = {};
  for (const key of ['response_days', 'first_reaction_hours', 'deadline_warn_days', 'rating_timeout_days']) {
    const raw = input[key];
    if (!isPositiveInt(raw)) fieldErrors[key] = 'Нужно целое число больше нуля';
    else value[key] = Number(raw);
  }
  return { ok: Object.keys(fieldErrors).length === 0, value, fieldErrors };
}

// Вложение: ссылка http(s) либо токен MAX. Ссылки javascript: и data:
// в панель не пускаем, иначе они станут кликабельными в карточке.
export function normalizeAttachment(input = {}) {
  const url = String(input.url ?? '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  const addTyped = (input.max_token ? 1 : 0) + (input.file_name ? 1 : 0);
  return {
    kind: ['photo', 'video', 'file'].includes(input.kind) ? input.kind : 'file',
    url,
    maxToken: input.max_token ? String(input.max_token) : null,
    fileName: input.file_name ? String(input.file_name).slice(0, 255) : null,
    mime: input.mime ? String(input.mime).slice(0, 100) : null,
    sizeBytes: Number.isFinite(Number(input.size_bytes)) ? Number(input.size_bytes) : null,
    // addTyped оставлен осознанно: вложение без ссылки бесполезно, а без
    // остальных полей допустимо — бот может прислать только URL.
    _typed: addTyped,
  };
}

// Разбор строки вида «https://... | имя файла» из формы ответа. Пустые строки
// пропускаем; более пяти вложений отбрасываем на уровне сервиса.
export function parseAttachmentLines(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [url, ...name] = line.split('|').map((s) => s.trim());
      return normalizeAttachment({ url, file_name: name.join('|') || null });
    })
    .filter(Boolean);
}

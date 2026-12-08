import crypto from 'crypto';

// Алфавит без похожих символов (0/O, 1/I/L) — код печатается на наклейке
// и его должно быть можно продиктовать или ввести руками.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Случайный код аудитории для QR-наклейки. randomBytes подменяется в тестах
export function newRoomCode(len = 6, randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  return out;
}

// Из наклейки прилетает полный URL (https://…/s/R7K2M9), из ручного ввода — сам код.
// Берём последний сегмент пути и проверяем, что он похож на код аудитории.
export function extractCode(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const tail = s.split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
  const code = tail.toUpperCase();
  return /^[A-Z0-9]{4,12}$/.test(code) ? code : null;
}

// Подписи кнопок с аудиториями в боте. Номера аудиторий не уникальны, и на этаже
// спокойно бывает два «Санузла». Одинаковые кнопки человек различить не может,
// поэтому дубли подписываем типом помещения, а если и он совпал — внутренним номером записи.
// rooms: [{ id, number, room_type_name }], возвращает Map id -> подпись
export function roomLabels(rooms) {
  const count = (arr, key) => arr.reduce((m, v) => m.set(key(v), (m.get(key(v)) || 0) + 1), new Map());
  const byNumber = count(rooms, r => r.number);
  // Тип не приписываем, когда он повторяет сам номер («Санузел» / «Санузел»)
  // или его нет — такие кнопки разведёт следующий проход по id.
  const useType = (r) => r.room_type_name && r.room_type_name !== r.number;
  const first = rooms.map(r => byNumber.get(r.number) === 1 || !useType(r)
    ? r.number
    : `${r.number} · ${r.room_type_name}`);
  const byLabel = count(first, l => l);
  return new Map(rooms.map((r, i) => [r.id, byLabel.get(first[i]) === 1 ? first[i] : `${first[i]} #${r.id}`]));
}

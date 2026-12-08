import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newRoomCode, extractCode, roomLabels, ROOM_CODE_ALPHABET } from '../core/rooms.js';

describe('newRoomCode: код для QR-наклейки', () => {
  it('по умолчанию 6 символов из алфавита наклеек', () => {
    for (let i = 0; i < 200; i++) {
      const code = newRoomCode();
      assert.equal(code.length, 6);
      assert.match(code, /^[A-Z2-9]+$/);
      for (const ch of code) assert.ok(ROOM_CODE_ALPHABET.includes(ch), ch);
    }
  });

  it('в алфавите нет символов, которые путаются при чтении: 0 O 1 I L', () => {
    for (const ch of '0O1IL') assert.ok(!ROOM_CODE_ALPHABET.includes(ch), ch);
  });

  it('длину можно задать', () => {
    assert.equal(newRoomCode(10).length, 10);
  });

  it('байты переводятся в символы по модулю длины алфавита', () => {
    const fake = (len) => Buffer.from([0, 1, 2, 30, 31, 62].slice(0, len));
    // 0 -> A, 1 -> B, 2 -> C, 30 -> последний символ, 31 и 62 -> снова A
    assert.equal(newRoomCode(6, fake), 'ABC' + ROOM_CODE_ALPHABET.at(-1) + 'AA');
  });

  it('коды не повторяются подряд', () => {
    const codes = new Set(Array.from({ length: 1000 }, () => newRoomCode()));
    assert.ok(codes.size > 990);
  });
});

describe('extractCode: код из ссылки или ручного ввода', () => {
  it('из полной ссылки с наклейки', () => {
    assert.equal(extractCode('https://admin.example.ru/s/R7K2M9'), 'R7K2M9');
  });

  it('с хвостом ?..., #... и слэшем в конце', () => {
    assert.equal(extractCode('https://admin.example.ru/s/R7K2M9?stay=1'), 'R7K2M9');
    assert.equal(extractCode('https://admin.example.ru/s/R7K2M9#top'), 'R7K2M9');
    assert.equal(extractCode('https://admin.example.ru/s/R7K2M9/'), 'R7K2M9');
  });

  it('ручной ввод маленькими буквами и с пробелами', () => {
    assert.equal(extractCode('  r7k2m9 '), 'R7K2M9');
  });

  it('слишком короткий, длинный или с чужими символами - null', () => {
    assert.equal(extractCode('AB1'), null);
    assert.equal(extractCode('A'.repeat(13)), null);
    assert.equal(extractCode('R7K-M9'), null);
    assert.equal(extractCode('АУД101'), null); // кириллица
  });

  it('пусто - null', () => {
    assert.equal(extractCode(''), null);
    assert.equal(extractCode(null), null);
    assert.equal(extractCode(undefined), null);
    assert.equal(extractCode('https://admin.example.ru/'), null);
  });
});

describe('roomLabels: подписи кнопок с аудиториями', () => {
  const labels = (rooms) => Object.fromEntries(roomLabels(rooms));

  it('уникальные номера остаются как есть', () => {
    assert.deepEqual(labels([
      { id: 1, number: '101', room_type_name: 'Лекционная' },
      { id: 2, number: '102', room_type_name: 'Лекционная' },
    ]), { 1: '101', 2: '102' });
  });

  it('одинаковые номера разного типа подписываются типом', () => {
    assert.deepEqual(labels([
      { id: 1, number: '201', room_type_name: 'Лекционная' },
      { id: 2, number: '201', room_type_name: 'Лаборатория' },
    ]), { 1: '201 · Лекционная', 2: '201 · Лаборатория' });
  });

  it('совпали и номер, и тип - добавляется номер записи', () => {
    assert.deepEqual(labels([
      { id: 3, number: '202', room_type_name: 'Компьютерный класс' },
      { id: 4, number: '202', room_type_name: 'Компьютерный класс' },
    ]), { 3: '202 · Компьютерный класс #3', 4: '202 · Компьютерный класс #4' });
  });

  it('тип, повторяющий номер («Санузел»), не дублируется в подписи', () => {
    assert.deepEqual(labels([
      { id: 5, number: 'Санузел', room_type_name: 'Санузел' },
      { id: 6, number: 'Санузел', room_type_name: 'Санузел' },
    ]), { 5: 'Санузел #5', 6: 'Санузел #6' });
  });

  it('дубли без типа различаются номером записи', () => {
    assert.deepEqual(labels([
      { id: 7, number: '303', room_type_name: null },
      { id: 8, number: '303', room_type_name: null },
      { id: 9, number: '304', room_type_name: null },
    ]), { 7: '303 #7', 8: '303 #8', 9: '304' });
  });

  it('пустой этаж - пустой список', () => {
    assert.equal(roomLabels([]).size, 0);
  });
});

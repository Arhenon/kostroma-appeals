import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReport, buildStatsCsv, toCsv, csvCell, isoWeekKey,
} from '../../core/StatsService.js';
import { AuditLog, pagination } from '../../core/AuditLog.js';

const NOW = new Date('2026-03-01T00:00:00Z');

const appeals = [
  {
    id: 1, status: 'new', category_id: 1, category_name: 'ЖКХ', executor_id: null, executor_name: null,
    created_at: '2026-01-01T00:00:00Z', answered_at: null, closed_at: null, deadline_at: '2026-02-01T00:00:00Z',
  },
  {
    id: 2, status: 'closed', category_id: 1, category_name: 'ЖКХ', executor_id: 3, executor_name: 'Петров',
    created_at: '2026-01-01T00:00:00Z', answered_at: '2026-01-11T00:00:00Z', closed_at: '2026-01-12T00:00:00Z',
    deadline_at: '2026-02-01T00:00:00Z',
  },
  {
    id: 3, status: 'answered', category_id: 2, category_name: 'Дороги', executor_id: 4, executor_name: 'Сидоров',
    created_at: '2026-02-01T00:00:00Z', answered_at: '2026-02-05T00:00:00Z', closed_at: null,
    deadline_at: '2026-03-03T00:00:00Z',
  },
];

const ratings = [
  { appeal_id: 2, value: 'satisfied', category_id: 1, executor_id: 3 },
  { appeal_id: 3, value: 'unsatisfied', category_id: 2, executor_id: 4 },
];

describe('US8-AC1: сводные показатели и рейтинг удовлетворённости', () => {
  it('считает всего/в работе/просрочено/закрыто, средний срок и рейтинг', () => {
    const report = computeReport(appeals, ratings, NOW);
    assert.equal(report.summary.total, 3);
    assert.equal(report.summary.new, 1);
    assert.equal(report.summary.closed, 1);
    assert.equal(report.summary.answered, 1);
    assert.equal(report.summary.overdue, 1);
    // Ответы: 10 дней и 4 дня → 7
    assert.equal(report.summary.avg_response_days, 7);
    assert.equal(report.satisfaction.overall.total, 2);
    assert.equal(report.satisfaction.overall.satisfied, 1);
    assert.equal(report.satisfaction.overall.percent, 50);
  });

  it('рейтинг раскладывается по категориям и исполнителям', () => {
    const report = computeReport(appeals, ratings, NOW);
    assert.deepEqual(
      report.satisfaction.by_category.map((c) => [c.name, c.percent]),
      [['ЖКХ', 100], ['Дороги', 0]],
    );
    assert.deepEqual(
      report.satisfaction.by_executor.map((e) => [e.name, e.percent]),
      [['Петров', 100], ['Сидоров', 0]],
    );
  });
});

describe('US8-AC2: разрезы по категориям, нагрузке и динамике', () => {
  it('категории, исполнители и месяцы присутствуют в отчёте', () => {
    const report = computeReport(appeals, ratings, NOW);
    assert.equal(report.by_category.length, 2);
    assert.equal(report.by_executor.length, 2);
    assert.deepEqual(report.by_executor.map((e) => e.active), [0, 0]);
    assert.deepEqual(report.by_executor.map((e) => e.answered), [1, 1]);
    assert.deepEqual(report.dynamics.months.map((m) => m.key), ['2026-01', '2026-02']);
    assert.ok(report.dynamics.weeks.length >= 2);
  });

  it('неделя считается в формате ГГГГ-Www', () => {
    assert.equal(isoWeekKey(new Date('2026-01-01T00:00:00Z')), '2026-W01');
    assert.equal(isoWeekKey(new Date('2026-12-31T00:00:00Z')), '2026-W53');
  });
});

describe('US8-AC3: CSV с BOM, точкой с запятой и экранированием', () => {
  it('поле с ; кавычкой и переносом берётся в кавычки, кавычки удваиваются', () => {
    assert.equal(csvCell('а;б'), '"а;б"');
    assert.equal(csvCell('кавычка "внутри"'), '"кавычка ""внутри"""');
    assert.equal(csvCell('строка\nперенос'), '"строка\nперенос"');
    assert.equal(csvCell('обычное'), 'обычное');
  });

  it('файл начинается с BOM и использует ; как разделитель', () => {
    const csv = toCsv([['А', 'Б'], ['1', '2']]);
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    assert.match(csv, /А;Б/);
    assert.match(csv, /\r\n/);
  });

  it('выгрузка статистики содержит показатели и разрезы', () => {
    const report = computeReport(appeals, ratings, NOW);
    const csv = buildStatsCsv(report);
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    assert.match(csv, /Всего обращений;3/);
    assert.match(csv, /Категория;Всего;Активных/);
    assert.match(csv, /Петров/);
  });
});

describe('US8-AC4: журнал фильтруется и разбивается на страницы', () => {
  it('пагинация ограничивает страницу и корректно считает offset', () => {
    const p = pagination(120, 50, 2);
    assert.equal(p.pages, 3);
    assert.equal(p.page, 2);
    assert.equal(p.offset, 50);
    assert.equal(pagination(0, 50, 5).page, 1);
    assert.equal(pagination(120, 50, 99).page, 3);
  });
});

describe('US8-AC6: журнал неудаляем, операций очистки нет', () => {
  it('у AuditLog нет методов удаления или очистки', () => {
    const names = Object.getOwnPropertyNames(AuditLog.prototype);
    for (const forbidden of ['delete', 'clear', 'remove', 'truncate']) {
      assert.ok(!names.includes(forbidden), forbidden);
    }
    const instance = new AuditLog({ repo: { insertAudit: async () => ({}) } });
    assert.equal(instance.delete, undefined);
    assert.equal(instance.clear, undefined);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AppealFilter, intParam, dateParam, monthParam, plural, todayMsk,
} from '../../core/AppealFilter.js';

const TODAY = '2026-12-08';
const filter = (query) => AppealFilter.fromQuery(query, TODAY);

describe('US2-AC5: фильтры очереди по категории, подкатегории и периоду', () => {
  it('категория и подкатегория дают параметризованные условия', () => {
    const { sqlWhere, params } = filter({ category_id: '4', subcategory_id: '12' }).where();
    assert.equal(sqlWhere, 'WHERE a.category_id = $1 AND a.subcategory_id = $2');
    assert.deepEqual(params, [4, 12]);
  });

  it('месяц ограничивает обращение границами месяца по Москве', () => {
    const { sqlWhere, params } = filter({ range: 'month', month: '2026-11' }).where();
    assert.deepEqual(params, ['2026-11-01']);
    assert.match(sqlWhere, /AT TIME ZONE 'Europe\/Moscow'/);
    assert.match(sqlWhere, /interval '1 month'/);
  });

  it('период включает последний день целиком и меняет перепутанные границы', () => {
    const f = filter({ range: 'period', from: '2026-10-15', to: '2026-09-01' });
    assert.equal(f.from, '2026-09-01');
    assert.equal(f.to, '2026-10-15');
    const { sqlWhere, params } = f.where();
    assert.deepEqual(params, ['2026-09-01', '2026-10-15']);
    assert.match(sqlWhere, /< \(\$2::date \+ 1\)::timestamp/);
  });

  it('поиск идёт по рег. номеру, ФИО и тексту', () => {
    const { sqlWhere, params } = filter({ q: '2026-0007' }).where();
    assert.match(sqlWhere, /a\.reg_number ILIKE/);
    assert.match(sqlWhere, /c\.full_name ILIKE/);
    assert.deepEqual(params, ['%2026-0007%']);
  });
});

describe('Фильтр обращений: статусы, исполнитель, просрочка', () => {
  it('несколько статусов передаются массивом в ANY', () => {
    const { sqlWhere, params } = filter({ status: ['new', 'in_work', 'hacked'] }).where();
    assert.equal(sqlWhere, 'WHERE a.status = ANY($1)');
    assert.deepEqual(params, [['new', 'in_work']]);
  });

  it('«без исполнителя» — условие без параметра', () => {
    const { sqlWhere, params } = filter({ unassigned: '1', category_id: '2' }).where();
    assert.equal(sqlWhere, 'WHERE a.category_id = $1 AND a.executor_id IS NULL');
    assert.deepEqual(params, [2]);
  });

  it('просрочка учитывает now и исключает завершённые статусы', () => {
    const now = new Date('2026-12-08T12:00:00Z');
    const { sqlWhere, params } = filter({ overdue: '1' }).where({ now });
    assert.match(sqlWhere, /a\.deadline_at < \$1/);
    assert.match(sqlWhere, /a\.status <> ALL\(\$2\)/);
    assert.deepEqual(params, [now, ['answered', 'closed', 'rejected']]);
  });

  it('мусорные id и даты не попадают в SQL', () => {
    const f = filter({ category_id: '1 or 1=1', subcategory_id: 'x', from: '2026-02-31' });
    assert.equal(f.category_id, null);
    assert.equal(f.subcategory_id, null);
    assert.equal(f.from, null);
  });
});

describe('Вспомогательные функции фильтра', () => {
  it('intParam, monthParam, dateParam отбрасывают мусор', () => {
    assert.equal(intParam('12'), 12);
    assert.equal(intParam('1;drop'), null);
    assert.equal(monthParam('2026-13'), null);
    assert.equal(monthParam('2026-12'), '2026-12');
    assert.equal(dateParam('2024-02-29'), '2024-02-29');
    assert.equal(dateParam('2026-02-29'), null);
  });

  it('plural склоняет «обращение»', () => {
    assert.equal(plural(1, 'обращение', 'обращения', 'обращений'), 'обращение');
    assert.equal(plural(2, 'обращение', 'обращения', 'обращений'), 'обращения');
    assert.equal(plural(11, 'обращение', 'обращения', 'обращений'), 'обращений');
  });

  it('сегодня считается по Москве', () => {
    assert.equal(todayMsk(new Date('2026-10-31T22:30:00Z')), '2026-11-01');
  });

  it('подпись под списком и значения формы', () => {
    assert.equal(filter({ range: 'month', month: '2026-11' }).rangeNote(), 'за ноябрь 2026');
    assert.equal(filter({}).summary(21), '21 обращение за всё время');
    const v = filter({}).formValues();
    assert.equal(v.month, '2026-12');
    assert.equal(v.from, '2026-12-01');
    assert.equal(v.to, '2026-12-08');
  });
});

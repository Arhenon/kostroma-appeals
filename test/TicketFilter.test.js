import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TicketFilter, intParam, monthParam, dateParam, plural, monthLabel, ruDate, todayMsk,
} from '../core/TicketFilter.js';

const TODAY = '2026-12-08';
const filter = (query) => TicketFilter.fromQuery(query, TODAY);

describe('Разбор параметров адреса', () => {
  it('intParam: только целые числа, мусор превращается в null', () => {
    assert.equal(intParam('12'), 12);
    assert.equal(intParam(5), 5);
    assert.equal(intParam('abc'), null);
    assert.equal(intParam('1;drop table tickets'), null);
    assert.equal(intParam('-5'), null);
    assert.equal(intParam('1.5'), null);
    assert.equal(intParam('1234567890'), null); // больше 9 цифр - не влезет в int
    assert.equal(intParam(undefined), null);
  });

  it('monthParam: ГГГГ-ММ с реальным номером месяца', () => {
    assert.equal(monthParam('2026-10'), '2026-10');
    assert.equal(monthParam('2026-13'), null);
    assert.equal(monthParam('2026-00'), null);
    assert.equal(monthParam('1999-01'), null);
    assert.equal(monthParam('2026-1'), null);
  });

  it('dateParam: несуществующие даты отбрасывает', () => {
    assert.equal(dateParam('2026-02-28'), '2026-02-28');
    assert.equal(dateParam('2024-02-29'), '2024-02-29'); // високосный
    assert.equal(dateParam('2026-02-29'), null);
    assert.equal(dateParam('2026-02-31'), null);
    assert.equal(dateParam('2026-1-5'), null);
    assert.equal(dateParam(''), null);
  });

  it('plural склоняет «заявка» по числу', () => {
    const p = (n) => plural(n, 'заявка', 'заявки', 'заявок');
    assert.equal(p(0), 'заявок');
    assert.equal(p(1), 'заявка');
    assert.equal(p(2), 'заявки');
    assert.equal(p(4), 'заявки');
    assert.equal(p(5), 'заявок');
    assert.equal(p(11), 'заявок');
    assert.equal(p(12), 'заявок');
    assert.equal(p(21), 'заявка');
    assert.equal(p(22), 'заявки');
    assert.equal(p(111), 'заявок');
    assert.equal(p(1001), 'заявка');
  });

  it('подписи месяца и даты', () => {
    assert.equal(monthLabel('2026-10'), 'Октябрь 2026');
    assert.equal(monthLabel('2027-01'), 'Январь 2027');
    assert.equal(ruDate('2026-09-01'), '01.09.2026');
  });

  it('«сегодня» считается по Москве, а не по UTC', () => {
    // 31 октября 22:30 UTC - в Москве уже 1 ноября
    assert.equal(todayMsk(new Date('2026-10-31T22:30:00Z')), '2026-11-01');
    assert.equal(todayMsk(new Date('2026-10-31T20:59:00Z')), '2026-10-31');
  });
});

describe('TicketFilter.fromQuery', () => {
  it('пустой адрес - без условий, весь список', () => {
    const f = filter({});
    assert.deepEqual(f.where(), { sqlWhere: '', params: [] });
    assert.equal(f.rangeNote(), 'за всё время');
  });

  it('статус приходит строкой или массивом, неизвестные коды выбрасываются', () => {
    assert.deepEqual(filter({ status: 'new' }).status, ['new']);
    assert.deepEqual(filter({ status: ['new', 'in_work', 'hacked'] }).status, ['new', 'in_work']);
  });

  it('мусорные id и срочность не попадают в фильтр', () => {
    const f = filter({ building_id: 'abc', group_id: '1 or 1=1', urgency: 'super' });
    assert.equal(f.building_id, null);
    assert.equal(f.group_id, null);
    assert.equal(f.urgency, null);
  });

  it('строка поиска обрезается по краям и до 100 символов', () => {
    assert.equal(filter({ q: '  розетка  ' }).search, 'розетка');
    assert.equal(filter({ q: 'я'.repeat(150) }).search.length, 100);
    assert.equal(filter({ q: ['a', 'b'] }).search, '');
  });

  it('«Месяц» без выбора - текущий месяц', () => {
    assert.equal(filter({ range: 'month' }).month, '2026-12');
    assert.equal(filter({ range: 'month', month: '2026-13' }).month, '2026-12');
    assert.equal(filter({ range: 'month', month: '2026-09' }).month, '2026-09');
  });

  it('месяц и даты без нужного режима игнорируются', () => {
    const f = filter({ month: '2026-09', from: '2026-09-01', to: '2026-09-30' });
    assert.equal(f.range, '');
    assert.equal(f.month, null);
    assert.equal(f.from, null);
    assert.equal(f.to, null);
  });

  it('перепутанные границы периода меняются местами', () => {
    const f = filter({ range: 'period', from: '2026-10-15', to: '2026-09-01' });
    assert.equal(f.from, '2026-09-01');
    assert.equal(f.to, '2026-10-15');
  });
});

describe('TicketFilter.where', () => {
  it('статусы передаются массивом в ANY', () => {
    const { sqlWhere, params } = filter({ status: ['new', 'in_work'] }).where();
    assert.equal(sqlWhere, 'WHERE t.status = ANY($1)');
    assert.deepEqual(params, [['new', 'in_work']]);
  });

  it('несколько фильтров нумеруются $1, $2, $3 по порядку', () => {
    const { sqlWhere, params } =
      filter({ building_id: '3', group_id: '5', executor_id: '7', urgency: 'high' }).where();
    assert.equal(sqlWhere,
      'WHERE t.building_id = $1 AND t.fault_group_id = $2 AND t.executor_id = $3 AND t.urgency = $4');
    assert.deepEqual(params, [3, 5, 7, 'high']);
  });

  it('«Без исполнителя» - условие без параметра', () => {
    const { sqlWhere, params } = filter({ unassigned: '1', building_id: '2' }).where();
    assert.equal(sqlWhere, 'WHERE t.executor_id IS NULL AND t.building_id = $1');
    assert.deepEqual(params, [2]);
  });

  it('для счётчиков на флажках своё условие пропускается, остальные остаются', () => {
    const f = filter({ status: 'done', unassigned: '1', building_id: '2' });

    const byStatus = f.where({ skipStatus: true });
    assert.equal(byStatus.sqlWhere, 'WHERE t.executor_id IS NULL AND t.building_id = $1');
    assert.deepEqual(byStatus.params, [2]);

    const noExec = f.where({ skipUnassigned: true });
    assert.equal(noExec.sqlWhere, 'WHERE t.status = ANY($1) AND t.building_id = $2');
    assert.deepEqual(noExec.params, [['done'], 2]);
  });

  it('поиск по числу ищет и номер заявки, и текст', () => {
    const { sqlWhere, params } = filter({ q: '42' }).where();
    assert.equal(sqlWhere, 'WHERE (t.id = $1 OR t.comment ILIKE $2 OR u.name ILIKE $2)');
    assert.deepEqual(params, [42, '%42%']);
  });

  it('поиск по тексту не совпадёт ни с одним номером заявки', () => {
    assert.deepEqual(filter({ q: 'розетка' }).where().params, [-1, '%розетка%']);
  });

  it('месяц - от первого числа до первого числа следующего, по Москве', () => {
    const { sqlWhere, params } = filter({ range: 'month', month: '2026-10' }).where();
    assert.deepEqual(params, ['2026-10-01']);
    assert.match(sqlWhere, /t\.created_at >= \$1::date::timestamp AT TIME ZONE 'Europe\/Moscow'/);
    assert.match(sqlWhere, /t\.created_at < \(\$1::date \+ interval '1 month'\) AT TIME ZONE 'Europe\/Moscow'/);
  });

  it('период включает последний день целиком', () => {
    const { sqlWhere, params } = filter({ range: 'period', from: '2026-09-01', to: '2026-09-30' }).where();
    assert.deepEqual(params, ['2026-09-01', '2026-09-30']);
    assert.match(sqlWhere, /t\.created_at < \(\$2::date \+ 1\)::timestamp/);
  });

  it('у периода может не быть одной из границ', () => {
    const onlyFrom = filter({ range: 'period', from: '2026-09-01' }).where();
    assert.deepEqual(onlyFrom.params, ['2026-09-01']);
    assert.doesNotMatch(onlyFrom.sqlWhere, /</);
  });
});

describe('TicketFilter: подписи и значения формы', () => {
  it('подпись под списком для каждого режима', () => {
    assert.equal(filter({ range: 'month', month: '2026-10' }).rangeNote(), 'за октябрь 2026');
    assert.equal(filter({ range: 'period', from: '2026-09-01', to: '2026-10-15' }).rangeNote(),
      'с 01.09.2026 по 15.10.2026');
    assert.equal(filter({ range: 'period', from: '2026-09-01' }).rangeNote(), 'с 01.09.2026');
    assert.equal(filter({ range: 'period', to: '2026-10-15' }).rangeNote(), 'по 15.10.2026');
  });

  it('итог: число заявок со склонением', () => {
    assert.equal(filter({}).summary(21), '21 заявка за всё время');
    assert.equal(filter({ range: 'month', month: '2026-10' }).summary(29), '29 заявок за октябрь 2026');
  });

  it('скрытые поля формы заранее заполнены текущим месяцем', () => {
    const v = filter({}).formValues();
    assert.equal(v.month, '2026-12');
    assert.equal(v.from, '2026-12-01');
    assert.equal(v.to, '2026-12-08');
  });

  it('в режиме «Период» форма показывает выбранные даты', () => {
    const v = filter({ range: 'period', from: '2026-09-01' }).formValues();
    assert.equal(v.from, '2026-09-01');
    assert.equal(v.to, '');
  });

  it('месяцы в списке: с заявками, текущий и выбранный, свежие сверху, без повторов', () => {
    const months = filter({ range: 'month', month: '2026-05' })
      .monthOptions(['2026-10', '2026-11', '2026-10']);
    assert.deepEqual(months.map(m => m.code), ['2026-12', '2026-11', '2026-10', '2026-05']);
    assert.equal(months[0].label, 'Декабрь 2026');
  });
});

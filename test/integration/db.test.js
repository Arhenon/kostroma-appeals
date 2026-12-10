import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasDb, createTestContext, resetDb, seedBase, day,
} from './setup.js';
import { createWebApp } from '../../web/server.js';

describe('Интеграционные проверки PostgreSQL', { skip: !hasDb }, () => {
  let ctx;
  let base;

  before(async () => {
    ctx = await createTestContext();
    await resetDb(ctx.pool);
    base = await seedBase(ctx.pool);
  });

  after(async () => { await ctx?.close(); });

  it('схема и обязательные настройки создаются', async () => {
    const tables = await ctx.pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    const names = tables.rows.map((r) => r.table_name);
    for (const table of ['users', 'web_accounts', 'appeals', 'answers', 'ratings', 'notifications', 'audit_log']) {
      assert.ok(names.includes(table), table);
    }
    const settings = await ctx.repo.settingsMap();
    assert.equal(settings.response_days, 30);
    const trigger = await ctx.pool.query(
      "SELECT tgname FROM pg_trigger WHERE tgname = 'trg_audit_log_append_only'");
    assert.equal(trigger.rows.length, 1);
  });

  it('US1-AC5: 10 параллельных номеров не пересекаются', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 10 }, () => ctx.repo.withTransaction((tx) => tx.nextRegNumber(2030))),
    );
    assert.equal(new Set(numbers).size, 10);
    for (const n of numbers) assert.match(n, /^2030-\d{4}$/);
  });

  it('D16: одновременное одобрение двумя модераторами проходит один раз', async () => {
    const sub = base.sub;
    const reg = await ctx.repo.withTransaction((tx) => tx.nextRegNumber(2026));
    const appeal = await ctx.repo.insertAppeal({
      regNumber: reg,
      citizenId: base.citizen.id,
      categoryId: sub.category_id,
      subcategoryId: sub.id,
      description: 'Протечка воды',
      status: 'new',
      deadlineAt: new Date(Date.now() + 30 * day),
      firstReactionDueAt: new Date(Date.now() + day),
    });
    const result = await Promise.all([
      ctx.services.moderation.approve(base.moderator, appeal.id),
      ctx.services.moderation.approve(base.moderator, appeal.id),
    ]);
    assert.equal(result.filter((r) => r.ok).length, 1);
    assert.equal(result.filter((r) => !r.ok && r.error === 'already_processed').length, 1);
    const row = await ctx.repo.appealById(appeal.id);
    assert.equal(row.status, 'in_work');
    assert.equal(row.executor_id, base.executor.id);
  });

  it('US8-AC6: audit_log нельзя изменить или удалить', async () => {
    await ctx.repo.insertAudit({
      actorUserId: base.admin.id, actorLabel: 'Админ', actorRole: 'admin',
      action: 'test.audit', entityType: 'appeal', entityId: 1, details: { a: 1 },
    });
    await assert.rejects(
      () => ctx.pool.query("UPDATE audit_log SET action = 'hacked' WHERE action = 'test.audit'"),
      /append-only/,
    );
    await assert.rejects(
      () => ctx.pool.query("DELETE FROM audit_log WHERE action = 'test.audit'"),
      /append-only/,
    );
  });

  it('US5-AC4/AC5: HTTP-права, блокировка и обязательная смена пароля', async () => {
    const app = createWebApp({ services: ctx.services });
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const port = server.address().port;
    const url = `http://127.0.0.1:${port}`;

    const request = async (pathName, { method = 'GET', cookie = null, form = null } = {}) => {
      const res = await fetch(url + pathName, {
        method,
        redirect: 'manual',
        headers: {
          ...(cookie ? { cookie } : {}),
          ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        },
        body: form ? new URLSearchParams(form).toString() : undefined,
      });
      const setCookies = res.headers.getSetCookie?.() || [];
      const setCookie = setCookies.find((c) => c.startsWith('connect.sid='));
      return {
        status: res.status,
        location: res.headers.get('location') || '',
        cookie: setCookie ? setCookie.split(';')[0] : null,
      };
    };

    // Без входа — только /login.
    const anon = await request('/appeals');
    assert.equal(anon.status, 302);
    assert.match(anon.location, /\/login$/);

    // Вход модератора.
    const login = await request('/login', {
      method: 'POST', form: { login: 'moderator', password: 'test-password-123' },
    });
    assert.equal(login.status, 302);
    assert.match(login.location, /\/appeals$/);
    const cookie = login.cookie;
    assert.ok(cookie);

    // Модератору административные разделы закрыты, включая чтение журнала.
    assert.equal((await request('/users', { cookie })).status, 403);
    for (const adminPath of ['/audit', '/routing', '/refs', '/settings', '/stats', '/stats.csv']) {
      assert.equal((await request(adminPath, { cookie })).status, 403, adminPath);
    }
    assert.equal((await request('/appeals', { cookie })).status, 200);

    // Блокировка действует мгновенно, без перелогина.
    await ctx.pool.query("UPDATE users SET is_blocked = true WHERE id = $1", [base.moderator.id]);
    const blocked = await request('/appeals', { cookie });
    assert.equal(blocked.status, 302);
    assert.match(blocked.location, /\/login$/);
    await ctx.pool.query("UPDATE users SET is_blocked = false WHERE id = $1", [base.moderator.id]);

    // must_change_password: после входа доступна только смена пароля.
    await ctx.pool.query("UPDATE web_accounts SET must_change_password = true WHERE login = 'moderator'");
    const forced = await request('/login', {
      method: 'POST', form: { login: 'moderator', password: 'test-password-123' },
    });
    assert.match(forced.location, /\/password$/);
    const toAppeals = await request('/appeals', { cookie: forced.cookie });
    assert.equal(toAppeals.status, 302);
    assert.match(toAppeals.location, /\/password$/);
    await ctx.pool.query("UPDATE web_accounts SET must_change_password = false WHERE login = 'moderator'");

    await new Promise((resolve) => server.close(resolve));
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Мета-тест трассируемости: каждый критерий без пометки [BOT] должен быть
// назван хотя бы в одном тесте. Запускается отдельно: npm run test:trace,
// чтобы npm test оставался зелёным на промежуточных фазах.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const specDir = path.join(root, 'docs', 'spec');
const testDir = path.join(root, 'test');

function collectFiles(dir, suffix = '.test.js') {
  const result = [];
  if (!fs.existsSync(dir)) return result;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...collectFiles(full, suffix));
    else if (entry.name.endsWith(suffix) && entry.name !== 'traceability.test.js') result.push(full);
  }
  return result;
}

function criteriaFromSpecs() {
  const ids = [];
  for (const file of fs.readdirSync(specDir).filter((f) => /^US\d+\.md$/.test(f))) {
    for (const line of fs.readFileSync(path.join(specDir, file), 'utf8').split(/\r?\n/)) {
      const m = line.match(/\*\*(US\d+-AC\d+)\*\*/);
      if (!m) continue;
      // Критерии, которые целиком относятся к диалогу бота, на этапе 1 не тестируются.
      if (line.includes('[BOT]')) continue;
      ids.push(m[1]);
    }
  }
  return [...new Set(ids)];
}

test('TRACE: все критерии без [BOT] встречаются в названиях тестов', () => {
  const ids = criteriaFromSpecs();
  assert.ok(ids.length > 0, 'в docs/spec не найдено ни одного критерия');

  const testSource = collectFiles(testDir)
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');

  const missing = ids.filter((id) => !testSource.includes(id));
  assert.deepEqual(missing, [], `Критерии без теста: ${missing.join(', ')}`);
});

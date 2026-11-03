const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { normalizeEntries, renderEntries } = require('../public/assets/js/health-connect-utils');

const validEntry = (dateKey, overrides = {}) => ({
  dateKey,
  steps: 8000,
  activeMinutes: 45,
  weightKg: 70.5,
  sleepHours: 7.5,
  source: 'health_connect',
  ...overrides
});

test('Health Connect web data is validated and sorted newest first', () => {
  const entries = normalizeEntries([
    validEntry('2026-10-01', { steps: 0, weightKg: null, sleepHours: null }),
    validEntry('2026-10-03'),
    validEntry('2026-10-02', { source: 'manual' }),
    validEntry('2026-10-04', { activeMinutes: 1441 }),
    validEntry('2026-10-05', { steps: '8000' })
  ]);
  assert.deepEqual(entries.map(({ dateKey }) => dateKey), ['2026-10-03', '2026-10-01']);
});

test('Health Connect profile table renders imported metrics as text and handles empty data', () => {
  const createElement = (tagName) => ({
    tagName,
    children: [],
    textContent: '',
    appendChild(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; }
  });
  global.document = { createElement };
  const tableBody = createElement('tbody');
  const status = { textContent: '' };
  const rendered = renderEntries([
    validEntry('2026-10-01', { steps: 0, weightKg: null, sleepHours: null })
  ], tableBody, status);

  assert.equal(rendered.length, 1);
  assert.deepEqual(tableBody.children[0].children.map(({ textContent }) => textContent), [
    '2026-10-01',
    '0',
    '45 phút',
    '—',
    '—'
  ]);
  assert.match(status.textContent, /1 ngày dữ liệu/);
  renderEntries([], tableBody, status);
  assert.equal(tableBody.children.length, 0);
  assert.match(status.textContent, /Chưa có dữ liệu đồng bộ/);
  delete global.document;
});

test('Android Health Connect sync runs in foreground after sign-in and keeps manual sync available', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java', 'vn', 'fitai', 'healthconnect', 'MainActivity.kt'),
    'utf8'
  );
  assert.match(source, /override fun onResume\(\)[\s\S]*?maybeAutoSync\(\)/);
  assert.match(source, /AuthStateListener[\s\S]*?activityResumed && auth\.currentUser != null/);
  assert.match(source, /granted\.containsAll\(requiredHealthPermissions\)/);
  assert.match(source, /AUTO_SYNC_THROTTLE_MS = 15 \* 60 \* 1000L/);
  assert.match(source, /val localStart = firstDay\.atStartOfDay\(\)[\s\S]*?val localEnd = today\.plusDays\(1\)\.atStartOfDay\(\)[\s\S]*?val localRange = TimeRangeFilter\.between\(localStart, localEnd\)/);
  assert.match(source, /AggregateGroupByPeriodRequest\([\s\S]*?timeRangeFilter = localRange/);
  assert.match(source, /group\.startTime\.toLocalDate\(\)/);
  assert.match(source, /button\(root, "Đồng bộ ngay"\) \{ syncNow\(\) \}/);
  assert.match(source, /batch\.commit\(\)\.await\(\)/);
  assert.doesNotMatch(source, /WorkManager|PeriodicWorkRequest/);
});

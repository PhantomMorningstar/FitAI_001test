const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const app = require('../src/app');
const { createRateLimit } = require('../src/middleware/api-rate-limit.middleware');
const { validateProductionConfig } = require('../src/config');

test('production requires Firebase configuration but no external food database key', () => {
  assert.deepEqual(validateProductionConfig({
    NODE_ENV: 'production',
    FDC_API_KEY: 'DEMO_KEY',
    FIREBASE_PROJECT_ID: 'fitai-production',
    FIREBASE_API_KEY: 'firebase-browser-api-key',
    FIREBASE_AUTH_DOMAIN: 'fitai-production.firebaseapp.com',
    FIREBASE_STORAGE_BUCKET: 'fitai-production.firebasestorage.app',
    FIREBASE_MESSAGING_SENDER_ID: '123456',
    FIREBASE_APP_ID: '1:123456:web:abcdef'
  }), []);
  assert.deepEqual(validateProductionConfig({
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'fitai-production',
    FIREBASE_API_KEY: 'firebase-browser-api-key',
    FIREBASE_AUTH_DOMAIN: 'fitai-production.firebaseapp.com',
    FIREBASE_STORAGE_BUCKET: 'fitai-production.firebasestorage.app',
    FIREBASE_MESSAGING_SENDER_ID: '123456',
    FIREBASE_APP_ID: '1:123456:web:abcdef'
  }), []);
  assert.deepEqual(validateProductionConfig({ NODE_ENV: 'development' }), []);
});

test('standard API limiter returns 429 after its configured allowance', () => {
  const middleware = createRateLimit({ windowMs: 60_000, max: 2 });
  const req = { ip: 'test-client' };
  const headers = {};
  const res = {
    setHeader: (name, value) => { headers[name] = value; },
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };

  assert.equal(middleware(req, res, () => 'first'), 'first');
  assert.equal(middleware(req, res, () => 'second'), 'second');
  middleware(req, res, () => 'unexpected');
  assert.equal(res.statusCode, 429);
  assert.equal(headers['RateLimit-Remaining'], '0');
});

test('API routes use a smaller default JSON limit and a dedicated photo limit', () => {
  const routes = fs.readFileSync(
    path.join(__dirname, '../src/routes/api.routes.js'),
    'utf8'
  );
  assert.match(routes, /recognize-food[\s\S]+express\.json\(\{ limit: '8mb' \}\)/);
  assert.doesNotMatch(routes, /visionRateLimit|vision-rate-limit/);
  assert.match(routes, /router\.use\(express\.json\(\{ limit: '256kb' \}\)\)/);
  assert.doesNotMatch(routes, /nutrition\/(?:search|barcode|foods)/);
});

test('example environment does not include USDA configuration', () => {
  const example = fs.readFileSync(path.join(__dirname, '../.env.example'), 'utf8');
  assert.doesNotMatch(example, /FDC_API_KEY/);
});

test('browser ONNX runtime and WASM are served from the installed package', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/vendor/onnxruntime-web`;
    const script = await fetch(`${baseUrl}/ort.min.js`, { method: 'HEAD' });
    const wasm = await fetch(`${baseUrl}/ort-wasm-simd-threaded.wasm`, { method: 'HEAD' });
    assert.equal(script.status, 200);
    assert.equal(wasm.status, 200);
    assert.match(script.headers.get('content-type'), /javascript/);
    assert.match(wasm.headers.get('content-type'), /application\/wasm/);
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('production requires Firebase web-app config to match the server project setup', () => {
  const errors = validateProductionConfig({
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'fitai-production'
  });

  assert.equal(errors.length, 5);
  assert.ok(errors.every((message) => message.includes('Firebase web app')));
});

test('production rejects placeholder Firebase web app values', () => {
  const errors = validateProductionConfig({
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'fitai-production',
    FIREBASE_API_KEY: 'your_firebase_web_api_key',
    FIREBASE_AUTH_DOMAIN: 'your_firebase_auth_domain',
    FIREBASE_STORAGE_BUCKET: 'your_firebase_storage_bucket',
    FIREBASE_MESSAGING_SENDER_ID: 'your_firebase_messaging_sender_id',
    FIREBASE_APP_ID: 'your_firebase_app_id'
  });

  assert.equal(errors.length, 5);
});

test('production rejects a placeholder Firebase project ID', () => {
  const errors = validateProductionConfig({
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'your_firebase_project_id',
    FIREBASE_API_KEY: 'firebase-browser-api-key',
    FIREBASE_AUTH_DOMAIN: 'fitai-production.firebaseapp.com',
    FIREBASE_STORAGE_BUCKET: 'fitai-production.firebasestorage.app',
    FIREBASE_MESSAGING_SENDER_ID: '123456',
    FIREBASE_APP_ID: '1:123456:web:abcdef'
  });

  assert.ok(errors.some((message) => message.includes('FIREBASE_PROJECT_ID')));
});

test('Firebase project configuration does not silently select a project', () => {
  const environment = { ...process.env, NODE_ENV: 'development' };
  [
    'FIREBASE_PROJECT_ID',
    'FIREBASE_API_KEY',
    'FIREBASE_AUTH_DOMAIN',
    'FIREBASE_STORAGE_BUCKET',
    'FIREBASE_MESSAGING_SENDER_ID',
    'FIREBASE_APP_ID'
  ].forEach((name) => delete environment[name]);
  const result = spawnSync(process.execPath, [
    '-e',
    "const config = require('./src/config'); process.stdout.write(JSON.stringify({ projectId: config.firebaseProjectId, webProjectId: config.firebaseWebConfig.projectId }));"
  ], { cwd: path.join(__dirname, '..'), env: environment, encoding: 'utf8' });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { projectId: '', webProjectId: '' });
});

test('liveness and production readiness endpoints report different states', async () => {
  const app = require('../src/app');
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const server = app.listen(0);

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const requestOptions = { headers: { 'x-forwarded-proto': 'https' } };
    const [healthResponse, readinessResponse] = await Promise.all([
      fetch(`${baseUrl}/healthz`, requestOptions),
      fetch(`${baseUrl}/readyz`, requestOptions)
    ]);

    assert.equal(healthResponse.status, 200);
    assert.equal((await healthResponse.json()).status, 'ok');
    assert.equal(readinessResponse.status, 503);
    const readiness = await readinessResponse.json();
    assert.equal(readiness.status, 'not_ready');
    assert.ok(readiness.errors.some((message) => message.includes('FIREBASE_PROJECT_ID')));
  } finally {
    process.env.NODE_ENV = previousEnvironment;
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

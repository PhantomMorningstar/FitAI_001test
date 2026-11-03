const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const androidDirectory = path.join(__dirname, '..', 'android');
const readAndroidFile = (...parts) => fs.readFileSync(
  path.join(androidDirectory, ...parts),
  'utf8'
);

test('Android build versions satisfy the Health Connect client requirements', () => {
  const projectBuild = readAndroidFile('build.gradle.kts');
  const appBuild = readAndroidFile('app', 'build.gradle.kts');
  const wrapper = readAndroidFile('gradle', 'wrapper', 'gradle-wrapper.properties');
  const activity = readAndroidFile(
    'app',
    'src',
    'main',
    'java',
    'vn',
    'fitai',
    'healthconnect',
    'MainActivity.kt'
  );
  const manifest = readAndroidFile('app', 'src', 'main', 'AndroidManifest.xml');

  assert.match(projectBuild, /id\("com\.android\.application"\) version "8\.9\.1"/);
  assert.match(appBuild, /compileSdk = 36/);
  assert.match(appBuild, /sourceCompatibility = JavaVersion\.VERSION_17/);
  assert.match(appBuild, /targetCompatibility = JavaVersion\.VERSION_17/);
  assert.match(appBuild, /jvmTarget\.set\(org\.jetbrains\.kotlin\.gradle\.dsl\.JvmTarget\.JVM_17\)/);
  assert.match(appBuild, /androidx\.health\.connect:connect-client:1\.1\.0/);
  assert.match(wrapper, /gradle-8\.11\.1-bin\.zip/);
  assert.match(activity, /private const val HEALTH_CONNECT_PROVIDER_PACKAGE_NAME = "com\.google\.android\.apps\.healthdata"/);
  assert.match(activity, /HealthConnectClient\.getSdkStatus\(this, HEALTH_CONNECT_PROVIDER_PACKAGE_NAME\)/);
  assert.match(manifest, /package android:name="com\.google\.android\.apps\.healthdata"/);
  assert.match(manifest, /android:name="\.ViewPermissionUsageActivity"[\s\S]*?android:permission="android\.permission\.START_VIEW_PERMISSION_USAGE"/);
  assert.match(manifest, /android:name="android\.intent\.action\.VIEW_PERMISSION_USAGE"[\s\S]*?android:name="android\.intent\.category\.HEALTH_PERMISSIONS"/);
  assert.doesNotMatch(activity, /HealthConnectClient\.DEFAULT_PROVIDER_PACKAGE_NAME/);
});

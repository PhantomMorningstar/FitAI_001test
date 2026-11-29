const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ejs = require('ejs');

const pagesDirectory = path.join(__dirname, '..', 'views', 'pages');
const applicationPages = ['index.ejs', 'roadmap.ejs', 'camera.ejs', 'diary.ejs', 'profile.ejs'];

async function render(fileName) {
  return ejs.renderFile(path.join(pagesDirectory, fileName));
}

test('application pages expose language, skip navigation, main content, and an h1', async () => {
  for (const fileName of applicationPages) {
    const html = await render(fileName);
    const skipTarget = html.match(/class="skip-link"[^>]+href="#([^"]+)"/)?.[1];
    assert.match(html, /<html lang="vi">/, `${fileName} language`);
    assert.ok(skipTarget, `${fileName} skip link`);
    assert.match(html, new RegExp(`id="${skipTarget}"`), `${fileName} skip target`);
    assert.match(html, /<h1(?:\s|>)/, `${fileName} primary heading`);
    assert.match(html, /<nav[^>]+aria-label="Điều hướng chính"/, `${fileName} named navigation`);
  }
});

test('interactive icon controls have accessible names', async () => {
  const diary = await render('diary.ejs');
  const index = await render('index.ejs');
  assert.match(diary, /data-days="-1"[^>]+aria-label="Ngày trước"/);
  assert.match(diary, /data-days="1"[^>]+aria-label="Ngày sau"/);
  assert.match(index, /id="settings-toggle-btn"[^>]+aria-label="Mở cài đặt"/);
  assert.doesNotMatch(index, /<div class="allergy-chip"/);
  assert.equal((index.match(/class="allergy-chip"[^>]+aria-pressed="false"/g) || []).length, 6);
});

test('profile data visualizations have text alternatives', async () => {
  const profile = await render('profile.ejs');
  assert.match(profile, /<canvas[^>]+role="img"[^>]+aria-label=/);
  assert.equal((profile.match(/<caption class="visually-hidden">/g) || []).length, 4);
  assert.equal((profile.match(/type="time"[^>]+aria-label=/g) || []).length, 4);
});

test('camera recognition requires an explicit accessible confirmation step', async () => {
  const camera = await render('camera.ejs');
  assert.doesNotMatch(camera, /food-camera-capture|capture-image-btn/);
  assert.match(camera, /id="food-upload"[^>]+accept="image\/jpeg,image\/png,image\/webp,image\/gif"/);
  assert.match(camera, /id="upload-image-btn"[^>]*>[\s\S]*?Chọn ảnh<\/button>/);
  assert.match(camera, /id="vision-confidence"[^>]+role="status"/);
  assert.match(camera, /id="confirm-food-candidate-btn"[^>]*>Chọn gợi ý và xem dinh dưỡng<\/button>/);
  assert.match(camera, /id="detect-objects-btn"[^>]*>Đếm và định vị vật thể bằng YOLO<\/button>/);
  assert.match(camera, /id="confirm-object-counts"[^>]+type="checkbox"/);
  assert.match(camera, /id="yolo-detection-overlay"[^>]+aria-hidden="true"/);
  assert.match(camera, /id="vision-combined-counts"[^>]+aria-labelledby="vision-combined-counts-title"/);
  assert.match(camera, /id="vision-combined-count-list"/);
  assert.match(camera, /id="continue-without-yolo-btn"[^>]*>Tiếp tục chỉ với Gemini<\/button>/);
});

test('camera sourced nutrition requires explicit serving units and record confirmation', async () => {
  const camera = await render('camera.ejs');
  assert.match(camera, /id="food-serving-grams"[^>]+type="number"[^>]+min="1"[^>]+max="2000"/);
  assert.match(camera, /id="food-serving-unit"[^>]+aria-label="Đơn vị khẩu phần"/);
  assert.match(camera, /id="food-serving-count"[^>]+type="number"[^>]+min="1"[^>]+max="100"/);
  assert.match(camera, /id="food-serving-count"[^>]+aria-describedby="food-serving-count-help"/);
  assert.match(camera, /id="manual-food-nutrition"[^>]+aria-labelledby="manual-food-nutrition-title"/);
  assert.match(camera, /id="manual-food-calories"[^>]+required/);
  assert.match(camera, /id="manual-food-search-online"[^>]+target="_blank"[^>]+rel="noopener noreferrer"/);
  assert.match(camera, /id="manual-food-fiber-field"/);
  assert.match(camera, /id="preview-manual-food-nutrition"[^>]*>Xem lại số liệu đã nhập<\/button>/);
  assert.match(camera, /id="analysis-data-quality"[^>]*>Các giá trị lấy từ bản ghi nguồn/);
  assert.match(camera, /id="confirm-nutrition-estimate"[^>]+type="checkbox"/);
  assert.doesNotMatch(camera, /barcode|UPC\/EAN/i);
});

test('health safety screening is visible in the first onboarding step', async () => {
  const index = await render('index.ejs');
  const firstStep = index.match(/class="quiz-step active"[\s\S]*?class="quiz-step"/)?.[0] || '';
  assert.match(firstStep, /Kiểm tra an toàn trước khi tiếp tục/);
  assert.match(firstStep, /aria-describedby="health-screening-help"/);
  assert.equal((index.match(/id="health-pregnant"/g) || []).length, 1);
});

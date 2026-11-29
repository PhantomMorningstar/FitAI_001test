const test = require('node:test');
const assert = require('node:assert/strict');
const {
  aggregateCounts,
  decodeYoloOutput,
  SCORE_THRESHOLD,
  SUPPORTED_CLASSES
} = require('../public/assets/js/yolo-detection');

function channelsFirstOutput(candidates) {
  const data = new Float32Array(84 * candidates.length);
  candidates.forEach((candidate, index) => {
    data[index] = candidate.x;
    data[candidates.length + index] = candidate.y;
    data[candidates.length * 2 + index] = candidate.width;
    data[candidates.length * 3 + index] = candidate.height;
    data[(candidate.classId + 4) * candidates.length + index] = candidate.confidence;
  });
  return data;
}

test('YOLO postprocessing counts supported food and beverage-container classes, excluding bowls', () => {
  assert.equal(SCORE_THRESHOLD, 0.5);
  const candidates = [
    { x: 100, y: 120, width: 80, height: 100, classId: 46, confidence: 0.9 },
    { x: 102, y: 122, width: 80, height: 100, classId: 46, confidence: 0.8 },
    { x: 300, y: 200, width: 60, height: 60, classId: 45, confidence: 0.95 },
    { x: 360, y: 200, width: 60, height: 60, classId: 41, confidence: 0.9 },
    { x: 420, y: 200, width: 60, height: 60, classId: 39, confidence: 0.9 },
    { x: 500, y: 200, width: 60, height: 60, classId: 40, confidence: 0.9 },
    { x: 440, y: 250, width: 100, height: 100, classId: 48, confidence: 0.3 },
    { x: 540, y: 250, width: 80, height: 80, classId: 53, confidence: 0.49 },
    { x: 620, y: 20, width: 80, height: 80, classId: 41, confidence: 0.9 },
    { x: 500, y: 500, width: 80, height: 80, classId: 0, confidence: 0.99 }
  ];
  const boxes = decodeYoloOutput(
    channelsFirstOutput(candidates),
    [1, 84, candidates.length],
    { width: 640, height: 640 },
    { scale: 1, padX: 0, padY: 0 }
  );

  assert.equal(boxes.length, 4);
  assert.deepEqual(aggregateCounts(boxes), [
    { classId: 39, label: 'bottle', count: 1 },
    { classId: 40, label: 'wine glass', count: 1 },
    { classId: 41, label: 'cup', count: 1 },
    { classId: 46, label: 'banana', count: 1 }
  ]);
});

test('YOLO postprocessing maps letterboxed boxes back to the original image', () => {
  const data = channelsFirstOutput([
    { x: 320, y: 320, width: 100, height: 100, classId: 46, confidence: 0.7 }
  ]);
  const boxes = decodeYoloOutput(
    data,
    [1, 84, 1],
    { width: 640, height: 320 },
    { scale: 1, padX: 0, padY: 160 }
  );

  assert.equal(boxes.length, 1);
  assert.deepEqual([boxes[0].x1, boxes[0].y1, boxes[0].x2, boxes[0].y2], [270, 110, 370, 210]);
});

test('YOLO postprocessing rejects detections clipped by image boundaries', () => {
  const data = channelsFirstOutput([
    { x: 40, y: 100, width: 100, height: 80, classId: 46, confidence: 0.9 },
    { x: 100, y: 5, width: 80, height: 10, classId: 46, confidence: 0.85 },
    { x: 100, y: 100, width: 80, height: 80, classId: 46, confidence: 0.8 }
  ]);
  const boxes = decodeYoloOutput(
    data,
    [1, 84, 3],
    { width: 640, height: 640 },
    { scale: 1, padX: 0, padY: 0 }
  );

  assert.equal(boxes.length, 1);
  assert.deepEqual([boxes[0].x1, boxes[0].y1, boxes[0].x2, boxes[0].y2], [60, 60, 140, 140]);
});

test('YOLO postprocessing rejects unexpected model output shapes', () => {
  assert.throws(() => decodeYoloOutput(
    new Float32Array(1),
    [1, 3, 5],
    { width: 640, height: 640 },
    { scale: 1, padX: 0, padY: 0 }
  ), /không có 80 nhãn COCO/);
  assert.equal(SUPPORTED_CLASSES.get(46), 'banana');
  assert.equal(SUPPORTED_CLASSES.get(39), 'bottle');
  assert.equal(SUPPORTED_CLASSES.get(40), 'wine glass');
  assert.equal(SUPPORTED_CLASSES.get(41), 'cup');
  assert.equal(SUPPORTED_CLASSES.has(45), false);
  assert.equal(SUPPORTED_CLASSES.has(0), false);
});

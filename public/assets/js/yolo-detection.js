(function exposeYoloDetection(root) {
    const INPUT_SIZE = 640;
    const SCORE_THRESHOLD = 0.5;
    const IOU_THRESHOLD = 0.45;
    const EDGE_MARGIN_RATIO = 0.02;
    const MODEL_CACHE_NAME = 'fitai-yolo-model-v1';
    const MODEL_URL = 'https://huggingface.co/salim4n/yolov8n-detect-onnx/resolve/98100409491fa67f62a2e780a4efe485b86dfd0b/yolov8n-onnx-web/yolov8n.onnx';
    const MODEL_SHA256 = '162ec5e9d2886fc411e4b81811c731e81a72c8f85571de1e0ab040833d92d4f2';
    const RUNTIME_URL = '/vendor/onnxruntime-web/ort.min.js';
    const SUPPORTED_CLASSES = new Map([
        [39, 'bottle'],
        [40, 'wine glass'],
        [41, 'cup'],
        [46, 'banana'],
        [47, 'apple'],
        [48, 'sandwich'],
        [49, 'orange'],
        [50, 'broccoli'],
        [51, 'carrot'],
        [52, 'hot dog'],
        [53, 'pizza'],
        [54, 'donut'],
        [55, 'cake']
    ]);

    let runtimePromise;
    let sessionPromise;

    function loadRuntime() {
        if (root.ort) return Promise.resolve(root.ort);
        if (runtimePromise) return runtimePromise;
        runtimePromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = RUNTIME_URL;
            script.async = true;
            script.onload = () => root.ort
                ? resolve(root.ort)
                : reject(new Error('Không tải được thư viện YOLO trên trình duyệt.'));
            script.onerror = () => reject(new Error('Không tải được ONNX Runtime. Hãy tải lại trang hoặc kiểm tra cài đặt máy chủ.'));
            document.head.append(script);
        }).catch((error) => {
            runtimePromise = null;
            throw error;
        });
        return runtimePromise;
    }

    async function verifyModel(bytes) {
        if (bytes.byteLength < 1_000_000 || bytes.byteLength > 30 * 1024 * 1024) {
            throw new Error('Tệp model YOLO có kích thước không hợp lệ.');
        }
        if (!root.crypto?.subtle) {
            throw new Error('Trình duyệt cần HTTPS hoặc localhost để xác minh model YOLO an toàn.');
        }
        const digest = await root.crypto.subtle.digest('SHA-256', bytes);
        const actualHash = [...new Uint8Array(digest)]
            .map((byte) => byte.toString(16).padStart(2, '0'))
            .join('');
        if (actualHash !== MODEL_SHA256) {
            throw new Error('Model YOLO tải về không khớp chữ ký kiểm tra. Hãy thử lại sau.');
        }
        return bytes;
    }

    async function loadModelBytes(onStatus) {
        let cache;
        if ('caches' in root) {
            try {
                cache = await root.caches.open(MODEL_CACHE_NAME);
                const cachedResponse = await cache.match(MODEL_URL);
                if (cachedResponse) {
                    onStatus?.('Đang mở model YOLO đã lưu trên thiết bị...');
                    return verifyModel(await cachedResponse.arrayBuffer());
                }
            } catch {
                cache = null;
                onStatus?.('Bộ nhớ cache không khả dụng; model YOLO sẽ được tải lại ở lần dùng sau.');
            }
        }

        onStatus?.('Đang tải model YOLO lần đầu (khoảng 13 MB; cần tải thêm runtime)...');
        const response = await fetch(MODEL_URL, { mode: 'cors', credentials: 'omit' });
        if (!response.ok) throw new Error(`Không tải được model YOLO (HTTP ${response.status}).`);
        const bytes = await verifyModel(await response.arrayBuffer());
        if (cache) {
            try {
                await cache.put(MODEL_URL, new Response(bytes.slice(0), {
                    headers: { 'Content-Type': 'application/octet-stream' }
                }));
            } catch {
                onStatus?.('Model đã tải; trình duyệt không thể lưu cache nên lần sau có thể cần tải lại.');
            }
        }
        return bytes;
    }

    async function loadSession(onStatus) {
        if (sessionPromise) return sessionPromise;
        sessionPromise = (async () => {
            const ort = await loadRuntime();
            ort.env.wasm.wasmPaths = '/vendor/onnxruntime-web/';
            ort.env.wasm.numThreads = 1;
            const bytes = await loadModelBytes(onStatus);
            onStatus?.('Đang khởi tạo model YOLO trên thiết bị...');
            return ort.InferenceSession.create(bytes, {
                executionProviders: ['wasm'],
                graphOptimizationLevel: 'all'
            });
        })().catch((error) => {
            sessionPromise = null;
            throw error;
        });
        return sessionPromise;
    }

    function intersectionOverUnion(left, right) {
        const x1 = Math.max(left.x1, right.x1);
        const y1 = Math.max(left.y1, right.y1);
        const x2 = Math.min(left.x2, right.x2);
        const y2 = Math.min(left.y2, right.y2);
        const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
        const leftArea = (left.x2 - left.x1) * (left.y2 - left.y1);
        const rightArea = (right.x2 - right.x1) * (right.y2 - right.y1);
        const union = leftArea + rightArea - intersection;
        return union > 0 ? intersection / union : 0;
    }

    function suppressOverlappingBoxes(boxes, threshold = IOU_THRESHOLD) {
        const kept = [];
        const classes = new Map();
        boxes.forEach((box) => {
            if (!classes.has(box.classId)) classes.set(box.classId, []);
            classes.get(box.classId).push(box);
        });
        classes.forEach((classBoxes) => {
            classBoxes.sort((left, right) => right.confidence - left.confidence);
            while (classBoxes.length && kept.length < 100) {
                const best = classBoxes.shift();
                kept.push(best);
                for (let index = classBoxes.length - 1; index >= 0; index -= 1) {
                    if (intersectionOverUnion(best, classBoxes[index]) > threshold) classBoxes.splice(index, 1);
                }
            }
        });
        return kept.sort((left, right) => right.confidence - left.confidence).slice(0, 100);
    }

    function decodeYoloOutput(data, dimensions, imageSize, letterbox) {
        if (!Array.isArray(dimensions) || dimensions.length !== 3 || dimensions[0] !== 1) {
            throw new Error('Model YOLO trả về định dạng kết quả không được hỗ trợ.');
        }
        const channelsFirst = dimensions[1] === 84;
        const channelsLast = dimensions[2] === 84;
        if (!channelsFirst && !channelsLast) {
            throw new Error('Model YOLO không có 80 nhãn COCO như cấu hình yêu cầu.');
        }
        const candidateCount = channelsFirst ? dimensions[2] : dimensions[1];
        const readValue = (candidate, channel) =>
            channelsFirst ? data[channel * candidateCount + candidate] : data[candidate * 84 + channel];
        const boxes = [];
        for (let index = 0; index < candidateCount; index += 1) {
            let classId = -1;
            let confidence = SCORE_THRESHOLD;
            for (let channel = 4; channel < 84; channel += 1) {
                const score = readValue(index, channel);
                if (score > confidence) {
                    confidence = score;
                    classId = channel - 4;
                }
            }
            if (!SUPPORTED_CLASSES.has(classId)) continue;
            const centerX = readValue(index, 0);
            const centerY = readValue(index, 1);
            const width = readValue(index, 2);
            const height = readValue(index, 3);
            const x1 = (centerX - width / 2 - letterbox.padX) / letterbox.scale;
            const y1 = (centerY - height / 2 - letterbox.padY) / letterbox.scale;
            const x2 = (centerX + width / 2 - letterbox.padX) / letterbox.scale;
            const y2 = (centerY + height / 2 - letterbox.padY) / letterbox.scale;
            const edgeMarginX = imageSize.width * EDGE_MARGIN_RATIO;
            const edgeMarginY = imageSize.height * EDGE_MARGIN_RATIO;
            if (x1 <= edgeMarginX || y1 <= edgeMarginY
                || x2 >= imageSize.width - edgeMarginX || y2 >= imageSize.height - edgeMarginY) continue;
            if (x2 <= x1 || y2 <= y1) continue;
            boxes.push({ classId, label: SUPPORTED_CLASSES.get(classId), confidence, x1, y1, x2, y2 });
        }
        return suppressOverlappingBoxes(boxes);
    }

    function aggregateCounts(boxes) {
        const counts = new Map();
        boxes.forEach((box) => counts.set(box.classId, (counts.get(box.classId) || 0) + 1));
        return [...counts.entries()]
            .sort(([left], [right]) => left - right)
            .map(([classId, count]) => ({ classId, label: SUPPORTED_CLASSES.get(classId), count }));
    }

    async function detectObjects(image, onStatus) {
        if (!image?.naturalWidth || !image?.naturalHeight) {
            throw new Error('Ảnh chưa sẵn sàng để YOLO phân tích.');
        }
        const session = await loadSession(onStatus);
        const scale = Math.min(INPUT_SIZE / image.naturalWidth, INPUT_SIZE / image.naturalHeight);
        const width = Math.round(image.naturalWidth * scale);
        const height = Math.round(image.naturalHeight * scale);
        const padX = Math.floor((INPUT_SIZE - width) / 2);
        const padY = Math.floor((INPUT_SIZE - height) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = INPUT_SIZE;
        canvas.height = INPUT_SIZE;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Không thể chuẩn hóa ảnh cho YOLO trên trình duyệt này.');
        context.fillStyle = 'rgb(114, 114, 114)';
        context.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
        context.drawImage(image, padX, padY, width, height);
        const pixels = context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
        const tensorData = new Float32Array(3 * INPUT_SIZE * INPUT_SIZE);
        const planeSize = INPUT_SIZE * INPUT_SIZE;
        for (let pixel = 0; pixel < planeSize; pixel += 1) {
            tensorData[pixel] = pixels[pixel * 4] / 255;
            tensorData[planeSize + pixel] = pixels[pixel * 4 + 1] / 255;
            tensorData[planeSize * 2 + pixel] = pixels[pixel * 4 + 2] / 255;
        }
        const ort = root.ort;
        const tensor = new ort.Tensor('float32', tensorData, [1, 3, INPUT_SIZE, INPUT_SIZE]);
        const results = await session.run({ [session.inputNames[0]]: tensor });
        const output = results[session.outputNames[0]];
        if (!output) throw new Error('Model YOLO không trả về kết quả nhận diện.');
        const boxes = decodeYoloOutput(output.data, output.dims, {
            width: image.naturalWidth,
            height: image.naturalHeight
        }, { scale, padX, padY });
        return { boxes, counts: aggregateCounts(boxes) };
    }

    function drawDetections(canvas, image, boxes, translate = (value) => value) {
        if (!canvas || !image?.naturalWidth || !image?.naturalHeight) return;
        const bounds = image.getBoundingClientRect();
        const pixelRatio = root.devicePixelRatio || 1;
        canvas.width = Math.round(bounds.width * pixelRatio);
        canvas.height = Math.round(bounds.height * pixelRatio);
        canvas.style.width = `${bounds.width}px`;
        canvas.style.height = `${bounds.height}px`;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.scale(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
        context.lineWidth = Math.max(2, image.naturalWidth / 300);
        context.font = `${Math.max(14, image.naturalWidth / 28)}px sans-serif`;
        boxes.forEach((box) => {
            context.strokeStyle = '#12a86b';
            context.fillStyle = '#12a86b';
            context.strokeRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
            const text = `${translate(box.label)} ${Math.round(box.confidence * 100)}%`;
            const textHeight = Math.max(20, image.naturalWidth / 24);
            const textWidth = context.measureText(text).width + 12;
            context.fillRect(box.x1, Math.max(0, box.y1 - textHeight), textWidth, textHeight);
            context.fillStyle = '#fff';
            context.fillText(text, box.x1 + 6, Math.max(textHeight - 4, box.y1 - 5));
        });
    }

    const api = {
        INPUT_SIZE,
        MODEL_URL,
        SUPPORTED_CLASSES,
        SCORE_THRESHOLD,
        aggregateCounts,
        decodeYoloOutput,
        detectObjects,
        drawDetections
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.FitAIYoloDetector = api;
}(typeof window !== 'undefined' ? window : globalThis));

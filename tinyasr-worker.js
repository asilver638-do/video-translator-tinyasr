/* TinyASR WebAssembly bridge. Upstream: https://github.com/dkaraush/tinyasr (GPL-3.0-or-later). */
const MODEL_BASE = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/";
const MODEL_CACHE = "jisr-tinyasr-models-v1";
let api = null;
let modelPtr = 0;
let modelFile = "";
let vadBytes = null;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

function bytesAt(ptr, len) { return new Uint8Array(api.memory.buffer, ptr, len); }
function readCString(ptr) {
  if (!ptr) return "";
  const mem = new Uint8Array(api.memory.buffer);
  let end = ptr;
  while (mem[end]) end++;
  return decoder.decode(mem.subarray(ptr, end));
}
function putBytes(bytes) {
  const ptr = api.tinyasr_alloc(bytes.length);
  bytesAt(ptr, bytes.length).set(bytes);
  return [ptr, bytes.length];
}
function freeBytes(pair) { api.tinyasr_dealloc(pair[0], pair[1]); }
function putString(text) { return putBytes(encoder.encode(text + "\0")); }
async function unpack(buffer) {
  const data = new Uint8Array(buffer);
  if (data[0] !== 0x1f || data[1] !== 0x8b) return buffer;
  if (typeof DecompressionStream !== "function") {
    throw new Error("متصفحك لا يدعم فك ضغط النموذج؛ جرّب Chrome أو Edge حديثًا.");
  }
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
async function fetchModel(name) {
  const url = MODEL_BASE + name + ".gz";
  let cache = null;
  try {
    cache = await caches.open(MODEL_CACHE);
    const saved = await cache.match(url);
    if (saved) {
      postMessage({ type: "status", text: "استخدام نموذج اللغة المحفوظ على هذا الجهاز…" });
      return unpack(await saved.arrayBuffer());
    }
  } catch (error) {
    console.warn("TinyASR model cache unavailable:", error);
  }
  postMessage({ type: "status", text: "تنزيل نموذج اللغة لأول مرة… سيُحفظ على الجهاز لإعادة استخدامه لاحقًا." });
  const response = await fetch(url);
  if (!response.ok) throw new Error("تعذر تنزيل نموذج اللغة (HTTP " + response.status + ").");
  if (cache) {
    try { await cache.put(url, response.clone()); }
    catch (error) { console.warn("Could not persist TinyASR model:", error); }
  }
  return unpack(await response.arrayBuffer());
}
async function loadModel(file) {
  if (modelPtr && modelFile === file) return;
  postMessage({ type: "status", text: "تحميل حزمة TinyASR للغة المختارة… (نحو 30–38 ميغابايت، أول مرة فقط)" });
  const [asrBuffer, vadBuffer] = await Promise.all([
    fetchModel(file),
    vadBytes ? Promise.resolve(vadBytes) : fetchModel("silero_vad.onnx"),
  ]);
  const asr = putBytes(new Uint8Array(asrBuffer));
  const vad = putBytes(new Uint8Array(vadBuffer));
  const err = api.tinyasr_alloc(512);
  bytesAt(err, 512).fill(0);
  const next = api.tinyasr_load(asr[0], asr[1], vad[0], vad[1], err, 512);
  const message = readCString(err);
  freeBytes(asr); freeBytes(vad); api.tinyasr_dealloc(err, 512);
  if (!next) throw new Error(message || "تعذر تحميل نموذج TinyASR.");
  if (modelPtr) api.tinyasr_free(modelPtr);
  modelPtr = next;
  modelFile = file;
  vadBytes = new Uint8Array(vadBuffer);
}
function drain(fileHandle, allWords) {
  for (let ptr; (ptr = api.tinyasr_file_next(fileHandle));) {
    const words = JSON.parse(readCString(ptr));
    if (Array.isArray(words)) allWords.push(...words);
  }
}

onmessage = async event => {
  const msg = event.data || {};
  try {
    if (msg.type === "init") {
      const response = await fetch("./assets/tinyasr.wasm");
      if (!response.ok) throw new Error("تعذر تحميل TinyASR WebAssembly.");
      const wasm = await response.arrayBuffer();
      const now = () => performance.now() / 1000;
      api = new WebAssembly.Instance(new WebAssembly.Module(wasm), { env: { now } }).exports;
      postMessage({ type: "ready" });
      return;
    }
    if (msg.type !== "transcribe") return;
    if (!api) throw new Error("لم يكتمل تهيئة TinyASR.");
    await loadModel(msg.file);
    const lang = putString(msg.lang);
    const err = api.tinyasr_alloc(512);
    bytesAt(err, 512).fill(0);
    const handle = api.tinyasr_file_new(modelPtr, lang[0], 4, err, 512);
    const message = readCString(err);
    freeBytes(lang); api.tinyasr_dealloc(err, 512);
    if (!handle) throw new Error(message || "لم يبدأ التفريغ. تحقق من اختيار اللغة.");
    const audio = new Float32Array(msg.audio);
    const totalSeconds = audio.length / 16000;
    const words = [];
    try {
      for (let offset = 0; offset < audio.length; offset += 80000) {
        const chunk = audio.subarray(offset, Math.min(offset + 80000, audio.length));
        const [ptr] = putBytes(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
        api.tinyasr_file_push(handle, ptr, chunk.length);
        api.tinyasr_dealloc(ptr, chunk.byteLength);
        drain(handle, words);
        const done = Math.min(0.99, api.tinyasr_file_position(handle) / totalSeconds);
        postMessage({ type: "progress", done });
      }
      api.tinyasr_file_finish(handle);
      drain(handle, words);
      postMessage({ type: "complete", words, seconds: totalSeconds });
    } finally {
      api.tinyasr_file_free(handle);
    }
  } catch (error) {
    postMessage({ type: "error", text: error && error.message ? error.message : String(error) });
  }
};

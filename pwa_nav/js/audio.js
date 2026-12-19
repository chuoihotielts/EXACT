/**
 * Âm thanh cảnh báo & giọng đọc tiếng Việt nữ tự nhiên, tối ưu Safari iPhone:
 * - Tự quét speechSynthesis.getVoices() + lắng nghe voiceschanged (iOS chỉ trả giọng sau lần đầu)
 * - Ưu tiên giọng NỮ vi-VN (iOS "Linh", Google "Tiếng Việt", Microsoft "An"...), ưu tiên localService để offline ổn định
 * - Hàng đợi ưu tiên: cảnh báo nguy hiểm (1) luôn đè lên chỉ dẫn rẽ (5); mục thấp hơn không làm mất cảnh báo
 * - Chuẩn hóa văn bản kiểu người Việt nói: QL1A -> "Quốc lộ 1A", km/h -> "cây số giờ", Đ. -> "Đường"...
 * - unlock() gọi trong thao tác chạm đầu tiên; visibilitychange tự resume sau khi quay lại từ app Xanh SM/Be/Grab
 */

const VOICE_URI_KEY = "exact_voice_uri";
const VOICE_RATE_KEY = "exact_voice_rate";
const VOICE_PITCH_KEY = "exact_voice_pitch";
const VOICE_VOLUME_KEY = "exact_voice_volume";
const READ_STREETS_KEY = "exact_voice_read_streets";

export const SPEAK_PRIORITY = {
  CRITICAL: 1,
  HIGH: 2,
  MEDIUM: 3,
  LOW: 4,
  INFO: 5,
};

const FEMALE_HINTS = ["linh", "female", "nữ", "nu ", "hanh", "hạnh", "thu", "mai anh", "google tiếng việt", "google tieng viet", "microsoft an", "an (vietnamese", "vietnamese female", "vy", "trinh"];
const MALE_HINTS = ["nam ", "male", "quốc", "quoc", "minh", "hùng", "hung", "đức", "duc", "vietnamese male"];

const ABBREV_RULES = [
  [/\bTP\s*\.?\s*HCM\b|\bTPHCM\b/gi, "Thành phố Hồ Chí Minh"],
  [/\bTP\s*\./gi, "Thành phố "],
  [/\bQL\s*\.?\s*(\d+[A-Za-z]?)/gi, "Quốc lộ $1"],
  [/\bTL\s*\.?\s*(\d+[A-Za-z]?)/gi, "Tỉnh lộ $1"],
  [/\bĐT\s*\.?\s*(\d+[A-Za-z]?)/gi, "Đường tỉnh $1"],
  [/\bQ\s*\.\s*(\d+)/gi, "Quận $1"],
  [/\bP\s*\.\s*(\d+)/gi, "Phường $1"],
  [/\bKP\s*\.?\s*(\d+)/gi, "Khu phố $1"],
  [/\bKDC\b/gi, "Khu dân cư"],
  [/\bKCN\b/gi, "Khu công nghiệp"],
  [/\bĐ\s*\.\s*(?=[A-ZĐÂÊÔƠƯ])/gi, "Đường "],
  [/\bĐường\s+Đường\b/gi, "Đường"],
];

function normalizeSpeech(text) {
  let s = String(text || "");
  if (!s) return "";
  s = s.replace(/km\/h|kmh|k\/h/gi, "cây số giờ");
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*km\b/gi, (_, n) => {
    const v = Number(String(n).replace(",", "."));
    const txt = Number.isInteger(v) ? String(v) : String(v).replace(".", " phẩy ");
    return `${txt} cây số`;
  });
  s = s.replace(/(\d)\s*m\b(?!\w)/gi, "$1 mét");
  for (const [re, to] of ABBREV_RULES) s = s.replace(re, to);
  s = s.replace(/->/g, " đến ");
  s = s.replace(/[•|]/g, ", ");
  s = s.replace(/\s*[-–—]\s*/g, ", ");
  s = s.replace(/[()]/g, ", ");
  s = s.replace(/[×x]\s*(?=\d)/g, " giao ");
  s = s.replace(/\/\s*/g, ", ");
  s = s.replace(/[^\p{L}\p{N},.!?%:+\s]/gu, " ");
  s = s.replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/,\s*,/g, ",").trim();
  s = s.replace(/^,|,$/g, "");
  s = s.replace(/,/g, ", ");
  return s;
}

function voiceScore(v) {
  const lang = String(v?.lang || "").toLowerCase();
  if (!lang.startsWith("vi")) return -1;
  const name = String(v?.name || "").toLowerCase();
  let score = 50;
  if (FEMALE_HINTS.some((h) => name.includes(h))) score += 35;
  if (MALE_HINTS.some((h) => name.includes(h))) score -= 45;
  if (name.includes("google")) score += 12;
  if (name.includes("apple") || name.includes("siri")) score += 8;
  if (v.localService) score += 6;
  if (v.default) score += 3;
  return score;
}

export class AudioFeedback {
  constructor() {
    this.ctx = null;
    this.beepEnabled = true;
    this.voiceEnabled = true;
    this.readStreetNames = localStorage.getItem(READ_STREETS_KEY) !== "0";
    this.rate = this._readNumber(VOICE_RATE_KEY, 0.95, 0.7, 1.3);
    this.pitch = this._readNumber(VOICE_PITCH_KEY, 1.02, 0.6, 1.6);
    this.volume = this._readNumber(VOICE_VOLUME_KEY, 1.0, 0.3, 1.0);
    this.voices = [];
    this.voice = null;
    this.queue = [];
    this.speaking = false;
    this.current = null;
    this._utter = null;
    this._guardTimer = null;
    this.recent = new Map();
    this.onVoicesChanged = null;

    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    this._loadVoices();
    const synth = window.speechSynthesis;
    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", () => this._loadVoices());
    } else {
      synth.onvoiceschanged = () => this._loadVoices();
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      this.unlock();
      if (this.speaking && !window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
        this._finishCurrent(false);
      } else {
        this._pump();
      }
    });
    document.addEventListener("pagehide", () => {
      this._clearGuard();
      window.speechSynthesis.cancel();
      this.speaking = false;
      this.current = null;
    });
    document.addEventListener("pageshow", () => {
      this.unlock();
      this._pump();
    });
  }

  _readNumber(key, fallback, min, max) {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  }

  _loadVoices() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const all = window.speechSynthesis.getVoices() || [];
    this.voices = all.filter((v) => String(v?.lang || "").toLowerCase().startsWith("vi"));
    this.voice = this._pickVoice();
    if (this.onVoicesChanged) this.onVoicesChanged(this);
  }

  _pickVoice() {
    if (!this.voices.length) return null;
    const savedUri = localStorage.getItem(VOICE_URI_KEY) || "";
    const saved = this.voices.find((v) => v.voiceURI === savedUri);
    if (saved) return saved;
    let best = null;
    let bestScore = -1;
    for (const v of this.voices) {
      const sc = voiceScore(v);
      if (sc > bestScore) {
        best = v;
        bestScore = sc;
      }
    }
    return best;
  }

  listVietnameseVoices() {
    return [...this.voices].sort((a, b) => voiceScore(b) - voiceScore(a));
  }

  getVoiceURI() {
    return this.voice?.voiceURI || "";
  }

  setVoice(uri) {
    if (uri) {
      const hit = this.voices.find((v) => v.voiceURI === uri);
      if (hit) this.voice = hit;
      localStorage.setItem(VOICE_URI_KEY, uri);
    } else {
      localStorage.removeItem(VOICE_URI_KEY);
      this.voice = this._pickVoice();
    }
  }

  setRate(rate) {
    this.rate = Math.max(0.7, Math.min(1.3, Number(rate) || 0.95));
    localStorage.setItem(VOICE_RATE_KEY, String(this.rate));
  }

  setPitch(pitch) {
    this.pitch = Math.max(0.6, Math.min(1.6, Number(pitch) || 1.02));
    localStorage.setItem(VOICE_PITCH_KEY, String(this.pitch));
  }

  setVolume(vol) {
    this.volume = Math.max(0.3, Math.min(1.0, Number(vol) || 1.0));
    localStorage.setItem(VOICE_VOLUME_KEY, String(this.volume));
  }

  setReadStreetNames(enable) {
    this.readStreetNames = Boolean(enable);
    localStorage.setItem(READ_STREETS_KEY, this.readStreetNames ? "1" : "0");
  }

  unlock() {
    if (typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && !this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if ("speechSynthesis" in window) {
      // Safari iOS cần một lượt "chạm" vào speechSynthesis trong user gesture mới cho phép phát sau đó
      try {
        if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
          const u = new SpeechSynthesisUtterance(" ");
          u.volume = 0;
          u.rate = 2;
          window.speechSynthesis.speak(u);
          setTimeout(() => {
            if (this.speaking || this.queue.length) return;
            try {
              window.speechSynthesis.cancel();
            } catch {
              // Ignore
            }
          }, 60);
        }
      } catch {
        // Ignore
      }
    }
  }

  setBeepEnabled(enabled) {
    this.beepEnabled = Boolean(enabled);
  }

  setVoiceEnabled(enabled) {
    this.voiceEnabled = Boolean(enabled);
    if (!this.voiceEnabled) this.stopSpeech();
  }

  playBeep(urgent = false) {
    if (!this.beepEnabled) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const pulses = urgent ? [0, 0.16, 0.32] : [0];
    const freq = urgent ? 1320 : 880;

    for (const offset of pulses) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = urgent ? "square" : "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.22, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    }
  }

  /**
   * Đưa câu đọc vào hàng đợi ưu tiên.
   * @param {string} text
   * @param {string} dedupKey khóa chống lặp
   * @param {number} cooldownMs khoảng cách tối thiểu giữa 2 lần cùng khóa
   * @param {number} priority 1 (khẩn cấp) .. 5 (chỉ dẫn thường)
   */
  speak(text, dedupKey = text, cooldownMs = 6000, priority = SPEAK_PRIORITY.INFO) {
    if (!this.voiceEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return false;
    }
    const normalized = normalizeSpeech(text);
    if (!normalized) return false;

    const now = Date.now();
    const last = this.recent.get(dedupKey) || 0;
    if (last && now - last < cooldownMs) return false;
    this.recent.set(dedupKey, now);
    if (this.recent.size > 80) {
      const firstKey = this.recent.keys().next().value;
      this.recent.delete(firstKey);
    }

    const item = { text: normalized, key: dedupKey, priority, ts: now };
    if (this.speaking && this.current && priority < this.current.priority) {
      const preempted = this.current;
      this._finishCurrent(false);
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
      this.queue.push({ ...preempted, preempted: true });
    }

    this.queue.push(item);
    this.queue.sort((a, b) => a.priority - b.priority || a.ts - b.ts);
    while (this.queue.length > 8) {
      this.queue.pop();
    }
    this._pump();
    return true;
  }

  stopSpeech(clearQueue = true) {
    if (clearQueue) this.queue = [];
    this._clearGuard();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.speaking = false;
    this.current = null;
    this._utter = null;
  }

  _clearGuard() {
    if (this._guardTimer) {
      clearTimeout(this._guardTimer);
      this._guardTimer = null;
    }
  }

  _finishCurrent(synthCancel = true) {
    this._clearGuard();
    if (synthCancel && typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.speaking = false;
    this.current = null;
    this._utter = null;
    setTimeout(() => this._pump(), 180);
  }

  _pump() {
    if (this.speaking || !this.queue.length) return;
    if (!this.voiceEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.queue = [];
      return;
    }
    if (!this.voice) this._loadVoices();
    const item = this.queue.shift();
    this._start(item);
  }

  _start(item) {
    const synth = window.speechSynthesis;
    this.speaking = true;
    this.current = item;
    const utter = new SpeechSynthesisUtterance(item.text);
    utter.lang = "vi-VN";
    if (this.voice) utter.voice = this.voice;
    utter.rate = this.rate;
    utter.pitch = this.pitch;
    utter.volume = this.volume;
    this._utter = utter;

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      this._finishCurrent(false);
    };
    utter.onend = finish;
    utter.onerror = finish;

    try {
      if (synth.paused) synth.resume();
    } catch {
      // Ignore
    }
    try {
      synth.speak(utter);
    } catch {
      finish();
      return;
    }

    const estMs = 1500 + item.text.length * 95;
    this._clearGuard();
    this._guardTimer = setTimeout(() => {
      if (this.current === item) this._finishCurrent(true);
    }, estMs);
  }
}

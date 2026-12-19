/**
 * ExactWsClient — Kết nối WebSocket tự phục hồi (5-10 Hz) + Screen Wake Lock API
 * Khi tài xế chuyển sang app Xanh SM nhận cuốc rồi quay lại Safari, visibilitychange tự
 * xin lại Wake Lock và reconnect ngay (< 1 giây).
 */
export class ExactWsClient {
  constructor(onStatusChange, onMessage) {
    this.ws = null;
    const defaultHost = typeof location !== "undefined" && location.hostname ? location.hostname : "localhost";
    const defaultProto = typeof location !== "undefined" && location.protocol === "https:" ? "wss" : "ws";
    const defaultUrl = `${defaultProto}://${defaultHost}:8765`;

    this.url = (typeof localStorage !== "undefined" && localStorage.getItem("exact_ws_url")) || defaultUrl;
    this.onStatusChange = onStatusChange || (() => {});
    this.onMessage = onMessage || (() => {});
    this.reconnectTimer = null;
    this.wakeLock = null;
    this.manualDisconnect = false;
    this.wakeLockEnabled = true;

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
          if (this.wakeLockEnabled) this.keepScreenAwake();
          if (!this.manualDisconnect && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => this.connect(), 250);
          }
        }
      });
    }
  }

  setWakeLockEnabled(enabled) {
    this.wakeLockEnabled = Boolean(enabled);
    if (!this.wakeLockEnabled && this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    } else if (this.wakeLockEnabled) {
      this.keepScreenAwake();
    }
  }

  async keepScreenAwake() {
    if (!this.wakeLockEnabled) return false;
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
      try {
        this.wakeLock = await navigator.wakeLock.request("screen");
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  connect(customUrl) {
    if (customUrl) {
      this.url = customUrl.trim();
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("exact_ws_url", this.url);
      }
    }
    this.manualDisconnect = false;
    clearTimeout(this.reconnectTimer);

    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Ignore close errors
      }
    }

    this.onStatusChange("connecting", this.url);
    try {
      this.ws = new WebSocket(this.url);
    } catch (err) {
      this.onStatusChange("blocked", err.message || this.url);
      return;
    }

    this.ws.onopen = () => {
      this.onStatusChange("connected", this.url);
      this.keepScreenAwake();
    };

    this.ws.onmessage = (evt) => {
      this.onMessage(evt.data);
    };

    this.ws.onclose = () => {
      this.onStatusChange("disconnected", this.url);
      if (!this.manualDisconnect) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), 800);
      }
    };

    this.ws.onerror = () => {
      try {
        this.ws?.close();
      } catch {
        // Ignore
      }
    };
  }

  disconnect() {
    this.manualDisconnect = true;
    clearTimeout(this.reconnectTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.onStatusChange("disconnected", this.url);
  }

  isConnected() {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  /* Gọi trong vòng lặp GPS hoặc Sim Mode (mỗi 150-200ms) */
  sendTelemetry(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }
}

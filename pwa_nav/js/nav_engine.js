/**
 * Bộ điều phối dẫn đường 5-10 Hz (GPS Thật + Sim Mode), tích hợp lõi Duy Quang:
 * - Snap-to-route chiếu lên đoạn tuyến & tính khoảng cách còn lại chính xác
 * - Phát hiện lệch tuyến (40m chuẩn / 25m hẻm TP.HCM liên tục 3 giây) + Test lệch tuyến [O]
 * - Auto-Zoom theo tốc độ (z15-17, hysteresis 3 km/h, giữ 5s, tạm dừng 30s khi chỉnh tay)
 * - Đóng gói & đẩy tuyến nhị phân RTE1 (CRC32) qua WebSocket + Ghi log hành trình CSV
 */
import { calcBearingDeg, fastDistM } from "./alerts_engine.js";
import { LiveRoadInfoClient, evaluateRoadSafety } from "./road_info.js";
import { HCMC_DEFAULT_ORIGIN, stripVietnameseAccents } from "./routing.js";
import { encodeRte1 } from "./rte1_encoder.js";

const AUTOZOOM_Z = [15, 16, 17];
const AUTOZOOM_BOUND_KMH = [45, 20];
const AUTOZOOM_HYST_KMH = 3.0;
const AUTOZOOM_HOLD_MS = 5000;
const AUTOZOOM_MANUAL_MS = 30000;
const OFF_ROUTE_HOLD_MS = 3000;
const ARRIVE_M = 30;
const MAX_TRIP_LOG_ROWS = 10000;

export class NavEngine {
  constructor({ alertsEngine, wsClient, audio, onStateUpdate, onAutoZoom, onOffRoute, onError }) {
    this.alertsEngine = alertsEngine;
    this.wsClient = wsClient;
    this.audio = audio;
    this.onStateUpdate = onStateUpdate || (() => {});
    this.onAutoZoom = onAutoZoom || (() => {});
    this.onOffRoute = onOffRoute || (() => {});
    this.onError = onError || (() => {});

    this.mode = "idle"; // idle | gps | sim
    this.route = null;
    this.routeCumM = [];
    this.routeMeta = { destName: "", crc32: 0, rte1Bytes: null, rte1Base64: "" };
    this.simSpeedKmh = 48;
    this.asciiWsStrings = true;
    this.offRouteThresholdM = 40; // 40m chuẩn hoặc 25m cho hẻm/đường song hành TP.HCM
    this.autoZoomEnabled = true;

    this.pose = {
      lat: HCMC_DEFAULT_ORIGIN.lat,
      lon: HCMC_DEFAULT_ORIGIN.lon,
      speedKmh: 0,
      heading: 0,
      accuracyM: 0,
    };

    this.userLocation = null; // { lat, lon, accuracyM, heading, speedKmh, ts }
    this.trackingEnabled = false;
    this.trackWatchId = null;
    this.localOnewaySegments = [];
    this.roadInfoClient = new LiveRoadInfoClient();
    this.forceTestWrongWayUntilMs = 0;
    this.lastWrongWayVoiceMs = 0;

    this.simState = {
      segIdx: 0,
      segProgressM: 0,
      traveledM: 0,
      tickTimer: null,
      lastTickMs: 0,
      testOffRouteUntilMs: 0,
    };

    this.snapSeg = 0;
    this.offSinceMs = 0;
    this.lastRerouteTriggerMs = 0;

    this.zoomState = {
      currentZoom: 16,
      pendingZoom: -1,
      pendingSinceMs: 0,
      manualUntilMs: 0,
    };

    this.gpsWatchId = null;
    this.gpsPrev = null;
    this.gpsEmitTimer = null;
    this.lastAlertKey = "";
    this.lastTurnAnnounced = -1;
    this.tripLog = [];
    this.lastLogMs = 0;
  }

  setSimSpeed(kmh) {
    this.simSpeedKmh = Math.max(15, Math.min(90, Number(kmh) || 48));
  }

  setAsciiWsStrings(enable) {
    this.asciiWsStrings = Boolean(enable);
  }

  setOffRouteThreshold(meters) {
    this.offRouteThresholdM = Math.max(15, Math.min(80, Number(meters) || 40));
  }

  setAutoZoomEnabled(enable) {
    this.autoZoomEnabled = Boolean(enable);
  }

  setLocalOnewaySegments(segments) {
    this.localOnewaySegments = Array.isArray(segments) ? segments : [];
  }

  triggerTestWrongWay(durationMs = 5000) {
    this.forceTestWrongWayUntilMs = Date.now() + durationMs;
    this.emitFrame();
  }

  _canUseGeolocation() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      return { ok: false, reason: "Trình duyệt này không hỗ trợ định vị GPS." };
    }
    if (
      typeof window !== "undefined" &&
      !window.isSecureContext &&
      location.hostname !== "localhost" &&
      location.hostname !== "127.0.0.1"
    ) {
      return {
        ok: false,
        reason:
          "Safari iOS yêu cầu HTTPS để cấp quyền vị trí GPS. Hãy mở qua HTTPS (Cloudflare Tunnel/Vercel/Netlify) hoặc dùng chế độ Chạy thử (Sim).",
        insecure: true,
      };
    }
    return { ok: true };
  }

  _applyGeoPosition(pos, updateActivePose = true) {
    const { latitude, longitude, speed, heading, accuracy } = pos.coords;
    let computedHeading = this.userLocation?.heading ?? this.pose.heading;
    if (typeof heading === "number" && Number.isFinite(heading) && heading >= 0) {
      computedHeading = heading;
    } else if (this.gpsPrev) {
      const moved = fastDistM(this.gpsPrev.lat, this.gpsPrev.lon, latitude, longitude);
      if (moved >= 3) {
        computedHeading = calcBearingDeg(this.gpsPrev.lat, this.gpsPrev.lon, latitude, longitude);
      }
    }
    const speedKmh =
      typeof speed === "number" && Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : 0;
    const accuracyM = typeof accuracy === "number" && Number.isFinite(accuracy) ? accuracy : 0;

    this.gpsPrev = { lat: latitude, lon: longitude };
    this.userLocation = {
      lat: latitude,
      lon: longitude,
      accuracyM,
      heading: computedHeading,
      speedKmh,
      ts: Date.now(),
    };

    if (updateActivePose && this.mode !== "sim") {
      this.pose.lat = latitude;
      this.pose.lon = longitude;
      this.pose.heading = computedHeading;
      this.pose.speedKmh = speedKmh;
      this.pose.accuracyM = accuracyM;
    }
    return this.userLocation;
  }

  locateOnce() {
    return new Promise((resolve, reject) => {
      const check = this._canUseGeolocation();
      if (!check.ok) {
        reject(Object.assign(new Error(check.reason), { insecure: Boolean(check.insecure) }));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = this._applyGeoPosition(pos, this.mode !== "sim");
          this.roadInfoClient.refreshIfNeeded(loc.lat, loc.lon, 2000).then(() => this.emitFrame());
          this.emitFrame();
          resolve(loc);
        },
        (err) => {
          reject(err);
        },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 12000 }
      );
    });
  }

  startLocationTracking(onUpdate, onError) {
    const check = this._canUseGeolocation();
    if (!check.ok) {
      if (onError) onError(Object.assign(new Error(check.reason), { insecure: Boolean(check.insecure) }));
      return false;
    }
    this.stopLocationTracking();
    this.trackingEnabled = true;
    this.trackWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const loc = this._applyGeoPosition(pos, this.mode !== "sim");
        this.roadInfoClient.refreshIfNeeded(loc.lat, loc.lon, 8000);
        if (this.mode !== "sim") {
          this.emitFrame();
        }
        if (onUpdate) onUpdate(loc);
      },
      (err) => {
        if (err?.code === 1) {
          this.trackingEnabled = false;
        }
        if (onError) onError(err);
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 }
    );
    return true;
  }

  stopLocationTracking() {
    if (this.trackWatchId !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.trackWatchId);
      this.trackWatchId = null;
    }
    this.trackingEnabled = false;
  }

  notifyManualZoom(zoomLevel) {
    if (Number.isFinite(zoomLevel)) {
      this.zoomState.currentZoom = zoomLevel;
    }
    this.zoomState.manualUntilMs = Date.now() + AUTOZOOM_MANUAL_MS;
    this.zoomState.pendingZoom = -1;
  }

  setRoute(route, destName = "") {
    this.route = route;
    this.lastTurnAnnounced = -1;
    this.snapSeg = 0;
    this.offSinceMs = 0;
    this.routeCumM = [];

    if (route?.coords?.length) {
      let acc = 0;
      this.routeCumM.push(0);
      for (let i = 1; i < route.coords.length; i++) {
        acc += fastDistM(
          route.coords[i - 1][0],
          route.coords[i - 1][1],
          route.coords[i][0],
          route.coords[i][1]
        );
        this.routeCumM.push(acc);
      }

      this.pose.lat = route.coords[0][0];
      this.pose.lon = route.coords[0][1];
      if (route.coords.length > 1) {
        this.pose.heading = calcBearingDeg(
          route.coords[0][0],
          route.coords[0][1],
          route.coords[1][0],
          route.coords[1][1]
        );
      }

      try {
        const rte1 = encodeRte1(route);
        this.routeMeta = {
          destName: destName || "Điểm đến",
          crc32: rte1.crc32,
          crcHex: rte1.crcHex,
          sizeBytes: rte1.sizeBytes,
          rte1Bytes: rte1.bytes,
          rte1Base64: rte1.base64,
        };
      } catch {
        this.routeMeta = { destName, crc32: 0, sizeBytes: 0, rte1Bytes: null, rte1Base64: "" };
      }
    }
  }

  pushRte1OverWs() {
    if (!this.routeMeta?.rte1Base64) return false;
    return this.wsClient.sendTelemetry({
      type: "rte1_upload",
      crc32: this.routeMeta.crc32,
      crc_hex: this.routeMeta.crcHex,
      size_bytes: this.routeMeta.sizeBytes,
      dest_name: this.asciiWsStrings
        ? stripVietnameseAccents(this.routeMeta.destName)
        : this.routeMeta.destName,
      base64: this.routeMeta.rte1Base64,
    });
  }

  triggerTestOffRoute(durationMs = 5000) {
    if (this.mode !== "sim" || !this.route) {
      this.onError("Hãy bật 'Chạy thử (Sim)' trước khi kiểm thử Lệch tuyến [O].");
      return false;
    }
    this.simState.testOffRouteUntilMs = Date.now() + durationMs;
    this.offSinceMs = Date.now() - OFF_ROUTE_HOLD_MS - 100; // Kích hoạt ngay banner đỏ
    this.emitFrame();
    return true;
  }

  startSim() {
    if (!this.route || !this.route.coords || this.route.coords.length < 2) {
      this.onError("Hãy chọn điểm đến và tìm đường trước khi bật Chạy thử (Sim Mode).");
      return false;
    }
    this.stop();
    this.mode = "sim";
    this.alertsEngine.resetState();
    this.simState.segIdx = 0;
    this.simState.segProgressM = 0;
    this.simState.traveledM = 0;
    this.simState.testOffRouteUntilMs = 0;
    this.simState.lastTickMs = performance.now();
    this.snapSeg = 0;
    this.offSinceMs = 0;

    this.pose.lat = this.route.coords[0][0];
    this.pose.lon = this.route.coords[0][1];
    this.pose.speedKmh = this.simSpeedKmh;

    this.pushRte1OverWs();
    this.emitFrame();
    this.simState.tickTimer = setInterval(() => this.stepSim(), 150);
    return true;
  }

  stepSim() {
    if (this.mode !== "sim" || !this.route) return;
    const now = performance.now();
    const dtSec = Math.min(0.4, Math.max(0.05, (now - this.simState.lastTickMs) / 1000));
    this.simState.lastTickMs = now;

    const coords = this.route.coords;
    let moveM = (this.simSpeedKmh / 3.6) * dtSec;
    this.pose.speedKmh = this.simSpeedKmh;

    while (moveM > 0 && this.simState.segIdx < coords.length - 1) {
      const a = coords[this.simState.segIdx];
      const b = coords[this.simState.segIdx + 1];
      const segLen = Math.max(0.5, fastDistM(a[0], a[1], b[0], b[1]));
      const remainInSeg = segLen - this.simState.segProgressM;

      if (moveM < remainInSeg) {
        this.simState.segProgressM += moveM;
        this.simState.traveledM += moveM;
        moveM = 0;
      } else {
        this.simState.traveledM += remainInSeg;
        moveM -= remainInSeg;
        this.simState.segIdx++;
        this.simState.segProgressM = 0;
      }

      if (this.simState.segIdx < coords.length - 1) {
        const p1 = coords[this.simState.segIdx];
        const p2 = coords[this.simState.segIdx + 1];
        const len = Math.max(0.5, fastDistM(p1[0], p1[1], p2[0], p2[1]));
        const t = Math.min(1, this.simState.segProgressM / len);
        let lat = p1[0] + (p2[0] - p1[0]) * t;
        let lon = p1[1] + (p2[1] - p1[1]) * t;
        const heading = calcBearingDeg(p1[0], p1[1], p2[0], p2[1]);

        // Nếu đang Test Lệch tuyến [O], đẩy vị trí lệch ~85m sang phải tuyến
        if (Date.now() < this.simState.testOffRouteUntilMs) {
          const perpRad = ((heading + 90) * Math.PI) / 180;
          const mLat = 111320;
          const mLon = 111320 * Math.cos((lat * Math.PI) / 180);
          lat += (85 * Math.cos(perpRad)) / mLat;
          lon += (85 * Math.sin(perpRad)) / mLon;
        }

        this.pose.lat = lat;
        this.pose.lon = lon;
        this.pose.heading = heading;
      }
    }

    if (this.simState.segIdx >= coords.length - 1) {
      const last = coords[coords.length - 1];
      this.pose.lat = last[0];
      this.pose.lon = last[1];
      this.pose.speedKmh = 0;
      this.emitFrame(true);
      this.audio.speak("Đã tới điểm đến. Chuyến xe hoàn tất!", "arrive", 8000);
      this.stop(false);
      return;
    }

    this.emitFrame();
  }

  startGps() {
    const check = this._canUseGeolocation();
    if (!check.ok) {
      this.onError(check.reason);
      return false;
    }

    this.stop();
    this.stopLocationTracking();
    this.mode = "gps";
    this.trackingEnabled = true;
    this.alertsEngine.resetState();
    this.gpsPrev = null;
    this.snapSeg = 0;
    this.offSinceMs = 0;
    this.pushRte1OverWs();

    this.gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const loc = this._applyGeoPosition(pos, true);
        this.roadInfoClient.refreshIfNeeded(loc.lat, loc.lon, 8000);
        this.emitFrame();
      },
      (err) => {
        this.onError(`Lỗi GPS (${err.code}): ${err.message}. Có thể chuyển sang 'Chạy thử (Sim)'.`);
        this.stop();
      },
      { enableHighAccuracy: true, maximumAge: 500, timeout: 10000 }
    );

    this.gpsEmitTimer = setInterval(() => {
      if (this.mode === "gps") this.emitFrame();
    }, 200);

    return true;
  }

  stop(resetSpeed = true) {
    if (this.simState.tickTimer) {
      clearInterval(this.simState.tickTimer);
      this.simState.tickTimer = null;
    }
    if (this.gpsWatchId !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.gpsWatchId);
      this.gpsWatchId = null;
    }
    if (this.gpsEmitTimer) {
      clearInterval(this.gpsEmitTimer);
      this.gpsEmitTimer = null;
    }
    this.mode = "idle";
    this.offSinceMs = 0;
    if (resetSpeed) {
      this.pose.speedKmh = 0;
    }
    this.emitFrame();
  }

  /**
   * Thuật toán Snap-to-Route từ route_nav.c: chiếu lên đoạn tuyến gần nhất trong [snapSeg-1 .. snapSeg+30],
   * nếu khoảng cách > ngưỡng thì quét lại toàn tuyến để chống mất dấu.
   */
  snapToRoute(lat, lon) {
    const coords = this.route?.coords;
    if (!coords || coords.length < 2) {
      return { bestDistM: 0, segIdx: 0, progM: 0, remainM: 0 };
    }
    const mLat = 111320.0;
    const mLon = 111320.0 * Math.cos((lat * Math.PI) / 180.0);

    let bestDistM = 1e9;
    let bestI = this.snapSeg;
    let bestT = 0;

    for (let pass = 0; pass < 2 && bestDistM > this.offRouteThresholdM; pass++) {
      const from = pass ? 0 : Math.max(0, this.snapSeg - 1);
      const to = pass ? coords.length - 1 : Math.min(coords.length - 1, this.snapSeg + 30);
      for (let i = from; i < to; i++) {
        const ax = (coords[i][1] - lon) * mLon;
        const ay = (coords[i][0] - lat) * mLat;
        const bx = (coords[i + 1][1] - lon) * mLon;
        const by = (coords[i + 1][0] - lat) * mLat;
        const ex = bx - ax;
        const ey = by - ay;
        const len2 = ex * ex + ey * ey;
        let t = len2 > 0 ? -(ax * ex + ay * ey) / len2 : 0;
        if (t < 0) t = 0;
        if (t > 1) t = 1;
        const d = Math.hypot(ax + t * ex, ay + t * ey);
        if (d < bestDistM) {
          bestDistM = d;
          bestI = i;
          bestT = t;
        }
      }
    }

    this.snapSeg = bestI;
    const c0 = this.routeCumM[bestI] || 0;
    const c1 = this.routeCumM[bestI + 1] || c0;
    const totalM = this.routeCumM[this.routeCumM.length - 1] || this.route.distanceM || 0;
    const progM = c0 + bestT * (c1 - c0);
    const remainM = Math.max(0, totalM - progM);
    return { bestDistM, segIdx: bestI, progM, remainM };
  }

  evaluateAutoZoom(speedKmh, nowMs) {
    if (!this.autoZoomEnabled || this.mode === "idle") return;
    if (nowMs < this.zoomState.manualUntilMs) {
      this.zoomState.pendingZoom = -1;
      return;
    }

    let t = AUTOZOOM_Z.indexOf(this.zoomState.currentZoom);
    let want;
    if (t < 0) {
      want =
        speedKmh > AUTOZOOM_BOUND_KMH[0]
          ? AUTOZOOM_Z[0]
          : speedKmh > AUTOZOOM_BOUND_KMH[1]
            ? AUTOZOOM_Z[1]
            : AUTOZOOM_Z[2];
    } else {
      while (t < 2 && speedKmh < AUTOZOOM_BOUND_KMH[t] - AUTOZOOM_HYST_KMH) t++;
      while (t > 0 && speedKmh > AUTOZOOM_BOUND_KMH[t - 1]) t--;
      want = AUTOZOOM_Z[t];
    }

    if (want === this.zoomState.currentZoom) {
      this.zoomState.pendingZoom = -1;
      return;
    }
    if (want !== this.zoomState.pendingZoom) {
      this.zoomState.pendingZoom = want;
      this.zoomState.pendingSinceMs = nowMs;
      return;
    }
    if (nowMs - this.zoomState.pendingSinceMs >= AUTOZOOM_HOLD_MS) {
      this.zoomState.currentZoom = want;
      this.zoomState.pendingZoom = -1;
      this.onAutoZoom(want);
    }
  }

  computeRouteProgress(arrived = false, nowMs = Date.now()) {
    if (!this.route || !this.route.coords?.length) {
      return {
        turnType: 0,
        rte1Kind: 0,
        exit: 0,
        turnDistM: 0,
        turnStreet: "Sẵn sàng nhận cuốc",
        currentStreet: "TP. Hồ Chí Minh",
        remainM: 0,
        etaMin: 0,
        offRoute: false,
        offRouteDistM: 0,
        instruction: "Dán địa chỉ hoặc chọn điểm nóng để dẫn đường",
      };
    }

    if (arrived) {
      this.offSinceMs = 0;
      return {
        turnType: 4,
        rte1Kind: 9,
        exit: 0,
        turnDistM: 0,
        turnStreet: "Đã tới nơi",
        currentStreet: this.route.steps?.[this.route.steps.length - 1]?.street || "Điểm đến",
        remainM: 0,
        etaMin: 0,
        offRoute: false,
        offRouteDistM: 0,
        instruction: "Đã tới điểm đón/trả khách",
      };
    }

    const snap = this.snapToRoute(this.pose.lat, this.pose.lon);
    const remainM = Math.round(snap.remainM);

    // Phát hiện lệch tuyến (> ngưỡng 3 giây liên tục)
    let offRoute = false;
    if (this.mode !== "idle") {
      if (snap.bestDistM > this.offRouteThresholdM) {
        if (!this.offSinceMs) this.offSinceMs = nowMs;
        if (nowMs - this.offSinceMs >= OFF_ROUTE_HOLD_MS) {
          offRoute = true;
          // Chỉ gọi auto-reroute ở GPS thật (hoặc khi hết test [O]) với giãn cách 10s
          if (
            this.mode === "gps" &&
            nowMs - this.lastRerouteTriggerMs > 10000
          ) {
            this.lastRerouteTriggerMs = nowMs;
            this.onOffRoute({ ...this.pose, distM: Math.round(snap.bestDistM) });
          }
        }
      } else {
        this.offSinceMs = 0;
      }
    }

    const activeSpeed = Math.max(20, this.pose.speedKmh || 32);
    const etaMin = Math.max(1, Math.round((remainM / 1000 / activeSpeed) * 60));

    const steps = this.route.steps || [];
    let currentIdx = 0;
    let nextStep = null;
    for (let i = 0; i < steps.length; i++) {
      const sCum = this.routeCumM[steps[i].coordIdx] || 0;
      if (sCum <= snap.progM + 3) {
        currentIdx = i;
      } else if (!nextStep && steps[i].rte1Kind !== 10) {
        nextStep = steps[i];
      }
    }
    if (!nextStep) nextStep = steps[steps.length - 1] || {};
    const currStep = steps[currentIdx] || {};

    const nextCum = this.routeCumM[nextStep.coordIdx] ?? snap.progM;
    const turnDistM = Math.max(0, Math.round(nextCum - snap.progM));

    if (
      this.mode !== "idle" &&
      !offRoute &&
      turnDistM <= 120 &&
      nextStep.coordIdx !== this.lastTurnAnnounced &&
      nextStep.instruction
    ) {
      this.lastTurnAnnounced = nextStep.coordIdx;
      this.audio.speak(`Còn ${turnDistM} mét, ${nextStep.instruction}`, `turn-${nextStep.coordIdx}`, 5000);
    }

    return {
      turnType: offRoute ? 3 : nextStep.turnType ?? 0,
      rte1Kind: offRoute ? 4 : nextStep.rte1Kind ?? nextStep.turnType ?? 0,
      exit: nextStep.exit || 0,
      turnDistM,
      turnStreet: offRoute
        ? `Cách tuyến ${Math.round(snap.bestDistM)} m`
        : nextStep.street || nextStep.instruction || "Đi thẳng",
      currentStreet: currStep.street || "Đang di chuyển",
      remainM,
      etaMin,
      offRoute,
      offRouteDistM: Math.round(snap.bestDistM),
      instruction: offRoute ? "Lệch tuyến — quay lại tuyến đường" : nextStep.instruction || "Đi thẳng",
    };
  }

  appendTripLog(packet, nav) {
    const now = Date.now();
    if (this.mode === "idle" || now - this.lastLogMs < 1000) return;
    this.lastLogMs = now;
    if (this.tripLog.length >= MAX_TRIP_LOG_ROWS) {
      this.tripLog.shift();
    }
    this.tripLog.push({
      ts: new Date(now).toISOString(),
      mode: this.mode,
      lat: packet.lat,
      lon: packet.lon,
      speed_kmh: packet.speed_kmh,
      heading: packet.heading,
      route_dist_m: nav.offRouteDistM,
      alert_type: packet.alert_type,
      speed_limit_kmh: packet.speed_limit_kmh,
    });
  }

  exportTripCsv() {
    const header = "timestamp,mode,lat,lon,speed_kmh,heading,route_dist_m,alert_type,speed_limit_kmh\n";
    const rows = this.tripLog.map(
      (r) =>
        `${r.ts},${r.mode},${r.lat},${r.lon},${r.speed_kmh},${r.heading},${r.route_dist_m},${r.alert_type},${r.speed_limit_kmh}`
    );
    return header + rows.join("\n");
  }

  clearTripLog() {
    this.tripLog = [];
  }

  emitFrame(arrived = false) {
    const nowMs = Date.now();
    this.evaluateAutoZoom(this.pose.speedKmh, nowMs);

    if (this.mode !== "idle") {
      this.roadInfoClient.refreshIfNeeded(this.pose.lat, this.pose.lon, 9000);
    }

    const nav = this.computeRouteProgress(arrived, nowMs);
    const road = evaluateRoadSafety({
      lat: this.pose.lat,
      lon: this.pose.lon,
      headingDeg: this.pose.heading,
      speedKmh: this.pose.speedKmh,
      localOnewaySegments: this.localOnewaySegments,
      osmWays: this.roadInfoClient.getCachedWays(),
      forceTestWrongWay: nowMs < this.forceTestWrongWayUntilMs,
    });

    const alert = this.alertsEngine.evaluate(
      this.pose.lat,
      this.pose.lon,
      this.pose.heading,
      this.pose.speedKmh,
      road.maxspeed || 0,
      nowMs
    );

    const testingWrongWay = nowMs < this.forceTestWrongWayUntilMs;
    if (this.mode !== "idle" || this.alertsEngine.forceTest || testingWrongWay) {
      if (road.isWrongWay && nowMs - this.lastWrongWayVoiceMs >= 4500) {
        this.lastWrongWayVoiceMs = nowMs;
        this.audio.playBeep(true);
        this.audio.speak("Cảnh báo! Bạn đang đi ngược chiều đường một chiều. Hãy quay đầu ngay!", "wrong-way", 4500);
      } else if (alert.beepTrigger) {
        this.audio.playBeep(alert.overspeed);
      }
      if (alert.hasAlert && !road.isWrongWay) {
        const key = `${alert.kind}-${alert.pointName}`;
        if (key !== this.lastAlertKey && alert.distM <= 200) {
          this.lastAlertKey = key;
          const voiceTxt =
            alert.kind === 2
              ? `Phía trước ${alert.distM} mét có camera vượt đèn đỏ`
              : `Chú ý camera phạt nguội phía trước ${alert.distM} mét, giới hạn ${alert.speedLimitKmh} cây số giờ`;
          this.audio.speak(voiceTxt, key, 12000);
        }
      } else if (!alert.hasAlert) {
        this.lastAlertKey = "";
      }
    }

    const fmtStreet = (s) => (this.asciiWsStrings ? stripVietnameseAccents(s) : s).slice(0, 63);

    // Giữ nguyên toàn bộ key gốc ở đầu để tương thích 100% firmware_c/ws_bridge.c
    const packet = {
      lat: Number(this.pose.lat.toFixed(6)),
      lon: Number(this.pose.lon.toFixed(6)),
      speed_kmh: Number(this.pose.speedKmh.toFixed(1)),
      heading: Number(this.pose.heading.toFixed(1)),
      turn_type: nav.turnType,
      turn_dist_m: nav.turnDistM,
      turn_street: fmtStreet(nav.turnStreet),
      current_street: fmtStreet(road.roadName || nav.currentStreet),
      remain_m: nav.remainM,
      eta_min: nav.etaMin,
      speed_limit_kmh: alert.speedLimitKmh,
      alert_type: road.isWrongWay ? "wrong_way" : alert.wsAlertType,
      alert_dist_m: alert.distM,
      // Các trường mở rộng từ hệ sinh thái Duy Quang + Waze Mod + One-Way Safety
      rte1_kind: nav.rte1Kind,
      roundabout_exit: nav.exit,
      off_route: nav.offRoute,
      off_route_dist_m: nav.offRouteDistM,
      next_speed_limit_kmh: alert.nextSpeedLimitKmh,
      next_speed_limit_dist_m: alert.nextSpeedLimitDistM,
      route_crc: this.routeMeta?.crc32 || 0,
      overspeed: alert.overspeed,
      alert_label: road.isWrongWay ? "NGUOC CHIEU 1 CHIEU" : alert.label,
      oneway: road.isOneway,
      wrong_way: road.isWrongWay,
      road_name: fmtStreet(road.roadName),
      accuracy_m: Math.round(this.pose.accuracyM || 0),
    };

    this.appendTripLog(packet, nav);

    if (this.mode !== "idle" || this.alertsEngine.forceTest || testingWrongWay) {
      this.wsClient.sendTelemetry(packet);
    }

    this.onStateUpdate({
      mode: this.mode,
      pose: { ...this.pose },
      userLocation: this.userLocation ? { ...this.userLocation } : null,
      trackingEnabled: this.trackingEnabled,
      nav,
      alert,
      road,
      packet,
      tripLogCount: this.tripLog.length,
    });
  }
}

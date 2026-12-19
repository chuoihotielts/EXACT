/**
 * Bộ lọc GPS nhẹ (EMA kiểu Kalman rút gọn) cho tài xế dừng đèn đỏ / chạy chậm trong hẻm:
 * - Loại ngoại lệ: điểm nhảy xa hơn quãng đường có thể đi được trong dt + sai số GPS
 * - Khóa đứng: tốc độ < 3 km/h và dịch chuyển < max(4 m, 60% accuracy) -> giữ nguyên vị trí
 * - Làm mượt vị trí theo accuracy (GPS càng tốt càng tin nhiều)
 * - Hướng: EMA tròn (sin/cos), giữ nguyên hướng khi đứng yên để mũi tên không xoay tùy tiện
 */

const MAX_SPEED_KMH = 110;
const STATIONARY_KMH = 3;
const DEG2RAD = Math.PI / 180;

function distM(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD * Math.cos(((lat1 + lat2) / 2) * DEG2RAD);
  return Math.sqrt(dLat * dLat + dLon * dLon) * 6371000;
}

function bearingDeg(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * DEG2RAD) * Math.cos(lat2 * DEG2RAD);
  const x =
    Math.cos(lat1 * DEG2RAD) * Math.sin(lat2 * DEG2RAD) -
    Math.sin(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.cos((lon2 - lon1) * DEG2RAD);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export class GpsSmoother {
  constructor() {
    this.reset(0, 0, 0);
  }

  reset(lat, lon, headingDeg = 0) {
    this.ready = Number.isFinite(lat) && lat !== 0;
    this.lat = lat;
    this.lon = lon;
    this.prevRawLat = lat;
    this.prevRawLon = lon;
    this.heading = headingDeg || 0;
    this.hx = Math.sin((this.heading * DEG2RAD));
    this.hy = Math.cos((this.heading * DEG2RAD));
    this.speedKmh = 0;
    this.lastTs = 0;
    this.rejectedCount = 0;
  }

  update(lat, lon, accuracyM, rawSpeedKmh, rawHeadingDeg, ts) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { lat: this.lat, lon: this.lon, speedKmh: this.speedKmh, heading: this.heading, accepted: false };
    }
    const acc = Number.isFinite(accuracyM) && accuracyM > 0 ? accuracyM : 30;

    if (!this.ready) {
      this.reset(lat, lon, Number.isFinite(rawHeadingDeg) ? rawHeadingDeg : 0);
      this.lastTs = ts;
      return { lat, lon, speedKmh: 0, heading: this.heading, accepted: true };
    }

    const dt = Math.min(5, Math.max(0.2, (ts - this.lastTs) / 1000 || 1));
    const rawDist = distM(this.prevRawLat, this.prevRawLon, lat, lon);
    const maxMove = (MAX_SPEED_KMH / 3.6) * dt + acc * 0.5;
    if (rawDist > maxMove && acc < 150) {
      this.rejectedCount++;
      if (this.rejectedCount <= 3) {
        return { lat: this.lat, lon: this.lon, speedKmh: this.speedKmh, heading: this.heading, accepted: false };
      }
    }
    this.rejectedCount = 0;
    this.prevRawLat = lat;
    this.prevRawLon = lon;
    this.lastTs = ts;

    const fromSpeed =
      typeof rawSpeedKmh === "number" && Number.isFinite(rawSpeedKmh) && rawSpeedKmh >= 0 ? rawSpeedKmh : -1;
    let speed = fromSpeed >= 0 ? fromSpeed : (rawDist / dt) * 3.6;
    speed = Math.min(MAX_SPEED_KMH, speed);

    if (speed < STATIONARY_KMH && rawDist < Math.max(4, acc * 0.6)) {
      this.speedKmh = Math.max(0, this.speedKmh * 0.5);
      return { lat: this.lat, lon: this.lon, speedKmh: this.speedKmh, heading: this.heading, accepted: true };
    }

    let alpha = Math.max(0.2, Math.min(0.75, 10 / (acc + 10)));
    if (speed > 25) alpha = Math.min(0.9, alpha + 0.25);
    this.lat += (lat - this.lat) * alpha;
    this.lon += (lon - this.lon) * alpha;

    const speedAlpha = fromSpeed >= 0 ? 0.45 : 0.3;
    this.speedKmh += (speed - this.speedKmh) * speedAlpha;

    if (speed >= 5) {
      const useHeading = typeof rawHeadingDeg === "number" && Number.isFinite(rawHeadingDeg) && rawHeadingDeg >= 0;
      let targetDeg = null;
      if (useHeading) targetDeg = rawHeadingDeg;
      else if (rawDist >= 3) targetDeg = bearingDeg(this.prevRawLat, this.prevRawLon, lat, lon);

      if (targetDeg !== null) {
        const beta = Math.max(0.2, Math.min(0.7, 0.25 + speed / 60));
        const tx = Math.sin(targetDeg * DEG2RAD);
        const ty = Math.cos(targetDeg * DEG2RAD);
        this.hx = this.hx * (1 - beta) + tx * beta;
        this.hy = this.hy * (1 - beta) + ty * beta;
        const len = Math.hypot(this.hx, this.hy) || 1;
        this.hx /= len;
        this.hy /= len;
        this.heading = ((Math.atan2(this.hx, this.hy) * 180) / Math.PI + 360) % 360;
      }
    }

    return { lat: this.lat, lon: this.lon, speedKmh: this.speedKmh, heading: this.heading, accepted: true };
  }
}

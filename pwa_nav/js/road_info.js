/**
 * Nhận diện đường 1 chiều & giới hạn tốc độ thời gian thực:
 * - Tầng 1 (Offline / Tức thì): dữ liệu các trục đường 1 chiều TP.HCM trong data/hcmc_oneway.json
 * - Tầng 2 (Online): OpenStreetMap Overpass API (qua /api/road-info hoặc trực tiếp) lấy oneway & maxspeed thật
 * - Cảnh báo "NGƯỢC CHIỀU ĐƯỜNG 1 CHIỀU" khi xe di chuyển >= 6 km/h ngược hướng >= 125°
 */
import { angleDiffDeg, calcBearingDeg } from "./alerts_engine.js";

const DEG2RAD = Math.PI / 180.0;
const ONEWAY_MATCH_DIST_M = 28;
const WRONG_WAY_ANGLE_DEG = 125;
const MIN_WRONG_WAY_SPEED_KMH = 6;
const ROAD_CACHE_TTL_MS = 10 * 60 * 1000;

export function parseMaxspeed(raw) {
  if (!raw) return 0;
  const s = String(raw).toLowerCase().trim();
  if (!s) return 0;
  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  let val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (s.includes("mph")) val *= 1.60934;
  return Math.round(val);
}

/**
 * Chiếu điểm (lat, lon) lên đoạn thẳng [aLat, aLon] -> [bLat, bLon], trả về khoảng cách mét và góc hướng đoạn.
 */
export function projectPointToSegment(lat, lon, aLat, aLon, bLat, bLon) {
  const mLat = 111320.0;
  const mLon = 111320.0 * Math.cos(lat * DEG2RAD);
  const ax = (aLon - lon) * mLon;
  const ay = (aLat - lat) * mLat;
  const bx = (bLon - lon) * mLon;
  const by = (bLat - lat) * mLat;
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  let t = len2 > 0 ? -(ax * ex + ay * ey) / len2 : 0;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  const distM = Math.hypot(ax + t * ex, ay + t * ey);
  const dirDeg = calcBearingDeg(aLat, aLon, bLat, bLon);
  return { distM, t, dirDeg };
}

/**
 * Chuẩn hóa danh sách segment 1 chiều từ file JSON hoặc mảng polyline.
 */
export function normalizeOnewaySegments(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const item of rawList) {
    if (Array.isArray(item.start) && Array.isArray(item.end)) {
      out.push({
        id: item.id || `ow-${out.length}`,
        name: item.name || "Đường 1 chiều",
        aLat: Number(item.start[0]),
        aLon: Number(item.start[1]),
        bLat: Number(item.end[0]),
        bLon: Number(item.end[1]),
        dirDeg:
          Number.isFinite(Number(item.dir_deg))
            ? Number(item.dir_deg)
            : calcBearingDeg(item.start[0], item.start[1], item.end[0], item.end[1]),
        maxspeed: parseMaxspeed(item.maxspeed) || 50,
        note: item.note || "",
        source: item.source || "community-reference",
      });
    } else if (Array.isArray(item.points) && item.points.length >= 2) {
      for (let i = 0; i < item.points.length - 1; i++) {
        const a = item.points[i];
        const b = item.points[i + 1];
        out.push({
          id: `${item.id || "ow"}-${i}`,
          name: item.name || "Đường 1 chiều",
          aLat: Number(a[0]),
          aLon: Number(a[1]),
          bLat: Number(b[0]),
          bLon: Number(b[1]),
          dirDeg: calcBearingDeg(a[0], a[1], b[0], b[1]),
          maxspeed: parseMaxspeed(item.maxspeed) || 50,
          note: item.note || "",
          source: item.source || "community-reference",
        });
      }
    }
  }
  return out;
}

export function matchLocalOneway(lat, lon, headingDeg, segments, maxDistM = ONEWAY_MATCH_DIST_M) {
  if (!Array.isArray(segments) || !segments.length) return null;
  let best = null;
  let bestDist = maxDistM + 0.001;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (Math.abs(lat - (seg.aLat + seg.bLat) * 0.5) > 0.025) continue;
    if (Math.abs(lon - (seg.aLon + seg.bLon) * 0.5) > 0.025) continue;

    const proj = projectPointToSegment(lat, lon, seg.aLat, seg.aLon, seg.bLat, seg.bLon);
    if (proj.distM < bestDist) {
      bestDist = proj.distM;
      best = {
        ...seg,
        distM: Math.round(proj.distM),
        dirDeg: proj.dirDeg,
        angleDiff: angleDiffDeg(headingDeg, proj.dirDeg),
        source: "local",
      };
    }
  }
  return best;
}

/**
 * Nhìn trước ~80 m theo hướng xe: nếu sắp vào đoạn 1 chiều (đúng chiều) thì trả về segment đó để nhắc trước.
 */
export function findOnewayAhead(lat, lon, headingDeg, segments, lookaheadM = 80) {
  if (!Array.isArray(segments) || !segments.length || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const rad = headingDeg * DEG2RAD;
  const aheadLat = lat + (lookaheadM * Math.cos(rad)) / 111320;
  const aheadLon = lon + (lookaheadM * Math.sin(rad)) / (111320 * Math.cos(lat * DEG2RAD));
  const hit = matchLocalOneway(aheadLat, aheadLon, headingDeg, segments, 22);
  if (!hit) return null;
  const current = matchLocalOneway(lat, lon, headingDeg, segments, 18);
  if (current && current.id === hit.id) return null;
  if (angleDiffDeg(headingDeg, hit.dirDeg) > 70) return null;
  return hit;
}

/**
 * Tìm đoạn đường gần nhất trong kết quả OSM Overpass API (`ways`).
 */
export function matchOsmRoad(lat, lon, headingDeg, osmWays, maxDistM = 32) {
  if (!Array.isArray(osmWays) || !osmWays.length) return null;
  let best = null;
  let bestDist = maxDistM + 0.001;

  for (const way of osmWays) {
    const geom = way.geometry;
    if (!Array.isArray(geom) || geom.length < 2) continue;

    const onewayRaw = String(way.oneway || "").toLowerCase();
    const isOneway = onewayRaw === "yes" || onewayRaw === "1" || onewayRaw === "true" || onewayRaw === "-1";
    const reversed = onewayRaw === "-1";

    for (let i = 0; i < geom.length - 1; i++) {
      const a = geom[i];
      const b = geom[i + 1];
      const aLat = a.lat ?? a[0];
      const aLon = a.lon ?? a[1];
      const bLat = b.lat ?? b[0];
      const bLon = b.lon ?? b[1];
      const proj = projectPointToSegment(lat, lon, aLat, aLon, bLat, bLon);
      if (proj.distM < bestDist) {
        bestDist = proj.distM;
        const flowDir = reversed ? (proj.dirDeg + 180) % 360 : proj.dirDeg;
        best = {
          id: `osm-${way.id || ""}`,
          name: way.name || "",
          highway: way.highway || "",
          isOneway,
          dirDeg: flowDir,
          maxspeed: parseMaxspeed(way.maxspeed),
          distM: Math.round(proj.distM),
          angleDiff: angleDiffDeg(headingDeg, flowDir),
          note: isOneway ? "Đường 1 chiều (dữ liệu OSM)" : "",
          source: "osm",
        };
      }
    }
  }
  return best;
}

/**
 * Đánh giá tổng hợp trạng thái đường 1 chiều & giới hạn tốc độ từ dữ liệu thực địa.
 */
export function evaluateRoadSafety({
  lat,
  lon,
  headingDeg = 0,
  speedKmh = 0,
  localOnewaySegments = [],
  osmWays = [],
  forceTestWrongWay = false,
}) {
  if (forceTestWrongWay) {
    return {
      isOneway: true,
      isWrongWay: true,
      roadName: "Kiểm thử ngược chiều [W]",
      note: "Đường 1 chiều — quay đầu ngay!",
      expectedDirDeg: Math.round((headingDeg + 180) % 360),
      maxspeed: 50,
      distM: 0,
      source: "test",
    };
  }

  const osmHit = matchOsmRoad(lat, lon, headingDeg, osmWays);
  const localHit = matchLocalOneway(lat, lon, headingDeg, localOnewaySegments);

  let isOneway = false;
  let roadName = osmHit?.name || localHit?.name || "";
  let note = "";
  let expectedDirDeg = 0;
  let maxspeed = osmHit?.maxspeed || 0;
  let distM = 0;
  let angleDiff = 0;
  let source = "";

  if (osmHit?.isOneway) {
    isOneway = true;
    roadName = osmHit.name || localHit?.name || "Đường 1 chiều";
    note = osmHit.note || localHit?.note || "";
    expectedDirDeg = osmHit.dirDeg;
    maxspeed = osmHit.maxspeed || localHit?.maxspeed || 0;
    distM = osmHit.distM;
    angleDiff = osmHit.angleDiff;
    source = "osm";
  } else if (localHit) {
    isOneway = true;
    roadName = localHit.name;
    note = localHit.note;
    expectedDirDeg = localHit.dirDeg;
    maxspeed = maxspeed || localHit.maxspeed || 0;
    distM = localHit.distM;
    angleDiff = localHit.angleDiff;
    source = "local";
  }

  // Fallback tốc độ theo cấp đường OSM nếu không có maxspeed rõ ràng
  if (!maxspeed && osmHit?.highway) {
    const hw = osmHit.highway;
    if (hw === "motorway") maxspeed = 80;
    else if (hw === "trunk" || hw === "primary") maxspeed = 60;
    else if (hw === "secondary" || hw === "tertiary") maxspeed = 50;
    else if (hw === "residential" || hw === "living_street" || hw === "service") maxspeed = 40;
  }

  const isWrongWay =
    isOneway &&
    speedKmh >= MIN_WRONG_WAY_SPEED_KMH &&
    angleDiff >= WRONG_WAY_ANGLE_DEG;

  return {
    isOneway,
    isWrongWay,
    roadName,
    note,
    expectedDirDeg: Math.round(expectedDirDeg),
    maxspeed,
    distM,
    source,
  };
}

export class LiveRoadInfoClient {
  constructor() {
    this.cache = new Map();
    this.lastWays = [];
    this.lastFetchMs = 0;
    this.lastLat = 0;
    this.lastLon = 0;
    this.inFlight = false;
  }

  getCachedWays() {
    return this.lastWays;
  }

  async refreshIfNeeded(lat, lon, minIntervalMs = 8000) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return this.lastWays;
    const now = Date.now();
    const cellKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;

    const cached = this.cache.get(cellKey);
    if (cached && now - cached.ts < ROAD_CACHE_TTL_MS) {
      this.lastWays = cached.ways;
      return cached.ways;
    }

    const movedDeg = Math.hypot(lat - this.lastLat, lon - this.lastLon);
    if (this.inFlight || (now - this.lastFetchMs < minIntervalMs && movedDeg < 0.0007)) {
      return this.lastWays;
    }

    this.inFlight = true;
    this.lastFetchMs = now;
    this.lastLat = lat;
    this.lastLon = lon;

    try {
      let ways = await this.fetchFromServer(lat, lon);
      if (!ways) {
        ways = await this.fetchFromOverpass(lat, lon);
      }
      if (Array.isArray(ways)) {
        this.cache.set(cellKey, { ts: now, ways });
        this.lastWays = ways;
        if (this.cache.size > 60) {
          const oldestKey = this.cache.keys().next().value;
          this.cache.delete(oldestKey);
        }
      }
    } catch {
      // Giữ cache cũ nếu mất mạng / Overpass bận
    } finally {
      this.inFlight = false;
    }

    return this.lastWays;
  }

  async fetchFromServer(lat, lon) {
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
      try {
        const res = await fetch(
          `/api/road-info?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
          { signal: controller?.signal }
        );
        if (!res.ok) return null;
        const data = await res.json();
        return Array.isArray(data.ways) ? data.ways : null;
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  async fetchFromOverpass(lat, lon) {
    const query =
      `[out:json][timeout:6];` +
      `way(around:45,${lat.toFixed(6)},${lon.toFixed(6)})["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)$"];` +
      `out tags geom;`;

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      return (data.elements || [])
        .filter((el) => el.type === "way" && Array.isArray(el.geometry))
        .map((el) => ({
          id: el.id,
          name: el.tags?.name || "",
          highway: el.tags?.highway || "",
          oneway: el.tags?.oneway || "",
          maxspeed: el.tags?.maxspeed || "",
          geometry: el.geometry.map((p) => [p.lat, p.lon]),
        }));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

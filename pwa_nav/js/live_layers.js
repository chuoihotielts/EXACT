/**
 * Lớp dữ liệu trực tiếp từ OpenStreetMap Overpass API (gọi thẳng từ trình duyệt, không cần server):
 * - Trạm sạc xe điện (amenity=charging_station) cho tài xế Xanh SM
 * - Camera bắn tốc độ (highway=speed_camera / enforcement=maxspeed)
 * Cache theo ô ~1 km, TTL dài để không spam Overpass. Mất mạng -> dùng cache cũ.
 */

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const CACHE_PREFIX = "exact_ovp_";
const CELL_DEG = 0.01;
const MAX_CACHE_ENTRIES = 60;

const LAYER_QUERIES = {
  stations: {
    radiusM: 3000,
    ttlMs: 24 * 60 * 60 * 1000,
    query: (lat, lon, r) =>
      `[out:json][timeout:8];node(around:${r},${lat.toFixed(6)},${lon.toFixed(6)})["amenity"="charging_station"];out tags;`,
    map: (el) => ({
      id: `osm-chg-${el.id}`,
      lat: el.lat,
      lon: el.lon,
      name: el.tags?.name || el.tags?.operator || "Trạm sạc",
      operator: el.tags?.operator || "",
      socketType: el.tags?.["socket:type2_combo"] ? "CCS" : el.tags?.["socket:type2"] ? "Type 2" : "",
      source: "osm",
    }),
  },
  cameras: {
    radiusM: 2500,
    ttlMs: 12 * 60 * 60 * 1000,
    query: (lat, lon, r) =>
      `[out:json][timeout:8];(node(around:${r},${lat.toFixed(6)},${lon.toFixed(6)})["highway"="speed_camera"];` +
      `node(around:${r},${lat.toFixed(6)},${lon.toFixed(6)})["enforcement"="maxspeed"];);out tags;`,
    map: (el) => ({
      id: `osm-cam-${el.id}`,
      name: el.tags?.name || "Camera bắn tốc độ (OSM)",
      road: el.tags?.["addr:street"] || "",
      lat: el.lat,
      lon: el.lon,
      kind: 1,
      speed_limit: Number(String(el.tags?.maxspeed || "50").replace(/[^\d]/g, "")) || 50,
      dir_deg: Number.isFinite(Number(el.tags?.direction)) ? Math.round(Number(el.tags.direction)) : -1,
      radius_m: 250,
      source: "osm",
    }),
  },
};

function readCache(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeCache(key, value) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
    pruneCache();
  } catch {
    // Bộ nhớ đầy: bỏ qua, cache chỉ là tối ưu
  }
}

function pruneCache() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    if (keys.length <= MAX_CACHE_ENTRIES) return;
    const stamped = keys.map((k) => {
      let ts = 0;
      try {
        ts = JSON.parse(localStorage.getItem(k))?.ts || 0;
      } catch {
        ts = 0;
      }
      return { k, ts };
    });
    stamped.sort((a, b) => a.ts - b.ts);
    for (const item of stamped.slice(0, keys.length - MAX_CACHE_ENTRIES)) {
      localStorage.removeItem(item.k);
    }
  } catch {
    // Ignore
  }
}

export class OverpassLayers {
  constructor() {
    this.inFlight = new Map();
    this.onUpdate = null;
  }

  _cellKey(lat, lon) {
    return `${Math.floor(lat / CELL_DEG)},${Math.floor(lon / CELL_DEG)}`;
  }

  async get(layerName, lat, lon) {
    const cfg = LAYER_QUERIES[layerName];
    if (!cfg || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const cellKey = this._cellKey(lat, lon);
    const cacheKey = `${layerName}:${cellKey}`;
    const cached = readCache(cacheKey);
    const now = Date.now();
    if (cached && Array.isArray(cached.items) && now - cached.ts < cfg.ttlMs) {
      return cached.items;
    }

    const flightKey = cacheKey;
    if (this.inFlight.has(flightKey)) {
      return this.inFlight.get(flightKey);
    }

    const promise = (async () => {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 9000) : null;
      try {
        const res = await fetch(OVERPASS_URL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body: `data=${encodeURIComponent(cfg.query(lat, lon, cfg.radiusM))}`,
          signal: controller?.signal,
        });
        if (!res.ok) return cached?.items || [];
        const data = await res.json();
        const items = (data.elements || [])
          .filter((el) => el.type === "node" && Number.isFinite(el.lat))
          .map(cfg.map);
        writeCache(cacheKey, { ts: now, items });
        if (this.onUpdate) this.onUpdate(layerName, items);
        return items;
      } catch {
        return cached?.items || [];
      } finally {
        if (timer) clearTimeout(timer);
        this.inFlight.delete(flightKey);
      }
    })();

    this.inFlight.set(flightKey, promise);
    return promise;
  }

  async getStations(lat, lon) {
    return this.get("stations", lat, lon);
  }

  async getCameras(lat, lon) {
    return this.get("cameras", lat, lon);
  }
}

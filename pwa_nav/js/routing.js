import { RTE1_KIND } from "./rte1_encoder.js";
import { HCMC_HOTSPOTS, REGION_VIEWBOX, expandQueryAliases, stripVietnameseAccents } from "./places.js";

export { HCMC_HOTSPOTS, stripVietnameseAccents };

/**
 * Định tuyến xe máy phủ TP.HCM mở rộng (Bình Dương + BR-VT cũ) và vùng giáp ranh:
 * - Ưu tiên VietMap Routing API v4 (vehicle=motorcycle) -> OSRM xe máy riêng -> OSRM công cộng
 * - Tìm địa chỉ: điểm nóng cục bộ + bí danh tên cũ/mới + Photon (autocomplete) + Nominatim (lệnh Tìm)
 */

export const HCMC_DEFAULT_ORIGIN = {
  name: "Chợ Bến Thành",
  lat: 10.7721,
  lon: 106.6983,
};

const GEOCODE_CACHE_KEY = "exact_geocode_cache_v1";
const GEOCODE_CACHE_MAX = 60;
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const PHOTON_URL = "https://photon.komoot.io/api/";

export function parseQuickInput(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return { type: "empty" };

  const coordMatch = text.match(/^(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { type: "coords", lat, lon, label: `${lat.toFixed(5)}, ${lon.toFixed(5)}` };
    }
  }

  const urlCoordPatterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|destination|daddr)=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
  ];
  const decoded = decodeURIComponent(text);
  for (const re of urlCoordPatterns) {
    const m = decoded.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        const placeMatch = decoded.match(/\/place\/([^/@?]+)/);
        const label = placeMatch ? placeMatch[1].replace(/\+/g, " ") : "Điểm từ Google Maps";
        return { type: "coords", lat, lon, label };
      }
    }
  }

  if (/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl|maps\.google\.com|www\.google\.com)/i.test(text)) {
    const urlMatch = text.match(/https?:\/\/\S+/i);
    return { type: "short_url", url: urlMatch ? urlMatch[0] : text };
  }

  return { type: "query", query: text };
}

function readGeocodeCache(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || "{}");
    const hit = raw[key];
    if (hit && Date.now() - hit.ts < 7 * 24 * 3600 * 1000) return hit.items;
  } catch {
    // Ignore
  }
  return null;
}

function writeGeocodeCache(key, items) {
  try {
    const raw = JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || "{}");
    raw[key] = { ts: Date.now(), items };
    const keys = Object.keys(raw);
    if (keys.length > GEOCODE_CACHE_MAX) {
      keys.sort((a, b) => raw[a].ts - raw[b].ts);
      for (const k of keys.slice(0, keys.length - GEOCODE_CACHE_MAX)) delete raw[k];
    }
    localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(raw));
  } catch {
    // Ignore
  }
}

export async function resolveDestinationInput(rawText) {
  const parsed = parseQuickInput(rawText);
  if (parsed.type === "empty") {
    throw new Error("Vui lòng nhập địa chỉ, tọa độ hoặc dán link Google Maps.");
  }

  if (parsed.type === "coords") {
    return { name: parsed.label, lat: parsed.lat, lon: parsed.lon };
  }

  if (parsed.type === "short_url") {
    let data = null;
    try {
      const res = await fetch(`/api/resolve-url?url=${encodeURIComponent(parsed.url)}`);
      data = res.ok ? await res.json() : null;
    } catch {
      data = null;
    }
    if (!data?.coords) {
      throw new Error(
        "Link rút gọn cần server Node để giải mã. Bạn hãy mở link đó trong Google Maps, chọn Chia sẻ → Sao chép liên kết (dạng đầy đủ có @lat,lon) rồi dán lại, hoặc nhập trực tiếp tọa độ lat,lon."
      );
    }
    return { name: "Điểm Google Maps", lat: data.coords.lat, lon: data.coords.lon };
  }

  const localHit = searchLocalHotspots(parsed.query)[0];
  if (localHit) {
    return { name: localHit.name, lat: localHit.lat, lon: localHit.lon };
  }

  const results = await geocodeFull(parsed.query);
  if (!results.length) {
    throw new Error(`Không tìm thấy "${parsed.query}" trong vùng TP.HCM mở rộng và giáp ranh.`);
  }
  return results[0];
}

export function searchLocalHotspots(query, limit = 5, extraItems = []) {
  const normQ = stripVietnameseAccents(query).toLowerCase();
  const pool = [...HCMC_HOTSPOTS, ...extraItems];
  if (!normQ) return pool.slice(0, limit).map(toHotspotSuggestion);
  const tokens = normQ.split(/\s+/).filter(Boolean);
  return pool
    .filter((h) => {
      const normName = stripVietnameseAccents(h.name).toLowerCase();
      const aliases = (h.aliases || []).map((a) => stripVietnameseAccents(a).toLowerCase());
      const hay = [normName, ...aliases];
      return tokens.every((t) => hay.some((h2) => h2.includes(t)));
    })
    .slice(0, limit)
    .map(toHotspotSuggestion);
}

function toHotspotSuggestion(h) {
  const isFav = h.source === "favorite";
  return {
    id: h.id,
    name: h.name,
    displayName: isFav ? h.displayName : `${h.name}, TP. Hồ Chí Minh`,
    lat: h.lat,
    lon: h.lon,
    source: isFav ? "favorite" : "hotspot",
  };
}

export async function suggestDestinations(query, biasOrigin = null, signal = undefined, extraItems = []) {
  const q = String(query || "").trim();
  if (!q || q.length < 2) return [];

  const parsed = parseQuickInput(q);
  if (parsed.type === "coords") {
    return [
      {
        name: parsed.label,
        displayName: `Tọa độ: ${parsed.lat.toFixed(5)}, ${parsed.lon.toFixed(5)}`,
        lat: parsed.lat,
        lon: parsed.lon,
        source: "coords",
      },
    ];
  }
  if (parsed.type === "short_url") {
    return [
      {
        name: "Giải mã link Google Maps",
        displayName: parsed.url,
        lat: null,
        lon: null,
        rawUrl: parsed.url,
        source: "short_url",
      },
    ];
  }

  const locals = searchLocalHotspots(q, 4, extraItems);
  let remote = [];
  try {
    remote = await geocodePhoton(q, biasOrigin, signal);
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    remote = [];
  }

  const merged = [];
  const seen = new Set();
  for (const item of [...locals, ...remote]) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
    const key = `${item.lat.toFixed(4)},${item.lon.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= 8) break;
  }
  return merged;
}

async function geocodePhoton(query, biasOrigin, signal) {
  const biasLat = Number.isFinite(biasOrigin?.lat) ? biasOrigin.lat : 10.85;
  const biasLon = Number.isFinite(biasOrigin?.lon) ? biasOrigin.lon : 106.75;
  const variants = expandQueryAliases(query).slice(0, 2);
  const vb = REGION_VIEWBOX;
  const requests = variants.map((variant) => {
    const params = new URLSearchParams([
      ["q", variant],
      ["lat", biasLat.toFixed(4)],
      ["lon", biasLon.toFixed(4)],
      ["limit", "6"],
      ["lang", "default"],
      ["bbox", `${vb.left},${vb.bottom},${vb.right},${vb.top}`],
    ]);
    return fetch(`${PHOTON_URL}?${params.toString()}`, { signal })
      .then((resp) => (resp.ok ? resp.json() : { features: [] }))
      .catch(() => ({ features: [] }));
  });
  const responses = await Promise.all(requests);
  const features = responses.flatMap((geo) => geo.features || []);
  const deduped = [];
  const seen = new Set();
  for (const f of features) {
    if (!f.geometry?.coordinates) continue;
    const key = `${f.geometry.coordinates[0].toFixed(4)},${f.geometry.coordinates[1].toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(f);
  }
  return deduped.map(photonToSuggestion);
}

function photonToSuggestion(f) {
  const p = f.properties || {};
  const displayName = [
    p.name,
    p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street,
    p.district,
    p.city,
    p.state,
  ]
    .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
    .join(", ");
  return {
    name: p.name || p.street || "Địa điểm",
    displayName: displayName || "TP. Hồ Chí Minh",
    lat: f.geometry.coordinates[1],
    lon: f.geometry.coordinates[0],
    source: "photon",
  };
}

/**
 * Geocode đầy đủ (khi bấm Tìm): Photon trước, rồi Nominatim cho tên cũ/mới kiểu hành chính.
 */
export async function geocodeHcmc(query, biasOrigin = null, signal = undefined) {
  const cacheKey = stripVietnameseAccents(query).toLowerCase();
  const cached = readGeocodeCache(cacheKey);
  if (cached) return cached;

  let results = [];
  try {
    results = await geocodePhoton(query, biasOrigin, signal);
  } catch (err) {
    if (err?.name === "AbortError") throw err;
  }
  if (!results.length) {
    results = await geocodeNominatim(query, signal);
  }
  if (results.length) writeGeocodeCache(cacheKey, results.slice(0, 8));
  return results;
}

export async function geocodeFull(query, biasOrigin = null, signal = undefined) {
  const photon = await geocodeHcmc(query, biasOrigin, signal).catch(() => []);
  if (photon.length) return photon;
  return geocodeNominatim(query, signal).catch(() => []);
}

async function geocodeNominatim(query, signal) {
  const vb = REGION_VIEWBOX;
  const variants = expandQueryAliases(query);
  for (const variant of variants) {
    const params = new URLSearchParams([
      ["format", "jsonv2"],
      ["q", variant],
      ["limit", "6"],
      ["accept-language", "vi"],
      ["addressdetails", "1"],
      ["viewbox", `${vb.left},${vb.top},${vb.right},${vb.bottom}`],
      ["bounded", "1"],
    ]);
    const res = await fetch(`${NOMINATIM_URL}?${params.toString()}`, { signal });
    if (!res.ok) continue;
    const data = await res.json();
    const items = (Array.isArray(data) ? data : []).map((r) => ({
      name: r.name || r.display_name?.split(",")[0] || variant,
      displayName: r.display_name || variant,
      lat: Number(r.lat),
      lon: Number(r.lon),
      source: "nominatim",
    }));
    if (items.length) return items;
  }
  return [];
}

function mapVietMapSignToTurnType(sign) {
  switch (Number(sign)) {
    case 4:
      return 4;
    case -1:
    case -2:
    case -3:
      return 1;
    case 1:
    case 2:
    case 3:
      return 2;
    case -7:
    case 7:
    case -8:
    case 8:
      return 3;
    default:
      return 0;
  }
}

function mapVietMapSignToRte1Kind(sign) {
  switch (Number(sign)) {
    case 1:
      return RTE1_KIND.SLIGHT_RIGHT;
    case 2:
      return RTE1_KIND.RIGHT;
    case 3:
      return RTE1_KIND.SHARP_RIGHT;
    case -1:
      return RTE1_KIND.SLIGHT_LEFT;
    case -2:
      return RTE1_KIND.LEFT;
    case -3:
      return RTE1_KIND.SHARP_LEFT;
    case 4:
      return RTE1_KIND.ARRIVE;
    case 6:
      return RTE1_KIND.ROUNDABOUT;
    case -7:
    case 7:
    case -8:
    case 8:
      return RTE1_KIND.UTURN;
    default:
      return RTE1_KIND.STRAIGHT;
  }
}

function mapOsrmManeuverToTurnType(maneuver) {
  if (!maneuver) return 0;
  if (maneuver.type === "arrive") return 4;
  const mod = maneuver.modifier || "";
  if (mod.includes("uturn")) return 3;
  if (mod.includes("left")) return 1;
  if (mod.includes("right")) return 2;
  return 0;
}

function mapOsrmManeuverToRte1Kind(maneuver) {
  if (!maneuver) return RTE1_KIND.STRAIGHT;
  const t = maneuver.type || "";
  const mod = maneuver.modifier || "straight";
  if (t === "depart") return RTE1_KIND.DEPART;
  if (t === "arrive") return RTE1_KIND.ARRIVE;
  if (t === "roundabout" || t === "rotary" || t === "roundabout turn") return RTE1_KIND.ROUNDABOUT;
  switch (mod) {
    case "slight right":
      return RTE1_KIND.SLIGHT_RIGHT;
    case "right":
      return RTE1_KIND.RIGHT;
    case "sharp right":
      return RTE1_KIND.SHARP_RIGHT;
    case "uturn":
      return RTE1_KIND.UTURN;
    case "sharp left":
      return RTE1_KIND.SHARP_LEFT;
    case "left":
      return RTE1_KIND.LEFT;
    case "slight left":
      return RTE1_KIND.SLIGHT_LEFT;
    default:
      return RTE1_KIND.STRAIGHT;
  }
}

function viManeuverLabel(turnType, streetName) {
  const street = streetName ? ` vào ${streetName}` : "";
  switch (turnType) {
    case 1:
      return `Rẽ trái${street}`;
    case 2:
      return `Rẽ phải${street}`;
    case 3:
      return `Quay đầu${street}`;
    case 4:
      return "Đã tới điểm trả/đón khách";
    default:
      return streetName ? `Đi thẳng theo ${streetName}` : "Đi thẳng";
  }
}

/**
 * Cảnh báo tuyến cho xe máy: đoạn cao tốc, hầm, cầu lớn có thể hạn chế xe máy.
 */
export function analyzeMotorcycleRoute(route) {
  const notes = [];
  const seen = new Set();
  for (const s of route?.steps || []) {
    const name = String(s.street || "");
    if (!name) continue;
    let kind = "";
    if (/cao\s*tốc/i.test(name)) kind = "expressway";
    else if (/hầm/i.test(name)) kind = "tunnel";
    else if (/cầu/i.test(name)) kind = "bridge";
    if (!kind) continue;
    const key = `${kind}:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    notes.push({ kind, name });
  }
  return notes;
}

function findClosestCoordIndex(coords, targetLat, targetLon, startIdx = 0) {
  let bestIdx = startIdx;
  let bestD = Infinity;
  for (let i = startIdx; i < coords.length; i++) {
    const dLat = coords[i][0] - targetLat;
    const dLon = coords[i][1] - targetLon;
    const d2 = dLat * dLat + dLon * dLon;
    if (d2 < bestD) {
      bestD = d2;
      bestIdx = i;
    }
  }
  return bestIdx;
}

async function routeWithVietMap(origin, dest, apiKey) {
  const params = new URLSearchParams([
    ["apikey", apiKey],
    ["point", `${origin.lat},${origin.lon}`],
    ["point", `${dest.lat},${dest.lon}`],
    ["vehicle", "motorcycle"],
    ["points_encoded", "false"],
  ]);
  const res = await fetch(`https://maps.vietmap.vn/api/route/v4?${params.toString()}`);
  if (!res.ok) throw new Error(`VietMap HTTP ${res.status}`);
  const data = await res.json();
  const path = data?.paths?.[0];
  if (!path || !path.points?.coordinates?.length) {
    throw new Error("VietMap không trả về tọa độ tuyến.");
  }

  const coords = path.points.coordinates.map(([lon, lat]) => [lat, lon]);
  const rawInst = Array.isArray(path.instructions) ? path.instructions : [];
  const steps = rawInst.map((inst) => {
    const turnType = mapVietMapSignToTurnType(inst.sign);
    const rte1Kind = mapVietMapSignToRte1Kind(inst.sign);
    const exit = Number(inst.exit_number || 0);
    const street = inst.street_name || inst.text || "";
    const coordIdx = Array.isArray(inst.interval) ? inst.interval[0] : 0;
    return {
      turnType,
      rte1Kind,
      exit,
      street,
      instruction: inst.text || viManeuverLabel(turnType, street),
      distM: Math.round(inst.distance || 0),
      loc: coords[coordIdx] || coords[0],
      coordIdx,
    };
  });

  return {
    engine: "VietMap v4 (Xe máy)",
    coords,
    distanceM: Math.round(path.distance || 0),
    durationS: Math.round((path.time || 0) / 1000),
    steps,
  };
}

async function routeWithOsrm(origin, dest, customUrl = "", customKey = "") {
  const base = (customUrl || "https://router.project-osrm.org").replace(/\/+$/, "");
  const url =
    `${base}/route/v1/driving/` +
    `${origin.lon},${origin.lat};${dest.lon},${dest.lat}` +
    `?overview=full&geometries=geojson&steps=true`;

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), customUrl ? 4000 : 10000) : null;
  const headers = customKey ? { "X-Route-Key": customKey } : {};

  let res;
  try {
    res = await fetch(url, { headers, signal: controller?.signal });
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const data = await res.json();
  const route = data?.routes?.[0];
  if (!route || !route.geometry?.coordinates?.length) {
    throw new Error("OSRM không tìm thấy tuyến đường.");
  }

  const coords = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
  const legSteps = route.legs?.[0]?.steps || [];
  let cursor = 0;
  const steps = legSteps.map((s) => {
    const turnType = mapOsrmManeuverToTurnType(s.maneuver);
    const rte1Kind = mapOsrmManeuverToRte1Kind(s.maneuver);
    const exit = rte1Kind === RTE1_KIND.ROUNDABOUT ? Number(s.maneuver?.exit || 0) : 0;
    const street = s.name || "";
    const [mLon, mLat] = s.maneuver?.location || [coords[0][1], coords[0][0]];
    cursor = findClosestCoordIndex(coords, mLat, mLon, cursor);
    return {
      turnType,
      rte1Kind,
      exit,
      street,
      instruction: viManeuverLabel(turnType, street),
      distM: Math.round(s.distance || 0),
      loc: [mLat, mLon],
      coordIdx: cursor,
    };
  });

  return {
    engine: customUrl ? "OSRM Xe máy riêng" : "OSRM (Fallback Xe máy)",
    coords,
    distanceM: Math.round(route.distance || 0),
    durationS: Math.round(route.duration || 0),
    steps,
  };
}

export async function fetchMotorcycleRoute(origin, dest, options = "") {
  const opts =
    typeof options === "string"
      ? { vietmapApiKey: options, customOsrmUrl: "", customOsrmKey: "" }
      : options || {};

  const trimmedKey = String(opts.vietmapApiKey || "").trim();
  if (trimmedKey) {
    try {
      return await routeWithVietMap(origin, dest, trimmedKey);
    } catch (err) {
      console.warn("[EXACT-ROUTE] VietMap lỗi, tự động chuyển OSRM:", err.message);
    }
  }

  const customOsrm = String(opts.customOsrmUrl || "").trim();
  if (customOsrm) {
    try {
      return await routeWithOsrm(origin, dest, customOsrm, String(opts.customOsrmKey || "").trim());
    } catch (err) {
      console.warn("[EXACT-ROUTE] Máy chủ OSRM riêng lỗi/quá 4s, chuyển về OSRM công cộng:", err.message);
    }
  }

  return await routeWithOsrm(origin, dest);
}

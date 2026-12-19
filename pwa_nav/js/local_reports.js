/**
 * Báo cáo nhanh 1 chạm (Crowdsourced Local): Camera / Đèn đỏ / 1 chiều / Ngập nước / Kẹt xe / Chốt kiểm tra.
 * Lưu trong localStorage, xuất/nhập file JSON để tài xế chia sẻ cho nhau.
 * Camera & Đèn đỏ do tài xế gắn cũng được đưa vào AlertsEngine để cảnh báo khi tới gần.
 */

export const REPORT_TYPES = {
  camera: { label: "Camera", icon: "📷", color: "#EF4444", alertKind: 1, speedLimit: 50, radiusM: 250 },
  redlight: { label: "Đèn đỏ", icon: "🚦", color: "#FB923C", alertKind: 2, speedLimit: 50, radiusM: 220 },
  oneway: { label: "Đường 1 chiều", icon: "⬆", color: "#38BDF8", alertKind: 0, speedLimit: 0, radiusM: 0 },
  flood: { label: "Ngập nước", icon: "🌊", color: "#0EA5E9", alertKind: 0, speedLimit: 0, radiusM: 0 },
  jam: { label: "Kẹt xe", icon: "🚧", color: "#F59E0B", alertKind: 0, speedLimit: 0, radiusM: 0 },
  checkpoint: { label: "Chốt kiểm tra", icon: "👮", color: "#A855F7", alertKind: 0, speedLimit: 0, radiusM: 0 },
};

export const REPORTS_KEY = "exact_local_reports_v1";

function nowIso() {
  return new Date().toISOString();
}

export class LocalReports {
  constructor(onChange) {
    this.onChange = onChange || (() => {});
    this.list = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(REPORTS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon)) : [];
    } catch {
      return [];
    }
  }

  _persist() {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(this.list));
    this.onChange(this.list);
  }

  getAll() {
    return this.list;
  }

  add(type, lat, lon, headingDeg = 0, note = "") {
    const def = REPORT_TYPES[type];
    if (!def || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const id = `rep-${type}-${Date.now()}`;
    const item = {
      id,
      type,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      dir_deg: Number.isFinite(headingDeg) ? Math.round(headingDeg) : -1,
      ts: nowIso(),
      note: String(note || "").slice(0, 120),
    };
    this.list.push(item);
    if (this.list.length > 500) this.list.shift();
    this._persist();
    return item;
  }

  remove(id) {
    this.list = this.list.filter((r) => r.id !== id);
    this._persist();
  }

  clear() {
    this.list = [];
    this._persist();
  }

  toAlertPoints() {
    return this.list
      .filter((r) => REPORT_TYPES[r.type]?.alertKind > 0)
      .map((r) => {
        const def = REPORT_TYPES[r.type];
        return {
          id: r.id,
          name: `${def.label} (tài xế báo)`,
          road: "Báo cáo cộng đồng",
          lat: r.lat,
          lon: r.lon,
          kind: def.alertKind,
          speed_limit: def.speedLimit,
          dir_deg: r.dir_deg,
          radius_m: def.radiusM,
          source: "community-report",
          ts: r.ts,
        };
      });
  }

  exportJson() {
    return JSON.stringify(
      {
        app: "EXACT",
        version: 1,
        exportedAt: nowIso(),
        reports: this.list,
      },
      null,
      2
    );
  }

  importJson(text, merge = true) {
    const data = JSON.parse(text);
    const arr = Array.isArray(data) ? data : Array.isArray(data?.reports) ? data.reports : null;
    if (!arr) throw new Error("File không chứa danh sách báo cáo hợp lệ.");
    const valid = arr.filter(
      (r) => REPORT_TYPES[r.type] && Number.isFinite(r.lat) && Number.isFinite(r.lon)
    );
    if (!valid.length) throw new Error("File không có báo cáo nào hợp lệ.");
    if (!merge) {
      this.list = valid.map((r) => ({ ...r, id: r.id || `rep-${r.type}-${Math.random().toString(36).slice(2, 8)}` }));
    } else {
      const ids = new Set(this.list.map((r) => r.id));
      for (const r of valid) {
        if (ids.has(r.id)) continue;
        ids.add(r.id);
        this.list.push({ ...r, id: r.id || `rep-${r.type}-${Math.random().toString(36).slice(2, 8)}` });
      }
    }
    this._persist();
    return valid.length;
  }
}

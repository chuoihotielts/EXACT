/**
 * Quản lý bản đồ Leaflet tối giản cho tài xế:
 * - Nền CARTO sạch (không icon quán xá), tách lớp tên đường riêng cho Ngày/Đêm, fallback OSM nếu lỗi tile
 * - Heading-up: xoay khung bản đồ theo hướng xe (CSS var --map-rot), popup/attribution được xoay ngược lại
 * - Lớp: camera (đỏ, có hình nón hướng quét), đèn đỏ (cam), 1 chiều (mũi tên xanh), trạm sạc, điểm nóng, báo cáo
 */
import { ALERT_RED_LIGHT, ALERT_SPEED_CAM } from "./alerts_engine.js";

const TILE_CONFIGS = {
  dark: {
    base: "https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png",
    labels: "https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
    cssFilter: "contrast(1.12) brightness(0.92) saturate(0.7)",
  },
  day: {
    base: "https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png",
    labels: "https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
    cssFilter: "contrast(1.15) saturate(0.55) brightness(1.04)",
  },
};

const OSM_FALLBACK = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: "&copy; OpenStreetMap contributors",
};

const LAYER_KEYS = ["cam", "red", "oneway", "stations", "hotspots", "reports"];
const LAYER_VIS_KEY = "exact_map_layers";

function loadLayerPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYER_VIS_KEY) || "{}");
    const out = {};
    for (const k of LAYER_KEYS) out[k] = raw[k] !== false;
    return out;
  } catch {
    return Object.fromEntries(LAYER_KEYS.map((k) => [k, true]));
  }
}

function saveLayerPrefs(prefs) {
  try {
    localStorage.setItem(LAYER_VIS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

export class MapView {
  constructor(containerId, onFallbackNotice, onManualZoom, onFollowChange) {
    this.containerId = containerId;
    this.onFallbackNotice = onFallbackNotice || (() => {});
    this.onManualZoom = onManualZoom || (() => {});
    this.onFollowChange = onFollowChange || (() => {});
    this.map = null;
    this.tileLayer = null;
    this.labelLayer = null;
    this.routeShadow = null;
    this.routeLine = null;
    this.routeArrow = null;
    this.destMarker = null;
    this.originMarker = null;
    this.bikeMarker = null;
    this.accuracyCircle = null;
    this.layers = {};
    this.layerPrefs = loadLayerPrefs();
    this.headingUp = false;
    this.mapRotationDeg = 0;
    this.followMode = true;
    this.theme = "dark";
    this.programmaticZoom = false;
    this.usingFallbackTiles = false;
    this.lastPuckHeading = null;
  }

  init(centerLat = 10.7769, centerLon = 106.7009) {
    if (typeof window === "undefined" || typeof window.L === "undefined") {
      this.onFallbackNotice(
        "Không tải được bản đồ nền Leaflet (kiểm tra mạng). HUD tốc độ, cảnh báo phạt nguội và WebSocket vẫn hoạt động bình thường."
      );
      return false;
    }

    const L = window.L;
    this._sizeCanvas();

    this.map = L.map(this.containerId, {
      zoomControl: false,
      attributionControl: true,
      fadeAnimation: true,
      zoomAnimation: true,
      markerZoomAnimation: false,
      worldCopyJump: false,
    }).setView([centerLat, centerLon], 16);

    this.layers.cam = L.layerGroup().addTo(this.map);
    this.layers.red = L.layerGroup().addTo(this.map);
    this.layers.oneway = L.layerGroup().addTo(this.map);
    this.layers.stations = L.layerGroup();
    this.layers.hotspots = L.layerGroup();
    this.layers.reports = L.layerGroup();
    this.setTheme(this.theme);

    this.map.on("dragstart", () => {
      this.setFollowMode(false);
    });

    this.map.on("zoomend", () => {
      if (!this.programmaticZoom) {
        this.onManualZoom(this.map.getZoom());
      }
      this.programmaticZoom = false;
    });

    if (typeof ResizeObserver !== "undefined") {
      const stage = document.getElementById(this.containerId)?.parentElement;
      if (stage) {
        new ResizeObserver(() => this.invalidateSize()).observe(stage);
      }
    }
    window.addEventListener("orientationchange", () => setTimeout(() => this.invalidateSize(), 250));

    const bikeHtml =
      '<div class="bike-puck" aria-hidden="true">' +
      '<svg viewBox="0 0 36 36" width="36" height="36">' +
      '<circle cx="18" cy="18" r="16" fill="rgba(0,194,168,0.22)" stroke="#00C2A8" stroke-width="2"/>' +
      '<path d="M18 6 L27 27 L18 22 L9 27 Z" fill="#00E0B0" stroke="#0B1220" stroke-width="1.5"/>' +
      "</svg></div>";

    this.bikeMarker = L.marker([centerLat, centerLon], {
      icon: L.divIcon({
        className: "bike-marker-wrap",
        html: bikeHtml,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      }),
      zIndexOffset: 900,
      interactive: false,
    }).addTo(this.map);

    this.applyLayerPrefs();
    return true;
  }

  _sizeCanvas() {
    const canvas = document.getElementById(this.containerId);
    if (!canvas) return;
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    const diag = Math.ceil(Math.hypot(w, h)) + 4;
    canvas.style.width = `${diag}px`;
    canvas.style.height = `${diag}px`;
  }

  invalidateSize() {
    if (!this.map) return;
    this._sizeCanvas();
    this.map.invalidateSize({ animate: false });
    if (this.followMode && this.bikeMarker) {
      const ll = this.bikeMarker.getLatLng();
      this.map.setView(ll, this.map.getZoom(), { animate: false });
    }
  }

  setTheme(theme) {
    this.theme = theme === "day" ? "day" : "dark";
    if (!this.map || typeof window.L === "undefined") return;
    const L = window.L;
    const cfg = TILE_CONFIGS[this.theme];
    this._removeTiles();
    document.getElementById(this.containerId)?.classList.toggle("tiles-fallback", Boolean(this.usingFallbackTiles));

    if (this.usingFallbackTiles) {
      this.tileLayer = L.tileLayer(OSM_FALLBACK.url, {
        maxZoom: 19,
        attribution: OSM_FALLBACK.attribution,
      }).addTo(this.map);
      return;
    }

    this.tileLayer = L.tileLayer(cfg.base, {
      maxZoom: 20,
      subdomains: "abcd",
      attribution: cfg.attribution,
      detectRetina: true,
    });
    this.labelLayer = L.tileLayer(cfg.labels, {
      maxZoom: 20,
      subdomains: "abcd",
      attribution: "",
      detectRetina: true,
      opacity: 0.95,
    });
    let errors = 0;
    this.tileLayer.on("tileerror", () => {
      errors++;
      if (errors === 3) {
        this.usingFallbackTiles = true;
        this.setTheme(this.theme);
        this.onFallbackNotice("Nền bản đồ sạch (CARTO) không tải được, đã chuyển sang nền OpenStreetMap.");
      }
    });
    this.tileLayer.addTo(this.map);
    this.labelLayer.addTo(this.map);
  }

  _removeTiles() {
    if (this.tileLayer) {
      this.map.removeLayer(this.tileLayer);
      this.tileLayer = null;
    }
    if (this.labelLayer) {
      this.map.removeLayer(this.labelLayer);
      this.labelLayer = null;
    }
  }

  setFollowMode(follow) {
    const next = Boolean(follow);
    if (this.followMode !== next) {
      this.followMode = next;
      if (!next) this.setRotation(0);
      this.onFollowChange(next);
    }
  }

  setHeadingUp(enable) {
    this.headingUp = Boolean(enable);
    if (!this.headingUp) this.setRotation(0);
  }

  setRotation(deg) {
    if (!this.headingUp || !this.followMode) deg = 0;
    const canvas = document.getElementById(this.containerId);
    if (!canvas) return;
    if (Math.abs(deg - this.mapRotationDeg) < 0.5) return;
    this.mapRotationDeg = deg;
    canvas.style.setProperty("--map-rot", `${(-deg).toFixed(1)}deg`);
    canvas.classList.toggle("is-rotated", Math.abs(deg) > 0.5);
  }

  getLayerPrefs() {
    return { ...this.layerPrefs };
  }

  setLayerVisible(name, visible) {
    if (!LAYER_KEYS.includes(name) || !this.map) return;
    this.layerPrefs[name] = Boolean(visible);
    saveLayerPrefs(this.layerPrefs);
    this._applyLayer(name);
  }

  applyLayerPrefs() {
    for (const k of LAYER_KEYS) this._applyLayer(k);
  }

  _applyLayer(name) {
    const group = this.layers[name];
    if (!group || !this.map) return;
    if (this.layerPrefs[name]) {
      if (!this.map.hasLayer(group)) group.addTo(this.map);
    } else if (this.map.hasLayer(group)) {
      this.map.removeLayer(group);
    }
  }

  setOnewayVisible(visible) {
    this.setLayerVisible("oneway", visible);
  }

  get onewayVisible() {
    return Boolean(this.layerPrefs.oneway);
  }

  renderOnewaySegments(segments) {
    if (!this.map || !this.layers.oneway || typeof window.L === "undefined") return;
    const L = window.L;
    this.layers.oneway.clearLayers();
    if (!Array.isArray(segments)) return;

    for (const seg of segments) {
      const line = L.polyline(
        [
          [seg.aLat, seg.aLon],
          [seg.bLat, seg.bLon],
        ],
        {
          color: "#38BDF8",
          weight: 4,
          opacity: 0.55,
          dashArray: "6, 8",
          interactive: false,
        }
      );
      line.addTo(this.layers.oneway);

      const midLat = (seg.aLat + seg.bLat) * 0.5;
      const midLon = (seg.aLon + seg.bLon) * 0.5;
      const arrow = L.marker([midLat, midLon], {
        interactive: false,
        icon: L.divIcon({
          className: "oneway-arrow-wrap",
          html: `<div class="oneway-arrow" style="transform:rotate(${Math.round(seg.dirDeg)}deg)">↑</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
      });
      arrow.addTo(this.layers.oneway);

      const label = L.tooltip(
        { permanent: false, direction: "top", className: "oneway-tip" },
        L.marker([midLat, midLon])
      );
      label.setContent(
        `<strong>↑ ${seg.name}</strong><br/>${seg.note || "Đường một chiều"}<br/>` +
          `<small>Giới hạn ${seg.maxspeed || 50} km/h • Nguồn: ${seg.source || "dữ liệu mẫu"}</small>`
      );
      label.addTo(this.layers.oneway);
    }
  }

  _coneIcon(dirDeg) {
    const svg =
      '<svg viewBox="0 0 40 40" width="40" height="40" class="cam-cone-svg">' +
      '<path d="M20 20 L12 4 A18 18 0 0 1 28 4 Z" fill="rgba(239,68,68,0.28)" stroke="rgba(239,68,68,0.7)" stroke-width="1"/>' +
      "</svg>";
    return window.L.divIcon({
      className: "cam-cone-wrap",
      html: `<div class="cam-cone" style="transform:rotate(${Math.round(dirDeg)}deg)">${svg}</div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });
  }

  renderAlerts(points) {
    if (!this.map || typeof window.L === "undefined") return;
    const L = window.L;
    this.layers.cam.clearLayers();
    this.layers.red.clearLayers();

    for (const pt of points) {
      const kind = Number(pt.kind) || ALERT_SPEED_CAM;
      const isRed = kind === ALERT_RED_LIGHT;
      const color = isRed ? "#FB923C" : "#EF4444";
      const group = isRed ? this.layers.red : this.layers.cam;

      if (pt.dir_deg >= 0) {
        L.marker([pt.lat, pt.lon], { interactive: false, icon: this._coneIcon(pt.dir_deg) }).addTo(group);
      }

      const marker = L.circleMarker([pt.lat, pt.lon], {
        radius: 7,
        color: "#0B1220",
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      });
      const dirTxt = pt.dir_deg >= 0 ? `${pt.dir_deg}°` : "Mọi hướng";
      const srcLabel =
        pt.source === "osm"
          ? "OSM Overpass"
          : pt.source === "community-report"
            ? "Tài xế báo cáo"
            : pt.source === "custom"
              ? "Tự gắn"
              : "Tham khảo cộng đồng";
      marker.bindPopup(
        `<strong>${pt.name || pt.road || "Điểm cảnh báo"}</strong><br/>` +
          `Loại: ${isRed ? "Vượt đèn đỏ" : "Phạt nguội / bắn tốc"} • Giới hạn ${pt.speed_limit || 50} km/h<br/>` +
          `Hướng quét: ${dirTxt} • Bán kính ${pt.radius_m || 250} m<br/>` +
          `<small>Nguồn: ${srcLabel}</small>`
      );
      marker.addTo(group);
    }
  }

  renderStations(stations) {
    if (!this.map || !this.layers.stations || typeof window.L === "undefined") return;
    const L = window.L;
    this.layers.stations.clearLayers();
    for (const st of stations || []) {
      L.circleMarker([st.lat, st.lon], {
        radius: 7,
        color: "#0B1220",
        weight: 2,
        fillColor: "#22C55E",
        fillOpacity: 0.95,
      })
        .bindPopup(
          `<strong>🔋 ${st.name || "Trạm sạc"}</strong><br/>` +
            `${st.operator ? `Vận hành: ${st.operator}<br/>` : ""}` +
            `${st.socketType ? `Cổng: ${st.socketType}<br/>` : ""}` +
            `<small>Nguồn: OSM OpenStreetMap</small>`
        )
        .addTo(this.layers.stations);
    }
  }

  renderHotspots(hotspots, activeId = null) {
    if (!this.map || !this.layers.hotspots || typeof window.L === "undefined") return;
    const L = window.L;
    this.layers.hotspots.clearLayers();
    const groupIcon = { airport: "✈", center: "★", hospital: "✚", industrial: "🏭" };
    for (const h of hotspots || []) {
      L.marker([h.lat, h.lon], {
        icon: L.divIcon({
          className: "hotspot-marker-wrap",
          html: `<div class="hotspot-marker${h.id === activeId ? " is-active" : ""}">${groupIcon[h.group] || "★"}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        title: h.name,
      })
        .bindPopup(`<strong>${h.name}</strong><br/><small>Điểm tham chiếu địa danh (sai số ~300 m)</small>`)
        .addTo(this.layers.hotspots);
    }
  }

  renderReports(reports) {
    if (!this.map || !this.layers.reports || typeof window.L === "undefined") return;
    const L = window.L;
    this.layers.reports.clearLayers();
    const colors = { camera: "#EF4444", redlight: "#FB923C", oneway: "#38BDF8", flood: "#0EA5E9", jam: "#F59E0B", checkpoint: "#A855F7" };
    const labels = { camera: "Camera", redlight: "Đèn đỏ", oneway: "Đường 1 chiều", flood: "Ngập nước", jam: "Kẹt xe", checkpoint: "Chốt kiểm tra" };
    for (const r of reports || []) {
      const color = colors[r.type] || "#94A3B8";
      const m = L.circleMarker([r.lat, r.lon], {
        radius: 8,
        color: "#FFFFFF",
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      });
      m.bindPopup(
        `<strong>${labels[r.type] || r.type}</strong><br/>` +
          `<small>${new Date(r.ts).toLocaleString("vi-VN")}</small>` +
          `${r.note ? `<br/>${r.note}` : ""}<br/>` +
          `<button type="button" class="btn-report-delete" data-id="${r.id}">Xóa báo cáo này</button>`
      );
      m.on("popupopen", (e) => {
        const node = e.popup.getElement()?.querySelector(".btn-report-delete");
        if (node) {
          node.addEventListener("click", () => {
            if (this.onReportDelete) this.onReportDelete(node.getAttribute("data-id"));
            this.map.closePopup();
          });
        }
      });
      m.addTo(this.layers.reports);
    }
  }

  renderRoute(route, destLabel = "Điểm đến", origin = null) {
    if (!this.map || typeof window.L === "undefined") return;
    const L = window.L;
    this.clearRoute();

    if (!route || !route.coords?.length) return;

    if (origin && Number.isFinite(origin.lat)) {
      this.originMarker = L.circleMarker([origin.lat, origin.lon], {
        radius: 7,
        color: "#0F9D58",
        weight: 3,
        fillColor: "#FFFFFF",
        fillOpacity: 1,
        interactive: false,
      }).addTo(this.map);
    }

    this.routeShadow = L.polyline(route.coords, {
      color: "#0B1220",
      weight: 11,
      opacity: 0.55,
      interactive: false,
    }).addTo(this.map);

    this.routeLine = L.polyline(route.coords, {
      color: "#00E0B0",
      weight: 6,
      opacity: 1,
      interactive: false,
    }).addTo(this.map);

    const last = route.coords[route.coords.length - 1];
    this.destMarker = L.marker(last, {
      icon: L.divIcon({
        className: "dest-marker-wrap",
        html: '<div class="dest-marker"><span>🏁</span></div>',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      }),
      title: destLabel,
      zIndexOffset: 600,
    })
      .bindPopup(`<strong>Điểm đến: ${destLabel}</strong>`)
      .addTo(this.map);

    this.updateTurnArrow(navFromRoute(route));
    this.fitRoute();
  }

  updateTurnArrow(nav = null) {
    if (!this.map || !this.routeLine || typeof window.L === "undefined") return;
    const L = window.L;
    if (this.routeArrow) {
      this.map.removeLayer(this.routeArrow);
      this.routeArrow = null;
    }
    if (!nav || !Number.isFinite(nav.turnLat)) return;
    const icons = {
      0: '<path d="M12 20V5M12 5l-5 5M12 5l5 5"/>',
      1: '<path d="M17 20v-8a3 3 0 0 0-3-3H6M6 9l4-4M6 9l4 4"/>',
      2: '<path d="M7 20v-8a3 3 0 0 1 3-3h8M18 9l-4-4M18 9l-4 4"/>',
      3: '<path d="M17 20v-9a5 5 0 0 0-10 0v7M7 17l-3-3M7 17l3-3"/>',
      4: '<circle cx="12" cy="10" r="3"/><path d="M12 21s6-5.3 6-11a6 6 0 1 0-12 0c0 5.7 6 11 6 11z"/>',
    };
    this.routeArrow = L.marker([nav.turnLat, nav.turnLon], {
      interactive: false,
      icon: L.divIcon({
        className: "turn-marker-wrap",
        html:
          `<div class="turn-marker"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" ` +
          `stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">` +
          `${icons[nav.turnType] || icons[0]}</svg></div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      }),
      zIndexOffset: 700,
    }).addTo(this.map);
  }

  fitRoute() {
    if (!this.map || !this.routeLine) return;
    this.programmaticZoom = true;
    this.map.fitBounds(this.routeLine.getBounds(), {
      padding: [56, 80],
      maxZoom: 16,
      animate: false,
    });
    this.programmaticZoom = false;
  }

  clearRoute() {
    if (!this.map) return;
    for (const key of ["routeShadow", "routeLine", "routeArrow", "destMarker", "originMarker"]) {
      if (this[key]) {
        this.map.removeLayer(this[key]);
        this[key] = null;
      }
    }
  }

  updateVehicle(lat, lon, headingDeg, forceCenter = false, accuracyM = 0) {
    if (!this.map || !this.bikeMarker) return;
    const L = window.L;
    this.bikeMarker.setLatLng([lat, lon]);

    if (this.headingUp && this.followMode) {
      this.setRotation(headingDeg);
      if (this.lastPuckHeading !== 0) {
        const puck0 = this.bikeMarker.getElement()?.querySelector(".bike-puck");
        if (puck0) puck0.style.transform = "rotate(0deg)";
        this.lastPuckHeading = 0;
      }
    } else if (this.lastPuckHeading !== headingDeg) {
      const puck = this.bikeMarker.getElement()?.querySelector(".bike-puck");
      if (puck) puck.style.transform = `rotate(${Math.round(headingDeg)}deg)`;
      this.lastPuckHeading = headingDeg;
    }

    if (accuracyM > 0 && accuracyM <= 200 && L) {
      if (!this.accuracyCircle) {
        this.accuracyCircle = L.circle([lat, lon], {
          radius: accuracyM,
          color: "#00C2A8",
          weight: 1,
          fillColor: "#00C2A8",
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(this.map);
      } else {
        this.accuracyCircle.setLatLng([lat, lon]);
        this.accuracyCircle.setRadius(accuracyM);
      }
    } else if (this.accuracyCircle) {
      this.map.removeLayer(this.accuracyCircle);
      this.accuracyCircle = null;
    }

    if (this.followMode || forceCenter) {
      this.map.panTo([lat, lon], { animate: !this.headingUp, duration: 0.14 });
    }
  }

  centerOn(lat, lon, zoom = 16) {
    this.setFollowMode(true);
    if (this.map) {
      this.programmaticZoom = true;
      this.map.setView([lat, lon], Math.max(this.map.getZoom(), zoom), { animate: true });
      this.programmaticZoom = false;
    }
  }

  setZoomSmooth(zoomLevel) {
    if (!this.map || !this.followMode) return;
    if (this.map.getZoom() !== zoomLevel) {
      this.programmaticZoom = true;
      this.map.setZoom(zoomLevel, { animate: !this.headingUp });
      this.programmaticZoom = false;
    }
  }
}

function navFromRoute(route) {
  const step = (route.steps || []).find((s) => Number(s.rte1Kind) !== 10 && Number(s.rte1Kind) !== 9);
  if (!step || !Array.isArray(step.loc)) return null;
  return { turnType: Number(step.turnType) || 0, turnLat: step.loc[0], turnLon: step.loc[1] };
}

/**
 * Quản lý bản đồ Leaflet TP.HCM, hiển thị camera phạt nguội, tuyến đường và mũi tên xe máy Xanh SM.
 */
import { ALERT_RED_LIGHT, ALERT_SPEED_CAM } from "./alerts_engine.js";

const TILE_CONFIGS = {
  dark: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
  },
  day: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
  },
};

export class MapView {
  constructor(containerId, onFallbackNotice, onManualZoom, onFollowChange) {
    this.containerId = containerId;
    this.onFallbackNotice = onFallbackNotice || (() => {});
    this.onManualZoom = onManualZoom || (() => {});
    this.onFollowChange = onFollowChange || (() => {});
    this.map = null;
    this.tileLayer = null;
    this.routeShadow = null;
    this.routeLine = null;
    this.destMarker = null;
    this.bikeMarker = null;
    this.accuracyCircle = null;
    this.alertLayer = null;
    this.onewayLayer = null;
    this.onewayVisible = true;
    this.followMode = true;
    this.theme = "dark";
    this.programmaticZoom = false;
  }

  init(centerLat = 10.7769, centerLon = 106.7009) {
    if (typeof window === "undefined" || typeof window.L === "undefined") {
      this.onFallbackNotice(
        "Không tải được bản đồ nền Leaflet (kiểm tra mạng). HUD tốc độ, cảnh báo phạt nguội và WebSocket vẫn hoạt động bình thường."
      );
      return false;
    }

    const L = window.L;
    this.map = L.map(this.containerId, {
      zoomControl: false,
      attributionControl: true,
    }).setView([centerLat, centerLon], 14);

    this.onewayLayer = L.layerGroup().addTo(this.map);
    this.alertLayer = L.layerGroup().addTo(this.map);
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
    }).addTo(this.map);

    return true;
  }

  setTheme(theme) {
    this.theme = theme === "day" ? "day" : "dark";
    if (!this.map || typeof window.L === "undefined") return;
    const L = window.L;
    const cfg = TILE_CONFIGS[this.theme];
    if (this.tileLayer) {
      this.map.removeLayer(this.tileLayer);
    }
    this.tileLayer = L.tileLayer(cfg.url, {
      maxZoom: 19,
      attribution: cfg.attribution,
    }).addTo(this.map);
  }

  setFollowMode(follow) {
    const next = Boolean(follow);
    if (this.followMode !== next) {
      this.followMode = next;
      this.onFollowChange(next);
    }
  }

  setOnewayVisible(visible) {
    this.onewayVisible = Boolean(visible);
    if (!this.map || !this.onewayLayer) return;
    if (this.onewayVisible) {
      if (!this.map.hasLayer(this.onewayLayer)) this.onewayLayer.addTo(this.map);
    } else if (this.map.hasLayer(this.onewayLayer)) {
      this.map.removeLayer(this.onewayLayer);
    }
  }

  renderOnewaySegments(segments) {
    if (!this.map || !this.onewayLayer || typeof window.L === "undefined") return;
    const L = window.L;
    this.onewayLayer.clearLayers();
    if (!Array.isArray(segments)) return;

    for (const seg of segments) {
      const line = L.polyline(
        [
          [seg.aLat, seg.aLon],
          [seg.bLat, seg.bLon],
        ],
        {
          color: "#38BDF8",
          weight: 3,
          opacity: 0.45,
          dashArray: "6, 8",
        }
      );
      line.bindPopup(
        `<strong>↑ Đường 1 chiều: ${seg.name}</strong><br/>` +
          `Giới hạn: ${seg.maxspeed || 50} km/h<br/>` +
          `${seg.note || ""}`
      );
      line.addTo(this.onewayLayer);

      const midLat = (seg.aLat + seg.bLat) * 0.5;
      const midLon = (seg.aLon + seg.bLon) * 0.5;
      const arrow = L.marker([midLat, midLon], {
        interactive: false,
        icon: L.divIcon({
          className: "oneway-arrow-wrap",
          html: `<div class="oneway-arrow" style="transform:rotate(${Math.round(seg.dirDeg)}deg)">↑</div>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        }),
      });
      arrow.addTo(this.onewayLayer);
    }

    this.setOnewayVisible(this.onewayVisible);
  }

  renderAlerts(points) {
    if (!this.map || !this.alertLayer || typeof window.L === "undefined") return;
    const L = window.L;
    this.alertLayer.clearLayers();

    for (const pt of points) {
      let color = "#F59E0B";
      let tag = "TĐ";
      if (pt.kind === ALERT_SPEED_CAM) {
        color = "#EF4444";
        tag = "CAM";
      } else if (pt.kind === ALERT_RED_LIGHT) {
        color = "#FB923C";
        tag = "ĐỎ";
      }

      const marker = L.circleMarker([pt.lat, pt.lon], {
        radius: 7,
        color: "#0B1220",
        weight: 2,
        fillColor: color,
        fillOpacity: 0.92,
      });

      const dirTxt = pt.dir_deg >= 0 ? `${pt.dir_deg}°` : "Mọi hướng";
      marker.bindPopup(
        `<strong>${pt.name || pt.road || "Điểm cảnh báo"}</strong><br/>` +
          `Loại: ${tag} | Giới hạn: ${pt.speed_limit || 50} km/h<br/>` +
          `Hướng quét: ${dirTxt} | Bán kính: ${pt.radius_m || 250} m`
      );
      marker.addTo(this.alertLayer);
    }
  }

  renderRoute(route, destLabel = "Điểm đến") {
    if (!this.map || typeof window.L === "undefined") return;
    const L = window.L;

    if (this.routeShadow) this.map.removeLayer(this.routeShadow);
    if (this.routeLine) this.map.removeLayer(this.routeLine);
    if (this.destMarker) this.map.removeLayer(this.destMarker);

    if (!route || !route.coords?.length) return;

    this.routeShadow = L.polyline(route.coords, {
      color: "#063D34",
      weight: 9,
      opacity: 0.85,
    }).addTo(this.map);

    this.routeLine = L.polyline(route.coords, {
      color: "#00E0B0",
      weight: 5,
      opacity: 0.98,
    }).addTo(this.map);

    const last = route.coords[route.coords.length - 1];
    this.destMarker = L.marker(last, {
      title: destLabel,
    })
      .bindPopup(`<strong>${destLabel}</strong>`)
      .addTo(this.map);

    this.map.fitBounds(this.routeLine.getBounds(), { padding: [48, 72] });
  }

  clearRoute() {
    if (!this.map) return;
    if (this.routeShadow) this.map.removeLayer(this.routeShadow);
    if (this.routeLine) this.map.removeLayer(this.routeLine);
    if (this.destMarker) this.map.removeLayer(this.destMarker);
    this.routeShadow = null;
    this.routeLine = null;
    this.destMarker = null;
  }

  updateVehicle(lat, lon, headingDeg, forceCenter = false, accuracyM = 0) {
    if (!this.map || !this.bikeMarker) return;
    const L = window.L;
    this.bikeMarker.setLatLng([lat, lon]);
    const el = this.bikeMarker.getElement();
    const puck = el?.querySelector(".bike-puck");
    if (puck) {
      puck.style.transform = `rotate(${Math.round(headingDeg)}deg)`;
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
      this.map.panTo([lat, lon], { animate: true, duration: 0.14 });
    }
  }

  centerOn(lat, lon, zoom = 16) {
    this.setFollowMode(true);
    if (this.map) {
      this.programmaticZoom = true;
      this.map.setView([lat, lon], Math.max(this.map.getZoom(), zoom), { animate: true });
    }
  }

  setZoomSmooth(zoomLevel) {
    if (!this.map || !this.followMode) return;
    if (this.map.getZoom() !== zoomLevel) {
      this.programmaticZoom = true;
      this.map.setZoom(zoomLevel, { animate: true });
    }
  }
}

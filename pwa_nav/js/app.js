import { AlertsEngine, ALERT_RED_LIGHT, ALERT_SPEED_CAM } from "./alerts_engine.js";
import { AudioFeedback } from "./audio.js";
import { MapView } from "./map_view.js";
import { NavEngine } from "./nav_engine.js";
import { normalizeOnewaySegments } from "./road_info.js";
import {
  HCMC_DEFAULT_ORIGIN,
  HCMC_HOTSPOTS,
  fetchMotorcycleRoute,
  resolveDestinationInput,
  suggestDestinations,
} from "./routing.js";
import { getSolarTheme } from "./solar_theme.js";
import { ExactWsClient } from "./ws_client.js";

const CUSTOM_CAMS_KEY = "exact_custom_alerts";
const VIETMAP_KEY_STORAGE = "exact_vietmap_apikey";
const CUSTOM_OSRM_URL_KEY = "exact_custom_osrm_url";
const CUSTOM_OSRM_KEY_KEY = "exact_custom_osrm_key";
const THEME_MODE_KEY = "exact_theme_mode";
const ESP_BOARD_KEY = "exact_esp_board";
const ESP_ROTATION_KEY = "exact_esp_rotation";
const OFF_ROUTE_M_KEY = "exact_off_route_m";
const RECENT_DESTS_KEY = "exact_recent_dests";
const IOS_BANNER_DISMISSED_KEY = "exact_ios_banner_dismissed";
const LOC_PROMPT_SKIPPED_KEY = "exact_loc_prompt_skipped";
const SHOW_ONEWAY_KEY = "exact_show_oneway";

const el = {
  appRoot: document.getElementById("appRoot"),
  mapFallbackBanner: document.getElementById("mapFallbackBanner"),
  maneuverBox: document.getElementById("maneuverBox"),
  turnIconWrap: document.getElementById("turnIconWrap"),
  turnDistText: document.getElementById("turnDistText"),
  routeEngineBadge: document.getElementById("routeEngineBadge"),
  turnStreetText: document.getElementById("turnStreetText"),
  currentStreetText: document.getElementById("currentStreetText"),
  wsBadge: document.getElementById("wsBadge"),
  wsBadgeText: document.getElementById("wsBadgeText"),
  gpsBadge: document.getElementById("gpsBadge"),
  gpsBadgeText: document.getElementById("gpsBadgeText"),
  onewayBadge: document.getElementById("onewayBadge"),
  iosInstallBanner: document.getElementById("iosInstallBanner"),
  btnDismissIosBanner: document.getElementById("btnDismissIosBanner"),
  alertBanner: document.getElementById("alertBanner"),
  alertKindIcon: document.getElementById("alertKindIcon"),
  alertTitle: document.getElementById("alertTitle"),
  alertSub: document.getElementById("alertSub"),
  alertDistPill: document.getElementById("alertDistPill"),
  toastMsg: document.getElementById("toastMsg"),
  speedValue: document.getElementById("speedValue"),
  limitSign: document.getElementById("limitSign"),
  limitValue: document.getElementById("limitValue"),
  nextLimitWrap: document.getElementById("nextLimitWrap"),
  nextLimitValue: document.getElementById("nextLimitValue"),
  nextLimitDist: document.getElementById("nextLimitDist"),
  btnRecenter: document.getElementById("btnRecenter"),
  btnToggleOneway: document.getElementById("btnToggleOneway"),
  btnTheme: document.getElementById("btnTheme"),
  btnMute: document.getElementById("btnMute"),
  btnAddCam: document.getElementById("btnAddCam"),
  btnOpenSettings: document.getElementById("btnOpenSettings"),
  btnToggleSheet: document.getElementById("btnToggleSheet"),
  sheetSummaryMini: document.getElementById("sheetSummaryMini"),
  originText: document.getElementById("originText"),
  btnLocateNow: document.getElementById("btnLocateNow"),
  routeForm: document.getElementById("routeForm"),
  destInput: document.getElementById("destInput"),
  btnClearDest: document.getElementById("btnClearDest"),
  destSuggestions: document.getElementById("destSuggestions"),
  btnPaste: document.getElementById("btnPaste"),
  btnFindRoute: document.getElementById("btnFindRoute"),
  hotspotChips: document.getElementById("hotspotChips"),
  routeSummaryRow: document.getElementById("routeSummaryRow"),
  routeDestName: document.getElementById("routeDestName"),
  routeMetrics: document.getElementById("routeMetrics"),
  etaBig: document.getElementById("etaBig"),
  btnStartGps: document.getElementById("btnStartGps"),
  btnStartSim: document.getElementById("btnStartSim"),
  btnStopNav: document.getElementById("btnStopNav"),
  simSpeedRange: document.getElementById("simSpeedRange"),
  simSpeedLabel: document.getElementById("simSpeedLabel"),
  settingsDialog: document.getElementById("settingsDialog"),
  btnCloseSettings: document.getElementById("btnCloseSettings"),
  wsUrlInput: document.getElementById("wsUrlInput"),
  btnWsConnect: document.getElementById("btnWsConnect"),
  lanPairingHint: document.getElementById("lanPairingHint"),
  vietmapKeyInput: document.getElementById("vietmapKeyInput"),
  customOsrmUrlInput: document.getElementById("customOsrmUrlInput"),
  customOsrmKeyInput: document.getElementById("customOsrmKeyInput"),
  themeModeSelect: document.getElementById("themeModeSelect"),
  solarHint: document.getElementById("solarHint"),
  chkAutoZoom: document.getElementById("chkAutoZoom"),
  btnPushRte1: document.getElementById("btnPushRte1"),
  btnDownloadRte1: document.getElementById("btnDownloadRte1"),
  rte1StatusHint: document.getElementById("rte1StatusHint"),
  espBoardSelect: document.getElementById("espBoardSelect"),
  espRotationSelect: document.getElementById("espRotationSelect"),
  offRouteSelect: document.getElementById("offRouteSelect"),
  btnApplyEspConfig: document.getElementById("btnApplyEspConfig"),
  chkWakeLock: document.getElementById("chkWakeLock"),
  chkBeep: document.getElementById("chkBeep"),
  chkVoice: document.getElementById("chkVoice"),
  chkAsciiWs: document.getElementById("chkAsciiWs"),
  tripLogHint: document.getElementById("tripLogHint"),
  btnExportCsv: document.getElementById("btnExportCsv"),
  btnClearCsv: document.getElementById("btnClearCsv"),
  btnForceAlertTest: document.getElementById("btnForceAlertTest"),
  btnTestOffRoute: document.getElementById("btnTestOffRoute"),
  btnTestWrongWay: document.getElementById("btnTestWrongWay"),
  btnShowIosGuide: document.getElementById("btnShowIosGuide"),
  btnClearCustomCams: document.getElementById("btnClearCustomCams"),
  customCamCount: document.getElementById("customCamCount"),
  locPermDialog: document.getElementById("locPermDialog"),
  locPermWarning: document.getElementById("locPermWarning"),
  btnAllowLocation: document.getElementById("btnAllowLocation"),
  btnSkipLocation: document.getElementById("btnSkipLocation"),
};

let toastTimer = null;
function showToast(msg, durationMs = 3800) {
  el.toastMsg.textContent = msg;
  el.toastMsg.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toastMsg.classList.add("hidden");
  }, durationMs);
}

function getTurnSvg(turnType) {
  const paths = {
    0: '<path d="M12 19V5M12 5l-5 5M12 5l5 5"/>',
    1: '<path d="M17 19v-7a3 3 0 0 0-3-3H6M6 9l4-4M6 9l4 4"/>',
    2: '<path d="M7 19v-7a3 3 0 0 1 3-3h8M18 9l-4-4M18 9l-4 4"/>',
    3: '<path d="M17 19v-8a5 5 0 0 0-10 0v6M7 17l-3-3M7 17l3-3"/>',
    4: '<path d="M12 21s6-5.3 6-11a6 6 0 1 0-12 0c0 5.7 6 11 6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  };
  const body = paths[turnType] || paths[0];
  return `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

function formatDist(m) {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.max(0, Math.round(m))} m`;
}

function loadCustomCams() {
  try {
    const raw = localStorage.getItem(CUSTOM_CAMS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveCustomCams(list) {
  localStorage.setItem(CUSTOM_CAMS_KEY, JSON.stringify(list));
  el.customCamCount.textContent = String(list.length);
}

let activeDestination = null;
const alertsEngine = new AlertsEngine();
const audio = new AudioFeedback();

const mapView = new MapView(
  "map",
  (msg) => {
    el.mapFallbackBanner.textContent = msg;
    el.mapFallbackBanner.classList.remove("hidden");
  },
  (zoomLevel) => {
    navEngine.notifyManualZoom(zoomLevel);
  },
  (isFollowing) => {
    el.btnRecenter.classList.toggle("is-following", isFollowing);
  }
);

function sendEspConfigOverWs() {
  const effectiveTheme = document.documentElement.getAttribute("data-theme") || "dark";
  return wsClient.sendTelemetry({
    type: "config_cmd",
    board_target: el.espBoardSelect.value,
    rotation: Number(el.espRotationSelect.value) || 0,
    night: effectiveTheme === "dark",
    off_route_m: Number(el.offRouteSelect.value) || 40,
  });
}

function applyThemeMode(mode) {
  const solar = getSolarTheme(navEngine.pose.lat, navEngine.pose.lon);
  el.solarHint.textContent = `Mặt trời TP.HCM: mọc ${solar.sunriseStr} • lặn ${solar.sunsetStr} (góc ${solar.elevationDeg}°)`;
  const effective = mode === "auto" ? (solar.theme === "day" ? "day" : "dark") : mode;
  document.documentElement.setAttribute("data-theme", effective);
  el.btnTheme.textContent = effective === "dark" ? "☀" : "🌙";
  mapView.setTheme(effective);
}

const wsClient = new ExactWsClient((status) => {
  el.wsBadge.classList.remove("is-live", "is-warn", "is-off");
  if (status === "connected") {
    el.wsBadge.classList.add("is-live");
    el.wsBadgeText.textContent = "WS: Đã nối";
    sendEspConfigOverWs();
    if (navEngine.routeMeta?.rte1Base64) {
      navEngine.pushRte1OverWs();
    }
  } else if (status === "connecting") {
    el.wsBadge.classList.add("is-warn");
    el.wsBadgeText.textContent = "WS: Đang nối...";
  } else if (status === "blocked") {
    el.wsBadge.classList.add("is-off");
    el.wsBadgeText.textContent = "WS: Bị chặn (HTTPS)";
    showToast("Trang HTTPS đang chặn ws:// nội bộ. Hãy dùng wss:// hoặc nạp tuyến xuống ESP32.");
  } else {
    el.wsBadge.classList.add("is-off");
    el.wsBadgeText.textContent = "WS: Ngắt";
  }
});

const navEngine = new NavEngine({
  alertsEngine,
  wsClient,
  audio,
  onError: (msg) => showToast(msg, 5500),
  onAutoZoom: (z) => {
    mapView.setZoomSmooth(z);
  },
  onOffRoute: async (pose) => {
    if (!activeDestination) return;
    showToast(`Lệch tuyến ${pose.distM} m — đang tự tính lại đường...`, 3500);
    await planRouteTo(activeDestination, { lat: pose.lat, lon: pose.lon }, true);
  },
  onStateUpdate: ({ mode, pose, userLocation, trackingEnabled, nav, alert, road, tripLogCount }) => {
    el.maneuverBox.classList.toggle("is-off-route", Boolean(nav.offRoute || road?.isWrongWay));
    el.turnIconWrap.innerHTML = getTurnSvg(nav.turnType);
    if (road?.isWrongWay) {
      el.turnDistText.textContent = "NGƯỢC CHIỀU";
      el.turnStreetText.textContent = road.roadName || "Đường 1 chiều!";
      el.currentStreetText.textContent = road.note || "Quay đầu ngay để tránh nguy hiểm!";
    } else if (nav.offRoute) {
      el.turnDistText.textContent = "LỆCH TUYẾN";
      el.turnStreetText.textContent = `Cách tuyến ${nav.offRouteDistM} m`;
      el.currentStreetText.textContent = "Quay lại đường hoặc chờ tự tính lại...";
    } else {
      el.turnDistText.textContent = nav.turnType === 4 ? "TỚI NƠI" : formatDist(nav.turnDistM);
      el.turnStreetText.textContent = nav.turnStreet || nav.instruction;
      const roadLabel = road?.roadName || nav.currentStreet;
      el.currentStreetText.textContent =
        nav.remainM > 0
          ? `${roadLabel} • Còn ${formatDist(nav.remainM)} (~${nav.etaMin} phút)`
          : roadLabel;
    }

    el.onewayBadge.classList.toggle("hidden", !road?.isOneway);
    if (road?.isOneway) {
      el.onewayBadge.textContent = road.isWrongWay ? "⛔ NGƯỢC CHIỀU" : "↑ 1 CHIỀU";
    }

    if (userLocation) {
      const accTxt = userLocation.accuracyM > 0 ? ` (±${Math.round(userLocation.accuracyM)}m)` : "";
      el.originText.textContent = `📍 Vị trí của bạn${accTxt}`;
      el.btnLocateNow.textContent = trackingEnabled ? "Đang theo dõi" : "Định vị lại";
    } else {
      el.originText.textContent = "📍 Điểm đi: Chợ Bến Thành (chưa định vị)";
      el.btnLocateNow.textContent = "Cho phép GPS";
    }

    el.speedValue.textContent = String(Math.round(pose.speedKmh));
    el.limitValue.textContent = String(alert.speedLimitKmh);
    el.limitSign.classList.toggle("is-overspeed", alert.overspeed);

    if (alert.nextSpeedLimitKmh > 0) {
      el.nextLimitWrap.classList.remove("hidden");
      el.nextLimitValue.textContent = String(alert.nextSpeedLimitKmh);
      el.nextLimitDist.textContent = `${alert.nextSpeedLimitDistM}m`;
    } else {
      el.nextLimitWrap.classList.add("hidden");
    }

    el.tripLogHint.textContent = `Đã ghi: ${tripLogCount} điểm tọa độ trong phiên này.`;

    el.gpsBadge.classList.remove("is-live", "is-warn", "is-idle");
    if (mode === "gps") {
      el.gpsBadge.classList.add("is-live");
      el.gpsBadgeText.textContent = "Đang dẫn đường";
    } else if (mode === "sim") {
      el.gpsBadge.classList.add("is-warn");
      el.gpsBadgeText.textContent = `Sim ${Math.round(pose.speedKmh)} km/h`;
    } else if (trackingEnabled && userLocation) {
      el.gpsBadge.classList.add("is-live");
      el.gpsBadgeText.textContent = `GPS ±${Math.round(userLocation.accuracyM || 0)}m`;
    } else {
      el.gpsBadge.classList.add("is-idle");
      el.gpsBadgeText.textContent = navEngine.route ? "Sẵn sàng đi" : "Chờ định vị";
    }

    el.btnStopNav.classList.toggle("hidden", mode === "idle");

    if (road?.isWrongWay) {
      el.alertBanner.classList.remove("hidden", "is-amber");
      el.alertBanner.classList.add("is-wrong-way");
      el.alertKindIcon.textContent = "⛔ 1C";
      el.alertTitle.textContent = "NGƯỢC CHIỀU ĐƯỜNG 1 CHIỀU!";
      el.alertSub.textContent = `${road.roadName} • ${road.note || "Quay đầu ngay!"}`;
      el.alertDistPill.textContent = "QUAY";
    } else if (alert.hasAlert) {
      el.alertBanner.classList.remove("hidden", "is-amber", "is-wrong-way");
      if (alert.kind === ALERT_RED_LIGHT) {
        el.alertKindIcon.textContent = "ĐÈN ĐỎ";
        el.alertBanner.classList.add("is-amber");
      } else if (alert.kind === ALERT_SPEED_CAM) {
        el.alertKindIcon.textContent = "CAM";
      } else {
        el.alertKindIcon.textContent = `${alert.speedLimitKmh}`;
        el.alertBanner.classList.add("is-amber");
      }
      el.alertTitle.textContent = alert.label;
      el.alertSub.textContent = `${alert.pointName ? alert.pointName + " • " : ""}Giới hạn ${alert.speedLimitKmh} km/h`;
      el.alertDistPill.textContent = `${alert.distM}m`;
    } else if (alert.overspeed) {
      el.alertBanner.classList.remove("hidden", "is-amber", "is-wrong-way");
      el.alertKindIcon.textContent = "VƯỢT";
      el.alertTitle.textContent = "QUÁ TỐC ĐỘ CHO PHÉP";
      el.alertSub.textContent = `Giảm xuống <= ${alert.speedLimitKmh} km/h`;
      el.alertDistPill.textContent = `${Math.round(pose.speedKmh)}`;
    } else {
      el.alertBanner.classList.add("hidden");
      el.alertBanner.classList.remove("is-wrong-way");
    }

    mapView.updateVehicle(pose.lat, pose.lon, pose.heading, false, pose.accuracyM || 0);
  },
});

function loadRecentDests() {
  try {
    const raw = localStorage.getItem(RECENT_DESTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveRecentDest(dest) {
  if (!dest || !Number.isFinite(dest.lat) || !Number.isFinite(dest.lon)) return;
  const list = loadRecentDests().filter(
    (d) => !(Math.abs(d.lat - dest.lat) < 0.0005 && Math.abs(d.lon - dest.lon) < 0.0005)
  );
  list.unshift({ name: dest.name, displayName: dest.displayName || dest.name, lat: dest.lat, lon: dest.lon });
  localStorage.setItem(RECENT_DESTS_KEY, JSON.stringify(list.slice(0, 6)));
}

function hideSuggestions() {
  el.destSuggestions.classList.add("hidden");
  el.destSuggestions.innerHTML = "";
}

function renderSuggestions(items, headerLabel = "") {
  el.destSuggestions.innerHTML = "";
  if (!items || !items.length) {
    hideSuggestions();
    return;
  }

  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "suggestion-item";
    btn.setAttribute("role", "option");

    let icon = "📍";
    if (item.source === "recent") icon = "🕘";
    else if (item.source === "hotspot") icon = "⭐";
    else if (item.source === "coords" || item.source === "short_url") icon = "🔗";

    const title = item.name || item.displayName || "Địa điểm";
    const sub = item.displayName && item.displayName !== title ? item.displayName : headerLabel;

    btn.innerHTML =
      `<span class="suggestion-icon" aria-hidden="true">${icon}</span>` +
      `<span class="suggestion-copy">` +
      `<div class="suggestion-title"></div>` +
      `<div class="suggestion-sub"></div>` +
      `</span>`;
    btn.querySelector(".suggestion-title").textContent = title;
    btn.querySelector(".suggestion-sub").textContent = sub || "TP. Hồ Chí Minh";

    btn.addEventListener("pointerdown", (e) => {
      // Dùng pointerdown để chạy trước khi input blur trên Safari iOS
      e.preventDefault();
    });
    btn.addEventListener("click", async () => {
      hideSuggestions();
      if (item.source === "short_url" && item.rawUrl) {
        el.destInput.value = item.rawUrl;
        el.btnClearDest.classList.remove("hidden");
        try {
          const resolved = await resolveDestinationInput(item.rawUrl);
          await planRouteTo(resolved);
        } catch (err) {
          showToast(err.message, 5000);
        }
        return;
      }
      el.destInput.value = title;
      el.btnClearDest.classList.remove("hidden");
      await planRouteTo({ name: title, displayName: item.displayName || title, lat: item.lat, lon: item.lon });
    });

    el.destSuggestions.appendChild(btn);
  }
  el.destSuggestions.classList.remove("hidden");
}

function showDefaultSuggestions() {
  const recents = loadRecentDests().map((d) => ({ ...d, source: "recent" }));
  if (recents.length) {
    renderSuggestions(recents, "Gần đây");
  } else {
    renderSuggestions(
      HCMC_HOTSPOTS.slice(0, 5).map((h) => ({
        name: h.name,
        displayName: `${h.name}, TP. Hồ Chí Minh`,
        lat: h.lat,
        lon: h.lon,
        source: "hotspot",
      })),
      "Gợi ý phổ biến"
    );
  }
}

let suggestTimer = null;
let suggestAbort = null;

function isIosSafariBrowser() {
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
  return { isIos, isSafari, isStandalone };
}

function maybeShowIosInstallBanner(force = false) {
  const { isIos, isSafari, isStandalone } = isIosSafariBrowser();
  if (force || (isIos && isSafari && !isStandalone && localStorage.getItem(IOS_BANNER_DISMISSED_KEY) !== "1")) {
    el.iosInstallBanner.classList.remove("hidden");
  }
}

async function requestLocationAndTrack(centerMap = true, showDialogOnError = false) {
  audio.unlock();
  try {
    const loc = await navEngine.locateOnce();
    if (centerMap) {
      mapView.centerOn(loc.lat, loc.lon, 16);
    }
    navEngine.startLocationTracking();
    if (el.locPermDialog.open) el.locPermDialog.close();
    showToast(`Đã định vị vị trí của bạn (±${Math.round(loc.accuracyM || 0)}m).`);
    return true;
  } catch (err) {
    let msg = "Không lấy được vị trí GPS.";
    if (err?.insecure) {
      msg = err.message;
    } else if (err?.code === 1) {
      msg =
        "Bạn đã từ chối quyền vị trí. Trên iPhone: mở Cài đặt → Quyền riêng tư & Bảo mật → Dịch vụ định vị → Safari / EXACT Nav → Cho phép khi dùng ứng dụng.";
    } else if (err?.code === 2) {
      msg = "Không tìm thấy tín hiệu GPS. Hãy bật Vị trí và đứng nơi thoáng hơn.";
    } else if (err?.message) {
      msg = err.message;
    }

    if (showDialogOnError) {
      el.locPermWarning.textContent = msg;
      el.locPermWarning.classList.remove("hidden");
      if (!el.locPermDialog.open) el.locPermDialog.showModal();
    } else {
      showToast(msg, 6000);
    }
    return false;
  }
}

async function planRouteTo(destObj, originOverride = null, isReroute = false) {
  audio.unlock();
  hideSuggestions();
  el.btnFindRoute.disabled = true;
  el.btnFindRoute.textContent = "...";
  try {
    activeDestination = destObj;
    saveRecentDest(destObj);

    const origin =
      originOverride ||
      (navEngine.userLocation
        ? { lat: navEngine.userLocation.lat, lon: navEngine.userLocation.lon }
        : navEngine.mode === "gps"
          ? { lat: navEngine.pose.lat, lon: navEngine.pose.lon }
          : { lat: HCMC_DEFAULT_ORIGIN.lat, lon: HCMC_DEFAULT_ORIGIN.lon });

    const route = await fetchMotorcycleRoute(origin, destObj, {
      vietmapApiKey: localStorage.getItem(VIETMAP_KEY_STORAGE) || "",
      customOsrmUrl: localStorage.getItem(CUSTOM_OSRM_URL_KEY) || "",
      customOsrmKey: localStorage.getItem(CUSTOM_OSRM_KEY_KEY) || "",
    });

    navEngine.setRoute(route, destObj.name);
    mapView.renderRoute(route, destObj.name);
    navEngine.pushRte1OverWs();

    const meta = navEngine.routeMeta;
    el.rte1StatusHint.textContent = meta.sizeBytes
      ? `RTE1 sẵn sàng: ${meta.sizeBytes} bytes • CRC ${meta.crcHex}`
      : "Chưa có tuyến RTE1.";

    const etaMin = Math.max(1, Math.round(route.durationS / 60));
    el.routeEngineBadge.textContent = route.engine;
    el.routeDestName.textContent = destObj.name;
    el.routeMetrics.textContent = `${(route.distanceM / 1000).toFixed(1)} km • ~${etaMin} phút (xe máy)`;
    el.etaBig.textContent = String(etaMin);
    el.sheetSummaryMini.textContent = `${destObj.name} (${(route.distanceM / 1000).toFixed(1)} km)`;
    el.routeSummaryRow.classList.remove("hidden");

    navEngine.emitFrame();
    if (!isReroute) {
      showToast(`Đã tìm tuyến tới ${destObj.name} (${(route.distanceM / 1000).toFixed(1)} km). Bấm "Dẫn đường" để bắt đầu!`);
    }
  } catch (err) {
    showToast(err.message || "Không thể tìm tuyến đường. Hãy kiểm tra kết nối mạng.", 5000);
  } finally {
    el.btnFindRoute.disabled = false;
    el.btnFindRoute.textContent = "Tìm";
  }
}

function renderHotspotChips() {
  el.hotspotChips.innerHTML = "";
  for (const spot of HCMC_HOTSPOTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn";
    btn.textContent = spot.name;
    btn.setAttribute("role", "listitem");
    btn.addEventListener("click", () => {
      for (const node of el.hotspotChips.querySelectorAll(".chip-btn")) {
        node.classList.remove("is-active");
      }
      btn.classList.add("is-active");
      el.destInput.value = spot.name;
      planRouteTo(spot);
    });
    el.hotspotChips.appendChild(btn);
  }
}

function setupConfiguratorTabs() {
  const tabBtns = el.settingsDialog.querySelectorAll(".tab-btn");
  const tabPanes = el.settingsDialog.querySelectorAll(".tab-pane");
  for (const btn of tabBtns) {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-tab");
      for (const b of tabBtns) {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      }
      for (const pane of tabPanes) {
        pane.classList.toggle("is-active", pane.id === targetId);
      }
    });
  }
}

async function initApp() {
  el.turnIconWrap.innerHTML = getTurnSvg(0);
  renderHotspotChips();
  setupConfiguratorTabs();
  mapView.init(HCMC_DEFAULT_ORIGIN.lat, HCMC_DEFAULT_ORIGIN.lon);

  try {
    const resp = await fetch("./data/hcmc_alerts.json");
    if (resp.ok) {
      alertsEngine.setBasePoints(await resp.json());
    }
  } catch {
    // Offline fallback
  }

  try {
    const owRes = await fetch("./data/hcmc_oneway.json");
    if (owRes.ok) {
      const owSegs = normalizeOnewaySegments(await owRes.json());
      navEngine.setLocalOnewaySegments(owSegs);
      mapView.renderOnewaySegments(owSegs);
    }
  } catch {
    // Offline fallback
  }

  const showOneway = localStorage.getItem(SHOW_ONEWAY_KEY) !== "0";
  mapView.setOnewayVisible(showOneway);
  el.btnToggleOneway.classList.toggle("rail-active", showOneway);

  const customCams = loadCustomCams();
  alertsEngine.setCustomPoints(customCams);
  el.customCamCount.textContent = String(customCams.length);
  mapView.renderAlerts(alertsEngine.getAllPoints());

  el.wsUrlInput.value = wsClient.url;
  el.vietmapKeyInput.value = localStorage.getItem(VIETMAP_KEY_STORAGE) || "";
  el.customOsrmUrlInput.value = localStorage.getItem(CUSTOM_OSRM_URL_KEY) || "";
  el.customOsrmKeyInput.value = localStorage.getItem(CUSTOM_OSRM_KEY_KEY) || "";

  const savedTheme = localStorage.getItem(THEME_MODE_KEY) || "auto";
  el.themeModeSelect.value = savedTheme;
  applyThemeMode(savedTheme);

  el.espBoardSelect.value = localStorage.getItem(ESP_BOARD_KEY) || "es3c28p_map";
  el.espRotationSelect.value = localStorage.getItem(ESP_ROTATION_KEY) || "0";
  const savedOffRoute = localStorage.getItem(OFF_ROUTE_M_KEY) || "40";
  el.offRouteSelect.value = savedOffRoute;
  navEngine.setOffRouteThreshold(Number(savedOffRoute));

  try {
    const infoRes = await fetch("/api/info");
    if (infoRes.ok) {
      const info = await infoRes.json();
      el.lanPairingHint.textContent = `iPhone cùng Wi-Fi mở Safari: http://${info.ip}:${info.httpPort} | WS: ws://${info.ip}:${info.wsPort}`;
    }
  } catch {
    el.lanPairingHint.textContent = "Đang chạy chế độ tĩnh (không có server Node cục bộ).";
  }

  wsClient.connect();
  navEngine.emitFrame();
  maybeShowIosInstallBanner(false);

  // Tự động kiểm tra quyền vị trí: nếu đã cấp -> theo dõi ngay; nếu chưa -> mời cấp quyền thân thiện
  if (typeof navigator !== "undefined" && navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: "geolocation" });
      if (perm.state === "granted") {
        requestLocationAndTrack(true, false);
      } else if (perm.state === "prompt" && localStorage.getItem(LOC_PROMPT_SKIPPED_KEY) !== "1") {
        setTimeout(() => {
          if (!navEngine.userLocation && !el.locPermDialog.open) {
            el.locPermDialog.showModal();
          }
        }, 700);
      }
    } catch {
      // Safari cũ không hỗ trợ permissions.query('geolocation')
    }
  } else if (localStorage.getItem(LOC_PROMPT_SKIPPED_KEY) !== "1" && "geolocation" in navigator) {
    setTimeout(() => {
      if (!navEngine.userLocation && !el.locPermDialog.open) {
        el.locPermDialog.showModal();
      }
    }, 900);
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const bottomSheet = document.getElementById("bottomSheet");
  if (bottomSheet && typeof ResizeObserver !== "undefined") {
    const syncSheetHeight = () => {
      document.documentElement.style.setProperty("--sheet-height", `${bottomSheet.offsetHeight}px`);
    };
    new ResizeObserver(syncSheetHeight).observe(bottomSheet);
    syncSheetHeight();
  }
}

// Sự kiện giao diện
el.destInput.addEventListener("focus", () => {
  if (!el.destInput.value.trim()) {
    showDefaultSuggestions();
  }
});

el.destInput.addEventListener("blur", () => {
  setTimeout(hideSuggestions, 160);
});

el.destInput.addEventListener("input", () => {
  const raw = el.destInput.value;
  el.btnClearDest.classList.toggle("hidden", !raw);
  clearTimeout(suggestTimer);
  if (suggestAbort) {
    suggestAbort.abort();
    suggestAbort = null;
  }
  const q = raw.trim();
  if (!q) {
    showDefaultSuggestions();
    return;
  }
  if (q.length < 2) {
    hideSuggestions();
    return;
  }
  suggestTimer = setTimeout(async () => {
    suggestAbort = typeof AbortController !== "undefined" ? new AbortController() : null;
    try {
      const items = await suggestDestinations(q, navEngine.userLocation, suggestAbort?.signal);
      if (el.destInput.value.trim() === q) {
        renderSuggestions(items, "Gợi ý địa chỉ");
      }
    } catch {
      // Ignore aborted/network autocomplete errors
    }
  }, 260);
});

el.btnClearDest.addEventListener("click", () => {
  el.destInput.value = "";
  el.btnClearDest.classList.add("hidden");
  el.destInput.focus();
  showDefaultSuggestions();
});

el.routeForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideSuggestions();
  const raw = el.destInput.value.trim();
  if (!raw) {
    showToast("Nhập tên địa điểm TP.HCM, tọa độ hoặc dán link Google Maps.");
    return;
  }
  try {
    const dest = await resolveDestinationInput(raw);
    await planRouteTo(dest);
  } catch (err) {
    showToast(err.message, 5000);
  }
});

el.btnLocateNow.addEventListener("click", () => {
  el.locPermWarning.classList.add("hidden");
  requestLocationAndTrack(true, true);
});

el.btnAllowLocation.addEventListener("click", () => {
  localStorage.removeItem(LOC_PROMPT_SKIPPED_KEY);
  requestLocationAndTrack(true, true);
});

el.btnSkipLocation.addEventListener("click", () => {
  localStorage.setItem(LOC_PROMPT_SKIPPED_KEY, "1");
  el.locPermDialog.close();
});

el.btnDismissIosBanner.addEventListener("click", () => {
  localStorage.setItem(IOS_BANNER_DISMISSED_KEY, "1");
  el.iosInstallBanner.classList.add("hidden");
});

el.btnPaste.addEventListener("click", async () => {
  audio.unlock();
  try {
    const txt = await navigator.clipboard.readText();
    if (txt) {
      el.destInput.value = txt.trim();
      el.btnClearDest.classList.remove("hidden");
      const dest = await resolveDestinationInput(txt.trim());
      await planRouteTo(dest);
    } else {
      showToast("Bộ nhớ tạm trống. Hãy sao chép link Google Maps hoặc địa chỉ trước.");
    }
  } catch {
    el.destInput.focus();
    showToast("iOS cần chạm giữ vào ô tìm kiếm để Dán trực tiếp.");
  }
});

el.btnStartGps.addEventListener("click", async () => {
  audio.unlock();
  wsClient.keepScreenAwake();
  if (!navEngine.route) {
    showToast("Hãy nhập điểm đến hoặc chọn điểm nóng trước khi bấm Dẫn đường!");
    el.appRoot.classList.remove("sheet-collapsed");
    el.destInput.focus();
    return;
  }
  const started = navEngine.startGps();
  if (started) {
    el.appRoot.classList.add("sheet-collapsed");
    el.btnToggleSheet.setAttribute("aria-expanded", "false");
    mapView.setFollowMode(true);
    showToast("Đang dẫn đường GPS trực tiếp • Đã bật cảnh báo tốc độ & đường 1 chiều.");
  }
});

el.btnStartSim.addEventListener("click", async () => {
  audio.unlock();
  wsClient.keepScreenAwake();
  if (!navEngine.route) {
    const defaultSpot = HCMC_HOTSPOTS[0];
    el.destInput.value = defaultSpot.name;
    await planRouteTo(defaultSpot);
  }
  navEngine.startSim();
});

el.btnStopNav.addEventListener("click", () => {
  navEngine.stop();
});

el.simSpeedRange.addEventListener("input", () => {
  const spd = Number(el.simSpeedRange.value);
  el.simSpeedLabel.textContent = `${spd} km/h`;
  navEngine.setSimSpeed(spd);
});

el.btnToggleSheet.addEventListener("click", () => {
  const collapsed = el.appRoot.classList.toggle("sheet-collapsed");
  el.btnToggleSheet.setAttribute("aria-expanded", String(!collapsed));
});

el.btnRecenter.addEventListener("click", async () => {
  if (navEngine.mode === "sim") {
    mapView.centerOn(navEngine.pose.lat, navEngine.pose.lon);
    return;
  }
  if (navEngine.userLocation) {
    mapView.centerOn(navEngine.userLocation.lat, navEngine.userLocation.lon, 16);
    if (!navEngine.trackingEnabled) {
      navEngine.startLocationTracking();
    }
    showToast(`Đã định vị lại vị trí của bạn (±${Math.round(navEngine.userLocation.accuracyM || 0)}m).`);
  } else {
    await requestLocationAndTrack(true, true);
  }
});

el.btnToggleOneway.addEventListener("click", () => {
  const next = !mapView.onewayVisible;
  mapView.setOnewayVisible(next);
  localStorage.setItem(SHOW_ONEWAY_KEY, next ? "1" : "0");
  el.btnToggleOneway.classList.toggle("rail-active", next);
  showToast(next ? "Đã bật hiển thị mũi tên đường 1 chiều." : "Đã ẩn lớp đường 1 chiều.");
});

el.btnTheme.addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "day" : "dark";
  localStorage.setItem(THEME_MODE_KEY, next);
  el.themeModeSelect.value = next;
  applyThemeMode(next);
  sendEspConfigOverWs();
});

let muted = false;
el.btnMute.addEventListener("click", () => {
  audio.unlock();
  muted = !muted;
  audio.setBeepEnabled(!muted && el.chkBeep.checked);
  audio.setVoiceEnabled(!muted && el.chkVoice.checked);
  el.btnMute.textContent = muted ? "🔇" : "🔊";
});

el.btnAddCam.addEventListener("click", () => {
  const list = loadCustomCams();
  const pt = {
    id: `custom-${Date.now()}`,
    name: "Điểm tài xế đánh dấu",
    road: "Tự gắn",
    lat: Number(navEngine.pose.lat.toFixed(6)),
    lon: Number(navEngine.pose.lon.toFixed(6)),
    kind: 1,
    speed_limit: 50,
    dir_deg: Math.round(navEngine.pose.heading),
    radius_m: 250,
  };
  list.push(pt);
  saveCustomCams(list);
  alertsEngine.setCustomPoints(list);
  mapView.renderAlerts(alertsEngine.getAllPoints());
  showToast(`Đã gắn camera tại vị trí hiện tại (hướng ${pt.dir_deg}°).`);
});

el.btnOpenSettings.addEventListener("click", () => {
  el.settingsDialog.showModal();
});

el.btnCloseSettings.addEventListener("click", () => {
  el.settingsDialog.close();
});

el.btnWsConnect.addEventListener("click", () => {
  const url = el.wsUrlInput.value.trim();
  if (url) wsClient.connect(url);
});

el.vietmapKeyInput.addEventListener("change", () => {
  localStorage.setItem(VIETMAP_KEY_STORAGE, el.vietmapKeyInput.value.trim());
  showToast("Đã lưu VietMap API key.");
});

el.customOsrmUrlInput.addEventListener("change", () => {
  localStorage.setItem(CUSTOM_OSRM_URL_KEY, el.customOsrmUrlInput.value.trim());
  showToast("Đã lưu máy chủ OSRM riêng.");
});

el.customOsrmKeyInput.addEventListener("change", () => {
  localStorage.setItem(CUSTOM_OSRM_KEY_KEY, el.customOsrmKeyInput.value.trim());
});

el.themeModeSelect.addEventListener("change", () => {
  const mode = el.themeModeSelect.value;
  localStorage.setItem(THEME_MODE_KEY, mode);
  applyThemeMode(mode);
  sendEspConfigOverWs();
});

el.chkAutoZoom.addEventListener("change", () => {
  navEngine.setAutoZoomEnabled(el.chkAutoZoom.checked);
});

el.btnPushRte1.addEventListener("click", () => {
  if (!navEngine.routeMeta?.rte1Base64) {
    showToast("Hãy chọn điểm đến và tìm đường trước khi đẩy RTE1.");
    return;
  }
  const ok = navEngine.pushRte1OverWs();
  showToast(
    ok
      ? `Đã đẩy gói RTE1 (${navEngine.routeMeta.sizeBytes} bytes, CRC ${navEngine.routeMeta.crcHex}) sang ESP32.`
      : "WebSocket chưa kết nối để đẩy RTE1."
  );
});

el.btnDownloadRte1.addEventListener("click", () => {
  if (!navEngine.routeMeta?.rte1Bytes) {
    showToast("Hãy chọn điểm đến và tìm đường trước khi tải route.bin.");
    return;
  }
  const blob = new Blob([navEngine.routeMeta.rte1Bytes], { type: "application/octet-stream" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "route.bin";
  a.click();
  URL.revokeObjectURL(a.href);
});

el.btnApplyEspConfig.addEventListener("click", () => {
  localStorage.setItem(ESP_BOARD_KEY, el.espBoardSelect.value);
  localStorage.setItem(ESP_ROTATION_KEY, el.espRotationSelect.value);
  localStorage.setItem(OFF_ROUTE_M_KEY, el.offRouteSelect.value);
  navEngine.setOffRouteThreshold(Number(el.offRouteSelect.value));
  const ok = sendEspConfigOverWs();
  showToast(ok ? "Đã áp dụng cấu hình sang màn hình ESP32 / Simulator." : "Đã lưu cấu hình cục bộ (WS chưa nối).");
});

el.btnExportCsv.addEventListener("click", () => {
  const csv = navEngine.exportTripCsv();
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `exact-trip-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

el.btnClearCsv.addEventListener("click", () => {
  navEngine.clearTripLog();
  el.tripLogHint.textContent = "Đã ghi: 0 điểm tọa độ trong phiên này.";
  showToast("Đã xóa nhật ký hành trình.");
});

el.chkWakeLock.addEventListener("change", () => {
  wsClient.setWakeLockEnabled(el.chkWakeLock.checked);
});

el.chkBeep.addEventListener("change", () => {
  audio.setBeepEnabled(!muted && el.chkBeep.checked);
});

el.chkVoice.addEventListener("change", () => {
  audio.setVoiceEnabled(!muted && el.chkVoice.checked);
});

el.chkAsciiWs.addEventListener("change", () => {
  navEngine.setAsciiWsStrings(el.chkAsciiWs.checked);
});

function toggleForceAlert() {
  audio.unlock();
  const next = !alertsEngine.forceTest;
  alertsEngine.setForceTest(next);
  el.btnForceAlertTest.textContent = `Test Camera [C]: ${next ? "BẬT" : "TẮT"}`;
  navEngine.emitFrame();
}

el.btnForceAlertTest.addEventListener("click", toggleForceAlert);

el.btnTestOffRoute.addEventListener("click", () => {
  audio.unlock();
  navEngine.triggerTestOffRoute(5000);
});

el.btnTestWrongWay.addEventListener("click", () => {
  audio.unlock();
  el.settingsDialog.close();
  navEngine.triggerTestWrongWay(5000);
});

el.btnShowIosGuide.addEventListener("click", () => {
  el.settingsDialog.close();
  localStorage.removeItem(IOS_BANNER_DISMISSED_KEY);
  maybeShowIosInstallBanner(true);
});

el.btnClearCustomCams.addEventListener("click", () => {
  saveCustomCams([]);
  alertsEngine.setCustomPoints([]);
  mapView.renderAlerts(alertsEngine.getAllPoints());
  showToast("Đã xóa toàn bộ camera tự gắn.");
});

document.addEventListener("keydown", (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
  if (e.key === "c" || e.key === "C") {
    toggleForceAlert();
  } else if (e.key === "o" || e.key === "O") {
    audio.unlock();
    navEngine.triggerTestOffRoute(5000);
  } else if (e.key === "w" || e.key === "W") {
    audio.unlock();
    navEngine.triggerTestWrongWay(5000);
  }
});

initApp();

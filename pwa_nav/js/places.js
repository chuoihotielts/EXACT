/**
 * Dữ liệu địa điểm & bí danh địa giới hành chính mới (34 tỉnh thành, hiệu lực 01/07/2025):
 * - TP. Hồ Chí Minh mở rộng = TP.HCM cũ + Bình Dương + Bà Rịa - Vũng Tàu
 * - Tây Ninh mới = Tây Ninh cũ + Long An
 * - Đồng Nai mới = Đồng Nai cũ + Bình Phước
 * Tọa độ dưới đây là điểm tham chiếu địa danh (sai số ~200-400 m) dùng làm điểm đến nhanh,
 * KHÔNG phải tọa độ camera phạt nguội.
 */

export const REGION_VIEWBOX = { left: 105.9, top: 12.0, right: 107.6, bottom: 10.1 };
export const REGION_CENTER = { lat: 10.85, lon: 106.75 };

export const HCMC_HOTSPOTS = [
  { id: "tsn", name: "Sân bay Tân Sơn Nhất", lat: 10.8185, lon: 106.6588, group: "airport", aliases: ["tan son nhat", "san bay", "airport", "tsn"] },
  { id: "bxmdm", name: "Bến xe Miền Đông mới", lat: 10.8794, lon: 106.8142, group: "airport", aliases: ["ben xe mien dong", "mien dong"] },
  { id: "benthanh", name: "Chợ Bến Thành", lat: 10.7721, lon: 106.6983, group: "center", aliases: ["ben thanh", "cho ben thanh"] },
  { id: "landmark", name: "Landmark 81", lat: 10.7950, lon: 106.7219, group: "center", aliases: ["landmark", "vinhomes central park"] },
  { id: "pmh", name: "Phú Mỹ Hưng (Q.7 cũ)", lat: 10.7292, lon: 106.7216, group: "center", aliases: ["phu my hung", "quan 7", "q7"] },
  { id: "bxmt", name: "Bến xe Miền Tây", lat: 10.7405, lon: 106.6184, group: "airport", aliases: ["ben xe mien tay", "mien tay"] },
  { id: "gasaigon", name: "Ga Sài Gòn", lat: 10.7824, lon: 106.6776, group: "airport", aliases: ["ga sai gon", "ga saigon", "nha ga"] },
  { id: "hangxanh", name: "Ngã tư Hàng Xanh", lat: 10.8012, lon: 106.7118, group: "center", aliases: ["hang xanh"] },
  { id: "gathuduc", name: "Ga Thủ Đức (đường sắt)", lat: 10.8505, lon: 106.7530, group: "airport", aliases: ["ga thu duc"] },
  { id: "bxansuong", name: "Bến xe An Sương", lat: 10.8467, lon: 106.6230, group: "airport", aliases: ["an suong"] },
  { id: "secc", name: "Trung tâm Hội chợ SECC (Q.7 cũ)", lat: 10.7750, lon: 106.7220, group: "center", aliases: ["secc", "hoi cho", "trien lam"] },
  { id: "dhqg", name: "ĐH. Quốc gia TP.HCM (Linh Trung)", lat: 10.8564, lon: 106.7619, group: "center", aliases: ["dhqg", "dh quoc gia", "linh trung", "dai hoc quoc gia"] },
  { id: "dhbk", name: "ĐH. Bách Khoa", lat: 10.7717, lon: 106.6960, group: "center", aliases: ["bach khoa", "dhbk", "dai hoc bach khoa"] },
  { id: "dhkt", name: "ĐH. Kinh tế TP.HCM", lat: 10.7745, lon: 106.6903, group: "center", aliases: ["kinh te", "dhkt", "dai hoc kinh te"] },
  { id: "dhkhtn", name: "ĐH. Khoa học Tự nhiên", lat: 10.7597, lon: 106.6760, group: "center", aliases: ["khtn", "khoa hoc tu nhien"] },
  { id: "dhsp", name: "ĐH. Sư phạm TP.HCM", lat: 10.7600, lon: 106.6790, group: "center", aliases: ["su pham", "dhsp", "dai hoc su pham"] },
  { id: "bvor", name: "BV. Chợ Rẫy", lat: 10.7582, lon: 106.6639, group: "hospital", aliases: ["cho ray"] },
  { id: "bvbh", name: "BV. Bình Dân", lat: 10.7691, lon: 106.6906, group: "hospital", aliases: ["binh dan"] },
  { id: "bv115", name: "BV. 115", lat: 10.7936, lon: 106.6700, group: "hospital", aliases: ["115", "benh vien 115"] },
  { id: "bvnd1", name: "BV. Nhi đồng 1", lat: 10.7623, lon: 106.6886, group: "hospital", aliases: ["nhi dong 1"] },
  { id: "bvnd2", name: "BV. Nhi đồng 2", lat: 10.7896, lon: 106.6997, group: "hospital", aliases: ["nhi dong 2"] },
  { id: "bvub", name: "BV. Ung Bướu", lat: 10.7757, lon: 106.6878, group: "hospital", aliases: ["ung buou"] },
  { id: "bvtn", name: "BV. Thống Nhất", lat: 10.7760, lon: 106.6650, group: "hospital", aliases: ["thong nhat"] },
  { id: "kcntt", name: "KCN Tân Tạo (Bình Tân)", lat: 10.7805, lon: 106.5970, group: "industrial", aliases: ["tan tao"] },
  { id: "kcnvl", name: "KCN Vĩnh Lộc", lat: 10.7719, lon: 106.5869, group: "industrial", aliases: ["vinh loc"] },
  { id: "kcnlt1", name: "KCN Linh Trung 1", lat: 10.8600, lon: 106.7910, group: "industrial", aliases: ["linh trung 1"] },
  { id: "kcnbh1", name: "KCN Biên Hòa 1", lat: 10.8960, lon: 106.7790, group: "industrial", aliases: ["bien hoa 1"] },
  { id: "kcnbh2", name: "KCN Biên Hòa 2", lat: 10.9020, lon: 106.7880, group: "industrial", aliases: ["bien hoa 2"] },
  { id: "kcnamata", name: "KCN Amata (Đồng Nai)", lat: 10.9120, lon: 106.8180, group: "industrial", aliases: ["amata"] },
  { id: "catlai", name: "Cảng Cát Lái", lat: 10.7572, lon: 106.7594, group: "industrial", aliases: ["cat lai"] },
  { id: "kcntb", name: "KCN Tân Bình", lat: 10.8010, lon: 106.6470, group: "industrial", aliases: ["tan binh"] },
  { id: "thuduc", name: "Khu Thủ Đức (Linh Trung / Bình Thọ)", lat: 10.8500, lon: 106.7610, group: "industrial", aliases: ["thu duc", "khu thu duc"] },
  { id: "dian", name: "Khu Dĩ An", lat: 10.8367, lon: 106.7817, group: "industrial", aliases: ["di an"] },
  { id: "thuanan", name: "Khu Thuận An", lat: 10.8283, lon: 106.7485, group: "industrial", aliases: ["thuan an"] },
  { id: "tdm", name: "Thủ Dầu Một", lat: 10.9800, lon: 106.6510, group: "industrial", aliases: ["thu dau mot", "thu dau mot"] },
  { id: "bencat", name: "Bến Cát", lat: 11.0194, lon: 106.6090, group: "industrial", aliases: ["ben cat"] },
  { id: "tanuyen", name: "Tân Uyên", lat: 11.1178, lon: 106.6986, group: "industrial", aliases: ["tan uyen"] },
  { id: "phumy", name: "Phú Mỹ (BR-VT cũ)", lat: 10.6920, lon: 107.0770, group: "industrial", aliases: ["phu my"] },
  { id: "baria", name: "Bà Rịa", lat: 10.7467, lon: 107.1807, group: "industrial", aliases: ["ba ria"] },
  { id: "vungtau", name: "Vũng Tàu", lat: 10.3459, lon: 107.0843, group: "industrial", aliases: ["vung tau"] },
  { id: "xuyenmoc", name: "Xuyên Mộc (Hồ Tràm)", lat: 10.5730, lon: 107.4200, group: "industrial", aliases: ["xuyen moc", "ho tram"] },
  { id: "longthanh", name: "Long Thành (sân bay mới)", lat: 10.7980, lon: 107.0460, group: "industrial", aliases: ["long thanh", "san bay long thanh"] },
  { id: "nhontrach", name: "Nhơn Trạch", lat: 10.7410, lon: 106.9370, group: "industrial", aliases: ["nhon trach"] },
  { id: "bienhoa", name: "Biên Hòa", lat: 10.9443, lon: 106.8245, group: "industrial", aliases: ["bien hoa"] },
  { id: "dongxoai", name: "Đồng Xoài (Bình Phước cũ)", lat: 11.3107, lon: 106.8222, group: "industrial", aliases: ["dong xoai"] },
  { id: "chonhanh", name: "Chơn Thành (Bình Phước cũ)", lat: 11.4504, lon: 106.6078, group: "industrial", aliases: ["chon thanh"] },
  { id: "tayninh", name: "Tây Ninh", lat: 11.3098, lon: 106.1366, group: "industrial", aliases: ["tay ninh"] },
  { id: "trangbang", name: "Trảng Bàng (Tây Ninh mới)", lat: 11.1010, lon: 106.2070, group: "industrial", aliases: ["trang bang"] },
  { id: "longan", name: "Long An (tỉnh lỵ cũ, thuộc Tây Ninh mới)", lat: 10.6955, lon: 106.2011, group: "industrial", aliases: ["long an"] },
];

export const HOTSPOT_GROUPS = [
  { id: "airport", label: "Sân bay / Bến xe / Ga" },
  { id: "center", label: "Trung tâm / TTTM / ĐH" },
  { id: "hospital", label: "Bệnh viện" },
  { id: "industrial", label: "KCN / Ven & Liên tỉnh" },
];

/**
 * Bí danh tên cũ -> tên mới. Khách đọc tên cũ hay tên mới đều phải tìm ra đúng chỗ.
 */
export const REGION_ALIASES = [
  { re: /\b(tinh\s+)?binh\s+duong\b|\bbinh\s+duong\b/i, to: "Thanh pho Ho Chi Minh" },
  { re: /\b(tinh\s+)?ba\s+ria\s*-?\s*vung\s+tau\b|\bbr\s*-?\s*vt\b/i, to: "Ho Chi Minh" },
  { re: /\b(tinh\s+)?vung\s+tau\b|\bba\s+ria\b|\bphu\s+my\b|\bchau\s+duc\b|\bxuyen\s+moc\b/i, to: "Ho Chi Minh" },
  { re: /\b(tinh\s+)?long\s+an\b/i, to: "Tay Ninh" },
  { re: /\b(tinh\s+)?binh\s+phuoc\b/i, to: "Dong Nai" },
  { re: /\btp\s*\.?\s*thu\s+duc\b|\bthanh\s+pho\s+thu\s+duc\b|\bquan\s+(2|9)\b|\bq\s*(2|9)\b(?!\d)/i, to: "Ho Chi Minh" },
  { re: /\bdi\s+an\b|\bthuan\s+an\b|\bthu\s+dau\s+mot\b|\bben\s+cat\b|\btan\s+uyen\b/i, to: "Ho Chi Minh" },
];

export function stripVietnameseAccents(str) {
  if (!str) return "";
  return String(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sinh các biến thể truy vấn từ bí danh (tên cũ -> tên mới) để geocoder thử song song.
 */
export function expandQueryAliases(query) {
  const q = String(query || "").trim();
  if (!q) return [];
  const out = [q];
  const noAccent = stripVietnameseAccents(q);
  for (const rule of REGION_ALIASES) {
    if (rule.re.test(noAccent)) {
      const swapped = noAccent.replace(rule.re, rule.to).replace(/\s+/g, " ").trim();
      if (swapped && swapped.toLowerCase() !== noAccent.toLowerCase() && !out.includes(swapped)) {
        out.push(swapped);
      }
    }
  }
  return out;
}

/**
 * Chuẩn hóa tên hiển thị sau sáp nhập cho gợi ý.
 */
export function prettyAdminName(name) {
  return String(name || "")
    .replace(/\bTP\.?\s*HCM\b|\bTPHCM\b|\bHo Chi Minh\b/gi, "TP. Hồ Chí Minh")
    .replace(/\bTay Ninh\b/g, "Tây Ninh")
    .replace(/\bDong Nai\b/g, "Đồng Nai")
    .replace(/\s+/g, " ")
    .trim();
}

export const FAVORITES_KEY = "exact_favorites_v1";

export function loadFavorites() {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveFavorites(list) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
}

export function saveFavorite(name, lat, lon, tag = "custom") {
  const list = loadFavorites();
  const existing = list.findIndex(
    (f) => Math.abs(f.lat - lat) < 0.0005 && Math.abs(f.lon - lon) < 0.0005
  );
  const entry = {
    id: existing >= 0 ? list[existing].id : `fav-${Date.now()}`,
    name: String(name || "Địa điểm").trim().slice(0, 60),
    tag,
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
  };
  if (existing >= 0) list[existing] = entry;
  else list.unshift(entry);
  saveFavorites(list.slice(0, 30));
  return entry;
}

export function deleteFavorite(id) {
  saveFavorites(loadFavorites().filter((f) => f.id !== id));
}

export function clearFavorites() {
  saveFavorites([]);
}

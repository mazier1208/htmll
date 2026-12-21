// Luật đi lại cho từng phương tiện, theo dữ liệu OpenStreetMap và Luật Trật tự, an toàn giao thông đường bộ Việt Nam.
// Mỗi hồ sơ trả về: được đi hay không, tốc độ trung bình (km/h), và có phải tuân theo đường một chiều không.

const CAR_SPEED = {
  motorway: 90, motorway_link: 45, trunk: 60, trunk_link: 35, primary: 45, primary_link: 30,
  secondary: 38, secondary_link: 28, tertiary: 32, tertiary_link: 25, unclassified: 25,
  residential: 20, living_street: 10, service: 12, road: 20, track: 10
};
const MOTO_SPEED = {
  trunk: 50, trunk_link: 35, primary: 40, primary_link: 30, secondary: 35, secondary_link: 28,
  tertiary: 30, tertiary_link: 25, unclassified: 25, residential: 22, living_street: 12,
  service: 15, road: 20, track: 12, path: 10, footway: 8, pedestrian: 8, cycleway: 15
};
const BIKE_SPEED = {
  trunk: 15, trunk_link: 15, primary: 15, primary_link: 15, secondary: 15, secondary_link: 15,
  tertiary: 15, tertiary_link: 15, unclassified: 15, residential: 15, living_street: 12, service: 13,
  road: 14, track: 11, path: 10, cycleway: 16, footway: 6, pedestrian: 6, bridleway: 8
};
const FOOT_HW = new Set(['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary',
  'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'road', 'track', 'path', 'footway',
  'pedestrian', 'steps', 'cycleway', 'bridleway', 'corridor', 'platform']);

const NO = new Set(['no', 'private', 'agricultural', 'forestry', 'delivery', 'military', 'emergency']);

function denied(t, keys) {
  // Thẻ cụ thể hơn được ưu tiên: motorcycle > motor_vehicle > vehicle > access
  for (const k of keys) {
    const v = t[k];
    if (v == null) continue;
    if (NO.has(v)) return true;
    if (v === 'yes' || v === 'designated' || v === 'permissive' || v === 'destination' || v === 'customers') return false;
  }
  return false;
}

function explicitlyAllowed(t, k) { return t[k] === 'yes' || t[k] === 'designated' || t[k] === 'permissive'; }

function parseMax(v) {
  const m = /^(\d{1,3})/.exec(v || '');
  return m ? +m[1] : null;
}

function onewayDir(t, mode) {
  if (mode === 'foot') return t['oneway:foot'] === 'yes' ? 1 : 0;
  if (mode === 'motorbike' && (t['oneway:motorcycle'] === 'no' || t['oneway:moped'] === 'no')) return 0;
  if (mode === 'bike' && t['oneway:bicycle'] === 'no') return 0;
  const o = t.oneway;
  if (o === '-1' || o === 'reverse') return -1;
  if (o === 'yes' || o === '1' || o === 'true') return 1;
  if (o === 'no') return 0;
  if (t.junction === 'roundabout' || t.junction === 'circular' || t.highway === 'motorway') return 1;
  return 0;
}

export const PROFILES = {
  car: {
    label: 'Ô tô',
    maxSpeed: 110,
    access(t) {
      const hw = t.highway;
      if (!(hw in CAR_SPEED) || t.area === 'yes') return false;
      if (hw === 'track' && !explicitlyAllowed(t, 'motorcar')) return false;
      if (t.highway === 'construction' || t.construction) return false;
      return !denied(t, ['motorcar', 'motor_vehicle', 'vehicle', 'access']);
    },
    speed(t) {
      let v = CAR_SPEED[t.highway] || 20;
      const mx = parseMax(t['maxspeed:motorcar'] || t.maxspeed);
      if (mx) v = Math.min(mx * 0.85, Math.max(v, mx * 0.6));
      if (t.surface && /unpaved|dirt|gravel|ground|mud|sand/.test(t.surface)) v = Math.min(v, 20);
      if (t.width && parseFloat(t.width) < 3) v = Math.min(v, 10); // ngõ hẹp
      return v;
    },
    oneway: t => onewayDir(t, 'car'),
    turnPenalty: { left: 12, right: 4, uturn: 40, signal: 15 }
  },
  motorbike: {
    label: 'Xe máy',
    maxSpeed: 70,
    access(t) {
      const hw = t.highway;
      if (hw === 'motorway' || hw === 'motorway_link') return false; // xe máy không được đi cao tốc
      if (t.motorroad === 'yes') return false;
      if (hw === 'footway' || hw === 'path' || hw === 'pedestrian' || hw === 'cycleway') {
        if (!explicitlyAllowed(t, 'motorcycle') && !explicitlyAllowed(t, 'moped') && !explicitlyAllowed(t, 'motor_vehicle')) return false;
      } else if (!(hw in MOTO_SPEED)) return false;
      if (t.construction) return false;
      return !denied(t, ['motorcycle', 'moped', 'motor_vehicle', 'vehicle', 'access']);
    },
    speed(t) {
      let v = MOTO_SPEED[t.highway] || 20;
      const mx = parseMax(t['maxspeed:motorcycle'] || t.maxspeed);
      if (mx) v = Math.min(mx * 0.85, Math.max(v, mx * 0.6), 60);
      if (t.surface && /unpaved|dirt|gravel|ground|mud|sand/.test(t.surface)) v = Math.min(v, 18);
      return v;
    },
    oneway: t => onewayDir(t, 'motorbike'),
    turnPenalty: { left: 6, right: 2, uturn: 15, signal: 12 }
  },
  bike: {
    label: 'Xe đạp',
    maxSpeed: 20,
    access(t) {
      const hw = t.highway;
      if (hw === 'motorway' || hw === 'motorway_link' || t.motorroad === 'yes') return false;
      if (!(hw in BIKE_SPEED) && hw !== 'steps') return false;
      if ((hw === 'footway' || hw === 'pedestrian') && !explicitlyAllowed(t, 'bicycle')) return true; // dắt xe
      return !denied(t, ['bicycle', 'vehicle', 'access']);
    },
    speed(t) {
      if (t.highway === 'steps') return 2;
      return BIKE_SPEED[t.highway] || 12;
    },
    oneway: t => onewayDir(t, 'bike'),
    turnPenalty: { left: 4, right: 1, uturn: 6, signal: 10 }
  },
  foot: {
    label: 'Đi bộ',
    maxSpeed: 5,
    access(t) {
      const hw = t.highway;
      if (!FOOT_HW.has(hw)) return false;
      if (t.foot === 'no' || t.foot === 'private') return false;
      if (t.foot === 'yes' || t.foot === 'designated') return true;
      if (t.access === 'no' || t.access === 'private') return false;
      if ((hw === 'trunk' || hw === 'trunk_link') && t.sidewalk === 'no') return false;
      return true;
    },
    speed(t) {
      if (t.highway === 'steps') return 2.5;
      return 4.8;
    },
    oneway: t => onewayDir(t, 'foot'),
    turnPenalty: { left: 0, right: 0, uturn: 0, signal: 20 }
  }
};

// Loại đường dùng cho dữ liệu tầm xa (giảm tải dữ liệu tải về)
export const MAJOR = 'motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link';
export const MID = MAJOR + '|unclassified|residential|living_street|road';

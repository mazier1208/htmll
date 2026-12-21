// Vẽ biển báo giao thông (theo kiểu QCVN 41) bằng canvas để dùng làm icon trên bản đồ,
// và mũi tên chỉ hướng cho màn hình dẫn đường.

const S = 64; // kích thước ảnh (pixelRatio 2 => hiển thị 32px)

function ctx2d(w = S, h = S) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d');
}

function toImage(ctx) {
  const { width, height } = ctx.canvas;
  return { width, height, data: new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer) };
}

function triangle(ctx, inner) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(S / 2, 4); ctx.lineTo(S - 4, S - 7); ctx.lineTo(4, S - 7); ctx.closePath();
  ctx.fillStyle = '#ffd400'; ctx.fill();
  ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.strokeStyle = '#d0021b'; ctx.stroke();
  ctx.restore();
  ctx.save(); ctx.translate(S / 2, S / 2 + 8); inner(ctx); ctx.restore();
}

function circleSign(ctx, text, opts = {}) {
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 3, 0, Math.PI * 2);
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.lineWidth = 7; ctx.strokeStyle = opts.border || '#d0021b'; ctx.stroke();
  ctx.fillStyle = '#111';
  ctx.font = `bold ${text.length > 2 ? 22 : 28}px -apple-system, "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, S / 2, S / 2 + 2);
}

const drawers = {
  'sign-camera': ctx => {
    // Biển xanh "camera giám sát"
    ctx.fillStyle = '#0b5cad';
    roundRect(ctx, 3, 3, S - 6, S - 6, 10); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; roundRect(ctx, 6, 6, S - 12, S - 12, 8); ctx.stroke();
    ctx.fillStyle = '#fff';
    roundRect(ctx, 13, 22, 28, 20, 4); ctx.fill();
    ctx.beginPath(); ctx.moveTo(41, 28); ctx.lineTo(52, 22); ctx.lineTo(52, 42); ctx.lineTo(41, 36); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#0b5cad'; ctx.beginPath(); ctx.arc(27, 32, 6, 0, Math.PI * 2); ctx.fill();
  },
  'sign-signals': ctx => triangle(ctx, c => {
    c.fillStyle = '#111'; roundRect(c, -7, -20, 14, 30, 4); c.fill();
    [['#e10', -14], ['#fb0', -5], ['#1a3', 4]].forEach(([col, y]) => { c.fillStyle = col; c.beginPath(); c.arc(0, y, 3.6, 0, 7); c.fill(); });
  }),
  'sign-stop': ctx => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + i * Math.PI / 4;
      ctx.lineTo(S / 2 + Math.cos(a) * (S / 2 - 3), S / 2 + Math.sin(a) * (S / 2 - 3));
    }
    ctx.closePath(); ctx.fillStyle = '#d0021b'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 18px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('STOP', S / 2, S / 2 + 1);
  },
  'sign-giveway': ctx => {
    ctx.beginPath(); ctx.moveTo(4, 7); ctx.lineTo(S - 4, 7); ctx.lineTo(S / 2, S - 4); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 8; ctx.lineJoin = 'round'; ctx.strokeStyle = '#d0021b'; ctx.stroke();
  },
  'sign-rail': ctx => triangle(ctx, c => {
    c.fillStyle = '#111';
    roundRect(c, -15, -10, 24, 14, 2); c.fill();
    c.fillRect(6, -18, 6, 10);
    c.beginPath(); c.arc(-9, 6, 4, 0, 7); c.arc(3, 6, 4, 0, 7); c.fill();
    c.fillRect(-18, 10, 34, 2);
  }),
  'sign-bump': ctx => triangle(ctx, c => {
    c.fillStyle = '#111';
    c.fillRect(-18, 6, 36, 3);
    c.beginPath(); c.moveTo(-10, 6); c.quadraticCurveTo(0, -12, 10, 6); c.fill();
  }),
  'sign-children': ctx => triangle(ctx, c => {
    c.fillStyle = '#111';
    c.beginPath(); c.arc(-6, -14, 4, 0, 7); c.arc(7, -11, 3.5, 0, 7); c.fill();
    c.lineWidth = 4; c.strokeStyle = '#111'; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-6, -9); c.lineTo(-7, 2); c.lineTo(-12, 10); c.moveTo(-7, 2); c.lineTo(-2, 10);
    c.moveTo(7, -7); c.lineTo(7, 3); c.lineTo(3, 10); c.moveTo(7, 3); c.lineTo(11, 10); c.stroke();
  }),
  'sign-hazard': ctx => triangle(ctx, c => {
    c.fillStyle = '#111'; c.font = 'bold 30px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('!', 0, -3);
  }),
  'sign-curve': ctx => triangle(ctx, c => {
    c.strokeStyle = '#111'; c.lineWidth = 5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-6, 10); c.quadraticCurveTo(-6, -10, 8, -14); c.stroke();
  }),
  'sign-crossing': ctx => {
    ctx.fillStyle = '#0b5cad'; roundRect(ctx, 3, 3, S - 6, S - 6, 8); ctx.fill();
    ctx.beginPath(); ctx.moveTo(S / 2, 10); ctx.lineTo(S - 10, S - 12); ctx.lineTo(10, S - 12); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(S / 2, 24, 4, 0, 7); ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#111'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(S / 2, 29); ctx.lineTo(S / 2, 40); ctx.lineTo(S / 2 - 6, 48); ctx.moveTo(S / 2, 40); ctx.lineTo(S / 2 + 6, 48); ctx.stroke();
  },
  'sign-toll': ctx => {
    ctx.fillStyle = '#0b5cad'; roundRect(ctx, 3, 3, S - 6, S - 6, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 15px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('TRẠM', S / 2, 24); ctx.fillText('THU PHÍ', S / 2, 42);
  },
  'poi-dot': ctx => {
    ctx.beginPath(); ctx.arc(S / 2, S / 2, 20, 0, 7); ctx.fillStyle = '#e8453c'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function addSignImages(map) {
  for (const [id, draw] of Object.entries(drawers)) {
    if (map.hasImage(id)) continue;
    const ctx = ctx2d(); draw(ctx);
    map.addImage(id, toImage(ctx), { pixelRatio: 2 });
  }
}

// Biển giới hạn tốc độ tạo theo yêu cầu: "limit-50", "limit-80"...
export function speedLimitImage(value) {
  const ctx = ctx2d(); circleSign(ctx, String(value));
  return toImage(ctx);
}

export function handleMissingImage(map, id) {
  const m = /^limit-(\d+)$/.exec(id);
  if (m && !map.hasImage(id)) map.addImage(id, speedLimitImage(m[1]), { pixelRatio: 2 });
  if (FACADES[id] && !map.hasImage(id)) map.addImage(id, facadeImage(id), { pixelRatio: 2 });
  const r = /^road_(\d+)$/.exec(id);
  if (r && !map.hasImage(id)) map.addImage(id, shieldImage(+r[1]), { pixelRatio: 2 });
}

// Biển số đường (QL1A, CT01…) khi bộ ký hiệu của bản đồ nền không có: ô trắng viền xám bo góc
function shieldImage(n) {
  const k = 2, w = Math.round((9 + Math.max(1, Math.min(n, 8)) * 6.6) * k), h = 17 * k;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.strokeStyle = '#8a9097'; g.lineWidth = 1.2 * k;
  g.beginPath(); g.roundRect(k, k, w - 2 * k, h - 2 * k, 3.5 * k); g.fill(); g.stroke();
  return g.getImageData(0, 0, w, h);
}

// ---- Mặt tiền toà nhà 3D (vân lặp lại trên tường: mỗi ô = 1 tầng × 1 gian) ----
// [màu tường, màu kính, kiểu]
const FACADES = {
  'facade-house': ['#efe4d2', '#6d8594', 'house'],     // nhà ống, nhà phố: tường kem, cửa sổ nhỏ
  'facade-apt': ['#e6e9ec', '#86a9bf', 'apt'],         // chung cư, văn phòng thấp tầng: dải cửa sổ
  'facade-tower': ['#5f87a8', '#a9c6dc', 'glass'],     // cao ốc kính
  'facade-house-n': ['#2a303b', '#f3c46b', 'house'],   // ban đêm: cửa sổ sáng đèn
  'facade-apt-n': ['#2c323d', '#f0cf86', 'apt'],
  'facade-tower-n': ['#1f2d3d', '#7fb0de', 'glass']
};
function facadeImage(id) {
  const [wall, win, kind] = FACADES[id];
  const S = 32; // 16 px logic × pixelRatio 2 → 2 gian × 2 tầng
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = wall; g.fillRect(0, 0, S, S);
  const night = id.endsWith('-n');
  for (let r = 0; r < 2; r++) for (let k = 0; k < 2; k++) {
    const x = k * 16, y = r * 16;
    if (kind === 'glass') {
      g.fillStyle = win; g.globalAlpha = 0.55; g.fillRect(x + 1, y + 1, 14, 13); g.globalAlpha = 1;
      g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 1, y + 1, 14, 3);
    } else if (kind === 'apt') {
      g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(x, y + 13, 16, 3);          // ban công / gờ tầng
      g.fillStyle = night && (r + k) % 2 ? '#39404c' : win; g.fillRect(x + 2, y + 3, 12, 8);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + 7, y + 3, 1, 8);  // khung cửa
    } else {
      g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(x, y + 14, 16, 2);
      g.fillStyle = night && (r * 2 + k) % 3 === 0 ? '#3a404b' : win; g.fillRect(x + 4, y + 4, 8, 7);
      g.fillStyle = 'rgba(255,255,255,.45)'; g.fillRect(x + 4, y + 4, 8, 1); g.fillRect(x + 7, y + 4, 1, 7);
    }
  }
  return g.getImageData(0, 0, S, S);
}

// Ảnh biển báo dạng data URL (dùng trong giao diện HTML)
const urlCache = {};
export function signDataURL(id) {
  if (urlCache[id]) return urlCache[id];
  const ctx = ctx2d();
  const m = /^limit-(\d+)$/.exec(id);
  if (m) circleSign(ctx, m[1]);
  else if (drawers[id]) drawers[id](ctx);
  else return '';
  return (urlCache[id] = ctx.canvas.toDataURL());
}

export const SIGN_LABELS = {
  'sign-camera': 'Camera giám sát / phạt tốc độ',
  'sign-signals': 'Đèn tín hiệu giao thông',
  'sign-stop': 'Dừng lại',
  'sign-giveway': 'Nhường đường',
  'sign-rail': 'Giao nhau với đường sắt',
  'sign-bump': 'Gờ giảm tốc / đường gồ ghề',
  'sign-children': 'Khu vực trường học, trẻ em',
  'sign-hazard': 'Nguy hiểm khác',
  'sign-curve': 'Đường cong nguy hiểm',
  'sign-crossing': 'Vạch đi bộ qua đường',
  'sign-toll': 'Trạm thu phí'
};

// ---- Mũi tên chỉ hướng (SVG) ----
export function maneuverSVG(type, modifier, size = 44) {
  const rot = {
    'straight': 0, 'slight right': 35, 'right': 90, 'sharp right': 135,
    'slight left': -35, 'left': -90, 'sharp left': -135, 'uturn': 180
  };
  const col = 'currentColor';
  if (type === 'arrive') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 48 48"><path fill="${col}" d="M24 4c-7.7 0-14 6.1-14 13.7C10 28 24 44 24 44s14-16 14-26.3C38 10.1 31.7 4 24 4zm0 19a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11z"/></svg>`;
  }
  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn' || type === 'exit roundabout' || type === 'exit rotary') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 48 48"><circle cx="24" cy="22" r="9" fill="none" stroke="${col}" stroke-width="4.5"/><path d="M24 31v14" stroke="${col}" stroke-width="4.5" stroke-linecap="round"/><path d="M31 15l7-7m0 0h-7m7 0v7" fill="none" stroke="${col}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (modifier === 'uturn' || type === 'uturn') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 48 48"><path d="M30 44V18a8 8 0 0 0-16 0v10" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round"/><path d="M7 22l7 8 7-8" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  const r = rot[modifier] ?? 0;
  if (type === 'fork' || type === 'off ramp' || type === 'on ramp' || type === 'merge') {
    const side = (modifier || '').includes('left') ? -1 : 1;
    return `<svg width="${size}" height="${size}" viewBox="0 0 48 48"><path d="M24 46V28" stroke="${col}" stroke-width="5" stroke-linecap="round"/><path d="M24 28L${24 + side * 12} 10" stroke="${col}" stroke-width="5" stroke-linecap="round"/><path d="M24 28L${24 - side * 10} 12" stroke="${col}" stroke-opacity=".35" stroke-width="5" stroke-linecap="round"/><path d="M${24 + side * 12 - side * 9} 9l${side * 9} 1 1 9" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  // Thân mũi tên cố định, nhánh xoay theo hướng rẽ
  return `<svg width="${size}" height="${size}" viewBox="0 0 48 48"><path d="M24 46V28" stroke="${col}" stroke-width="5.5" stroke-linecap="round"/><g transform="rotate(${r} 24 28)"><path d="M24 28V9" stroke="${col}" stroke-width="5.5" stroke-linecap="round"/><path d="M15 17l9-9 9 9" fill="none" stroke="${col}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}

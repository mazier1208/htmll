// Bộ biểu tượng giao diện (SVG nét, 24×24) dùng chung cho menu, danh mục, nút bấm.
// Thay cho emoji: nét đều, màu theo nhóm, hiển thị giống nhau trên mọi máy.

export const ICONS = {
  // Menu
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 13h18"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a3.5 3.5 0 000-7H8a3.5 3.5 0 010-7h8"/>',
  car: '<path d="M3 17v-4l2.2-5.2A2 2 0 017 6.5h10a2 2 0 011.8 1.3L21 13v4z"/><path d="M3 13h18"/><circle cx="7.5" cy="17" r="1.8"/><circle cx="16.5" cy="17" r="1.8"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  sign: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 0c0 1.7-2.5 2-2.5 4M12 17v.01"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0114 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  pulse: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3"/>',
  replay: '<path d="M4 12a8 8 0 108-8 8 8 0 00-6 2.7"/><path d="M4 4v4h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  // Danh mục địa điểm
  fuel: '<path d="M4 21V5a2 2 0 012-2h6a2 2 0 012 2v16M3 21h12M6 8h6"/><path d="M14 10h2a2 2 0 012 2v5a1.5 1.5 0 003 0V8l-3-3"/>',
  charging: '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  restaurant: '<path d="M6 2v7a3 3 0 003 3v10M9 2v7M12 2v7a3 3 0 01-3 3"/><path d="M18 22V2c-2.5 1.5-3 4-3 7v4h3"/>',
  cafe: '<path d="M4 8h12v6a5 5 0 01-5 5H9a5 5 0 01-5-5z"/><path d="M16 10h2a2 2 0 010 4h-2M8 2v3M12 2v3"/>',
  atm: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
  parking: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M9.5 17V7h3.5a3 3 0 010 6H9.5"/>',
  hotel: '<path d="M2 20V6M2 16h20v4M22 16v-3a3 3 0 00-3-3h-8v6"/><circle cx="6.5" cy="12" r="2"/>',
  hospital: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>',
  pharmacy: '<path d="M10.5 20.5a5 5 0 01-7-7l7-7a5 5 0 017 7z"/><path d="M7 10l7 7"/>',
  repair: '<path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  police: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  toilets: '<circle cx="7" cy="4.5" r="1.5"/><circle cx="17" cy="4.5" r="1.5"/><path d="M5 8h4v6H8v7H6v-7H5zM12 3v18M15 8h4l1.5 7H19v6h-4v-6h-1.5z"/>',
  market: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.2a1 1 0 001 .8h9.6a1 1 0 001-.8L21 7H6"/>',
  attraction: '<path d="M3 8a2 2 0 012-2h2l2-3h6l2 3h2a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><circle cx="12" cy="13" r="4"/>'
};

/** Màu đặc trưng của từng danh mục (theo quy ước bản đồ quen thuộc) */
export const CAT_COLOR = {
  fuel: '#1a73e8', charging: '#188038', restaurant: '#e8710a', cafe: '#a0522d', atm: '#188038', parking: '#1a73e8',
  hotel: '#d01884', hospital: '#d93025', pharmacy: '#d93025', repair: '#5f6368', police: '#174ea6',
  toilets: '#00897b', market: '#7b1fa2', attraction: '#00897b'
};

export const svgIcon = (name, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/** Biểu tượng danh mục: nét màu trong ô tròn nhạt */
export const catIcon = (id, size = '') =>
  `<span class="cico ${size}" style="--c:${CAT_COLOR[id] || '#5f6368'}">${svgIcon(id)}</span>`;

/** Biểu tượng bất kỳ trong ô tròn nhạt cùng màu */
export const tint = (name, color, size = '') =>
  `<span class="cico ${size}" style="--c:${color}">${svgIcon(name)}</span>`;

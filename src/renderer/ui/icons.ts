const s = (inner: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const ICONS: Record<string, string> = {
  // --- Formes ---
  cube: s('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>'),
  sphere: s('<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.4"/>'),
  cylinder: s('<ellipse cx="12" cy="6" rx="6.5" ry="2.6"/><path d="M5.5 6v12M18.5 6v12"/><path d="M5.5 18a6.5 2.6 0 0 0 13 0"/>'),
  cone: s('<path d="M12 3 5.5 18M12 3l6.5 15"/><ellipse cx="12" cy="18" rx="6.5" ry="2.4"/>'),
  plane: s('<path d="M3 15l7-5 11 3-7 5-11-3z"/>'),
  torus: s('<ellipse cx="12" cy="12" rx="9" ry="5.5"/><ellipse cx="12" cy="12" rx="4" ry="1.8"/>'),
  capsule: s('<rect x="8" y="3" width="8" height="18" rx="4"/><ellipse cx="12" cy="7" rx="4" ry="1.4"/>'),
  tube: s('<ellipse cx="12" cy="6" rx="6" ry="2.4"/><ellipse cx="12" cy="6" rx="3" ry="1.1"/><path d="M6 6v12M18 6v12M9 6v12M15 6v12"/>'),
  roue: s('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5"/>'),
  panneau: s('<rect x="4" y="6" width="16" height="12" rx="3"/><rect x="8" y="10" width="8" height="4" rx="1.5"/>'),
  revolution: s('<path d="M10 3c-2 4 2 6 0 10s2 5 0 8M14 3c2 4-2 6 0 10s-2 5 0 8"/><ellipse cx="12" cy="3.5" rx="2" ry="1"/>'),

  // --- Outils construction ---
  select: s('<path d="M6 3l12 8.5-5.2 1L15 19l-2.5 1-2.2-6.4L6 16V3z" fill="currentColor" stroke="none"/>'),
  move: s('<path d="M12 2v20M2 12h20M12 2l-2.5 2.5M12 2l2.5 2.5M12 22l-2.5-2.5M12 22l2.5-2.5M2 12l2.5-2.5M2 12l2.5 2.5M22 12l-2.5-2.5M22 12l-2.5 2.5"/>'),
  rotate: s('<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 3v5h-5"/>'),
  scale: s('<rect x="3" y="12" width="9" height="9"/><path d="M12 12L21 3M21 3h-6M21 3v6"/>'),
  extrude: s('<path d="M5 14h14v7H5v-7z"/><path d="M12 11V3M9 6l3-3 3 3"/>'),
  duplicate: s('<rect x="4" y="4" width="12" height="12" rx="2"/><rect x="9" y="9" width="11" height="11" rx="2"/>'),
  mirror: s('<path d="M12 2v20" stroke-dasharray="2.5 2"/><path d="M9 6 3 12l6 6V6z" fill="currentColor" stroke="none"/><path d="M15 6l6 6-6 6V6z"/>'),
  merge: s('<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>'),
  subtract: s('<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/><path d="M15 9.5a5.5 5.5 0 0 0 0 5" stroke-width="2.4"/>'),
  intersect: s('<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/><path d="M12.5 8.5a5.5 5.5 0 0 1 0 7a5.5 5.5 0 0 1 0-7z" fill="currentColor" stroke="none"/>'),
  cut: s('<path d="M3 12h18" /><path d="M12 5v14" stroke-dasharray="2 2"/><path d="M4 6l4 4M20 6l-4 4M4 18l4-4M20 18l-4-4"/>'),
  separate: s('<rect x="3" y="7" width="8" height="10" rx="1.5"/><rect x="13" y="7" width="8" height="10" rx="1.5"/><path d="M11 12h2"/>'),
  smooth: s('<path d="M3 16c3-6 6 2 9-3s6 1 9-4"/><path d="M3 19h18"/>'),
  round: s('<rect x="4" y="4" width="16" height="16" rx="7"/>'),
  subdivide: s('<path d="M4 4l16 16M20 4 4 20"/><path d="M12 4v16M4 12h16" stroke-dasharray="2 2"/>'),
  optimize: s('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5" stroke-dasharray="2 2"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>'),

  // --- Sculpture ---
  brush_add: s('<circle cx="12" cy="12" r="7"/><path d="M12 9.5v5M9.5 12h5"/>'),
  brush_sub: s('<circle cx="12" cy="12" r="7"/><path d="M9.5 12h5"/>'),
  brush_smooth: s('<path d="M4 15c2.5-5 5.5 3 8-2s5.5 2 8-3"/>'),
  brush_flat: s('<path d="M4 13h16M8 17h8" /><path d="M12 9V4M10 6l2-2 2 2"/>'),
  brush_grab: s('<path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V11m0-3.5a1.5 1.5 0 0 1 3 0V13a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-4l-1.5-3a1.4 1.4 0 0 1 2.4-1.4L8 13"/>'),
  brush_inflate: s('<circle cx="12" cy="13" r="6.5"/><path d="M12 6.5V3M10 4.5 12 3l2 1.5"/>'),
  brush_dig: s('<circle cx="12" cy="13" r="6.5"/><path d="M12 3v4M10 5.5 12 7l2-1.5"/>'),
  brush_pinch: s('<path d="M4 8c3 4 13 4 16 0M4 16c3-4 13-4 16 0"/>'),
  brush_crease: s('<path d="M4 17 12 5l8 12"/><path d="M8 12h8" stroke-dasharray="2 2"/>'),
  brush_detail: s('<circle cx="7" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="13" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="14" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none"/><circle cx="11" cy="19" r="1.2" fill="currentColor" stroke="none"/>'),
  brush_erase: s('<path d="M7 20h13M4.5 15.5 13 7a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-6 6H9l-4.5-4.5z"/>'),

  // --- Divers ---
  character: s('<circle cx="12" cy="6" r="3.5"/><path d="M12 9.5v6M12 15.5 8 21M12 15.5l4 5.5M5 12.5c2-2 4-3 7-3s5 1 7 3"/>'),
  import: s('<path d="M12 3v10M8 9l4 4 4-4"/><path d="M4 17v3h16v-3"/>'),
  save: s('<path d="M17 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7l-4-4z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>'),
  export: s('<path d="M12 15V4M8 8l4-4 4 4"/><path d="M4 17v3h16v-3"/>'),
  trash: s('<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>'),
  eye: s('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eye_off: s('<path d="M2 12s4-7 10-7c1.5 0 2.9.4 4.1 1M22 12s-4 7-10 7c-1.5 0-2.9-.4-4.1-1M4 4l16 16"/>'),
  bone: s('<path d="M8.5 15.5 15.5 8.5M6 14a2.5 2.5 0 1 0-2 4 2.5 2.5 0 1 0 4 2l-2-6zM18 10a2.5 2.5 0 1 0 2-4 2.5 2.5 0 1 0-4-2l2 6z" transform="rotate(45 12 12)"/>'),
  play: s('<path d="M8 5v14l11-7L8 5z" fill="currentColor" stroke="none"/>'),
  pose: s('<circle cx="12" cy="5" r="2.5"/><path d="M12 7.5v7M12 14.5 7 21M12 14.5l5 6.5M6 10l6-1 6 1"/>'),
  key: s('<path d="M12 4 6 12l6 8 6-8-6-8z" fill="currentColor" stroke="none"/>'),
  palette: s('<path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h5a4 4 0 0 0 4-4c0-2.8-4-5-9-5z"/><circle cx="7.5" cy="10.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="7.5" r="1.3" fill="currentColor" stroke="none"/>'),
  settings: s('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.2-1.6l2-1.5-2-3.5-2.4 1a7 7 0 0 0-2.7-1.6L13 2h-4l-.7 2.8a7 7 0 0 0-2.7 1.6l-2.4-1-2 3.5 2 1.5A7 7 0 0 0 5 12c0 .5.1 1.1.2 1.6l-2 1.5 2 3.5 2.4-1a7 7 0 0 0 2.7 1.6L11 22h4l.7-2.8a7 7 0 0 0 2.7-1.6l2.4 1 2-3.5-2-1.5c.1-.5.2-1.1.2-1.6z"/>'),
  build: s('<rect x="4" y="10" width="16" height="10" rx="1"/><path d="M8 10V6a4 4 0 0 1 8 0v4M4 15h16"/>'),
  stop: s('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>')
};

export function icon(name: string, size = 20): string {
  return (ICONS[name] || ICONS.cube).replace('<svg ', `<svg width="${size}" height="${size}" `);
}

const ICONS = {
  rope: '<path d="M8 4c5 0 8 2.4 8 5.2S13 14 9.5 14 4 12.4 4 10.4 6 7 9 7s4.6 1.3 4.6 3M9.5 14c0 3 2.5 3 2.5 6M12 20h4"/>',
  hawk: '<path d="M2.5 12C5 7.5 8.3 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-5.8 6.5-9.5 6.5S5 16.5 2.5 12Z"/><circle cx="12" cy="12" r="3.2"/><path d="M12 8.8v6.4"/>',
  whisper: '<path d="M3 9h10.5a2.75 2.75 0 1 0-2.7-3.3M3 13h15a2.75 2.75 0 1 1-2.7 3.3M3 17h7"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5ZM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5ZM16 9.5l5 5M21 9.5l-5 5"/>',
  above: '<path d="M4 4h16v16H4ZM4 12h16M12 4v16"/>',
  front: '<path d="M7.5 6h9L21 18H3ZM5.2 12h13.6M12 6v12"/>',
  rock: '<path d="M3 8.5 7 5h9.5L21 9l-3 5.5L12.5 21 8 15Z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  q: '<path d="M7 17.500 4 8l4.200 3.600L12 4.500l3.800 7.100L20 8l-3 9.500ZM6 20.500h12"/>',
  r: '<path d="M7 4v4.500h10V4h-2.500v2h-1.300V4h-2.400v2H9.500V4ZM8.700 8.500 8 17.500h8l-.7-9M6 20.500h12"/>',
  b: '<path d="M12 3.500c-2.800 2.200-4 4.400-4 6.600 0 1.700.8 2.900 2 3.600L8 17.500h8l-2-3.800c1.200-.7 2-1.900 2-3.600 0-2.200-1.200-4.400-4-6.600ZM6 20.500h12"/>',
  n: '<path d="M8 17.500c0-3.500 3-4.500 3.200-7.200L8 12.200 5.500 10 9 5.700V3.500l2.600 1.300c4.200.3 6 4.200 5.400 12.700ZM6 20.500h12"/>',
  p: '<circle cx="12" cy="7.300" r="3"/><path d="M10.200 10.500c.2 3-1 5.200-3 7h9.600c-2-1.800-3.200-4-3-7M6 20.500h12"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
}

export type IconName = keyof typeof ICONS

export const icon = (name: IconName) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`

export const meters = (value: number) => `${Math.round(value).toLocaleString('es-CO')} m`

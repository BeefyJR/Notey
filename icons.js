/* Notey's own icon set: 24px grid, round 1.8 strokes, coloured by currentColor. */
const NOTEY_ICONS = (() => {
  const P = {
    event: '<rect x="3.5" y="5" width="17" height="15.5" rx="4"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M8 14.5h3"/>',
    birthday: '<path d="M4 20h16M5.5 20v-6a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v6M5.5 15c2 2 4.500-1 6.500 0s4.500 2 6.500 0M12 11V8"/><path d="M12 3.500c2 2 1 3.500 0 3.500s-2-1.500 0-3.500z"/>',
    nameday: '<circle cx="12" cy="9" r="5.500"/><path d="m9 13.500-1.500 7 4.500-2.500 4.500 2.500-1.500-7"/>',
    holiday: '<path d="m12 3 5 7h-2.500l4 6.500h-13l4-6.500H7zM12 16.500V21"/>',
    meeting: '<circle cx="9" cy="8.500" r="3.500"/><path d="M3 20c0-3.500 2.500-5.500 6-5.500s6 2 6 5.500M16 5.500a3.500 3.500 0 0 1 0 6.500M18 15c2 .8 3 2.500 3 5"/>',
    anniversary: '<circle cx="12" cy="15" r="6"/><path d="m9.500 9.500-2-3L9.500 3.500h5l2 3-2 3"/>',
    other: '<path d="M9 3.500h6l-1 6 3.500 3.500v1.500h-11V13L10 9.500zM12 14.500V21"/>',
    select: '<path d="m3.5 7 2 2 3.500-3.500M3.500 16.500l2 2 3.500-3.500M12.500 7.500h8M12.500 17h8"/>',
    today: '<rect x="3.500" y="5" width="17" height="15.500" rx="4"/><path d="M8 3v4M16 3v4M3.500 10h17"/><circle cx="12" cy="15" r="2" fill="currentColor"/>',
    close: '<path d="m6.500 6.500 11 11M17.500 6.500l-11 11"/>',
    folder: '<path d="M3.500 8a3 3 0 0 1 3-3h3l2 2.500h6a3 3 0 0 1 3 3V16a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3z"/>',
    clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
    bell: '<path d="M6 16v-5.500a6 6 0 0 1 12 0V16l1.500 2h-15zM10 21h4"/>',
    star: '<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.100 5.900-5.300-2.900-5.300 2.900 1.100-5.900-4.300-4.100 5.900-.8z"/>',
    heart: '<path d="M12 20S3.500 15 3.500 9a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 6-8.500 11-8.500 11z"/>',
    check: '<circle cx="12" cy="12" r="8.500"/><path d="m8 12.500 2.800 2.800L16 9.500"/>',
    cross: '<circle cx="12" cy="12" r="8.500"/><path d="m9 9 6 6M15 9l-6 6"/>',
    alert: '<path d="M12 4 21 19.500H3zM12 10v4M12 17v.1"/>',
    question: '<circle cx="12" cy="12" r="8.500"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.8.4-1 .9-1 1.700M12 16.500v.1"/>',
    idea: '<path d="M9 17c0-2.500-3-3.500-3-7.500a6 6 0 0 1 12 0c0 4-3 5-3 7.500zM9.500 20.500h5"/>',
    flag: '<path d="M5.500 21V4.500c5-2.500 8 2.500 13 0v9c-5 2.500-8-2.500-13 0"/>',
    target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/><circle cx="12" cy="12" r=".8"/>',
    smile: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 14c2 2.500 5 2.500 7 0M9 9.500v.1M15 9.500v.1"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400"/>',
    moon: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
    coffee: '<path d="M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8.500 3.500v2.500M12.500 3.500v2.500"/>',
    book: '<path d="M12 6.500C10 4.500 7 4.500 3.500 5v13.500c3.500-.5 6.500-.5 8.500 1.500 2-2 5-2 8.500-1.500V5C17 4.500 14 4.500 12 6.500zM12 6.500V20"/>',
    home: '<path d="m3.500 11 8.500-7 8.500 7M6 9.500V20h12V9.500M10 20v-5h4v5"/>',
    music: '<path d="M9 17.500V5.500l10-2v12"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/>'
  };
  const svg = (n, size = '1.1em', color = 'currentColor') =>
    `<svg xmlns="http://www.w3.org/2000/svg" class="ni" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || P.other}</svg>`;
  const STICKERS = ['star','heart','check','cross','alert','question','idea','flag','target','other','smile','bell','clock','event','birthday','sun','moon','coffee','book','home','music'];
  return { svg, STICKERS };
})();

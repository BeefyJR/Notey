/* "Name, date" lines in a note -> Select all -> add them to the calendar. */
(function (root) {
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, maj: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 };

  const MONTH_WORD = /^(jan(uary?|uara)?|feb(ruary?|ruara)?|mar(ch|ec|ca)?|apr(il|ila)?|ma[yj](a)?|jun(e|a)?|jul(y|a)?|aug(ust|usta)?|sep(t|tember|tembra)?|o[ck]t(ober|obra)?|nov(ember|embra)?|dec(ember|embra)?)$/;
  const month = (w) => MONTH_WORD.test(w) ? MONTHS[w.slice(0, 3)] : 0;
  // Accepts 12.3. / 12.3.1998 / 12/03 (day first) / 1998-03-12 / 12 March / March 12, 1998 / 12. marca
  function parseDate(text) {
    const s = text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let m, d, mo, y;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, y, mo, d] = m;
    else if ((m = s.match(/^(\d{1,2})\s*[./-]\s*(\d{1,2})(?:\s*[./-]\s*(\d{4}))?\.?$/))) [, d, mo, y] = m;
    else if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\.?\s*([a-z]{3,})\.?,?\s*(\d{4})?$/))) { d = m[1]; mo = month(m[2]); y = m[3]; }
    else if ((m = s.match(/^([a-z]{3,})\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?$/))) { mo = month(m[1]); d = m[2]; y = m[3]; }
    else return null;
    d = Number(d); mo = Number(mo); y = y ? Number(y) : null;
    if (!mo || mo > 12 || d < 1 || d > new Date(y || 2000, mo, 0).getDate()) return null;
    return { d, mo, y };
  }

  function parseLines(text) {
    const found = [], skipped = [];
    for (const raw of text.replace(/\u200B/g, '').split('\n')) {
      const line = raw.replace(/^\s*[•●○▪◦\-–*✓☐→★]+\s*/, '').trim();
      if (!line) continue;
      let hit = null;
      const tm = line.match(/(?:\s*[,@]\s*|\s+)(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)$/i);
      const rest = tm ? line.slice(0, tm.index) : line;
      for (const gap of rest.matchAll(/\s*[,:\t]\s*|\s+/g)) {
        const name = rest.slice(0, gap.index).replace(/\s*[-–]$/, '').trim();
        const date = parseDate(rest.slice(gap.index + gap[0].length).replace(/^[-–]\s*/, ''));
        if (name && date) { hit = { name, ...date, time: tm ? tm[1].padStart(2, '0') + ':' + tm[2] : '' }; break; }
      }
      if (hit) found.push(hit);
      else skipped.push(line);
    }
    return { found, skipped };
  }
  root.NoteyBirthdays = { parseDate, parseLines };
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * One date format for everything the server writes out (labels, Excel,
 * filenames): dd/mm/yyyy. Internally the app keeps dates as ISO
 * 'YYYY-MM-DD' strings because that is what QuickBooks queries need — these
 * helpers are for display only.
 *
 * Plain string splitting on purpose: ISO date-only strings carry no
 * timezone, so going through `new Date()` could shift the day.
 */

/** 'YYYY-MM-DD' (or a full ISO timestamp) -> 'DD/MM/YYYY'. Anything else is returned as-is. */
export function fmtDate(iso, sep = '/') {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) return String(iso);
  return `${m[3]}${sep}${m[2]}${sep}${m[1]}`;
}

/** ISO timestamp -> 'DD/MM/YYYY HH:MM UTC'. */
export function fmtDateTime(isoTimestamp) {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${fmtDate(d.toISOString())} ${hh}:${mm} UTC`;
}

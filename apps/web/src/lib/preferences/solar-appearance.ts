/** Solar theme for Dallas / UT Dallas, shared by the initial document and client. */
export function dallasSolarTheme(now: Date = new Date()): "light" | "dark" {
  // The date in Dallas winter time. It differs from the clock's only in the summer hour after midnight,
  // when it is dark by either date. Asking Intl for the date holds up the first paint of every launch.
  const local = new Date(now.getTime() - 6 * 3600000);
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const count = Math.floor((day - Date.UTC(local.getUTCFullYear(), 0, 0)) / 86400000);
  const rad = Math.PI / 180;
  const lat = 32.9857 * rad;
  const lngHour = -96.75 / 15;
  const mod = (value: number, range: number) => (value % range + range) % range;
  const solarTime = (rising: boolean): number | null => {
    const estimate = count + ((rising ? 6 : 18) - lngHour) / 24;
    const meanAnomaly = 0.9856 * estimate - 3.289;
    const longitude = mod(meanAnomaly + 1.916 * Math.sin(meanAnomaly * rad)
      + 0.020 * Math.sin(2 * meanAnomaly * rad) + 282.634, 360);
    let ascension = mod(Math.atan(0.91764 * Math.tan(longitude * rad)) / rad, 360);
    ascension += Math.floor(longitude / 90) * 90 - Math.floor(ascension / 90) * 90;
    const sinDec = 0.39782 * Math.sin(longitude * rad);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosHour = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat)) / (cosDec * Math.cos(lat));
    if (cosHour < -1 || cosHour > 1) return null;
    const hourAngle = (rising ? 360 - Math.acos(cosHour) / rad : Math.acos(cosHour) / rad) / 15;
    const utcHour = hourAngle + ascension / 15 - 0.06571 * estimate - 6.622 - lngHour;
    const hour = mod(utcHour, 24);
    return day + hour * 3600000 + (!rising && hour < 12 ? 86400000 : 0);
  };
  const sunrise = solarTime(true);
  const sunset = solarTime(false);
  return sunrise !== null && sunset !== null && now.getTime() >= sunrise && now.getTime() < sunset
    ? "light" : "dark";
}

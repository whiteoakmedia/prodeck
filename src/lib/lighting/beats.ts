// Tempo from beats heard on the sound desk's feed: the tracks rig's click
// (Auto-Follow's channel) or the kick drum. Each beat is a time; the tempo
// is the usual gap between them, folded into a worship band's range so a
// kick on every other beat, or on the eighths, still reads right. Pure.

/** Beats a minute the beats imply, or null until there are enough of them
 *  and they're steady. `times` in milliseconds, oldest first. */
export function beatTempo(times: number[], now: number): number | null {
  const recent = times.filter((t) => now - t <= 8000);
  if (recent.length < 6) return null;
  const gaps: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    let g = recent[i] - recent[i - 1];
    if (g < 150 || g > 2400) continue;
    // Into 66 to 160 beats a minute (375 to 909 ms a beat).
    while (g < 375) g *= 2;
    while (g > 909) g /= 2;
    gaps.push(g);
  }
  if (gaps.length < 5) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)];
  // Steady: most gaps within 8% of the middle one.
  const close = gaps.filter((g) => Math.abs(g - mid) / mid <= 0.08);
  if (close.length < gaps.length * 0.6) return null;
  const avg = close.reduce((a, b) => a + b, 0) / close.length;
  return Math.round(60000 / avg);
}

/** Keep the beats worth looking at: the last 8 seconds, at most 64. */
export function keepBeats(times: number[], t: number): number[] {
  const out = times.filter((x) => t - x <= 8000);
  out.push(t);
  return out.slice(-64);
}

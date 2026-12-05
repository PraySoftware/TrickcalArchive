// Show the musical range rather than spending columns on the mostly silent 6–24kHz tail.
export const SPECTRUM_MIN_HZ = 40;
export const SPECTRUM_MAX_HZ = 6000;
export function spectrumBands(values: Float32Array, sampleRate: number, count = 64) {
  const binHz = sampleRate / (values.length * 2);
  const endHz = Math.min(SPECTRUM_MAX_HZ, sampleRate / 2);
  return Float32Array.from({ length: count }, (_, i) => {
    const start = SPECTRUM_MIN_HZ * (endHz / SPECTRUM_MIN_HZ) ** (i / count);
    const end = SPECTRUM_MIN_HZ * (endHz / SPECTRUM_MIN_HZ) ** ((i + 1) / count);
    const lo = Math.max(1, Math.floor(start / binHz));
    const hi = Math.min(values.length, Math.max(lo + 1, Math.ceil(end / binHz)));
    let db = -Infinity;
    for (let j = lo; j < hi; j++) db = Math.max(db, values[j]);
    return Math.min(1, Math.max(0, (db + 85) / 65));
  });
}

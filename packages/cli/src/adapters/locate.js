// Find the scene that covers time t in a [{ id, file, start, duration }] timeline.
export function locateGeneric(timeline, t) {
  if (!Array.isArray(timeline)) return null;
  const hit = timeline.find((s) => t >= s.start && t < s.start + s.duration);
  if (!hit) return null;
  return { scene: hit.id, file: hit.file ?? null, local: Math.round((t - hit.start) * 1000) / 1000 };
}

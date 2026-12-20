/**
 * Pure catalog filtering and non-repeating random level picker shared by
 * the standalone Retro Arcade Player web page and Android APK.
 */

export function filterPlayableLevels(levels, { tab = 'all', theme = 'all', query = '' } = {}) {
  const list = Array.isArray(levels) ? levels : [];
  const normTab = String(tab || 'all').toLowerCase();
  const normTheme = String(theme || 'all').toLowerCase();
  const normQuery = String(query || '').trim().toLowerCase();

  return list.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if (normTab !== 'all' && item.source !== normTab) return false;
    if (normTheme !== 'all' && String(item.theme || '').toLowerCase() !== normTheme) return false;
    if (normQuery) {
      const hay = [
        item.title,
        item.code,
        item.ownerName,
        item.theme,
        ...(Array.isArray(item.kvSummary) ? item.kvSummary : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(normQuery)) return false;
    }
    return true;
  });
}

/**
 * Picks a random level from the candidate list, avoiding the currently played
 * level key when more than one level is available.
 */
export function pickRandomLevel(candidates, { excludeKey = null, rng = Math.random } = {}) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  const pool = excludeKey
    ? candidates.filter((item) => item && item.key !== excludeKey)
    : candidates;
  const effectivePool = pool.length > 0 ? pool : candidates;

  const r = Number(rng());
  const clamped = Number.isFinite(r) ? Math.max(0, Math.min(0.9999999, r)) : 0;
  const idx = Math.floor(clamped * effectivePool.length);
  return effectivePool[idx] || effectivePool[0];
}

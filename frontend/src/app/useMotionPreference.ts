import { useEffect, useState } from 'react';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function readPreference(key: string) {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(key);
    if (value === 'on') return true;
    if (value === 'off') return false;
  } catch {
    // The page can still honor a choice if storage is unavailable.
  }
  return null;
}

export function useMotionPreference(key: string) {
  const [preference, setPreference] = useState(() => readPreference(key));
  const [reducedMotion, setReducedMotion] = useState(() => typeof window !== 'undefined'
    && window.matchMedia(REDUCED_MOTION).matches);
  const enabled = preference ?? !reducedMotion;

  useEffect(() => {
    const media = window.matchMedia(REDUCED_MOTION);
    const update = () => setReducedMotion(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);

  function toggle() {
    const next = !enabled;
    setPreference(next);
    try {
      window.localStorage.setItem(key, next ? 'on' : 'off');
    } catch {
      // Apply the setting for this page even if it cannot be saved.
    }
  }

  return { enabled, reducedMotion, toggle };
}

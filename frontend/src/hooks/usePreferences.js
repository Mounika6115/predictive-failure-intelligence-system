import { useCallback, useEffect, useState } from "react";

const KEY = "pfis.preferences.v1";
const EVENT = "pfis:preferences";

export const DEFAULT_PREFERENCES = {
  statusRefreshSeconds: 15,
  defaultRange: 300,
  compact: false,
  notifications: true,
};

function readPreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || "{}");
    return { ...DEFAULT_PREFERENCES, ...stored };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function usePreferences() {
  const [prefs, setPrefs] = useState(readPreferences);

  useEffect(() => {
    const sync = (event) => {
      if (event.type === "storage" && event.key !== KEY) return;
      setPrefs(event.detail && event.type === EVENT ? event.detail : readPreferences());
    };
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const update = useCallback((patch) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* preferences still work for this session */
      }
      window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { ...DEFAULT_PREFERENCES } }));
    setPrefs({ ...DEFAULT_PREFERENCES });
  }, []);

  return { prefs, update, reset };
}

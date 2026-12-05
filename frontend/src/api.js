import { useCallback, useEffect, useRef, useState } from "react";

let unauthorizedHandler = null;

/** Register a single global handler for 401 responses (used by AuthProvider). */
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  constructor(message, status, url) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.url = url;
  }
}

async function request(url, options = {}) {
  const response = await fetch(url, { credentials: "include", ...options });
  if (!response.ok) {
    let detail = `${url} -> ${response.status}`;
    try {
      const data = await response.json();
      detail = data.detail || detail;
    } catch {
      /* keep the status message */
    }
    if (response.status === 401 && unauthorizedHandler) unauthorizedHandler();
    throw new ApiError(detail, response.status, url);
  }
  return response.json();
}

export const getJSON = (url) => request(url);

export const postJSON = (url, body) =>
  request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

/** Fetch an endpoint once, or poll it when `interval` is set (ms). */
export function useEndpoint(url, { interval = 0, enabled = true } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled && url));
  const [nonce, setNonce] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled || !url) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    const load = async (showLoading) => {
      if (showLoading) setLoading(true);
      try {
        const result = await getJSON(url);
        if (!cancelled) {
          setData(result);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Request failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load(true);
    const id = interval > 0 ? setInterval(() => load(false), interval) : null;
    return () => {
      cancelled = true;
      if (id) clearInterval(id);
    };
  }, [url, interval, enabled, nonce]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, refresh };
}

/** AI narrative: refetched when the risk level changes and on a fixed interval. */
export function useExplanation(risk) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async (first) => {
      if (first) setLoading(true);
      try {
        const result = await getJSON("/api/explanation");
        if (!cancelled) {
          setData(result);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Explanation unavailable");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load(true);
    const id = setInterval(() => load(false), 20000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [risk, nonce]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return { data, loading, error, refresh };
}

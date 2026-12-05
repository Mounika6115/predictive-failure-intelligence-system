import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getJSON, postJSON, setUnauthorizedHandler } from "../api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await getJSON("/api/auth/me");
      if (mounted.current) {
        setUser(data.user);
        setError("");
      }
    } catch (err) {
      if (mounted.current) {
        setUser(null);
        if (err.status !== 401) setError("Unable to reach the PFIS authentication service.");
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Any 401 from a protected endpoint ends the local session; ProtectedRoute
    // then redirects to /login. This also covers expiry while the app is open.
    setUnauthorizedHandler(() => {
      if (mounted.current) setUser(null);
    });
    refresh();
    return () => setUnauthorizedHandler(null);
  }, [refresh]);

  const login = useCallback(async ({ email, password, rememberMe = false }) => {
    const data = await postJSON("/api/auth/login", {
      email,
      password,
      remember_me: Boolean(rememberMe),
    });
    if (mounted.current) {
      setUser(data.user);
      setError("");
      setLoading(false);
    }
    return data.user;
  }, []);

  const register = useCallback(async ({ fullName, email, password, confirmPassword }) => {
    const data = await postJSON("/api/auth/register", {
      full_name: fullName,
      email,
      password,
      confirm_password: confirmPassword,
    });
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await postJSON("/api/auth/logout");
    } catch {
      /* local sign-out still proceeds if the network call fails */
    }
    if (mounted.current) {
      setUser(null);
      setLoading(false);
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, error, login, register, logout, refresh }),
    [user, loading, error, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}

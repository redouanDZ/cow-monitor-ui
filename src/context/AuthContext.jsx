import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { AuthContext } from './authContextDef.js';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [activeFarm, setActiveFarm] = useState(null);
  const [activeFarmId, setActiveFarmId] = useState(null);
  const [role, setRole] = useState(null);
  const [permissions, setPermissions] = useState([]);
  const [memberships, setMemberships] = useState([]);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const clearAuthState = useCallback(() => {
    setUser(null);
    setActiveFarm(null);
    setActiveFarmId(null);
    setRole(null);
    setPermissions([]);
    setMemberships([]);
    setIsAuthenticated(false);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const res = await api.getMe();
      if (res && res.success && res.user) {
        setUser(res.user);
        setActiveFarm(res.activeFarm);
        setActiveFarmId(res.activeFarmId);
        setRole(res.role);
        setPermissions(res.permissions || []);
        setMemberships(res.memberships || []);
        setIsAuthenticated(true);
        return true;
      } else {
        clearAuthState();
        return false;
      }
    } catch {
      clearAuthState();
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [clearAuthState]);

  useEffect(() => {
    let ignore = false;

    async function initAuth() {
      try {
        const res = await api.getMe();
        if (!ignore) {
          if (res && res.success && res.user) {
            setUser(res.user);
            setActiveFarm(res.activeFarm);
            setActiveFarmId(res.activeFarmId);
            setRole(res.role);
            setPermissions(res.permissions || []);
            setMemberships(res.memberships || []);
            setIsAuthenticated(true);
          } else {
            clearAuthState();
          }
        }
      } catch {
        if (!ignore) {
          clearAuthState();
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    }

    initAuth();

    window.addEventListener('cowmonitor:unauthorized', clearAuthState);
    return () => {
      ignore = true;
      window.removeEventListener('cowmonitor:unauthorized', clearAuthState);
    };
  }, [clearAuthState]);

  const login = useCallback(async (email, password) => {
    const res = await api.login(email, password);
    if (res && res.success) {
      const matchedMembership = (res.memberships || []).find(m => m.farm_id === res.activeFarmId);
      setUser(res.user);
      setActiveFarm(matchedMembership ? { id: matchedMembership.farm_id, name: matchedMembership.farm_name, location: matchedMembership.farm_location } : null);
      setActiveFarmId(res.activeFarmId);
      setRole(res.role);
      setPermissions(res.permissions || []);
      setMemberships(res.memberships || []);

      // Fetch full active farm details before marking authenticated, without wiping login on transient network errors
      try {
        const meRes = await api.getMe();
        if (meRes && meRes.success && meRes.user) {
          setUser(meRes.user);
          setActiveFarm(meRes.activeFarm);
          setActiveFarmId(meRes.activeFarmId);
          setRole(meRes.role);
          setPermissions(meRes.permissions || []);
          setMemberships(meRes.memberships || []);
        } else if (meRes?.isAuthError) {
          clearAuthState();
          return { success: false, error: meRes.error || (localStorage.getItem('cowmonitor_lang') === 'fr' ? 'Impossible de vérifier la session' : 'تعذر التحقق من الجلسة') };
        }
      } catch {
        // Retain login state populated from /auth/login response on transient error
      }
      setIsAuthenticated(true);
      return { success: true };
    }
    return { success: false, error: res?.error || (localStorage.getItem('cowmonitor_lang') === 'fr' ? 'Échec de la connexion' : 'فشل تسجيل الدخول') };
  }, [clearAuthState]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      clearAuthState();
    }
  }, [clearAuthState]);

  const switchFarm = useCallback(async (targetFarmId) => {
    const res = await api.switchFarm(targetFarmId);
    if (res && res.success) {
      setActiveFarmId(res.activeFarmId);
      setActiveFarm(res.activeFarm);
      setRole(res.role);
      setPermissions(res.permissions || []);
      return { success: true, message: res.message, role: res.role };
    }
    return { success: false, error: res?.error || (localStorage.getItem('cowmonitor_lang') === 'fr' ? 'Impossible de changer de ferme' : 'تعذر تبديل المزرعة') };
  }, []);

  const hasPermission = useCallback((permissionName) => {
    if (user?.isSystemAdmin) return true;
    return permissions.includes(permissionName);
  }, [user?.isSystemAdmin, permissions]);

  return (
    <AuthContext.Provider value={{
      user,
      activeFarm,
      activeFarmId,
      role,
      permissions,
      memberships,
      isAuthenticated,
      isLoading,
      login,
      logout,
      switchFarm,
      hasPermission,
      checkAuth
    }}>
      {children}
    </AuthContext.Provider>
  );
}


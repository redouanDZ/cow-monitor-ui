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
      } else {
        setUser(null);
        setActiveFarm(null);
        setActiveFarmId(null);
        setRole(null);
        setPermissions([]);
        setMemberships([]);
        setIsAuthenticated(false);
      }
    } catch {
      setUser(null);
      setIsAuthenticated(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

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
            setUser(null);
            setActiveFarm(null);
            setActiveFarmId(null);
            setRole(null);
            setPermissions([]);
            setMemberships([]);
            setIsAuthenticated(false);
          }
        }
      } catch {
        if (!ignore) {
          setUser(null);
          setIsAuthenticated(false);
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    }

    initAuth();

    const handleUnauthorized = () => {
      setUser(null);
      setActiveFarm(null);
      setActiveFarmId(null);
      setRole(null);
      setPermissions([]);
      setMemberships([]);
      setIsAuthenticated(false);
    };

    window.addEventListener('cowmonitor:unauthorized', handleUnauthorized);
    return () => {
      ignore = true;
      window.removeEventListener('cowmonitor:unauthorized', handleUnauthorized);
    };
  }, []);

  const login = async (email, password) => {
    const res = await api.login(email, password);
    if (res && res.success) {
      setUser(res.user);
      setActiveFarmId(res.activeFarmId);
      setRole(res.role);
      setPermissions(res.permissions || []);
      setMemberships(res.memberships || []);
      setIsAuthenticated(true);
      // Fetch full active farm details
      await checkAuth();
      return { success: true };
    }
    return { success: false, error: res?.error || 'فشل تسجيل الدخول' };
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setActiveFarm(null);
      setActiveFarmId(null);
      setRole(null);
      setPermissions([]);
      setMemberships([]);
      setIsAuthenticated(false);
    }
  };

  const switchFarm = async (targetFarmId) => {
    const res = await api.switchFarm(targetFarmId);
    if (res && res.success) {
      setActiveFarmId(res.activeFarmId);
      setActiveFarm(res.activeFarm);
      setRole(res.role);
      setPermissions(res.permissions || []);
      return { success: true, message: res.message };
    }
    return { success: false, error: res?.error || 'تعذر تبديل المزرعة' };
  };

  const hasPermission = (permissionName) => {
    if (user?.isSystemAdmin) return true;
    return permissions.includes(permissionName);
  };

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


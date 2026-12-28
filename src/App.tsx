/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AdminPortal } from './components/AdminPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FacultyPortal } from './components/FacultyPortal';
import { HomePage } from './components/HomePage';
import { LoginView } from './components/LoginView';
import { StudentPortal } from './components/StudentPortal';
import { logoutApi, verifySessionApi } from './lib/authApi';
import type { PortalRoute, SessionState } from './lib/types';

const SESSION_STORAGE_KEY = 'csec_session_v1';

function routeForRole(role: SessionState['role']): PortalRoute {
  if (role === 'student') return 'student-portal';
  if (role === 'faculty') return 'faculty-portal';
  return 'admin-portal';
}

function loadStoredSession(): SessionState | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    if (
      !parsed ||
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.displayName !== 'string' ||
      !['student', 'faculty', 'admin'].includes(String(parsed.role))
    ) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed as SessionState;
  } catch {
    return null;
  }
}

function saveStoredSession(session: SessionState | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export default function App() {
  const [session, setSession] = useState<SessionState | null>(() => loadStoredSession());
  const [route, setRoute] = useState<PortalRoute>(() => {
    const stored = loadStoredSession();
    return stored ? routeForRole(stored.role) : 'home';
  });

  // Verify persisted session token with the server on initial boot
  useEffect(() => {
    const stored = loadStoredSession();
    if (!stored) return;
    let cancelled = false;
    void verifySessionApi(stored.token).then((result) => {
      if (cancelled) return;
      if (result.status === 'invalid') {
        saveStoredSession(null);
        setSession(null);
        setRoute('home');
      } else if (result.status === 'valid') {
        const refreshed: SessionState = {
          ...stored,
          ...result.session,
          token: stored.token,
        };
        saveStoredSession(refreshed);
        setSession(refreshed);
        setRoute(routeForRole(refreshed.role));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAuthenticated = (nextSession: SessionState) => {
    saveStoredSession(nextSession);
    setSession(nextSession);
    setRoute(routeForRole(nextSession.role));
  };

  const handleLogout = () => {
    void logoutApi();
    saveStoredSession(null);
    setSession(null);
    setRoute('home');
  };

  return (
    <ErrorBoundary>
      {route === 'home' && <HomePage onNavigate={setRoute} />}

      {route === 'student-login' && (
        <LoginView
          mode="student"
          onBack={() => setRoute('home')}
          onSwitch={setRoute}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {route === 'faculty-login' && (
        <LoginView
          mode="faculty"
          onBack={() => setRoute('home')}
          onSwitch={setRoute}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {route === 'admin-login' && (
        <LoginView
          mode="admin"
          onBack={() => setRoute('home')}
          onSwitch={setRoute}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {route === 'student-portal' && session?.role === 'student' && (
        <StudentPortal session={session} onLogout={handleLogout} />
      )}

      {route === 'faculty-portal' && session?.role === 'faculty' && (
        <FacultyPortal session={session} onLogout={handleLogout} />
      )}

      {route === 'admin-portal' && session?.role === 'admin' && (
        <AdminPortal session={session} onLogout={handleLogout} />
      )}
    </ErrorBoundary>
  );
}

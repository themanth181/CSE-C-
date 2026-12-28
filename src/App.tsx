/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { AdminPortal } from './components/AdminPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FacultyPortal } from './components/FacultyPortal';
import { HomePage } from './components/HomePage';
import { LoginView } from './components/LoginView';
import { StudentPortal } from './components/StudentPortal';
import { logoutApi } from './lib/authApi';
import type { PortalRoute, SessionState } from './lib/types';

export default function App() {
  const [route, setRoute] = useState<PortalRoute>('home');
  const [session, setSession] = useState<SessionState | null>(null);

  const handleAuthenticated = (nextSession: SessionState) => {
    setSession(nextSession);
    if (nextSession.role === 'student') {
      setRoute('student-portal');
    } else if (nextSession.role === 'faculty') {
      setRoute('faculty-portal');
    } else {
      setRoute('admin-portal');
    }
  };

  const handleLogout = () => {
    void logoutApi();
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

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import ProtectedRoute from './components/ProtectedRoute';
import LandingPage from './pages/LandingPage';
import AuthPage from './pages/AuthPage';
import OAuthSuccess from './pages/OAuthSuccess';
import Dashboard from './pages/Dashboard';
import InterviewArena from './pages/InterviewArena';
import ReportPage from './pages/ReportPage';
import ScheduledInterviewLobby from './pages/ScheduledInterviewLobby';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/"      element={<LandingPage />} />
          <Route path="/login" element={<AuthPage />} />

          {/* OAuth redirect target — reads the JWT out of the URL fragment */}
          <Route path="/oauth-success" element={<OAuthSuccess />} />

          <Route path="/dashboard" element={
            <ProtectedRoute><Dashboard /></ProtectedRoute>
          } />

          <Route path="/interview/:id" element={
            <ProtectedRoute><InterviewArena /></ProtectedRoute>
          } />

          <Route path="/report/:id" element={
            <ProtectedRoute><ReportPage /></ProtectedRoute>
          } />

          <Route path="/scheduled/:id/lobby" element={
            <ProtectedRoute><ScheduledInterviewLobby /></ProtectedRoute>
          } />

          {/* Catch-all */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

import { Routes, Route, Navigate } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ProtectedRoute } from './components/ProtectedRoute';
import { RealtimeToastBridge } from './components/RealtimeToastBridge';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import JobList from './pages/JobList';
import JobDetail from './pages/JobDetail';
import NewJob from './pages/NewJob';
import ScheduledJobs from './pages/ScheduledJobs';
import DeadLetterQueue from './pages/DeadLetterQueue';
import Workers from './pages/Workers';
import QueueControls from './pages/QueueControls';
import Analytics from './pages/Analytics';

export default function App() {
  return (
    <AppShell>
      <RealtimeToastBridge />
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />

        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/jobs" element={<JobList />} />
          <Route path="/jobs/new" element={<NewJob />} />
          <Route path="/jobs/:id" element={<JobDetail />} />
          <Route path="/scheduled" element={<ScheduledJobs />} />
          <Route path="/dlq" element={<DeadLetterQueue />} />
          <Route path="/workers" element={<Workers />} />
          <Route path="/queue" element={<QueueControls />} />
          <Route path="/analytics" element={<Analytics />} />
        </Route>

        <Route path="*" element={<div className="p-10 text-center text-muted">Page not found</div>} />
      </Routes>
    </AppShell>
  );
}

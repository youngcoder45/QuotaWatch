import { Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './lib/store';
import Layout from './components/Layout';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Providers from './pages/Providers';
import ProviderDetail from './pages/ProviderDetail';
import Alerts from './pages/Alerts';
import ProxyLogs from './pages/ProxyLogs';
import CostEstimator from './pages/CostEstimator';
import Settings from './pages/Settings';

function Shell() {
  const { auth, authLoading } = useApp();
  if (authLoading || !auth) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center text-muted text-[13px]">
        Loading QuotaWatch…
      </div>
    );
  }
  if (!auth.authenticated) return <Login />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Overview />} />
        <Route path="/providers" element={<Providers />} />
        <Route path="/providers/:id" element={<ProviderDetail />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/logs" element={<ProxyLogs />} />
        <Route path="/cost" element={<CostEstimator />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

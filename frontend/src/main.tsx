import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { AppRoutes } from './app/AppRoutes';
import { SessionProvider } from './features/session/SessionProvider';
import './shared/styles/base.css';

const queries = new QueryClient();
const OpsPage = lazy(() => import('./features/ops/OpsPage'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      {window.location.pathname === '/ops' ? <Suspense fallback={<p role="status">正在加载本机运维…</p>}><OpsPage /></Suspense>
        : <BrowserRouter basename={import.meta.env.BASE_URL}>
        <SessionProvider><AppRoutes /></SessionProvider>
        </BrowserRouter>}
    </QueryClientProvider>
  </StrictMode>,
);
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

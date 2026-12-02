import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from './AppRoutes';
import { SessionProvider } from '../features/session/SessionProvider';

function renderPath(path: string) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter basename="/react-preview/" initialEntries={[path]}>
        <SessionProvider><AppRoutes /></SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('React preview routes', () => {
  it('opens the existing FINEX workbench from the preview home', () => {
    const html = renderPath('/react-preview/');
    expect(html).toContain('<h1><span>智能</span><span>金融分析</span></h1>');
    expect(html).toContain('<a href="http://127.0.0.1:8100/">打开 FINEX 工作台</a>');
  });

  it('waits for session verification before rendering a private workbench', () => {
    const html = renderPath('/react-preview/app/analysis/abc123');
    expect(html).toContain('正在确认登录状态…');
    expect(html).not.toContain('abc123');
  });
});

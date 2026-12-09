import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const preview = '/react-preview/';
const report = preview + 'app/analysis/alice-task/report?view=full#report-summary';

async function stubSessions(context: BrowserContext) {
  let user = '';
  let expiresAt = Number.POSITIVE_INFINITY;
  let loseLogout = false;
  let reportReads = 0;
  let releaseReport: (() => void) | undefined;
  let delayReport = false;
  await context.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    if (pathname === '/api/session') {
      if (method === 'POST') user = route.request().postDataJSON().username;
      if (method === 'DELETE') {
        user = '';
        if (loseLogout) return route.abort('failed');
        return route.fulfill({ status: 204 });
      }
      return user && Date.now() < expiresAt ? route.fulfill({ json: {
        user_id: user, username: user, csrf_token: user + '-csrf',
        expires_at: Number.isFinite(expiresAt) ? new Date(expiresAt).toISOString() : undefined,
      } })
        : route.fulfill({ status: 401, json: { detail: '请登录' } });
    }
    if (pathname === '/api/result/alice-task') {
      reportReads++;
      if (user === 'alice') {
        if (delayReport) await new Promise<void>((resolve) => { releaseReport = resolve; });
        return route.fulfill({ json: { company_name: '私有标的', final_report: 'Alice 私有结论' } });
      }
    }
    if (pathname === '/api/history') return route.fulfill({ json: { history: [] } });
    if (pathname === '/api/market-kline') return route.fulfill({ json: { ok: false, error: '离线测试' } });
    return route.fulfill({ status: 404, json: { detail: 'Analysis not found' } });
  });
  return {
    setUser: (name: string) => { user = name; },
    setExpiry: (time: number) => { expiresAt = time; },
    loseLogoutResponse: () => { loseLogout = true; },
    reportReads: () => reportReads,
    delayReport: () => { delayReport = true; },
    waitingReport: () => Boolean(releaseReport),
    releaseReport: () => releaseReport?.(),
  };
}

async function signIn(page: Page, username: string) {
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).fill('example-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
}

test('home search opens a login dialog and keeps the stock query after sign-in', async ({ page, context }) => {
  await stubSessions(context);
  let analysisRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/analyze') analysisRequests++;
  });
  await page.goto(preview);
  const search = page.getByRole('textbox', { name: '股票代码或公司名称' });
  const submit = page.getByRole('button', { name: '开始分析', exact: true });
  const dialog = page.getByRole('dialog', { name: '登录 FINEX' });
  await expect(search).toBeVisible();
  await expect(page.getByRole('link', { name: '登录后开始分析' })).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await search.fill('600519');
  await search.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('用户名')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('600519');

  await submit.click();
  await expect(dialog).toBeVisible();
  expect(analysisRequests).toBe(0);
  await signIn(page, 'alice');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/react-preview\/$/);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('600519');
  expect(analysisRequests).toBe(0);

  const [analysis] = await Promise.all([
    page.waitForRequest((request) => new URL(request.url()).pathname === '/api/analyze'),
    search.press('Enter'),
  ]);
  expect(analysis.postDataJSON()).toEqual({ query: '600519' });
  expect(analysis.headers()['x-csrf-token']).toBe('alice-csrf');
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(search).toHaveValue('');
});

test('a private link waits for login and preserves its path, query and fragment', async ({ page, context }) => {
  const api = await stubSessions(context);
  await page.goto(report);
  await expect(page.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  expect(api.reportReads()).toBe(0);
  await signIn(page, 'alice');
  await expect(page).toHaveURL(new RegExp(report.replace('?', '\\?') + '$'));
  await expect(page.getByText('Alice 私有结论')).toBeVisible();
});

for (const target of ['https://example.test/', '//example.test/', '/ops', '/app/analysis/../history']) {
  test(`login rejects return target ${target}`, async ({ page, context }) => {
    await stubSessions(context);
    await page.goto(preview + 'login?returnTo=' + encodeURIComponent(target));
    await signIn(page, 'alice');
    await expect(page).toHaveURL(/\/react-preview\/$/);
  });
}

test('logging out and switching accounts removes open private reports and discards late responses', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  await page.goto(report);
  await expect(page.getByText('Alice 私有结论')).toBeVisible();
  const delayed = await context.newPage();
  api.delayReport();
  await delayed.goto(report);
  await expect.poll(api.waitingReport).toBe(true);

  const account = await context.newPage();
  await account.goto(preview);
  await account.getByRole('button', { name: '退出登录' }).click();
  await expect(page.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await expect(delayed.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await account.getByRole('link', { name: '登录' }).first().click();
  await signIn(account, 'bob');
  await expect(account.getByRole('button', { name: '退出登录' })).toBeVisible();
  api.releaseReport();
  for (const tab of [page, delayed]) {
    await expect(tab.getByRole('alert')).toContainText('Analysis not found');
    await expect(tab.getByText('Alice 私有结论')).toHaveCount(0);
  }
});

test('a visible tab verifies its session again even without a broadcast', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  await page.goto(report);
  await expect(page.getByText('Alice 私有结论')).toBeVisible();
  api.setUser('');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await expect(page.getByText('Alice 私有结论')).toHaveCount(0);
});

test('an idle tab clears its report when logout succeeds but the response is lost', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  await page.goto(report);
  await expect(page.getByText('Alice 私有结论')).toBeVisible();
  api.loseLogoutResponse();

  const other = await context.newPage();
  await other.goto(preview);
  await other.getByRole('button', { name: '退出登录' }).click();
  await expect(other.getByRole('link', { name: '登录', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await expect(page.getByText('Alice 私有结论')).toHaveCount(0);
});

test('an idle report is removed when its browser session reaches its expiration', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  api.setExpiry(Date.now() + 60_000);
  await page.clock.install();
  await page.goto(report);
  await expect(page.getByText('Alice 私有结论')).toBeVisible();
  api.setExpiry(0);
  await page.clock.fastForward(61_000);
  await expect(page.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await expect(page.getByText('Alice 私有结论')).toHaveCount(0);
});

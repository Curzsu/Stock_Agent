import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const preview = '/react-preview/';
const report = preview + 'app/analysis/alice-task/report?view=full#report-summary';

async function stubSessions(context: BrowserContext) {
  let user = '';
  let username = '';
  let expiresAt = Number.POSITIVE_INFINITY;
  let loseLogout = false;
  let reportReads = 0;
  let releaseReport: (() => void) | undefined;
  let releaseRename: (() => void) | undefined;
  let delayReport = false;
  await context.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    const session = () => ({
      user_id: user, username, csrf_token: user + '-csrf',
      expires_at: Number.isFinite(expiresAt) ? new Date(expiresAt).toISOString() : undefined,
    });
    if (pathname === '/api/session/username') {
      const data = route.request().postDataJSON();
      if (data.current_password !== 'example-password') {
        return route.fulfill({ status: 400, json: { detail: '当前密码不正确' } });
      }
      username = data.username.toLowerCase();
      const updated = session();
      if (username === 'first.update') await new Promise<void>((resolve) => { releaseRename = resolve; });
      return route.fulfill({ json: updated });
    }
    if (pathname === '/api/session/password') {
      user = '';
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/session') {
      if (method === 'POST') user = username = route.request().postDataJSON().username;
      if (method === 'DELETE') {
        user = '';
        if (loseLogout) return route.abort('failed');
        return route.fulfill({ status: 204 });
      }
      return user && Date.now() < expiresAt ? route.fulfill({ json: session() })
        : route.fulfill({ status: 401, json: { detail: '请登录' } });
    }
    if (pathname === '/api/stocks/resolve') {
      return route.fulfill({ json: { status: 'resolved', message: '', candidates: [
        { name: '贵州茅台', code: '600519', market: 'SH' },
      ] } });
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
    setUser: (name: string) => { user = username = name; },
    setExpiry: (time: number) => { expiresAt = time; },
    loseLogoutResponse: () => { loseLogout = true; },
    reportReads: () => reportReads,
    delayReport: () => { delayReport = true; },
    waitingReport: () => Boolean(releaseReport),
    releaseReport: () => releaseReport?.(),
    waitingRename: () => Boolean(releaseRename),
    releaseRename: () => releaseRename?.(),
  };
}

async function signIn(page: Page, username: string) {
  await page.getByLabel('用户名', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).fill('example-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
}

async function openAccount(page: Page) {
  await page.getByRole('button', { name: '账户菜单' }).click();
  return page.getByRole('region', { name: '账户菜单' });
}

async function signOut(page: Page) {
  const menu = await openAccount(page);
  await menu.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('dialog', { name: '退出登录' }).getByRole('button', { name: '退出登录' }).click();
}

test('account menu supports keyboard dismiss, history and updating the login username across tabs', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  api.setExpiry(Date.now() + 120_000);
  await page.goto(preview);
  const draft = page.getByRole('textbox', { name: '股票代码或公司名称' });
  await draft.fill('600519');
  const second = await context.newPage();
  await second.goto(report);
  await expect(second.getByText('Alice 私有结论')).toBeVisible();
  const avatar = page.getByRole('button', { name: '账户菜单' });
  const menu = await openAccount(page);
  await expect(menu.getByText('alice')).toBeVisible();
  await expect(menu.getByText('登录有效至')).toBeVisible();
  await expect(menu.getByRole('link', { name: '历史报告' })).toHaveAttribute('href', preview + 'app/history');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(avatar).toBeFocused();

  await openAccount(page);
  await menu.getByRole('button', { name: '修改用户名' }).click();
  const dialog = page.getByRole('dialog', { name: '修改用户名' });
  await expect(dialog.getByLabel('新用户名')).toBeFocused();
  await dialog.getByLabel('新用户名').fill('Renamed.User');
  await dialog.getByLabel('当前密码').fill('wrong');
  await dialog.getByRole('button', { name: '保存用户名' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('当前密码不正确');

  const [request] = await Promise.all([
    page.waitForRequest((request) => new URL(request.url()).pathname === '/api/session/username'),
    (async () => {
      await dialog.getByLabel('当前密码').fill('example-password');
      await dialog.getByRole('button', { name: '保存用户名' }).click();
    })(),
  ]);
  expect(request.headers()['x-csrf-token']).toBe('alice-csrf');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('用户名已更新')).toBeVisible();
  await expect(avatar).toBeFocused();
  await expect(draft).toHaveValue('600519');
  await expect((await openAccount(page)).getByText('renamed.user')).toBeVisible();
  await expect((await openAccount(second)).getByText('renamed.user')).toBeVisible();
});

test('password change validates confirmation and sends all tabs back to login', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  await page.goto(report);
  const second = await context.newPage();
  await second.goto(report);
  await expect(second.getByText('Alice 私有结论')).toBeVisible();

  await (await openAccount(page)).getByRole('button', { name: '修改密码' }).click();
  const dialog = page.getByRole('dialog', { name: '修改密码' });
  await dialog.getByLabel('当前密码').fill('example-password');
  await dialog.getByLabel('新密码', { exact: true }).fill('new-example-password');
  await dialog.getByLabel('确认新密码').fill('different-password');
  await dialog.getByRole('button', { name: '更新密码' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('两次输入的新密码不一致。');
  await dialog.getByRole('button', { name: '显示密码' }).click();
  await expect(dialog.getByLabel('新密码', { exact: true })).toHaveAttribute('type', 'text');
  await dialog.getByLabel('确认新密码').fill('new-example-password');
  await dialog.getByRole('button', { name: '更新密码' }).click();
  await expect(page.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await expect(page.getByText('密码已更新，请使用新密码登录。')).toBeVisible();
  await expect(second.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
});

test('a late rename response preserves the latest username from another tab', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  await page.goto(preview);
  const second = await context.newPage();
  await second.goto(preview);

  async function rename(tab: Page, name: string) {
    await (await openAccount(tab)).getByRole('button', { name: '修改用户名' }).click();
    const dialog = tab.getByRole('dialog', { name: '修改用户名' });
    await dialog.getByLabel('新用户名').fill(name);
    await dialog.getByLabel('当前密码').fill('example-password');
    await dialog.getByRole('button', { name: '保存用户名' }).click();
  }

  await rename(page, 'first.update');
  try {
    await expect.poll(api.waitingRename).toBe(true);
    await rename(second, 'latest.update');
    await expect(second.getByText('用户名已更新')).toBeVisible();
  } finally {
    api.releaseRename();
  }
  await expect(page.getByText('用户名已更新')).toBeVisible();
  await expect((await openAccount(page)).getByText('latest.update')).toBeVisible();
});

test('a narrow viewport keeps account actions accessible and supports cancelling logout', async ({ page, context }) => {
  const api = await stubSessions(context);
  api.setUser('alice');
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto(preview);
  const menu = await openAccount(page);
  const box = await menu.boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect(box && box.x + box.width).toBeLessThanOrEqual(360);
  await page.getByText('金融分析智能体系统', { exact: true }).click();
  await expect(menu).toBeHidden();

  await (await openAccount(page)).getByRole('button', { name: '退出登录' }).click();
  const dialog = page.getByRole('dialog', { name: '退出登录' });
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toBeHidden();
  await (await openAccount(page)).getByRole('link', { name: '历史报告' }).click();
  await expect(page).toHaveURL(/\/app\/history$/);
  await expect(page.getByRole('heading', { name: '历史报告' })).toBeVisible();
});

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
  expect(analysis.postDataJSON()).toEqual({ query: '贵州茅台（600519）' });
  expect(analysis.headers()['x-csrf-token']).toBe('alice-csrf');
  await signOut(page);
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
  await signOut(account);
  await expect(page.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await expect(delayed.getByRole('heading', { name: '登录 FINEX' })).toBeVisible();
  await account.getByRole('link', { name: '登录' }).first().click();
  await signIn(account, 'bob');
  await expect(account.getByRole('button', { name: '账户菜单' })).toBeVisible();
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
  await signOut(other);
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

import { expect, test, type Page, type Route } from '@playwright/test';

async function mockApi(page: Page, handle: (route: Route, path: string) => Promise<void>) {
  await page.context().route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/market-') || path === '/api/stock-market') {
      await route.fulfill({ json: { ok: false, error: '离线测试' } });
    } else if (path === '/api/history') {
      await route.fulfill({ json: { history: [] } });
    } else if (path === '/api/session') {
      await route.fulfill({ json: { user_id: 'fixture', username: 'alice', csrf_token: 'fixture-csrf' } });
    } else if (path === '/api/stocks/resolve') {
      const other = route.request().postDataJSON().query === '600900';
      await route.fulfill({ json: { status: 'resolved', message: '', candidates: [
        { name: other ? '长江电力' : '贵州茅台', code: other ? '600900' : '600519', market: 'SH' },
      ] } });
    } else {
      await handle(route, path);
    }
  });
}

test('shows the analysis guide and expandable FAQ between the market and the call to action', async ({ page }) => {
  await mockApi(page, (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto('/react-preview/');

  const sectionTitles = ['上证指数行情', '如何获得一份深度分析', '常见问题', '开始你的智能投资分析'];
  const headings = page.getByRole('heading', { level: 2 }).filter({
    hasText: /^(上证指数行情|如何获得一份深度分析|常见问题|开始你的智能投资分析)$/,
  });
  await expect(headings).toHaveText(sectionTitles);
  const guide = page.getByRole('region', { name: '如何获得一份深度分析' });
  await expect(guide.getByRole('listitem')).toHaveCount(4);

  const faq = page.getByRole('region', { name: '常见问题' });
  await expect(faq.locator('details')).toHaveCount(4);
  const question = faq.getByText('如何使用本系统？', { exact: true });
  const answer = faq.getByText(/登录后，在首页输入/);
  await expect(answer).toBeHidden();
  await question.press('Enter');
  await expect(answer).toBeVisible();
  await question.press('Enter');
  await expect(answer).toBeHidden();
});

test('resolves an exact match and resumes partial progress at the task URL', async ({ page }) => {
  let creates = 0;
  let partialReads = 0;
  await page.addInitScript(() => {
    const messages: string[] = [];
    Object.defineProperty(window, 'finexTestNotifications', { value: messages });
    Object.defineProperty(window, 'Notification', { value: class {
      static permission = 'granted';
      constructor(title: string) { messages.push(title); }
    } });
  });
  let reads = 0;
  await mockApi(page, async (route, path) => {
    if (path === '/api/analyze') {
      creates += 1;
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers()['x-csrf-token']).toBe('fixture-csrf');
      expect(route.request().postDataJSON()).toEqual({ query: '贵州茅台（600519）' });
      await route.fulfill({ json: { analysis_id: 'research-1' } });
    } else if (path === '/api/status/research-1') {
      reads += 1;
      const completed = reads >= 3;
      await route.fulfill({ json: {
        company_name: '贵州茅台',
        status: completed ? 'completed' : reads === 2 ? 'degraded' : 'running',
        end_time: completed ? '2026-09-25T10:00:00' : undefined,
        progress: { fundamental: 'completed', summary: completed ? 'completed' : 'running' },
      } });
    } else if (path === '/api/analysis/research-1/partial') {
      partialReads += 1;
      await route.fulfill({ json: { results: { fundamental_analysis: '财务数据已核对。<script>bad</script>' } } });
    } else if (path === '/api/result/research-1') {
      await route.fulfill({ json: { company_name: '贵州茅台', final_report: '综合结论已生成。' } });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });

  await page.goto('/react-preview/');
  await page.getByRole('button', { name: '600519', exact: true }).click();
  await expect(page.getByRole('textbox')).toHaveValue('600519');
  expect(creates).toBe(0);
  await page.getByRole('textbox').press('Enter');
  await expect(page).toHaveURL(/\/app\/analysis\/research-1$/);
  await expect(page.getByRole('heading', { name: '正在研究 贵州茅台' })).toBeVisible();
  await page.getByText('查看阶段结果').click();
  await expect(page.getByText('财务数据已核对。<script>bad</script>')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/analysis\/research-1\/report$/, { timeout: 8000 });
  await expect(page.getByText('综合结论已生成。')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'finexTestNotifications'))).toEqual(['股票分析完成']);
  expect(partialReads).toBe(1);

  await page.getByRole('link', { name: '返回研究工作台' }).click();
  await page.reload();
  await page.getByText('查看阶段结果').click();
  await expect(page.getByText('财务数据已核对。<script>bad</script>')).toBeVisible();
  expect(creates).toBe(1);
  expect(partialReads).toBe(2);
  expect(await page.evaluate(() => Reflect.get(window, 'finexTestNotifications'))).toEqual([]);
});

test('shows a submission failure and waits for the user before sending another request', async ({ page }) => {
  let creates = 0;
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', { value: { permission: 'denied' } });
  });
  await mockApi(page, async (route) => {
    creates += 1;
    await route.fulfill({ status: 422, json: { detail: [{ msg: '测试：当前无法提交研究' }] } });
  });
  await page.goto('/react-preview/');
  await page.getByRole('textbox').fill('a');
  await page.getByRole('button', { name: '开始分析' }).click();
  await expect(page.getByRole('alert')).toHaveText('请输入至少2个字符的公司名称或股票代码');
  expect(creates).toBe(0);
  await page.getByRole('textbox').fill('贵州茅台');
  await page.getByRole('button', { name: '开始分析' }).click();
  await expect(page.getByRole('alert')).toHaveText('测试：当前无法提交研究');
  await expect(page.getByRole('button', { name: '开始分析' })).toBeEnabled();
  expect(creates).toBe(1);
});

test('reuses the submission key after a lost response and starts a new key after editing', async ({ page }) => {
  const keys: string[] = [];
  await mockApi(page, async (route, path) => {
    expect(path).toBe('/api/analyze');
    keys.push(route.request().headers()['idempotency-key']);
    await route.fulfill({ status: 503, json: { detail: '请求结果未知，请重试' } });
  });
  await page.goto('/react-preview/');
  const input = page.getByRole('textbox');
  const submit = page.getByRole('button', { name: '开始分析' });
  await input.fill('600519');
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('请求结果未知，请重试');
  expect(keys).toHaveLength(1);
  expect(keys[0]).toBeTruthy();
  await submit.click();
  await expect.poll(() => keys.length).toBe(2);
  expect(keys[1]).toBe(keys[0]);
  await expect(submit).toBeEnabled();
  await input.fill('600900');
  await submit.click();
  await expect.poll(() => keys.length).toBe(3);
  expect(keys[2]).toBeTruthy();
  expect(keys[2]).not.toBe(keys[0]);
});

test('keeps ambiguous queries on the homepage until the user selects a verified stock', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  const created: string[] = [];
  await mockApi(page, async (route, path) => {
    if (path === '/api/analyze') created.push(route.request().postDataJSON().query);
    await route.fulfill({ status: 503, json: { detail: '测试结束' } });
  });
  await page.route('**/api/stocks/resolve', async (route) => {
    expect(route.request().headers()['x-csrf-token']).toBe('fixture-csrf');
    const { query } = route.request().postDataJSON();
    await route.fulfill({ json: query === '东鹏' ? {
      status: 'needs_confirmation', message: '请确认要分析的股票', candidates: [
        { code: '003012', name: '东鹏控股', market: 'SZ' },
        { code: '605499', name: '东鹏饮料', market: 'SH' },
      ],
    } : { status: 'unsupported_market', candidates: [], message: '目前仅支持沪深 A 股' } });
  });
  await page.goto('/react-preview/');
  const input = page.getByRole('textbox');
  const confirm = page.getByRole('button', { name: /东鹏饮料.*确认分析/ });
  await input.fill('东鹏');
  await input.press('Enter');
  await expect(confirm).toBeVisible();
  await expect(page.getByText('003012 · 深市')).toBeVisible();
  await expect(page.getByText('605499 · 沪市')).toBeVisible();
  expect(await confirm.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(375);
  await input.fill('00700');
  await expect(confirm).toHaveCount(0);
  await input.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('目前仅支持沪深 A 股');
  expect(created).toEqual([]);
  await input.fill('东鹏');
  await input.press('Enter');
  await confirm.click();
  await expect(page.getByRole('alert')).toHaveText('测试结束');
  expect(created).toEqual(['东鹏饮料（605499）']);
});

test('lets users retry analysts but not an empty synthesis after a rate limit', async ({ page }) => {
  await mockApi(page, (route) => route.fulfill({ json: {
    status: 'error', error: '四项分析均未完成，未生成综合研判。模型请求频率已达上限，请稍后重试。',
    progress: { fundamental: 'failed', technical: 'failed', value: 'failed', news: 'failed', summary: 'failed' },
    agent_details: { summary: { status: 'failed', error: '暂无可汇总的分析结果。' } },
  } }));
  await page.goto('/react-preview/app/analysis/limited');
  await expect(page.getByRole('alert')).toContainText('模型请求频率已达上限');
  await expect(page.getByText('暂无可汇总的分析结果。')).toBeVisible();
  await expect(page.getByRole('button', { name: '重试综合研判' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^重试.*分析$/ })).toHaveCount(4);
});

test('excludes time between manual attempts and explains model overload', async ({ page }) => {
  await mockApi(page, (route, path) => route.fulfill({ json: path.endsWith('/partial') ? { results: {} } : {
    status: 'degraded', start_time: '2026-12-12T17:38:29', end_time: '2026-12-12T17:50:00', idle_ms: 564000,
    progress: { fundamental: 'failed', technical: 'completed', value: 'failed', news: 'completed', summary: 'completed' },
    agent_details: { fundamental: { status: 'failed', error: '模型服务暂时繁忙（503），请稍后重试。' } },
  } }));
  await page.goto('/react-preview/app/analysis/retried');
  await expect(page.getByLabel('研究耗时 02:07')).toBeVisible();
  await expect(page.getByText('模型服务暂时繁忙（503），请稍后重试。')).toBeVisible();
  await expect(page.getByRole('button', { name: '重试基本面分析' })).toBeVisible();
});

test('keeps completed research visible for an interrupted task', async ({ page }) => {
  let reads = 0;
  await mockApi(page, async (route, path) => {
    if (path.startsWith('/api/status/')) {
      reads++;
      await route.fulfill({ json: { status: 'interrupted', progress: { fundamental: 'completed' }, error: '请重新发起研究' } });
    } else {
      await route.fulfill({ json: { results: { fundamental_analysis: '仍可读的基本面结果' } } });
    }
  });
  await page.goto('/react-preview/app/analysis/interrupted-task');
  await expect(page.getByRole('alert')).toHaveText('请重新发起研究');
  await expect(page.getByRole('region', { name: '研究协同台' })).not.toContainText('等待');
  await expect(page.getByRole('progressbar', { name: '研究进度' })).toHaveAttribute('aria-valuenow', '1');
  await page.getByText('查看阶段结果').click();
  await expect(page.getByText('仍可读的基本面结果')).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(reads).toBe(1);
});

test('falls back without Worker and refreshes immediately when the tab becomes visible', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'Worker', { value: undefined }); });
  let reads = 0;
  await mockApi(page, async (route) => {
    reads += 1;
    await route.fulfill({ json: { status: 'running', current_task: `第 ${reads} 次状态读取` } });
  });
  await page.goto('/react-preview/app/analysis/fallback');
  await expect(page.getByText('第 1 次状态读取')).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('第 2 次状态读取')).toBeVisible({ timeout: 1500 });
});

test('discards late status from a previous task and stops waiting at 30 minutes', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'Worker', { value: undefined }); });
  await page.clock.install();
  let finishOld!: () => void;
  const old = new Promise<void>((resolve) => { finishOld = resolve; });
  let oldStarted = false;
  await mockApi(page, async (route, path) => {
    if (path === '/api/status/old') {
      oldStarted = true;
      await old;
      await route.fulfill({ json: { status: 'completed', company_name: '迟到的旧任务' } }).catch(() => undefined);
    } else {
      await route.fulfill({ json: { status: 'running', company_name: '当前任务' } });
    }
  });
  await page.goto('/react-preview/app/analysis/old');
  await expect.poll(() => oldStarted).toBe(true);
  await page.evaluate(() => {
    history.pushState({ idx: history.state.idx + 1 }, '', '/react-preview/app/analysis/current');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { name: '正在研究 当前任务' })).toBeVisible();
  finishOld();
  await page.clock.fastForward(30 * 60 * 1000);
  await expect(page.getByRole('alert')).toHaveText('分析超时，请稍后重试。');
  await expect(page.getByText('迟到的旧任务')).toHaveCount(0);
});

test('the first wheel event keeps its momentum as soon as the opening unlocks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, (route) => route.fulfill({ status: 404, json: {} }));
  await page.addInitScript(() => {
    let wasLocked = false;
    const observer = new MutationObserver(() => {
      const root = document.documentElement;
      if (root.classList.contains('lenis-stopped')) wasLocked = true;
      if (!wasLocked || !root.classList.contains('lenis') || root.classList.contains('lenis-stopped')) return;
      observer.disconnect();
      root.dataset.testFirstWheel = 'sent';
      document.body.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    });
    observer.observe(document, { subtree: true, attributeFilter: ['class'] });
  });
  await page.goto('/react-preview/');
  await expect(page.locator('html')).toHaveAttribute('data-test-first-wheel', 'sent');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(118);
});

test('a wheel notch keeps the legacy distance and glide in either direction', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto('/react-preview/');
  await expect(page.locator('html')).toHaveClass(/lenis-stopped/);
  await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
  await page.mouse.move(24, 250);
  for (const direction of [1, -1]) {
    const from = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, direction * 120);
    const [early, middle, end] = await page.evaluate(() => Promise.all(
      [100, 320, 1400].map((delay) => new Promise<number>((resolve) => {
        window.setTimeout(() => resolve(window.scrollY), delay);
      })),
    ));
    const travelled = (position: number) => (position - from) * direction;
    expect(travelled(early)).toBeGreaterThan(12);
    expect(travelled(middle)).toBeGreaterThan(travelled(early));
    expect(travelled(end)).toBeGreaterThanOrEqual(118);
    expect(travelled(end)).toBeLessThanOrEqual(122);
    expect(travelled(end) - travelled(middle)).toBeGreaterThan(5);
    expect(travelled(end) - travelled(middle)).toBeLessThan(30);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveClass(/\blenis\b/);
  await expect(page.getByRole('textbox')).toBeVisible();
});

test('home enables wheel inertia by default in reduced-motion mode without switches', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('finex-wheel-inertia', 'off'));
  await mockApi(page, (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto('/react-preview/');
  await expect(page.locator('html')).toHaveClass(/\blenis\b/);
  await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
  await expect(page.getByRole('link', { name: '打开 FINEX 工作台' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: /惯性滚动|渐入动效/ })).toHaveCount(0);
  await page.mouse.move(24, 250);
  await page.mouse.wheel(0, 120);
  const early = await page.evaluate(() => new Promise<number>((resolve) => {
    window.setTimeout(() => resolve(window.scrollY), 120);
  }));
  expect(early).toBeLessThan(118);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(118);
});

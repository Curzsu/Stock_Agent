import { expect, test, type Locator, type Page } from '@playwright/test';

function candles(count: number) {
  const result = [];
  for (let elapsed = 0; result.length < count; elapsed += 1) {
    const date = new Date(Date.UTC(2026, 8, 25 - elapsed));
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
    const close = 3300 - elapsed * .75 + Math.sin(elapsed) * 10;
    result.push({ time: date.getTime() / 1000, open: close - 4, high: close + 6, low: close - 8, close, volume: 1000 + elapsed });
  }
  return result.reverse();
}

async function mockMarket(page: Page) {
  const requests: string[] = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.pathname + url.search);
    if (url.pathname === '/api/market-kline') {
      const days = Number(url.searchParams.get('days'));
      await route.fulfill({ json: { ok: true, data: candles(Math.min(days, 360)) } });
    } else if (url.pathname === '/api/session') {
      await route.fulfill({ json: { user_id: 'fixture', username: 'alice', csrf_token: 'fixture-csrf' } });
    } else if (url.pathname === '/api/history') {
      await route.fulfill({ json: { history: [] } });
    } else if (url.pathname === '/api/status/fixture') {
      await route.fulfill({ json: {
        status: 'running',
        company_name: '测试标的',
        stock_code: 'sh.600519',
        progress: { fundamental: 'completed', technical: 'running', value: 'failed' },
        agent_details: { fundamental: { status: 'completed', summary: '已核对财务数据', completed_at: '2026-09-25T14:12:36' } },
      } });
    } else if (url.pathname === '/api/analysis/fixture/partial') {
      await route.fulfill({ json: { results: {
        fundamental_analysis: '# 经营质量\n\n已完成财务质量核对\n\n| 项目 | 结果 |\n| --- | --- |\n| 现金流 | 已核对 |',
      } } });
    } else if (url.pathname === '/api/stock-market') {
      const frequency = url.searchParams.get('frequency');
      if (frequency === 'm') {
        await route.fulfill({ json: { ok: false, error: '个股月线暂不可用' } });
      } else {
        const close = frequency === 'w' ? 1400 : 1450;
        const offset = 3300 - close;
        await route.fulfill({ json: {
          ok: true,
          code: url.searchParams.get('code'),
          latest_trade_date: '2026-09-25',
          quote: { close, pct_change: -1.2, pe_ttm: 20.12 },
          candles: candles(45).map((row) => ({
            time: new Date(row.time * 1000).toISOString().slice(0, 10),
            open: row.open - offset, high: row.high - offset, low: row.low - offset, close: row.close - offset,
            volume: row.volume, ma5: row.close - offset - 3,
          })),
        } });
      }
    } else {
      await route.fulfill({ status: 404, json: { detail: 'Analysis not found' } });
    }
  });
  return requests;
}

async function chartPixels(plot: Locator) {
  return plot.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
}

test('homepage company logos loop in a larger edge-to-edge strip', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockMarket(page);
  await page.goto('/react-preview/');

  const banner = page.getByRole('region', { name: 'A 股公司标志' });
  const logos = banner.getByRole('list');
  const track = logos.locator('..');
  const left = () => track.evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m41);
  const reachesBothEdges = () => banner.evaluate((node) => {
    const { left, right } = node.getBoundingClientRect();
    return left === 0 && right === document.documentElement.clientWidth;
  });
  await expect(logos.getByRole('listitem')).toHaveCount(7);
  await expect(banner.getByRole('button')).toHaveCount(0);
  expect(await reachesBothEdges()).toBe(true);
  expect((await banner.boundingBox())!.height).toBeGreaterThanOrEqual(88);
  expect((await logos.locator('img').first().boundingBox())!.width).toBeGreaterThan(44);
  await expect(track).toHaveCSS('animation-iteration-count', 'infinite');
  await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
  await track.locator('..').hover();
  await expect(track).toHaveCSS('animation-play-state', 'running');
  const start = await left();
  await expect.poll(left).toBeLessThan(start - 5);
  const seamDistance = await track.evaluate((node) => {
    const [animation] = node.getAnimations();
    const [first, repeated] = Array.from(node.children);
    const time = animation.currentTime;
    const duration = Number(animation.effect?.getTiming().duration);
    animation.currentTime = duration - 1;
    const repeatedLeft = repeated.getBoundingClientRect().left;
    animation.currentTime = duration + 1;
    const firstLeft = first.getBoundingClientRect().left;
    animation.currentTime = time;
    return Math.abs(firstLeft - repeatedLeft);
  });
  expect(seamDistance).toBeLessThan(1);
  await expect.poll(() => logos.locator('img').evaluateAll((images) =>
    images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0),
  )).toBe(true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(track).toHaveCSS('animation-iteration-count', 'infinite');
  await expect(track).toHaveCSS('animation-play-state', 'running');
  expect(await reachesBothEdges()).toBe(true);
  const mobileStart = await left();
  await expect.poll(left).toBeLessThan(mobileStart - 5);
  await expect(logos.getByRole('listitem')).toHaveCount(7);
  const form = page.getByRole('form', { name: '发起股票研究' });
  const market = page.getByRole('region', { name: '上证指数行情' });
  expect((await form.boundingBox())!.y).toBeLessThan((await banner.boundingBox())!.y);
  expect((await banner.boundingBox())!.y).toBeLessThan((await market.boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('the dark homepage call to action returns focus to the analysis entry', async ({ page }) => {
  await mockMarket(page);
  await page.goto('/react-preview/');
  const input = page.getByRole('textbox', { name: '股票代码或公司名称' });
  await input.fill('600519');
  const footer = page.getByRole('region', { name: '开始你的智能投资分析' });
  await expect(footer).toHaveCSS('background-color', 'rgb(15, 15, 15)');
  await footer.getByRole('link', { name: '开始分析' }).evaluate((link: HTMLAnchorElement) => {
    // Activate the link before the browser delivers the native scroll event.
    link.scrollIntoView({ behavior: 'instant' });
    link.click();
  });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('600519');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('home sections fade in by default and stagger history cards', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => localStorage.setItem('finex-scroll-reveal', 'off'));
  await mockMarket(page);
  await page.route('**/api/history', (route) => route.fulfill({ json: { history: [
    { analysis_id: 'earlier', company_name: '早期样例', status: 'completed' },
    { analysis_id: 'later', company_name: '近期样例', status: 'completed' },
  ] } }));
  await page.goto('/react-preview/');
  const heading = page.getByRole('heading', { name: '上证指数行情' }).locator('..');
  const guide = page.getByRole('region', { name: '如何获得一份深度分析' });
  const faq = page.getByRole('region', { name: '常见问题' });
  const steps = guide.getByRole('listitem');
  const questions = faq.locator('details');
  const guideRevealTargets = [
    guide.getByRole('heading', { level: 2 }),
    steps.first(),
    steps.last(),
    faq.getByRole('heading', { level: 2 }),
    questions.first(),
    questions.last(),
  ];
  const history = page.getByRole('region', { name: '历史报告' });
  const cards = history.getByRole('listitem');
  const heroTitle = page.getByRole('heading', { name: '智能 金融分析' });
  await expect(heroTitle).toHaveCSS('animation-duration', '0.8s');
  await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
  await expect(heading).toHaveCSS('opacity', '0');
  await expect(cards.first().locator('..')).toHaveCSS('opacity', '0');
  for (const target of guideRevealTargets) await expect(target).toHaveCSS('opacity', '0');

  await heading.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(heading).toHaveCSS('animation-duration', '0.9s');
  await expect(heading).toHaveCSS('opacity', '1');
  const chart = page.getByRole('img', { name: '上证指数历史行情' }).locator('..');
  await chart.scrollIntoViewIfNeeded();
  await expect.poll(() => chart.evaluate((node) => node.getAnimations().length)).toBe(1);
  for (const target of guideRevealTargets) {
    await target.evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(target).toHaveCSS('animation-name', 'finexScrollReveal');
  }
  const firstStep = steps.first();
  const underlineScale = () => firstStep.evaluate((node) =>
    new DOMMatrixReadOnly(getComputedStyle(node, '::after').transform).a);
  expect(await underlineScale()).toBe(0);
  await firstStep.hover();
  await expect.poll(underlineScale).toBe(1);

  const question = questions.first().locator('summary');
  const chevronDirection = () => question.locator('[aria-hidden="true"]').evaluate((node) =>
    new DOMMatrixReadOnly(getComputedStyle(node).transform).b);
  expect(await chevronDirection()).toBeGreaterThan(0);
  await question.click();
  await expect(questions.first().locator('p')).toHaveCSS('animation-duration', '0.35s');
  await expect.poll(chevronDirection).toBeLessThan(0);

  await cards.first().scrollIntoViewIfNeeded();
  await expect.poll(() => cards.first().evaluate((node) => node.getAnimations().length)).toBe(1);
  await expect(cards.first()).toHaveCSS('animation-duration', '0.7s');
  await expect(cards.nth(1)).toHaveCSS('animation-delay', '0.08s');
  await expect(cards.nth(1)).toHaveCSS('opacity', '1');
  const footer = page.getByRole('heading', { name: '开始你的智能投资分析' }).locator('..');
  await footer.scrollIntoViewIfNeeded();
  await expect.poll(() => footer.evaluate((node) => node.getAnimations().length)).toBe(1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(heading).toHaveCSS('opacity', '1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/react-preview/');
  await expect(heroTitle).toHaveCSS('animation-name', 'finexFadeIn');
  await expect(heroTitle).toHaveCSS('animation-duration', '0.8s');
  await expect.poll(() => heroTitle.evaluate((node) => node.getAnimations().length)).toBe(1);
  await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
  await heading.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(heading).toHaveCSS('animation-name', 'finexFadeIn');
  await expect(heading).toHaveCSS('animation-duration', '0.9s');
  for (const target of guideRevealTargets) {
    await target.evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(target).toHaveCSS('animation-name', 'finexFadeIn');
  }
});

test('the hero fades in after returning from login', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: {} }));
  await page.goto('/react-preview/login');
  await page.getByRole('link', { name: '返回首页' }).click();

  const title = page.getByRole('heading', { name: '智能 金融分析' });
  await expect(title).toHaveCSS('animation-name', 'finexScrollReveal');
  await expect(title).toHaveCSS('animation-delay', '0s');
  await expect(page.locator('html')).not.toHaveClass(/lenis-stopped/);
});

test('index candles show Shanghai dates and daily, weekly and monthly changes when clicked', async ({ page }) => {
  await page.clock.install();
  await mockMarket(page);
  const rows = [
    ['2025-12-26', 100], ['2025-12-29', 103], ['2025-12-30', 107], ['2025-12-31', 110],
    ['2026-01-02', 112], ['2026-01-05', 114], ['2026-01-06', 117], ['2026-01-07', 122],
    ['2026-01-08', 120], ['2026-01-09', 121],
  ] as const;
  let releaseOlder!: () => void;
  const olderResponse = new Promise<void>((resolve) => { releaseOlder = resolve; });
  await page.route('**/api/market-kline?*', async (route) => {
    if (Number(new URL(route.request().url()).searchParams.get('days')) > 90) await olderResponse;
    await route.fulfill({ json: {
      ok: true,
      data: rows.map(([date, close]) => ({
        time: Date.parse(date) / 1000 - 8 * 3600, open: close - 1, high: close + 1, low: close - 2, close, volume: 1000,
      })),
    } });
  });
  await page.goto('/react-preview/');
  const market = page.getByRole('region', { name: '上证指数行情' });
  await market.scrollIntoViewIfNeeded();
  const plot = market.getByRole('img', { name: '上证指数历史行情' }).locator('canvas').first();
  await expect(market.getByText('最新交易日 2026-01-09')).toBeVisible();
  await expect(market.getByText('2026年', { exact: true })).toBeVisible();
  await expect(market.getByText(/17:30/)).toBeVisible();

  async function clickBar(position: number) {
    // Let the chart library finish detecting a double click before selecting another candle.
    await page.clock.runFor(500);
    await plot.scrollIntoViewIfNeeded();
    await expect(plot).toBeInViewport({ ratio: 1 });
    const bounds = (await plot.boundingBox())!;
    await page.mouse.click(bounds.x + bounds.width * position, bounds.y + bounds.height * .45);
  }

  await clickBar(.05);
  await expect(market.getByText('2025-12-26 涨跌幅暂缺')).toBeVisible();
  await clickBar(.85);
  await expect(market.getByText('2026-01-08 涨跌幅 -1.64%')).toHaveAttribute('data-direction', 'down');
  await clickBar(.95);
  await expect(market.getByText('2026-01-09 涨跌幅 +0.83%')).toHaveAttribute('data-direction', 'up');

  await market.getByRole('button', { name: '周线' }).click();
  await expect(market.getByText('2026-01-09 涨跌幅 +0.83%')).toBeHidden();
  const loadingHistory = market.getByText('正在加载更早行情…');
  await expect(loadingHistory).toBeVisible();
  releaseOlder();
  await expect(loadingHistory).toBeHidden();
  await clickBar(.85);
  await expect(market.getByText('2026-01-05 至 2026-01-09 周涨跌幅 +8.04%')).toBeVisible();

  await market.getByRole('button', { name: '月线' }).click();
  await clickBar(.75);
  const monthly = market.getByText('2026-01-02 至 2026-01-09 月涨跌幅 +10.00%');
  await expect(monthly).toBeVisible();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(monthly).toBeVisible();
  expect(await monthly.evaluate((node) => {
    const { left, right } = node.getBoundingClientRect();
    return left >= 0 && right <= window.innerWidth;
  })).toBe(true);
});

test('index zoom loads earlier candles and can retry a failed history request', async ({ page }) => {
  await mockMarket(page);
  let firstLoad = true;
  const requests: number[] = [];
  await page.route('**/api/market-kline?*', (route) => {
    const days = Number(new URL(route.request().url()).searchParams.get('days'));
    requests.push(days);
    if (days > 90 && firstLoad) {
      firstLoad = false;
      return route.fulfill({ status: 503, json: { detail: '行情暂不可用' } });
    }
    return route.fulfill({ json: { ok: true, data: candles(Math.min(days, 360)) } });
  });
  await page.goto('/react-preview/');
  const market = page.getByRole('region', { name: '上证指数行情' });
  await market.scrollIntoViewIfNeeded();
  const chart = market.getByRole('img', { name: '上证指数历史行情' });
  await expect(chart.locator('canvas').first()).toBeVisible();
  const daily = market.getByRole('button', { name: '日线' });
  await daily.click();
  const zoomOut = () => daily.dispatchEvent('wheel', { deltaY: 400, bubbles: true, cancelable: true });
  await zoomOut();
  const failed = market.getByText('更早行情暂时无法加载，请稍后再次缩放重试。');
  await expect(failed).toBeVisible();
  await expect(chart.locator('canvas').first()).toBeVisible();
  await zoomOut();
  await expect.poll(() => requests.filter((days) => days === 180)).toHaveLength(2);
  await expect(failed).toBeHidden();
  await expect(market.getByText('最新交易日 2026-09-25')).toBeVisible();
});

test('index switches periods, toggles averages and pans or zooms only after chart focus', async ({ page }) => {
  const requests = await mockMarket(page);
  await page.goto('/react-preview/');
  const market = page.getByRole('region', { name: '上证指数行情' });
  await market.scrollIntoViewIfNeeded();
  const chart = market.getByRole('img', { name: '上证指数历史行情' });
  const plot = chart.locator('canvas').first();
  await expect(plot).toBeVisible();
  await expect(market.getByText('最新交易日 2026-09-25')).toBeVisible();

  const beforeScroll = await page.evaluate(() => window.scrollY);
  await chart.evaluate((node) => node.dispatchEvent(new WheelEvent('wheel', {
    deltaY: 120, bubbles: true, cancelable: true,
  })));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(beforeScroll + 118);

  const daily = market.getByRole('button', { name: '日线' });
  await daily.click();
  const original = await chartPixels(plot);
  expect(await daily.evaluate((node) => node.dispatchEvent(new WheelEvent('wheel', {
    deltaY: -400, bubbles: true, cancelable: true,
  })))).toBe(false);
  await expect.poll(async () => (await chartPixels(plot)) !== original, { message: 'Wheel zoom should redraw the chart' }).toBe(true);

  await plot.scrollIntoViewIfNeeded();
  await expect(plot).toBeInViewport({ ratio: 1 });
  const zoomed = await chartPixels(plot);
  const bounds = (await plot.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * .4, bounds.y + bounds.height * .3);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * .7, bounds.y + bounds.height * .3, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await chartPixels(plot)) !== zoomed, { message: 'Dragging should pan the chart' }).toBe(true);

  await market.getByRole('button', { name: '周线' }).click();
  await expect(market.getByRole('button', { name: '周线' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => requests).toContain('/api/market-kline?days=240');
  const average = market.getByRole('button', { name: 'MA10' });
  await average.click();
  await expect(average).toHaveAttribute('aria-pressed', 'false');
  await market.getByRole('button', { name: '月线' }).click();
  await expect(market.getByRole('button', { name: '月线' })).toHaveAttribute('aria-pressed', 'true');
});

test('workbench reads the task snapshot and caches stock periods without starting analysis', async ({ page }) => {
  const requests = await mockMarket(page);
  await page.goto('/react-preview/app/analysis/fixture');
  await expect(page.getByRole('heading', { name: '正在研究 测试标的' })).toBeVisible();
  await expect(page.getByText('1 / 5 已完成')).toBeVisible();
  const progress = page.getByRole('progressbar', { name: '研究进度' });
  await expect(progress).toHaveAttribute('aria-valuenow', '1');
  await expect(progress).toHaveAttribute('aria-valuemax', '5');
  await expect(page.getByText('阶段研究结果正在陆续返回')).toBeVisible();
  await expect(page.getByRole('heading', { name: '综合研判' })).toBeVisible();
  await expect(page.getByText('已核对财务数据')).toBeVisible();
  const market = page.getByRole('region', { name: '行情概览' });
  await market.scrollIntoViewIfNeeded();
  await expect(market.getByRole('img', { name: 'sh.600519 历史行情' }).locator('canvas').first()).toBeVisible();
  await expect(market.getByText('1450.00')).toBeVisible();
  await market.getByRole('button', { name: '周线' }).click();
  await expect(market.getByText('1400.00')).toBeVisible();
  await market.getByRole('button', { name: '月线' }).click();
  await expect(market.getByText('个股月线暂不可用')).toBeVisible();
  await expect(market.locator('canvas')).toHaveCount(0);
  await market.getByRole('button', { name: '日线' }).click();
  await expect(market.getByText('1450.00')).toBeVisible();
  expect(requests.filter((item) => item.includes('frequency=d'))).toHaveLength(1);
  expect(requests.some((item) => item.startsWith('/api/analyze'))).toBe(false);
  await page.setViewportSize({ width: 390, height: 740 });
  expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
});

test('index shows the upstream error instead of an empty chart', async ({ page }) => {
  await mockMarket(page);
  await page.route('**/api/market-kline?*', (route) =>
    route.fulfill({ json: { ok: false, error: '指数查询超时' } }),
  );
  await page.goto('/react-preview/');
  const market = page.getByRole('region', { name: '上证指数行情' });
  await market.scrollIntoViewIfNeeded();
  await expect(market.getByRole('status')).toHaveText('指数查询超时');
  await expect(market.locator('canvas')).toHaveCount(0);
});

async function computed(locator: Locator, properties: string[]) {
  return locator.evaluate((element, properties) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)]));
  }, properties);
}

for (const width of [1280, 390]) {
  test(`keeps home market surfaces and layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockMarket(page);
    await page.goto('/react-preview/');
    const index = page.getByRole('region', { name: '上证指数行情' });
    await index.scrollIntoViewIfNeeded();
    const chart = index.getByRole('img', { name: '上证指数历史行情' });
    await expect(chart.locator('canvas').first()).toBeVisible();

    const surface = ['background-color', 'background-image', 'border-top-width', 'border-top-left-radius', 'box-shadow'];
    const controls = ['background-color', 'border-top-color', 'border-top-width', 'border-top-left-radius', 'font-size'];
    const search = page.getByRole('textbox', { name: '股票代码或公司名称' });
    expect(await computed(search.locator('..'), surface)).toEqual({
      'background-color': 'rgba(255, 255, 255, 0.6)',
      'background-image': 'none',
      'border-top-width': '0px',
      'border-top-left-radius': '18px',
      'box-shadow': 'rgba(0, 0, 0, 0.08) 0px 8px 32px 0px, rgba(255, 255, 255, 0.5) 0px 1px 0px 0px inset',
    });
    expect(await computed(search.locator('..'), ['width'])).toEqual({
      width: width === 1280 ? '680px' : '326px',
    });
    const history = page.getByRole('region', { name: '历史报告' });
    expect((await index.boundingBox())!.y).toBeLessThan((await history.boundingBox())!.y);
    expect(await computed(page.getByRole('button', { name: '开始分析' }), controls)).toEqual({
      'background-color': 'rgb(10, 10, 10)',
      'border-top-color': 'rgb(250, 250, 250)',
      'border-top-width': '0px',
      'border-top-left-radius': '13px',
      'font-size': '13.3333px',
    });
    expect(await computed(index, surface)).toEqual({
      'background-color': 'rgb(248, 246, 241)',
      'background-image': 'none',
      'border-top-width': '0px',
      'border-top-left-radius': '0px',
      'box-shadow': 'none',
    });
    expect(await computed(chart.locator('..'), surface)).toEqual({
      'background-color': 'rgba(255, 255, 255, 0.7)',
      'background-image': 'none',
      'border-top-width': '0px',
      'border-top-left-radius': '32px',
      'box-shadow': 'rgba(0, 0, 0, 0.06) 0px 20px 60px 0px',
    });
    expect(await computed(chart, ['height'])).toEqual({
      height: width === 1280 ? '400px' : '300px',
    });
    expect(await computed(index.getByRole('button', { name: '日线' }), controls)).toEqual({
      'background-color': 'rgb(128, 98, 39)',
      'border-top-color': 'rgb(128, 98, 39)',
      'border-top-width': '1px',
      'border-top-left-radius': '999px',
      'font-size': '14px',
    });
    const footer = page.getByRole('region', { name: '开始你的智能投资分析' });
    expect(await computed(footer, [...surface, 'padding-top', 'padding-left'])).toEqual({
      'background-color': 'rgb(15, 15, 15)',
      'background-image': 'none',
      'border-top-width': '0px',
      'border-top-left-radius': '0px',
      'box-shadow': 'none',
      'padding-top': '96px',
      'padding-left': width === 1280 ? '64px' : '19.5px',
    });
    expect(await computed(footer.getByRole('link', { name: '开始分析' }), controls)).toEqual({
      'background-color': 'rgb(201, 162, 39)',
      'border-top-color': 'rgb(10, 10, 10)',
      'border-top-width': '0px',
      'border-top-left-radius': '8px',
      'font-size': '16px',
    });
  });

  test(`aligns the analysts, synthesis and stock chart at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockMarket(page);
    await page.goto('/react-preview/app/analysis/fixture');
    const research = page.getByRole('region', { name: '研究协同台' });
    await expect(research.getByRole('heading', { name: '技术面分析师' })).toBeVisible();
    const cards = research.getByRole('article');
    await expect(cards).toHaveCount(5);
    const summary = research.locator('[data-agent="summary"]');
    await expect(summary.getByText('等待技术面、新闻分析结束后汇总。')).toBeVisible();
    const index = summary.getByLabel('各项分析进度');
    if (width === 1280) {
      await expect(index.getByRole('term')).toHaveText(['基本面分析', '技术面分析', '估值分析', '新闻分析']);
      await expect(index.getByRole('definition')).toHaveText(['14:12:36 完成', '分析中', '未完成', '等待中']);
    } else {
      await expect(index).toBeHidden();
    }
    await expect(page.getByRole('button', { name: '重试估值分析' })).toHaveCount(0);
    const open = research.getByRole('button', { name: '查看阶段结果' });
    await expect(open).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const boxes = () => cards.evaluateAll((items) => items.map((item) => {
      const { top, bottom, left, right, height } = item.getBoundingClientRect();
      return { top, bottom, left, right, height };
    }));
    const before = await boxes();
    const [fundamental, technical, value, news, synthesis] = before;
    if (width === 1280) {
      expect(technical.left).toBeGreaterThan(fundamental.right);
      expect(technical.top).toBe(fundamental.top);
      expect(value.top).toBeGreaterThan(fundamental.bottom);
      expect(news.top).toBe(value.top);
      expect(synthesis.left).toBeGreaterThan(technical.right);
      expect(synthesis.top).toBe(fundamental.top);
      expect(synthesis.bottom).toBe(news.bottom);
    } else {
      for (let i = 1; i < before.length; i++) {
        expect(before[i].top).toBeGreaterThan(before[i - 1].bottom);
      }
    }
    const stock = (await page.getByRole('region', { name: '行情概览' }).boundingBox())!;
    expect(stock.y).toBeGreaterThan(synthesis.bottom);
    expect(stock.x).toBe(fundamental.left);
    expect(stock.x + stock.width).toBeCloseTo(synthesis.right);

    await open.press('Enter');
    const result = page.getByRole('region', { name: '基本面分析 · 阶段结果' });
    await expect(result.getByText('已完成财务质量核对')).toBeVisible();
    await expect(result.getByRole('heading', { name: '经营质量' })).toBeVisible();
    await expect(result.getByRole('cell', { name: '现金流' })).toBeVisible();
    const expanded = await boxes();
    expect(expanded[0].height).toBe(fundamental.height);
    expect(expanded[4].height).toBe(synthesis.height);
    const panel = (await result.boundingBox())!;
    expect(panel.width).toBe(stock.width);
    if (width === 390) expect(panel.y + panel.height).toBeLessThan(expanded[1].top);
    else expect(panel.y).toBeGreaterThan(expanded[4].bottom);
    await result.getByRole('button', { name: '收起结果' }).click();
    await expect(open).toBeFocused();
  });
}

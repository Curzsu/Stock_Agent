import { expect, test } from '@playwright/test';

test('research home opens the existing model API profiles in a dialog', async ({ page }) => {
  const profiles = Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map((id) => [id, {
    has_api_key: true, base_url: 'https://example.test/v1', model: `model-${id}`,
    summary: { mode: 'inherit', has_api_key: false, base_url: '', model: '' },
  }]));
  let active = 'A';
  let reads = 0;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/session') return route.fulfill({ status: 401, json: {} });
    if (url.pathname === '/api/market-kline') return route.fulfill({ json: { ok: false, error: '离线测试' } });
    if (url.pathname === '/api/config/profiles') {
      reads++;
      return route.fulfill({ json: { active_profile: active, local_summary_enabled: false, profiles } });
    }
    if (url.pathname === '/api/config/profiles/B/test') {
      if (url.searchParams.get('role') === 'summary') {
        expect(route.request().postDataJSON()).toEqual({ summary: {
          mode: 'custom', api_key: 'summary-fixture-key', base_url: 'https://summary.test/v1', model: 'summary-b',
        } });
        return route.fulfill({ json: { ok: true, message: '综合模型连接正常', checks: {
          chat: { status: 'passed', message: '对话接口可用' },
          tools: { status: 'skipped', message: '综合研判使用对话接口' },
        } } });
      }
      expect(route.request().postDataJSON()).toEqual({ api_key: 'fixture-key', model: 'new-model' });
      return route.fulfill({ json: { ok: false, error: '模型不支持工具调用', checks: {
        chat: { status: 'passed', message: '对话接口可用' },
        tools: { status: 'failed', message: '未返回工具调用' },
      } } });
    }
    if (url.pathname === '/api/config/profiles/B' && route.request().method() === 'PUT') {
      const update = route.request().postDataJSON();
      if (url.searchParams.get('activate') === 'true') active = 'B';
      else {
        expect(update).toEqual({ api_key: 'fixture-key', model: 'new-model', summary: {
          mode: 'custom', api_key: 'summary-fixture-key', base_url: 'https://summary.test/v1', model: 'summary-b',
        } });
        profiles.B.model = update.model;
        profiles.B.summary = { mode: 'custom', has_api_key: true, base_url: update.summary.base_url, model: update.summary.model };
      }
      return route.fulfill({ json: { active_profile: active, local_summary_enabled: false, profiles } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Unknown fixture request' } });
  });

  await page.goto('/react-preview/');
  const entry = page.getByRole('button', { name: '模型 API 配置', exact: true });
  const search = page.getByRole('textbox', { name: '股票代码或公司名称' });
  await search.fill('600519');
  expect(reads).toBe(0);
  await entry.click();
  const dialog = page.getByRole('dialog', { name: '模型 API 配置' });
  await expect(dialog.getByRole('group', { name: '模型配置' }).getByRole('button')).toHaveCount(5);
  await expect(dialog.getByRole('button', { name: 'A · 当前使用' })).toBeVisible();
  await dialog.getByRole('button', { name: 'B', exact: true }).click();
  const analysts = dialog.getByRole('group', { name: '四维分析' });
  const summary = dialog.getByRole('group', { name: '综合研判' });
  const key = analysts.getByLabel('API Key', { exact: true });
  const model = analysts.getByLabel('Model', { exact: true });
  const summaryMode = summary.getByLabel('用模方式');
  await expect(summaryMode).toHaveValue('inherit');
  await expect(key).toHaveValue('');
  await key.fill('fixture-key');
  await model.fill('new-model');
  await summaryMode.selectOption('custom');
  await summary.getByLabel('API Key', { exact: true }).fill('summary-fixture-key');
  await summary.getByLabel('Base URL', { exact: true }).fill('https://summary.test/v1');
  await summary.getByLabel('Model', { exact: true }).fill('summary-b');
  await dialog.getByRole('button', { name: 'C', exact: true }).click();
  await expect(summaryMode).toHaveValue('inherit');
  await dialog.getByRole('button', { name: 'B', exact: true }).click();
  await expect(model).toHaveValue('new-model');
  await expect(summary.getByLabel('Model', { exact: true })).toHaveValue('summary-b');
  await summary.getByRole('button', { name: '测试综合连接' }).click();
  await expect(dialog.getByText('综合模型连接正常')).toBeVisible();
  await analysts.getByRole('button', { name: '测试连接' }).click();
  await expect(dialog.getByText('对话接口可用')).toBeVisible();
  await expect(dialog.getByText('未返回工具调用')).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText('模型不支持工具调用');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(key).toHaveValue('');
  await expect(summary.getByLabel('API Key', { exact: true })).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'A · 当前使用' })).toBeVisible();
  await dialog.getByRole('button', { name: '保存并启用' }).click();
  await expect(dialog.getByRole('button', { name: 'B · 当前使用' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(entry).toBeFocused();
  await expect(search).toHaveValue('600519');
});

test('local operations can switch model profiles, manage accounts and delete a task', async ({ page, baseURL }) => {
  const profileIds = ['A', 'B', 'C', 'D', 'E'];
  const profiles = Object.fromEntries(profileIds.map((id) => [id, { has_api_key: true, base_url: '', model: `model-${id}` }]));
  let active = 'A';
  let users: { user_id: string; username: string; is_active: boolean }[] = [];
  let tasks = [{
    analysis_id: 'task-b', company_name: '试用标的', username: 'bob', status: 'completed',
    api_profile: 'B', analysis_date: '2026-12-02', cleanup_pending: false,
  }];
  await page.route('**/ops', async (route) => {
    const shell = await route.fetch({ url: `${baseURL}/react-preview/` });
    await route.fulfill({ response: shell });
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === '/api/config/profiles') return route.fulfill({ json: { active_profile: active, local_summary_enabled: true, profiles } });
    if (url.pathname === '/api/config/profiles/B' && url.searchParams.get('activate') === 'true' && method === 'PUT') {
      profiles.B.model = route.request().postDataJSON().model;
      active = 'B';
      return route.fulfill({ json: { active_profile: active, local_summary_enabled: true, profiles } });
    }
    if (url.pathname === '/api/config/profiles/B/test' && method === 'POST') {
      return route.fulfill({ json: { ok: true, message: '测试连接正常' } });
    }
    if (url.pathname === '/api/ops/users') {
      if (method === 'POST') {
        users = [{ user_id: 'bob-id', username: route.request().postDataJSON().username, is_active: true }];
        return route.fulfill({ status: 201, json: users[0] });
      }
      return route.fulfill({ json: users });
    }
    if (url.pathname === '/api/ops/users/bob-id' && method === 'DELETE') {
      users[0].is_active = false;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/api/ops/tasks') return route.fulfill({ json: { tasks, has_more: false } });
    if (url.pathname === '/api/ops/tasks/task-b' && method === 'DELETE') {
      tasks = [];
      return route.fulfill({ json: { status: 'deleted', analysis_id: 'task-b' } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Unknown fixture request' } });
  });
  page.on('dialog', (dialog) => { void dialog.accept(); });
  await page.goto('/ops');
  await expect(page.getByRole('heading', { name: 'FINEX 本机运维' })).toBeVisible();
  await expect(page.getByRole('option', { name: '使用本地 FinR1' })).toBeAttached();
  await expect(page.getByRole('button', { name: '测试综合连接' })).toBeDisabled();
  await page.getByRole('button', { name: 'B', exact: true }).click();
  await page.getByLabel('Model', { exact: true }).fill('trial-model');
  await page.getByRole('button', { name: '测试连接' }).click();
  await expect(page.getByText('测试连接正常')).toBeVisible();
  await page.getByRole('button', { name: '保存并启用' }).click();
  await expect(page.getByRole('button', { name: 'B · 当前使用' })).toBeVisible();

  await page.getByLabel('用户名').fill('bob');
  await page.getByLabel('初始密码').fill('bob-example-password');
  await page.getByRole('button', { name: '创建账号' }).click();
  await page.getByRole('button', { name: '停用 bob' }).click();
  await expect(page.getByText('已停用', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '删除', exact: true }).click();
  await expect(page.getByText('试用标的')).toHaveCount(0);
  await expect(page.getByText('暂无任务')).toBeVisible();
});

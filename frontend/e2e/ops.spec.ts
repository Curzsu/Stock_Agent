import { expect, test } from '@playwright/test';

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
    if (url.pathname === '/api/config/profiles') return route.fulfill({ json: { active_profile: active, profiles } });
    if (url.pathname === '/api/config/profiles/B' && url.searchParams.get('activate') === 'true' && method === 'PUT') {
      profiles.B.model = route.request().postDataJSON().model;
      active = 'B';
      return route.fulfill({ json: { active_profile: active, profiles } });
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

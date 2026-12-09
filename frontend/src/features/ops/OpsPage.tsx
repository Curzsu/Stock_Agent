import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { getJson, readJson, requestJson } from '../../shared/api/getJson';
import type { components } from '../../shared/api/schema';
import { SESSION_CHANNEL } from '../session/SessionContext';
import styles from './OpsPage.module.css';

type Profiles = components['schemas']['ApiProfilesView'];
type ProfileId = Profiles['active_profile'];
type ProfileDraft = Partial<Record<'api_key' | 'base_url' | 'model', string>>;
type ConnectivityTest = components['schemas']['ApiProfileTest'];
type OperatorUser = components['schemas']['OperatorUser'];
type OperatorTasks = components['schemas']['OperatorTasks'];
const profileIds: ProfileId[] = ['A', 'B', 'C', 'D', 'E'];
const profileKey = ['ops', 'profiles'];
const usersKey = ['ops', 'users'];
const tasksKey = ['ops', 'tasks'];
const labels = {
  pending: '等待中', running: '分析中', completed: '已完成', degraded: '部分完成', error: '出错', interrupted: '已中断',
};

function useAction() {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();

  async function run(action: () => Promise<string>) {
    if (pending) return;
    setPending(true);
    setResult(undefined);
    try {
      setResult({ ok: true, text: await action() });
    } catch (error) {
      setResult({ ok: false, text: error instanceof Error ? error.message : '操作失败，请重试。' });
    } finally {
      setPending(false);
    }
  }

  return {
    pending, run,
    clearFeedback: () => setResult(undefined),
    feedback: result && <p role={result.ok ? 'status' : 'alert'}>{result.text}</p>,
  };
}

function LoadStatus({ error, reload }: { error: Error | null; reload: () => void }) {
  return error ? <p role="alert">{error.message} <button type="button" onClick={reload}>重试</button></p>
    : <p role="status">正在加载…</p>;
}

function jsonForm(method: string, body: object) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

function ProfileForm({ id, saved, draft, onDraftChange, action }: {
  id: ProfileId;
  saved: Profiles['profiles'][ProfileId];
  draft: ProfileDraft;
  onDraftChange: (draft: ProfileDraft) => void;
  action: ReturnType<typeof useAction>;
}) {
  const client = useQueryClient();
  const [checks, setChecks] = useState<ConnectivityTest['checks']>();

  function edit(field: keyof ProfileDraft, value: string) {
    setChecks(undefined);
    action.clearFeedback();
    onDraftChange({ ...draft, [field]: value });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = { api_key: draft.api_key?.trim() || undefined, base_url: draft.base_url?.trim(), model: draft.model?.trim() };
    const mode = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    const url = '/api/config/profiles/' + id;
    void action.run(async () => {
      setChecks(undefined);
      if (mode === 'test') {
        const result = await requestJson<ConnectivityTest>(url + '/test', jsonForm('POST', body));
        setChecks(result.checks);
        if (!result.ok) throw new Error(result.error ?? '模型连接失败');
        return result.message ?? '连接正常';
      }
      const profiles = await requestJson<Profiles>(url + (mode === 'activate' ? '?activate=true' : ''), jsonForm('PUT', body));
      client.setQueryData(profileKey, profiles);
      onDraftChange({});
      return mode === 'activate' ? `已启用配置 ${id}` : `已保存配置 ${id}`;
    });
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={action.pending}>
        <label>API Key<input name="api_key" type="password" autoComplete="off" value={draft.api_key ?? ''}
          onChange={(event) => edit('api_key', event.target.value)}
          placeholder={saved?.has_api_key ? '已保存，留空保留原密钥' : '输入 API Key'} /></label>
        <label>Base URL<input name="base_url" type="url" value={draft.base_url ?? saved?.base_url ?? ''}
          onChange={(event) => edit('base_url', event.target.value)} /></label>
        <label>Model<input name="model" value={draft.model ?? saved?.model ?? ''}
          onChange={(event) => edit('model', event.target.value)} /></label>
        <div className={styles.actions}>
          <button type="submit" value="save">保存</button>
          <button type="submit" value="test">测试连接</button>
          <button type="submit" value="activate">保存并启用</button>
        </div>
      </fieldset>
      {checks && <dl className={styles.checks} aria-label="连通性检查结果">
        <div><dt>对话接口</dt><dd>{checks.chat.message}</dd></div>
        <div><dt>工具调用</dt><dd>{checks.tools.message}</dd></div>
      </dl>}
    </form>
  );
}

export function ModelProfiles({ showHeading = true }: { showHeading?: boolean }) {
  const action = useAction();
  const [selected, setSelected] = useState<ProfileId>();
  const [drafts, setDrafts] = useState<Partial<Record<ProfileId, ProfileDraft>>>({});
  const profiles = useQuery({
    queryKey: profileKey,
    queryFn: ({ signal }) => requestJson<Profiles>('/api/config/profiles', { signal, cache: 'no-store' }),
    retry: false,
  });
  const data = profiles.data;
  const id = selected ?? data?.active_profile;

  return (
    <section className={styles.panel}>
      {showHeading && <h2>模型配置</h2>}
      {data && id ? <>
        <div className={styles.actions} role="group" aria-label="模型配置">
          {profileIds.map((profile) => (
            <button key={profile} type="button" disabled={action.pending} aria-pressed={id === profile} onClick={() => {
              if (profile === id) return;
              action.clearFeedback();
              setSelected(profile);
            }}>
              {profile}{data.active_profile === profile && ' · 当前使用'}
            </button>
          ))}
        </div>
        <p className={styles.configNote}>新分析使用当前启用的配置。</p>
        <ProfileForm key={id} id={id} saved={data.profiles[id]} draft={drafts[id] ?? {}}
          onDraftChange={(draft) => setDrafts((previous) => ({ ...previous, [id]: draft }))} action={action} />
        {action.feedback}
      </> : <LoadStatus error={profiles.error} reload={() => { void profiles.refetch(); }} />}
    </section>
  );
}

function TrialAccounts() {
  const action = useAction();
  const accounts = useQuery({
    queryKey: usersKey, queryFn: ({ signal }) => getJson<OperatorUser[]>('/api/ops/users', signal), retry: false,
  });

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void action.run(async () => {
      await requestJson('/api/ops/users', jsonForm('POST', {
        username: String(fields.get('username')).trim(), password: fields.get('password'),
      }));
      form.reset();
      await accounts.refetch();
      return '试用账号已创建';
    });
  }

  function disable(user: OperatorUser) {
    if (!window.confirm(`停用 ${user.username} 并撤销该账号的全部会话？`)) return;
    void action.run(async () => {
      const response = await fetch(`/api/ops/users/${user.user_id}`, { method: 'DELETE' });
      if (!response.ok) await readJson(response);
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(SESSION_CHANNEL);
        channel.postMessage({ disabledUserId: user.user_id });
        channel.close();
      }
      await accounts.refetch();
      return `已停用 ${user.username}`;
    });
  }

  return (
    <section className={styles.panel}>
      <h2>试用账号</h2>
      <form onSubmit={create}>
        <fieldset disabled={action.pending}>
          <label>用户名<input name="username" required maxLength={64} autoComplete="off" /></label>
          <label>初始密码<input name="password" type="password" required minLength={12} maxLength={256}
            autoComplete="new-password" /></label>
          <div className={styles.actions}><button type="submit">创建账号</button></div>
        </fieldset>
      </form>
      {action.feedback}
      {!accounts.data ? <LoadStatus error={accounts.error} reload={() => { void accounts.refetch(); }} />
        : accounts.data.length ? <ul className={styles.list}>{accounts.data.map((user) => (
          <li key={user.user_id}>
            <strong>{user.username}</strong>
            {user.is_active ? <button type="button" disabled={action.pending} aria-label={`停用 ${user.username}`}
              onClick={() => disable(user)}>停用</button> : <span>已停用</span>}
          </li>
        ))}</ul> : <p>暂无试用账号</p>}
    </section>
  );
}

function Tasks() {
  const action = useAction();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const { data, error, refetch } = useQuery({
    queryKey: [...tasksKey, offset], retry: false,
    queryFn: ({ signal }) => getJson<OperatorTasks>(`/api/ops/tasks?offset=${offset}`, signal),
  });

  function remove(task: OperatorTasks['tasks'][number]) {
    const name = task.company_name || task.analysis_id;
    if (!window.confirm(task.cleanup_pending ? `重试清理任务 ${name} 的文件？` : `永久删除 ${name} 的任务和报告？`)) return;
    void action.run(async () => {
      try {
        await requestJson(`/api/ops/tasks/${encodeURIComponent(task.analysis_id)}`, { method: 'DELETE' });
        return task.cleanup_pending ? '已清理任务文件' : '已删除任务和报告';
      } finally {
        await client.invalidateQueries({ queryKey: tasksKey });
      }
    });
  }

  return (
    <section className={styles.panel}>
      <header className={styles.heading}>
        <h2>全局任务</h2>
        <button type="button" onClick={() => { void refetch(); }}>刷新任务</button>
      </header>
      {action.feedback}
      {!data ? <LoadStatus error={error} reload={() => { void refetch(); }} />
        : data.tasks.length ? <ul className={styles.list}>{data.tasks.map((task) => (
          <li key={task.analysis_id}>
            <div>
              <strong>{task.company_name || task.analysis_id}</strong>
              <small>{task.username} · {task.analysis_date.slice(0, 10) || '—'}
                {task.api_profile && ` · 配置 ${task.api_profile}`} · {task.cleanup_pending ? '文件待清理' : labels[task.status]}</small>
            </div>
            <button type="button" disabled={action.pending || ['running', 'pending'].includes(task.status)}
              onClick={() => remove(task)}>{task.cleanup_pending ? '重试清理' : '删除'}</button>
          </li>
        ))}</ul> : <p>暂无任务</p>}
      {(offset > 0 || data?.has_more) && <nav className={styles.actions} aria-label="任务分页">
        <button type="button" disabled={offset === 0 || action.pending} onClick={() => setOffset(offset - 50)}>上一页</button>
        <button type="button" disabled={!data?.has_more || action.pending} onClick={() => setOffset(offset + 50)}>下一页</button>
      </nav>}
    </section>
  );
}

export default function OpsPage() {
  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <h1>FINEX 本机运维</h1>
        <a href="/react-preview/">返回研究首页</a>
      </header>
      <div className={styles.grid}><ModelProfiles /><TrialAccounts /><Tasks /></div>
    </main>
  );
}

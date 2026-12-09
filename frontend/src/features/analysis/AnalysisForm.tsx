import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { components } from '../../shared/api/schema';
import { privateJson, taskKey, useSession } from '../session/SessionContext';
import { LoginDialog } from '../session/SessionPages';
import styles from './AnalysisForm.module.css';

const examples = ['茅台', '600519', '比亚迪', '宁德时代'];

function validate(query: string) {
  if (!query) return '请输入股票代码或公司名称';
  if (query.length < 2) return '请输入至少2个字符的公司名称或股票代码';
  if (/^\d+$/.test(query) && !/^\d{5,6}$/.test(query)) return '股票代码应为5-6位数字，如 600519';
  if (!/[a-zA-Z0-9\u4e00-\u9fa5]/.test(query)) return '请输入有效的公司名称或股票代码';
}

export function AnalysisForm() {
  const { scope, checking } = useSession();
  const client = useQueryClient();
  const [query, setQuery] = useState('');
  const [draftScope, setDraftScope] = useState(scope);
  const [error, setError] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const pendingKey = useRef<string | undefined>(undefined);
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
    pendingKey.current = undefined;
  }, [scope]);

  // Carry a guest's draft into login and clear drafts from an ended session.
  if (draftScope !== scope) {
    setDraftScope(scope);
    if (draftScope) {
      setQuery('');
      setError('');
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || checking) return;
    const value = query.trim();
    const issue = validate(value);
    if (issue) {
      setError(issue);
      input.current?.focus();
      return;
    }
    setError('');
    if (!scope) {
      setLoginOpen(true);
      return;
    }

    const key = pendingKey.current ??= crypto.randomUUID();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission().catch(() => undefined);
    }
    try {
      const body: components['schemas']['AnalyzeRequest'] = { query: value };
      const { analysis_id: id } = await privateJson<components['schemas']['AnalysisCreated']>(scope, '/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (typeof id !== 'string' || !id.trim()) throw new Error('启动分析失败');
      pendingKey.current = undefined;
      if (!controller.signal.aborted) {
        client.setQueryData([...taskKey(scope.session.user_id, id), 'submission'], value);
        navigate(`/app/analysis/${encodeURIComponent(id)}`, { state: { freshSubmission: true } });
      }
    } catch (failure) {
      if (!controller.signal.aborted && !scope.signal.aborted) setError(failure instanceof Error ? failure.message : '启动分析失败');
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted && !scope.signal.aborted) setPending(false);
      }
    }
  }

  return (
    <>
      <form className={styles.form} aria-label="发起股票研究" onSubmit={submit}>
        <div className={styles.wrapper}>
          <input
            ref={input}
            className={styles.input}
            aria-label="股票代码或公司名称"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'analysis-input-error' : undefined}
            autoComplete="off"
            placeholder="输入股票代码或公司名称..."
            value={query}
            onChange={(event) => { pendingKey.current = undefined; setQuery(event.target.value); setError(''); }}
            disabled={pending}
          />
          <button className={styles.submit} type="submit" aria-label="开始分析" disabled={pending || checking}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="22" height="22" aria-hidden="true">
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </button>
        </div>
        <div className={styles.hints}>
          <span>示例：</span>
          {examples.map((value) => (
            <button key={value} type="button" disabled={pending} onClick={() => {
              if (query !== value) pendingKey.current = undefined;
              setQuery(value);
              setError('');
              input.current?.focus();
            }}>{value}</button>
          ))}
        </div>
        {error && <p id="analysis-input-error" className={styles.error} role="alert">{error}</p>}
        {pending && <p className={styles.pending} role="status">正在启动分析…</p>}
      </form>
      {loginOpen && <LoginDialog onClose={() => {
        setLoginOpen(false);
        input.current?.focus();
      }} />}
    </>
  );
}

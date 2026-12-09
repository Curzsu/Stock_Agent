import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router';
import { useSession } from './SessionContext';
import styles from './Session.module.css';

export function loginPath(destination: string) {
  return '/login?' + new URLSearchParams({ returnTo: destination });
}

function returnPath(value: string | null) {
  if (!value || value.trim() !== value || value.includes('\\')) return '/';
  const path = value.split(/[?#]/, 1)[0];
  return /^(?:\/|\/app\/history|\/app\/analysis\/[a-zA-Z0-9_-]+(?:\/report)?)$/.test(path) ? value : '/';
}

function SessionStatus() {
  const { checking, error, refresh } = useSession();
  if (checking) return <p role="status">正在确认登录状态…</p>;
  return error ? <p role="alert">{error} <button type="button" onClick={refresh}>重试</button></p> : null;
}

export function PrivateContent({ children, anonymous = 'redirect' }: {
  children: ReactNode; anonymous?: 'redirect' | 'hide';
}) {
  const { scope, checking, error } = useSession();
  const { pathname, search, hash } = useLocation();
  if (scope) return (
    <>
      {checking && <SessionStatus />}
      <div key={scope.session.csrf_token} className={styles.privateContent} hidden={checking}>{children}</div>
    </>
  );
  if (anonymous === 'hide') return null;
  if (checking || error) return <SessionStatus />;
  return <Navigate replace to={loginPath(pathname + search + hash)} />;
}

export function AccountActions() {
  const { scope, checking, error, logout } = useSession();
  const { pathname, search, hash } = useLocation();
  if (checking) return null;
  return scope ? (
    <div className={styles.account}>
      <span>{scope.session.username}</span>
      <button type="button" onClick={() => { void logout(); }}>退出登录</button>
      {error && <span role="alert">{error}</span>}
    </div>
  ) : <Link to={loginPath(pathname + search + hash)}>登录</Link>;
}

function LoginForm({ heading, footer }: { heading: ReactNode; footer: ReactNode }) {
  const { checking, error, login } = useSession();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setFailure('');
    try {
      await login({ username: String(data.get('username')).trim(), password: String(data.get('password')) });
    } catch (issue) {
      setFailure(issue instanceof Error ? issue.message : '登录失败，请重试。');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className={styles.card} onSubmit={(event) => { void submit(event); }}>
      {heading}
      <label>用户名<input name="username" autoComplete="username" required maxLength={64} /></label>
      <label>密码<input name="password" type="password" autoComplete="current-password" required maxLength={256} /></label>
      <button className={styles.primary} type="submit" disabled={pending || checking}>{pending ? '正在登录…' : '登录'}</button>
      {failure && <p role="alert">{failure}</p>}
      {(checking || error) && <SessionStatus />}
      {footer}
    </form>
  );
}

export function LoginPage() {
  const { scope, checking } = useSession();
  const [params] = useSearchParams();
  if (scope && !checking) return <Navigate replace to={returnPath(params.get('returnTo'))} />;

  return (
    <section className={styles.login}>
      <LoginForm heading={<h1>登录 FINEX</h1>} footer={<Link to="/">返回首页</Link>} />
    </section>
  );
}

export function LoginDialog({ onClose }: { onClose: () => void }) {
  const { scope, checking } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const signedIn = Boolean(scope && !checking);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (signedIn) element.close();
    else if (!element.open) element.showModal();
  }, [signedIn]);

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="analysis-login-title" onClose={onClose} data-scroll-region>
      <LoginForm
        heading={<h2 id="analysis-login-title">登录 FINEX</h2>}
        footer={<button className={styles.cancel} type="button" onClick={() => dialog.current?.close()}>取消</button>}
      />
    </dialog>
  );
}

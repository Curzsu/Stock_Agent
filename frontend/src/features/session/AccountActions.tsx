import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { HttpError } from '../../shared/api/getJson';
import { useSession, type Session } from './SessionContext';
import { loginPath } from './SessionPages';
import styles from './AccountActions.module.css';
import sessionStyles from './Session.module.css';

const icons = {
  username: <><circle cx="12" cy="8" r="3" /><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2" /></>,
  password: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4m-4 4v2" /></>,
  history: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zm0 0v6h6M8 13h8m-8 4h6" /></>,
  logout: <><path d="M10 17v3H4V4h6v3m4 1 4 4-4 4m-6-4h10" /></>,
};

type AccountAction = 'username' | 'password' | 'logout';
const labels = { username: '修改用户名', password: '修改密码', logout: '退出登录' };
const expiryFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function AccountIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
      stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      {icons[name]}
    </svg>
  );
}

function Avatar({ username, large = false }: { username: string; large?: boolean }) {
  return (
    <span aria-hidden="true" className={large ? styles.largeAvatar : styles.avatar}>
      {username[0]?.toUpperCase()}
    </span>
  );
}

function AccountDialog({ action, username, onClose, onSaved }: {
  action: AccountAction;
  username: string;
  onClose: () => void;
  onSaved: (action: AccountAction) => void;
}) {
  const { changeUsername, changePassword, logout } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const renaming = action === 'username';
  const updatingPassword = action === 'password';
  const signingOut = action === 'logout';
  const passwordType = visible ? 'text' : 'password';
  const submitLabel = renaming ? '保存用户名' : updatingPassword ? '更新密码' : '退出登录';
  const help = renaming ? '新用户名将用于下次登录。'
    : updatingPassword ? '更新后，所有设备上的 FINEX 会话都会退出。'
      : '结束当前浏览器中的 FINEX 会话。';

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const currentPassword = String(fields.get('current_password') ?? '');
    const newPassword = String(fields.get('new_password') ?? '');
    if (updatingPassword && newPassword !== fields.get('confirm_password')) {
      setError('两次输入的新密码不一致。');
      return;
    }

    setPending(true);
    setError('');
    try {
      if (renaming) {
        await changeUsername({ username: String(fields.get('username')).trim(), current_password: currentPassword });
      } else if (updatingPassword) {
        await changePassword({ new_password: newPassword, current_password: currentPassword });
      } else {
        await logout();
      }
      dialog.current?.close();
      onSaved(action);
    } catch (failure) {
      setError(failure instanceof HttpError ? failure.message : '暂时无法完成操作，请重试。');
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className={sessionStyles.dialog} aria-labelledby={title} aria-describedby={description}
      onClose={onClose} onCancel={(event) => { if (pending) event.preventDefault(); }} data-scroll-region>
      <form className={`${sessionStyles.card} ${styles.form}`} onSubmit={(event) => { void submit(event); }}>
        <div className={styles.formHeader}>
          <div className={styles.iconTile}><AccountIcon name={action} /></div>
          <h2 id={title}>{labels[action]}</h2>
          <p id={description}>{help}</p>
        </div>
        {!signingOut && (
          <fieldset className={styles.fields} disabled={pending}>
            {renaming ? (
              <div className={styles.field}>
                <label>
                  新用户名
                  <input name="username" autoComplete="username" defaultValue={username} required maxLength={64}
                    aria-describedby={`${description}-username`} />
                </label>
                <span id={`${description}-username`} className={styles.fieldHelp}>可使用英文字母、数字、点、下划线和连字符。</span>
              </div>
            ) : <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />}
            <label>
              当前密码
              <input name="current_password" type={passwordType} autoComplete="current-password" required maxLength={256} />
            </label>
            {updatingPassword && (
              <>
                <div className={styles.field}>
                  <label>
                    新密码
                    <input name="new_password" type={passwordType} autoComplete="new-password" required minLength={12}
                      maxLength={256} aria-describedby={`${description}-password`} />
                  </label>
                  <span id={`${description}-password`} className={styles.fieldHelp}>12–256 个字符</span>
                </div>
                <label>
                  确认新密码
                  <input name="confirm_password" type={passwordType} autoComplete="new-password" required maxLength={256} />
                </label>
              </>
            )}
            <button type="button" className={styles.visibility} onClick={() => setVisible(!visible)}>
              {visible ? '隐藏密码' : '显示密码'}
            </button>
          </fieldset>
        )}
        {error && <p className={styles.formError} role="alert">{error}</p>}
        <div className={styles.formActions}>
          <button type="button" className={sessionStyles.cancel} disabled={pending}
            onClick={() => dialog.current?.close()}>取消</button>
          <button className={signingOut ? styles.dangerButton : sessionStyles.primary} type="submit" disabled={pending}>
            {pending ? '处理中…' : submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function AccountMenu({ session, error, destination }: { session: Session; error: string; destination: string }) {
  const navigate = useNavigate();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<AccountAction | null>(null);
  const [notice, setNotice] = useState(false);
  const expiry = Date.parse(session.expires_at);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(false), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function showDialog(next: AccountAction) {
    setOpen(false);
    setAction(next);
  }

  function saved(next: AccountAction) {
    if (next === 'username') setNotice(true);
    if (next === 'password') {
      void navigate(loginPath(destination), { replace: true });
    }
  }

  function menuButton(name: AccountAction) {
    return (
      <button className={name === 'logout' ? styles.logout : undefined} type="button" onClick={() => showDialog(name)}>
        <AccountIcon name={name} />
        <span>{labels[name]}</span>
      </button>
    );
  }

  return (
    <div ref={root} className={styles.root}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <button ref={trigger} type="button" className={styles.trigger} aria-label="账户菜单" aria-expanded={open}
        aria-controls={open ? id : undefined} title={session.username}
        onClick={() => { setOpen(!open); setNotice(false); }}>
        <Avatar username={session.username} />
      </button>
      {open && (
        <section id={id} className={styles.menu} aria-label="账户菜单" data-scroll-region>
          <div className={styles.identity}>
            <Avatar username={session.username} large />
            <div className={styles.identityText}>
              <div className={styles.username}>{session.username}</div>
              {Number.isFinite(expiry) && (
                <div className={styles.expiry}>登录有效至 <time dateTime={session.expires_at}>{expiryFormat.format(expiry)}</time></div>
              )}
            </div>
          </div>
          <div className={styles.items}>
            {menuButton('username')}
            {menuButton('password')}
            <Link to="/app/history" onClick={() => setOpen(false)}><AccountIcon name="history" />历史报告</Link>
          </div>
          <div className={styles.items}>{menuButton('logout')}</div>
        </section>
      )}
      {action && (
        <AccountDialog action={action} username={session.username} onSaved={saved} onClose={() => {
          setAction(null);
          trigger.current?.focus();
        }} />
      )}
      {notice && <p className={styles.feedback} role="status">用户名已更新</p>}
      {error && <p className={styles.feedback} role="alert">{error}</p>}
    </div>
  );
}

export function AccountActions() {
  const { session, checking, error } = useSession();
  const { pathname, search, hash } = useLocation();
  const destination = pathname + search + hash;
  if (session) {
    return <AccountMenu key={session.csrf_token} session={session} destination={destination} error={error} />;
  }
  return checking ? null : <Link to={loginPath(destination)}>登录</Link>;
}

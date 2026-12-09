import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import styles from './OpsPage.module.css';

const ModelProfiles = lazy(() => import('./OpsPage').then(({ ModelProfiles }) => ({ default: ModelProfiles })));

export function ModelConfigControl() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
  }, [open]);

  return (
    <>
      <button ref={trigger} type="button" className={styles.configButton} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        模型 API 配置
      </button>
      {open && (
        <dialog ref={dialog} className={styles.configDialog} aria-labelledby="model-config-title" data-scroll-region
          onClose={() => { setOpen(false); trigger.current?.focus(); }}>
          <header className={styles.heading}>
            <h2 id="model-config-title">模型 API 配置</h2>
            <button type="button" onClick={() => dialog.current?.close()}>关闭</button>
          </header>
          <Suspense fallback={<p role="status">正在加载配置…</p>}>
            <ModelProfiles showHeading={false} />
          </Suspense>
        </dialog>
      )}
    </>
  );
}

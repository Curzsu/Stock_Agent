import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link, Route, Routes, useLocation, useParams } from 'react-router';
import { AnalysisForm } from '../features/analysis/AnalysisForm';
import { WorkbenchPage } from '../features/analysis/WorkbenchPage';
import { HistoryPanel } from '../features/history/HistoryPanel';
import { MarketPanel } from '../features/market/MarketPanel';
import { taskKey, usePrivateSession } from '../features/session/SessionContext';
import { AccountActions, LoginPage, PrivateContent } from '../features/session/SessionPages';
import { useScrollReveal } from '../shared/ui/useScrollReveal';
import accountStyles from '../features/session/Session.module.css';
import { useMotionPreference } from './useMotionPreference';
import { INTRO_LOCK_MS, usePageScroll } from './usePageScroll';
import styles from './Preview.module.css';

const legacyHome = import.meta.env.DEV ? 'http://127.0.0.1:8100/' : '/';
const ReportPage = lazy(() => import('../features/reports/ReportPage'));

function WorkbenchPreview() {
  const { id } = useParams<'id'>();
  const { state } = useLocation();
  const { session } = usePrivateSession();
  const client = useQueryClient();
  const submittedQuery = id && state?.freshSubmission === true
    ? client.getQueryData<string>([...taskKey(session.user_id, id), 'submission']) : undefined;
  return id ? <WorkbenchPage key={id} id={id} submittedQuery={submittedQuery} /> : null;
}

function PrivateRoute({ children }: { children: ReactNode }) {
  return <PrivateContent>
    <header className={accountStyles.routeAccount}><AccountActions /></header>
    {children}
  </PrivateContent>;
}

function Opening() {
  return (
    <div className={styles.opening} aria-hidden="true">
      <div>
        <div className={styles.openingLogo}>{[...'FINEX'].map((letter) => <span key={letter}>{letter}</span>)}</div>
        <div className={styles.openingLine} />
        <p>金融分析智能体系统</p>
        <div className={styles.openingDots}>{[...'FINEX'].map((letter) => <span key={letter} />)}</div>
      </div>
    </div>
  );
}

function HomeAnalysisCallout({ reveal, onStart }: {
  reveal: boolean;
  onStart: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  useScrollReveal(content, reveal);
  return (
    <section className={styles.analysisCallout} aria-labelledby="analysis-callout-title">
      <div className={styles.calloutContent} ref={setContent}>
        <h2 id="analysis-callout-title">开始你的智能投资分析</h2>
        <p>输入任意 A 股标的，几分钟内获得一份专业级、多维度、可下载的深度研究报告。</p>
        <a className={styles.calloutLink} href="#analysis-entry" onClick={onStart}>开始分析</a>
      </div>
    </section>
  );
}

export function AppRoutes() {
  const { pathname } = useLocation();
  const analysisEntry = useRef<HTMLDivElement>(null);
  const { enabled: reveal, reducedMotion, toggle: toggleReveal } = useMotionPreference('finex-scroll-reveal');
  const [intro, setIntro] = useState(() => pathname === '/' && typeof window !== 'undefined' && reveal && !reducedMotion);
  const [opening, setOpening] = useState(intro);
  const { inertia, toggleInertia, scrollToTop } = usePageScroll(pathname, opening);
  useEffect(() => {
    if (!intro) return;
    if (reducedMotion || !reveal) {
      setOpening(false);
      setIntro(false);
      return;
    }
    const ready = window.setTimeout(() => setOpening(false), INTRO_LOCK_MS);
    const done = window.setTimeout(() => setIntro(false), 3900);
    return () => {
      window.clearTimeout(ready);
      window.clearTimeout(done);
    };
  }, [intro, reducedMotion, reveal]);

  function goToAnalysis(event: MouseEvent<HTMLAnchorElement>) {
    const entry = analysisEntry.current;
    if (!entry || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const control = entry.querySelector<HTMLElement>('input:not(:disabled), a[href]');
    const target = control?.getClientRects().length ? control : entry;
    target.focus({ preventScroll: true });
    scrollToTop();
  }

  return (
    <main className={styles.main}>
      <Routes>
        <Route path="/" element={(
          <>
            {intro && <Opening />}
            <section className={styles.hero} data-intro={intro || undefined}
              data-short-reveal={reducedMotion && reveal || undefined} inert={opening || undefined}>
              <header className={styles.heroHeader}>
                <div className={styles.heroIdentity}>
                  <div className={styles.brand}><span>FX</span> FINEX</div>
                  <span className={styles.tagline}>金融分析智能体系统</span>
                </div>
                <div className={styles.heroActions}>
                  <a href={legacyHome}>打开 FINEX 工作台</a>
                  <button className={styles.motionToggle} type="button" role="switch" aria-checked={inertia}
                    onClick={toggleInertia}>惯性滚动 <span aria-hidden="true">{inertia ? '开' : '关'}</span></button>
                  <button className={styles.motionToggle} type="button" role="switch" aria-checked={reveal}
                    onClick={toggleReveal}>渐入动效 <span aria-hidden="true">{reveal ? '开' : '关'}</span></button>
                  <AccountActions />
                </div>
              </header>
              <div className={styles.heroContent}>
                <h1><span>智能</span><span>金融分析</span></h1>
                <p>输入股票代码或公司名称，获取多维度深度分析报告</p>
                <div id="analysis-entry" ref={analysisEntry} className={styles.heroEntry} tabIndex={-1}>
                  <PrivateContent anonymous="prompt"><AnalysisForm /></PrivateContent>
                </div>
              </div>
            </section>
            <MarketPanel variant="index" reveal={reveal} />
            <PrivateContent anonymous="hide"><HistoryPanel reveal={reveal} /></PrivateContent>
            <HomeAnalysisCallout reveal={reveal} onStart={goToAnalysis} />
          </>
        )} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/app/analysis/:id" element={<PrivateRoute><WorkbenchPreview /></PrivateRoute>} />
        <Route path="/app/analysis/:id/report" element={<PrivateRoute><Suspense fallback={<p role="status">正在加载报告…</p>}><ReportPage /></Suspense></PrivateRoute>} />
        <Route path="/app/history" element={<PrivateRoute><HistoryPanel standalone /></PrivateRoute>} />
        <Route path="*" element={(
          <>
            <h1>页面未找到</h1>
            <Link to="/">返回预览</Link>
          </>
        )} />
      </Routes>
    </main>
  );
}

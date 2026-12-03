import Lenis from 'lenis';
import { useEffect, useRef } from 'react';
import 'lenis/dist/lenis.css';

export const INTRO_LOCK_MS = 2500;

export function usePageScroll(pathname: string, opening: boolean, enabled: boolean) {
  const scroller = useRef<Lenis | null>(null);
  const scrollLocked = useRef(opening);

  useEffect(() => {
    scrollLocked.current = opening;
    if (opening) scroller.current?.stop();
    else scroller.current?.start();
  }, [opening]);

  useEffect(() => {
    if (!enabled) return;
    const lenis = new Lenis({
      smoothWheel: true,
      virtualScroll: ({ event }) => !event.defaultPrevented,
      prevent: (node) => node.hasAttribute('data-scroll-region') && node.scrollHeight > node.clientHeight,
    });
    scroller.current = lenis;
    if (scrollLocked.current) lenis.stop();
    function advance(time: number) {
      lenis.raf(time);
      frame = requestAnimationFrame(advance);
    }
    let frame = requestAnimationFrame(advance);
    return () => {
      cancelAnimationFrame(frame);
      lenis.destroy();
      scroller.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    const lenis = scroller.current;
    if (lenis) {
      lenis.resize();
      lenis.scrollTo(0, { immediate: true, force: true });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [pathname]);

  return function scrollToTop() {
    if (scroller.current) scroller.current.scrollTo(0, { duration: 1.2 });
    else window.scrollTo({ top: 0, behavior: 'instant' });
  };
}

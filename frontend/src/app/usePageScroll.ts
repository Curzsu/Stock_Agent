import Lenis from 'lenis';
import { useEffect, useRef } from 'react';
import 'lenis/dist/lenis.css';
import { useMotionPreference } from './useMotionPreference';

export const INTRO_LOCK_MS = 2500;

export function usePageScroll(pathname: string, opening: boolean) {
  const scroller = useRef<Lenis | null>(null);
  const scrollLocked = useRef(opening);
  const { enabled: inertia, toggle: toggleInertia } = useMotionPreference('finex-wheel-inertia');

  useEffect(() => {
    scrollLocked.current = opening;
    if (opening) scroller.current?.stop();
    else scroller.current?.start();
  }, [opening]);

  useEffect(() => {
    if (!inertia) return;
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
  }, [inertia]);

  useEffect(() => {
    const lenis = scroller.current;
    if (lenis) {
      lenis.resize();
      lenis.scrollTo(0, { immediate: true, force: true });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [pathname]);

  function scrollToTop() {
    if (scroller.current) scroller.current.scrollTo(0, { duration: 1.2 });
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }

  return { inertia, toggleInertia, scrollToTop };
}

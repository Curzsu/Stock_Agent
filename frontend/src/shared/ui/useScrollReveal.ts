import { useLayoutEffect } from 'react';

export function useScrollReveal(node: HTMLElement | null, enabled: boolean, viewportRatio = .88) {
  useLayoutEffect(() => {
    if (!enabled || !node || !('IntersectionObserver' in window) || node.contains(document.activeElement)) return;
    const target = node;
    target.dataset.arrival = 'waiting';
    let observer: IntersectionObserver | undefined;

    function stop() {
      observer?.disconnect();
      window.removeEventListener('resize', observe);
    }

    function skipAnimation() {
      stop();
      delete target.dataset.arrival;
    }

    function observe() {
      observer?.disconnect();
      const below = document.documentElement.scrollHeight - target.getBoundingClientRect().top - window.scrollY;
      const margin = Math.min(window.innerHeight * (1 - viewportRatio), Math.max(0, below - 1));
      observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting || target.dataset.arrival !== 'waiting') return;
        target.dataset.arrival = 'shown';
        stop();
      }, { rootMargin: `0px 0px -${Math.round(margin)}px 0px` });
      observer.observe(target);
    }

    target.addEventListener('focusin', skipAnimation);
    window.addEventListener('resize', observe);
    observe();
    return () => {
      target.removeEventListener('focusin', skipAnimation);
      skipAnimation();
    };
  }, [enabled, node, viewportRatio]);
}

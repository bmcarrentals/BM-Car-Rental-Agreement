import { useEffect } from 'react';

let lockCount = 0;
let savedOverflow = '';
let savedOverscrollBehavior = '';

/**
 * Locks background page scrolling while one or more modals/drawers are open
 * and optionally triggers onEscape when the user presses Escape.
 */
export function useBodyScrollLock(active: boolean, onEscape?: () => void): void {
  useEffect(() => {
    if (!active) return;

    if (lockCount === 0) {
      savedOverflow = document.body.style.overflow;
      savedOverscrollBehavior = document.body.style.overscrollBehavior;
      document.body.style.overflow = 'hidden';
      document.body.style.overscrollBehavior = 'contain';
    }
    lockCount += 1;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onEscape) {
        onEscape();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        document.body.style.overflow = savedOverflow;
        document.body.style.overscrollBehavior = savedOverscrollBehavior;
      }
    };
  }, [active, onEscape]);
}

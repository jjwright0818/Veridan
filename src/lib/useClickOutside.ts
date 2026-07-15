'use client';

import { useEffect } from 'react';

// Fires onOutside when a mousedown lands outside ref's element. Only
// listens while active — used to auto-cancel destructive confirm states
// (delete a section/item/student) if the teacher clicks anywhere else,
// rather than requiring an explicit Cancel click.
export function useClickOutside(
  ref: React.RefObject<HTMLElement | null>,
  onOutside: () => void,
  active: boolean
) {
  useEffect(() => {
    if (!active) return;
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [active, onOutside, ref]);
}

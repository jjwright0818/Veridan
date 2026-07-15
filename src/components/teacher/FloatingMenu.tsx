'use client';

import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';

export default function FloatingMenu({
  triggerRef,
  open,
  onClose,
  children,
  yOffset = 6,
  xOffset = 0,
  align = 'left',
  autoFlip = true,
}: {
  triggerRef: React.RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  yOffset?: number;
  xOffset?: number;
  align?: 'left' | 'right';
  autoFlip?: boolean;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  } | null>(null);

  useEffect(() => {
    if (open && triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      const flipUp = autoFlip && window.innerHeight - r.bottom < 280;
      const vertical = flipUp
        ? { bottom: window.innerHeight - r.top + yOffset }
        : { top: r.bottom + yOffset };
      setPos(
        align === 'right'
          ? { ...vertical, right: window.innerWidth - r.right + xOffset }
          : { ...vertical, left: r.left + xOffset }
      );
    } else {
      setPos(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    }
    function handleScroll(e: Event) {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose();
    }
    document.addEventListener('mousedown', handleClick);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, onClose]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open || !pos || typeof document === 'undefined') return null;
  return createPortal(
    <div ref={menuRef} style={{ position: 'fixed', zIndex: 1000, ...pos }}>
      {children}
    </div>,
    document.body
  );
}

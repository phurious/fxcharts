'use client';
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, children, onClose, wide = false, className = '', heading = title }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean; className?: string; heading?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const el = dialog.current;
    const focused = document.activeElement as HTMLElement | null;
    el?.showModal();
    const cancel = (event: Event) => { event.preventDefault(); close.current(); };
    el?.addEventListener('cancel', cancel);
    return () => { el?.removeEventListener('cancel', cancel); el?.close(); focused?.focus(); };
  }, []);
  return <dialog ref={dialog} className={`modal ${wide ? 'modal-wide' : ''} ${className}`} aria-label={title} onClick={e => {
    if (e.target === dialog.current) {
      const rect = dialog.current.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose();
    }
  }}>
    <header className="modal-header"><h2>{heading}</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={20} /></button></header>
    {children}
  </dialog>;
}

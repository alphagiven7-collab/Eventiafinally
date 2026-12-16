'use client';
import { useEffect, useRef, type ReactNode } from 'react';
/** Native focus trapping where available; small fallback for older mobile browsers. */
export default function TaskDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const native = typeof el.showModal === 'function';
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key === 'Tab') {
        const focusable = [
          ...el.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
          ),
        ].filter((node) => node.getClientRects().length > 0);
        const first = focusable[0],
          last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    if (native) el.showModal();
    else {
      el.setAttribute('open', '');
      el.style.zIndex = '250';
      el.style.boxShadow = '0 0 0 100vmax rgb(0 0 0 / .5)';
      el.addEventListener('keydown', onKey);
      el.querySelector('button')?.focus();
    }
    el.style.maxHeight = CSS.supports('height', '100dvh') ? 'calc(100dvh - 24px)' : 'calc(100vh - 24px)';
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      if (native) el.close();
      else {
        el.removeAttribute('open');
        el.removeEventListener('keydown', onKey);
        trigger?.focus();
      }
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%_-_1.5rem)] max-w-xl overflow-y-auto rounded-2xl border-0 bg-white p-4 text-gray-900 shadow-xl backdrop:bg-black/50 dark:bg-gray-800 dark:text-gray-100"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer et revenir à la liste"
          className="min-h-11 min-w-11 rounded-lg border border-gray-200 px-3 text-sm dark:border-gray-600"
        >
          Fermer
        </button>
      </div>
      {children}
    </dialog>
  );
}

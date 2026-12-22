/** A table wider than its card: scrolls sideways and, only while it does, is a stop of the keyboard. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import ui from './ui.module.css';

export function ScrollBox({ children, className = ui.scroll }: { children: ReactNode; className?: string | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScrolls(el.scrollWidth > el.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className={className} tabIndex={scrolls ? 0 : undefined}>
      {children}
    </div>
  );
}

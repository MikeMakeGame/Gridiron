// Whether an element's text is cut short by its box (a line clamp, or one line with an ellipsis), so a row can show that
// there is more to open. Measured again when `text` changes and when the box changes size.
import type { RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

export function useCut<E extends HTMLElement>(text: unknown): [RefObject<E>, boolean] {
  const ref = useRef<E>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [text]);
  return [ref, cut];
}

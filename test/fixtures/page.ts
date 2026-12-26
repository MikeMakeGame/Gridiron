// The little of a browser that Preact and this site's components touch, so a test can open the real game page without a
// DOM package: a tree of elements, events that bubble, and the globals the page reads as it loads. Import it before
// anything from src/ (it sets the globals up as it is imported). Nothing is laid out: every box is a phone's width and
// zero tall, so what a test reads is markup, never looks.
import { vi } from 'vitest';

type Listener = (e: TinyEvent) => void;

class Target {
  private heard = new Map<string, Set<Listener>>();
  addEventListener(type: string, f: Listener) {
    this.heard.set(type, (this.heard.get(type) ?? new Set()).add(f));
  }
  removeEventListener(type: string, f: Listener) {
    this.heard.get(type)?.delete(f);
  }
  hear(e: TinyEvent) {
    e.currentTarget = this;
    for (const f of [...(this.heard.get(e.type) ?? [])]) f.call(this, e);
  }
}

export interface TinyEvent {
  type: string;
  target: Target;
  currentTarget: Target;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [more: string]: unknown;
}

const XHTML = 'http://www.w3.org/1999/xhtml';

export class El extends Target {
  nodeType = 1;
  parentNode: El | null = null;
  childNodes: El[] = [];
  attrs = new Map<string, string>();
  data = '';
  style: Record<string, unknown> = { setProperty: (k: string, v: string) => void (this.style[k] = v) };
  classList = { add: () => {}, remove: () => {} };
  dataset: Record<string, string> = {};
  scrollHeight = 0;
  clientHeight = 0;
  scrollWidth = 390;
  clientWidth = 390;
  value: unknown = '';
  max: unknown = '';
  open = false;
  // Preact asks an element which events it has, to spell their names.
  onclick = null;
  onkeydown = null;
  oninput = null;
  ontoggle = null;
  onpointerdown = null;
  onpointermove = null;
  onpointerup = null;
  onpointercancel = null;
  constructor(
    readonly localName: string,
    readonly namespaceURI: string = XHTML,
  ) {
    super();
  }
  get tagName() {
    return this.localName.toUpperCase();
  }
  get firstChild(): El | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): El | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  get children(): El[] {
    return this.childNodes.filter((c) => c.nodeType === 1);
  }
  get parentElement() {
    return this.parentNode;
  }
  insertBefore(el: El, before: El | null) {
    el.parentNode?.removeChild(el);
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, el);
    el.parentNode = this;
    return el;
  }
  appendChild(el: El) {
    return this.insertBefore(el, null);
  }
  removeChild(el: El) {
    this.childNodes.splice(this.childNodes.indexOf(el), 1);
    el.parentNode = null;
    return el;
  }
  setAttribute(k: string, v: unknown) {
    this.attrs.set(this.namespaceURI === XHTML ? k.toLowerCase() : k, String(v));
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  /** Tag, class and attribute parts on one element (`button.tab[aria-selected="true"]`), and lists of those. */
  matches(selector: string): boolean {
    return selector.split(',').some((one) => {
      const parts = one.trim().match(/^[a-z]+|\.[\w-]+|\[[^\]]+\]/gi) ?? [];
      if (parts.join('') !== one.trim()) throw new Error(`the test page doesn't read the selector "${selector}"`);
      return parts.every((p) => {
        if (p[0] === '.') return (this.attrs.get('class') ?? '').split(/\s+/).includes(p.slice(1));
        if (p[0] !== '[') return this.localName === p;
        const [, k, v] = p.match(/^\[([\w-]+)(?:="(.*)")?\]$/)!;
        return v == null ? this.attrs.has(k) : this.attrs.get(k) === v;
      });
    });
  }
  querySelectorAll(selector: string): El[] {
    return this.children.flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]);
  }
  querySelector(selector: string): El | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  closest(selector: string): El | null {
    return this.matches(selector) ? this : (this.parentNode?.closest(selector) ?? null);
  }
  /** What a reader reads, a space between elements. */
  get text(): string {
    return this.nodeType === 3 ? this.data : this.childNodes.map((c) => c.text).join(this.children.length ? ' ' : '').replace(/\s+/g, ' ').trim();
  }
  getBoundingClientRect() {
    return { top: 0, bottom: 0, left: 0, right: 390, width: 390, height: 0 };
  }
  focus() {
    doc.activeElement = this;
  }
}

const doc = Object.assign(new El('#document'), {
  documentElement: new El('html'),
  body: new El('body'),
  activeElement: null as El | null,
  title: '',
  visibilityState: 'visible',
  createElement: (tag: string) => new El(tag),
  createElementNS: (ns: string, tag: string) => new El(tag, ns),
  createTextNode: (data: string) => Object.assign(new El('#text'), { nodeType: 3, data: String(data) }),
});
doc.appendChild(doc.body);

class NoObserver {
  observe() {}
  disconnect() {}
}

/** Every scroll the page asked for. */
export const scrolls: { behavior?: string }[] = [];
/** Media queries that answer yes. */
export const media = new Set<string>();
const matchMedia = (q: string) => ({ matches: media.has(q), addEventListener: () => {}, removeEventListener: () => {} });

const win = Object.assign(new Target(), {
  innerWidth: 390,
  innerHeight: 844,
  scrollY: 0,
  scrollTo: () => {},
  scrollBy: (o: { behavior?: string }) => void scrolls.push(o),
  matchMedia,
  setTimeout: (f: () => void, ms?: number) => setTimeout(f, ms),
  clearTimeout: (t: number) => clearTimeout(t),
  setInterval: (f: () => void, ms?: number) => setInterval(f, ms),
  clearInterval: (t: number) => clearInterval(t),
});

const kept = new Map<string, string>();
export const place = { hash: '' };
for (const [k, v] of Object.entries({
  window: win,
  document: doc,
  location: place,
  history: { state: null, replaceState: (_s: unknown, _t: string, to?: string) => void (to && (place.hash = to)), pushState: (_s: unknown, _t: string, to: string) => void (place.hash = to) },
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
  getComputedStyle: () => ({ getPropertyValue: () => '#000', overflowX: 'visible' }),
  CSS: { escape: (s: string) => s },
  ResizeObserver: NoObserver,
  matchMedia,
  Element: El,
}))
  vi.stubGlobal(k, v);

/** An event at an element: up through its parents, then the window. */
export function fire(el: El, type: string, more: Record<string, unknown> = {}): TinyEvent {
  let on = true;
  const e = {
    type,
    target: el,
    currentTarget: el,
    button: 0,
    defaultPrevented: false,
    preventDefault: () => void (e.defaultPrevented = true),
    stopPropagation: () => void (on = false),
    ...more,
  } as unknown as TinyEvent;
  for (let at: El | null = el; at && on; at = at.parentNode) at.hear(e);
  if (on) win.hear(e);
  return e;
}

/** The page and the window themselves, for `visibilitychange` and `online`. */
export const page = { doc, win };

/** Lets a fake clock run, and the page's effects and re-renders with it. */
export const settle = (ms = 200) => vi.advanceTimersByTimeAsync(ms);

import type { PluginClientContext } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { sendReply, type SendBehavior, type SideChatFiles } from "./actions";
import { messages } from "./messages";
import { formatQuote, formatReply, formatSelection, joinParagraph, type QuoteSource } from "./format";

/*
 * The selection bar for text selected in a chat: Add to chat and Ask in side
 * chat, plus Reply and Copy while Option/Alt is held.
 *
 * Web and desktop only. iOS and Android route selection through the platform
 * menu, which a plugin cannot extend.
 *
 * The bar lives in a shadow root on `document.body`: the chat clips and
 * translates its content, and the host's global CSS would otherwise restyle the
 * bar. The reply field is the one exception. It is a light-DOM textarea slotted
 * into the shadow tree, because the host's keyboard shortcuts classify the
 * event target: a textarea reads as "editable", while anything inside a shadow
 * root reads as the shadow host, where Escape interrupts the agent and Space
 * toggles voice.
 */

// ---------------------------------------------------------------------------
// Host DOM contract (Paseo 0.21)

/** One chat transcript. Inactive tabs keep theirs mounted with `display: none`. */
const CHAT_SCROLL = '[data-testid="agent-chat-scroll"]';
/** The composer textarea. Every retained chat has one, visible or not. */
const COMPOSER = "textarea[data-composer-input]";
/** A split-view pane; its tab row names the agent whose chat it shows. */
const PANE = '[data-testid^="workspace-pane-"]';
const ACTIVE_AGENT_TAB = '[data-testid^="workspace-tab-agent_"][aria-selected="true"]';
const AGENT_TAB_PREFIX = "workspace-tab-agent_";
export const SIDE_CHAT_PREFIX = "quote-side-chat-";
/** Markdown serialization hints the host puts on rendered assistant messages. */
const CODE_BLOCK = '[data-paseo-markdown-tag="pre"]';
const CODE_SPAN = '[data-paseo-markdown-tag="code"]';
const CODE_LANGUAGE_ATTRIBUTE = "data-paseo-markdown-language";
/** Monospace surfaces such as tool output. */
const CODE_SURFACE = "[data-pmono]";

// ---------------------------------------------------------------------------
// The DOM this module uses. The plugin typechecks without the DOM library.

interface DomRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface DomEvent {
  readonly type: string;
  readonly target: DomNode | null;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

interface DomPointerEvent extends DomEvent {
  readonly pointerType?: string;
  readonly altKey?: boolean;
}

interface DomKeyboardEvent extends DomEvent {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly isComposing: boolean;
}

type DomListener = (event: DomEvent) => void;

interface DomEventTarget {
  addEventListener(type: string, listener: DomListener, capture?: boolean): void;
  removeEventListener(type: string, listener: DomListener, capture?: boolean): void;
  dispatchEvent(event: DomEvent): boolean;
}

interface DomNode extends DomEventTarget {
  readonly nodeType: number;
  readonly parentElement: DomElement | null;
  readonly isConnected: boolean;
}

interface DomStyle {
  setProperty(name: string, value: string, priority?: string): void;
  readonly color: string;
  readonly backgroundColor: string;
  readonly fontFamily: string;
}

interface DomElement extends DomNode {
  readonly style: DomStyle;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
  textContent: string | null;
  innerHTML: string;
  hidden: boolean;
  closest(selector: string): DomElement | null;
  matches(selector: string): boolean;
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild<Child extends DomNode>(child: Child): Child;
  contains(node: DomNode | null): boolean;
  remove(): void;
  getClientRects(): ArrayLike<DomRect>;
  getBoundingClientRect(): DomRect;
  attachShadow(init: { mode: "open" }): DomShadowRoot;
  focus(options?: { preventScroll?: boolean }): void;
}

interface DomButton extends DomElement {
  disabled: boolean;
}

interface DomShadowRoot {
  innerHTML: string;
  querySelector(selector: string): DomElement | null;
}

interface DomTextArea extends DomElement {
  value: string;
  placeholder: string;
  rows: number;
  readOnly: boolean;
  disabled: boolean;
  scrollTop: number;
  readonly scrollHeight: number;
  setSelectionRange(start: number, end: number): void;
}

interface DomRange {
  readonly startContainer: DomNode;
  readonly endContainer: DomNode;
  readonly commonAncestorContainer: DomNode;
  getClientRects(): ArrayLike<DomRect>;
  getBoundingClientRect(): DomRect;
}

interface DomSelection {
  removeAllRanges(): void;
  readonly isCollapsed: boolean;
  readonly rangeCount: number;
  getRangeAt(index: number): DomRange;
  toString(): string;
}

interface DomDataTransfer {
  getData(format: string): string;
}

declare const window: DomEventTarget & {
  readonly innerWidth: number;
  readonly innerHeight: number;
  getSelection(): DomSelection | null;
  getComputedStyle(element: DomElement): DomStyle;
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(handle: number): void;
};
declare const document: DomEventTarget & {
  readonly body: DomElement;
  createElement(tag: "div"): DomElement;
  createElement(tag: "textarea"): DomTextArea;
  createElement(tag: "input"): DomElement & { files: ArrayLike<File> | null; click(): void };
  execCommand(command: "insertText", showUi: boolean, value: string): boolean;
};
declare const Event: new (type: string, init?: { bubbles?: boolean }) => DomEvent;
declare const DataTransfer: new () => DomDataTransfer;
declare const ClipboardEvent: new (
  type: string,
  init: { bubbles: boolean; cancelable: boolean; clipboardData: DomDataTransfer },
) => DomEvent;

declare const localStorage: { getItem(key: string): string | null };
declare const navigator: { readonly userAgent: string };

const ELEMENT_NODE = 1;

/** Where the app keeps Settings; the legacy key predates the current one. */
const APP_SETTINGS_KEYS = ["@paseo:app-settings", "@paseo:settings"];

/** Settings → Sending → Default send, as the composer reads it. */
function readSendBehavior(): SendBehavior {
  for (const key of APP_SETTINGS_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      const value = (JSON.parse(raw) as { sendBehavior?: unknown }).sendBehavior;
      return value === "interrupt" || value === "queue" ? value : "steer";
    } catch {
      // Unreadable settings fall through to the app's own default.
    }
  }
  return "steer";
}

/** Only called on the web, where `navigator` exists. */
function modKey(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
}

// ---------------------------------------------------------------------------
// Reading a selection

interface Snapshot {
  source: QuoteSource;
  /** Rendered text, for the preview. */
  preview: string;
  /** The first line of the selection still on screen, clipped to the transcript. */
  first: DomRect;
  last: DomRect;
  /** False once the whole selection has scrolled out of the transcript. */
  visible: boolean;
  /** Top edge of the transcript's visible area. */
  viewportTop: number;
  /** Where the selection's text is taken from; supplies the popup colors. */
  anchor: DomElement;
  composer: DomTextArea | null;
  agentId: string | null;
}

function elementOf(node: DomNode | null): DomElement | null {
  if (!node) return null;
  return node.nodeType === ELEMENT_NODE ? (node as DomElement) : node.parentElement;
}

/**
 * The live selection, or null unless it is non-empty and both of its ends sit
 * in the same chat transcript.
 */
function readSnapshot(ignore: DomElement): Snapshot | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const preview = selection.toString().trim();
  if (!preview) return null;

  const range = selection.getRangeAt(0);
  const start = elementOf(range.startContainer);
  const end = elementOf(range.endContainer);
  if (!start || !end || ignore.contains(start)) return null;
  const transcript = start.closest(CHAT_SCROLL);
  if (!transcript || end.closest(CHAT_SCROLL) !== transcript) return null;

  const rects = Array.from(range.getClientRects());
  if (rects.length === 0) rects.push(range.getBoundingClientRect());
  if (rects[0]!.width === 0 && rects[0]!.height === 0) return null;
  const view = transcript.getBoundingClientRect();
  const viewportTop = Math.max(0, view.top);
  const viewportBottom = Math.min(window.innerHeight, view.bottom);
  const shown = rects.find((rect) => rect.width > 0 && rect.bottom > viewportTop && rect.top < viewportBottom);
  const first = shown
    ? { ...rectOf(shown), top: Math.max(shown.top, viewportTop), bottom: Math.min(shown.bottom, viewportBottom) }
    : rects[0]!;

  const embedded = transcript.closest(`[data-testid^="${SIDE_CHAT_PREFIX}"]`);
  const composer = embedded ? embedded.querySelector(COMPOSER) : nearestUnique(transcript, COMPOSER);
  return {
    source: readSource(selection, range, start),
    preview,
    first,
    last: rects[rects.length - 1]!,
    visible: Boolean(shown),
    viewportTop,
    anchor: start,
    composer: usableComposer(composer as DomTextArea | null),
    agentId: embedded
      ? embedded.getAttribute("data-testid")?.slice(SIDE_CHAT_PREFIX.length) || null
      : agentIdOf(nearestUnique(transcript, ACTIVE_AGENT_TAB)),
  };
}

function rectOf({ left, top, right, bottom, width, height }: DomRect): DomRect {
  return { left, top, right, bottom, width, height };
}

/**
 * The first visible match walking up from `from`, stopping at its pane. Two
 * visible matches at the same level mean two chats share it: no answer beats a
 * wrong one.
 */
function nearestUnique(from: DomElement, selector: string): DomElement | null {
  for (let node = from.parentElement; node; node = node.parentElement) {
    const visible = Array.from(node.querySelectorAll(selector)).filter(isVisible);
    if (visible.length === 1) return visible[0]!;
    if (visible.length > 1 || node.matches(PANE)) return null;
  }
  return null;
}

function isVisible(element: DomElement): boolean {
  return element.getClientRects().length > 0;
}

function usableComposer(input: DomTextArea | null): DomTextArea | null {
  return input && !input.readOnly && !input.disabled ? input : null;
}

function agentIdOf(tab: DomElement | null): string | null {
  const testId = tab?.getAttribute("data-testid");
  return testId?.startsWith(AGENT_TAB_PREFIX) ? testId.slice(AGENT_TAB_PREFIX.length) || null : null;
}

function readSource(selection: DomSelection, range: DomRange, start: DomElement): QuoteSource {
  const common = elementOf(range.commonAncestorContainer);
  const block = common?.closest(CODE_BLOCK) ?? null;
  const inCode = Boolean(block || common?.closest(CODE_SPAN) || common?.closest(CODE_SURFACE));
  const code = inCode ? { language: block?.getAttribute(CODE_LANGUAGE_ATTRIBUTE) ?? null } : null;
  return { text: hostMarkdown(start) ?? selection.toString(), code };
}

/**
 * The selection as Markdown, from the host's own copy handler.
 *
 * Assistant messages carry a copy handler that turns the selection back into
 * Markdown: lists, tables, emphasis, and fences survive. A synthetic copy event
 * with a private DataTransfer runs that handler without touching the system
 * clipboard. Selections the handler does not own come back null.
 */
function hostMarkdown(target: DomElement): string | null {
  if (typeof ClipboardEvent === "undefined" || typeof DataTransfer === "undefined") return null;
  try {
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData });
    target.dispatchEvent(event);
    if (!event.defaultPrevented) return null;
    const text = clipboardData.getData("text/plain");
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Writing into the composer

/**
 * Appends `snippet` as a new paragraph, leaves the caret after it, and reports
 * whether the composer took it.
 *
 * `insertText` goes through the browser's editing path, so the host's change
 * handler sees a real edit and the step is one undo. The native value setter
 * plus a bubbling `input` event is the fallback; a value check guards both.
 */
function appendToComposer(input: DomTextArea, snippet: string): boolean {
  if (!input.isConnected) return false;
  const before = input.value;
  const insert = joinParagraph(before, snippet);
  const next = before + insert;

  input.focus({ preventScroll: true });
  input.setSelectionRange(before.length, before.length);
  document.execCommand?.("insertText", false, insert);
  let landed = input.value === next;
  if (!landed && input.value === before) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    setter?.call(input, next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    landed = input.value === next;
  }
  if (!landed) return false;
  input.setSelectionRange(next.length, next.length);
  input.scrollTop = input.scrollHeight;
  return true;
}

// ---------------------------------------------------------------------------
// Colors, read from the chat itself so the bar follows every theme

type Rgba = [number, number, number, number];

function parseColor(value: string): Rgba | null {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}

function css([r, g, b]: Rgba, alpha = 1): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;
}

function mix(a: Rgba, b: Rgba, amount: number): Rgba {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
    1,
  ];
}

function luminance([r, g, b]: Rgba): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function applyPalette(host: DomElement, anchor: DomElement): void {
  const style = window.getComputedStyle(anchor);
  const foreground = parseColor(style.color) ?? [220, 220, 220, 1];
  let background: Rgba | null = null;
  for (let node: DomElement | null = anchor; node && !background; node = node.parentElement) {
    const color = parseColor(window.getComputedStyle(node).backgroundColor);
    if (color && color[3] > 0.95) background = color;
  }
  background ??= luminance(foreground) > 0.5 ? [24, 24, 27, 1] : [250, 250, 250, 1];
  const dark = luminance(background) < 0.5;
  // Codex's popup surface: the page color in light themes, a raised one in dark.
  const surface = dark ? mix(background, foreground, 0.07) : background;

  const tokens: Array<[string, string]> = [
    ["--pq-fg", css(foreground)],
    ["--pq-muted", css(foreground, 0.62)],
    ["--pq-faint", css(foreground, 0.42)],
    ["--pq-border", css(foreground, dark ? 0.16 : 0.14)],
    ["--pq-edge", css(foreground, dark ? 0.08 : 0.056)],
    ["--pq-divider", css(foreground, dark ? 0.12 : 0.08)],
    ["--pq-hover", css(foreground, dark ? 0.12 : 0.08)],
    ["--pq-active", css(foreground, dark ? 0.16 : 0.12)],
    ["--pq-bg", css(surface)],
    ["--pq-field", css(background)],
    ["--pq-primary-fg", css(background)],
    ["--pq-danger", dark ? "#f87171" : "#dc2626"],
    ["--pq-shadow", dark ? "0 4px 12px -2px rgba(0, 0, 0, 0.45)" : "0 4px 8px -2px rgba(0, 0, 0, 0.1)"],
    ["--pq-font", '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'],
  ];
  for (const [name, value] of tokens) host.style.setProperty(name, value);
}

// ---------------------------------------------------------------------------
// The bar and the reply card

/*
 * The bar follows the Codex selection popup: a segmented row of text-only
 * actions, 28px tall, 13px regular text, hairline dividers, a 10px radius, and
 * a soft shadow.
 */
const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; }
.panel {
  font-family: var(--pq-font);
  font-size: 13px;
  line-height: 18px;
  color: var(--pq-fg);
  background: var(--pq-bg);
  border: 1px solid var(--pq-edge);
  border-radius: 10px;
  box-shadow: var(--pq-shadow);
  user-select: none;
  -webkit-user-select: none;
}
.bar {
  display: flex;
  width: max-content;
  max-width: calc(100vw - 18px);
  overflow: hidden;
  border-radius: 9px;
  -webkit-font-smoothing: antialiased;
}
.bar button { height: 28px; padding: 0 7px; border-radius: 0; font-weight: 430; }
.bar button + button { border-left: 1px solid var(--pq-divider); }
.bar button:focus-visible { outline: 1px solid var(--pq-muted); outline-offset: -1px; }
.bar button:active:not(:disabled) { background: var(--pq-active); }
.bar button:disabled { opacity: 1; color: var(--pq-faint); }
.note {
  width: 0;
  min-width: 100%;
  padding: 5px 8px;
  border-top: 1px solid var(--pq-divider);
  color: var(--pq-danger);
  font-size: 12px;
  line-height: 16px;
  overflow-wrap: anywhere;
}
.note:empty { display: none; }
.card { display: none; flex-direction: column; gap: 8px; padding: 10px; width: min(440px, calc(100vw - 16px)); }
.panel[data-mode="card"] .bar, .panel[data-mode="card"] .note { display: none; }
.panel[data-mode="card"] .card { display: flex; }
button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  margin: 0;
  padding: 5px 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
button:hover:not(:disabled) { background: var(--pq-hover); }
button:disabled { opacity: 0.4; cursor: default; }
button[hidden] { display: none; }
.quote {
  max-height: 54px;
  overflow: hidden;
  padding-left: 9px;
  border-left: 2px solid var(--pq-border);
  color: var(--pq-muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
}
.footer { display: flex; align-items: center; gap: 6px; }
.hint { flex: 1 1 auto; min-width: 0; color: var(--pq-faint); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.error { flex: 1 1 auto; min-width: 0; color: var(--pq-danger); font-size: 12px; overflow-wrap: anywhere; }
.error:empty { display: none; }
.error:not(:empty) + .hint { display: none; }
.primary { background: var(--pq-fg); color: var(--pq-primary-fg); }
.primary:hover:not(:disabled) { background: var(--pq-fg); opacity: 0.88; }
`;

const MARKUP = `
<style>${STYLE}</style>
<div class="panel" data-mode="bar">
  <div class="bar" role="toolbar">
    <button data-action="quote"></button>
    <button data-action="side"></button>
    <button data-action="reply" hidden></button>
    <button data-action="copy" hidden></button>
  </div>
  <div class="note" role="alert"></div>
  <div class="card">
    <div class="quote"></div>
    <slot name="input"></slot>
    <div class="footer">
      <span class="error" role="alert"></span>
      <span class="hint"></span>
      <button data-action="cancel"></button>
      <button data-action="add"></button>
      <button data-action="send" class="primary"></button>
    </div>
  </div>
</div>
`;

type Mode = "hidden" | "bar" | "reply";

const GAP = 8;

export function pickDraftFiles(onPick: (files: File[]) => void) {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const picker = document.createElement("input");
  picker.setAttribute("type", "file");
  picker.setAttribute("multiple", "");
  picker.setAttribute("accept", "image/png,image/jpeg,image/webp,image/gif,text/*,.md,.json,.yaml,.yml,.ts,.tsx,.js,.jsx,.py,.sh,.log");
  picker.addEventListener("change", () => onPick(Array.from(picker.files ?? [])));
  picker.click();
}

export function validDraftFiles(files: File[]): boolean {
  if (Platform.OS !== "web" || files.reduce((sum, file) => sum + file.size, 0) > 8 * 1024 * 1024) return false;
  return files.every((file) => {
    if (file.type.startsWith("image/")) return /^image\/(png|jpeg|webp|gif)$/.test(file.type);
    return file.size <= 256 * 1024 && (file.type.startsWith("text/") || /\.(txt|md|json|ya?ml|tsx?|jsx?|py|sh|log)$/i.test(file.name));
  });
}

export async function readDraftFiles(files: File[]): Promise<SideChatFiles | undefined> {
  if (Platform.OS !== "web" || !files.length) return undefined;
  const result: SideChatFiles = { images: [], attachments: [] };
  for (const file of files) {
    const image = file.type.startsWith("image/");
    const content = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reader.onabort = () => reject(reader.error ?? new Error(file.name));
      if (image) reader.readAsDataURL(file);
      else reader.readAsText(file);
    });
    if (image) result.images.push({ mimeType: file.type, data: content.slice(content.indexOf(",") + 1) });
    else result.attachments.push({ type: "text", mimeType: "text/plain", title: file.name, text: content });
  }
  return result;
}

export function listenForMenuDismiss(controlsId: string, dismiss: () => void): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined") return () => {};
  const onPointerDown: DomListener = (event) => {
    const controls = elementOf(event.target)?.closest('[data-testid^="side-chat-controls-"]');
    if (controls?.getAttribute("data-testid") !== controlsId) dismiss();
  };
  const onKeyDown: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  };
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("pointerdown", onPointerDown, true);
  return () => {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("pointerdown", onPointerDown, true);
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/*
 * Paseo evaluates this bundle once per installation, and the plugin is installed
 * per daemon. With several daemons every installation would add its own bar, the
 * topmost one would take every click, and Reply and Side chat would go to its
 * daemon even when another daemon owns the agent (`Agent not found`). So all
 * installations share one registry on the page: one bar, and every action that
 * talks to a daemon goes to the installation whose daemon owns the agent.
 */
type OpenDraft = (workspaceId: string, agentId: string, quote: string) => void;

interface QuoteRegistry {
  readonly openDraft: Map<PluginClientContext, OpenDraft>;
  readonly clients: PluginClientContext[];
  readonly owners: Map<string, PluginClientContext>;
  dispose: (() => void) | null;
}

const REGISTRY_KEY = "__paseoQuoteCodexStyle";
const PROBE_TIMEOUT_MS = 15_000;

function registry(): QuoteRegistry {
  const scope = globalThis as unknown as Record<string, QuoteRegistry | undefined>;
  return (scope[REGISTRY_KEY] ??= { clients: [], openDraft: new Map(), owners: new Map(), dispose: null });
}

/** The first daemon that resolves the agent; `null` when none does. */
function probeOwner(
  clients: readonly PluginClientContext[],
  agentId: string,
): Promise<PluginClientContext | null> {
  return new Promise((resolve) => {
    let left = clients.length;
    if (left === 0) resolve(null);
    // An unreachable daemon must not keep the card busy forever.
    window.setTimeout(() => resolve(null), PROBE_TIMEOUT_MS);
    for (const candidate of clients) {
      candidate.paseo.agents
        .ref(agentId)
        .refresh()
        .then(
          (result) => {
            if (result?.agent) resolve(candidate);
          },
          () => {
            // A daemon that cannot resolve the agent does not own it.
          },
        )
        .finally(() => {
          if (--left === 0) resolve(null);
        });
    }
  });
}

/** The installation whose daemon owns `agentId`. */
async function findOwner(
  state: QuoteRegistry,
  agentId: string,
  notFound: string,
): Promise<PluginClientContext> {
  const { clients, owners } = state;
  const cached = owners.get(agentId);
  if (cached && clients.includes(cached)) return cached;
  // The bar is drawn over every chat on the page, including chats on hosts that
  // do not have the plugin. Such an agent has no owner here, even with one client.
  const owner =
    clients.find((candidate) => candidate.paseo.agents.ref(agentId).current()) ??
    (await probeOwner([...clients], agentId));
  if (!owner) throw new Error(notFound);
  owners.set(agentId, owner);
  return owner;
}

/** Installs the selection bar. Returns cleanup; a no-op off the web. */
export function installSelectionBar(client: PluginClientContext, openDraft: OpenDraft): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined") return () => {};

  const state = registry();
  state.clients.push(client);
  state.openDraft.set(client, openDraft);
  state.dispose ??= createSelectionBar(state);

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    state.openDraft.delete(client);
    const index = state.clients.indexOf(client);
    if (index >= 0) state.clients.splice(index, 1);
    for (const [agentId, owner] of state.owners) {
      if (owner === client) state.owners.delete(agentId);
    }
    if (state.clients.length === 0) {
      state.dispose?.();
      state.dispose = null;
    }
  };
}

/** The one bar on the page, shared by every installation in `state`. */
function createSelectionBar(state: QuoteRegistry): () => void {
  const host = document.createElement("div");
  host.setAttribute("data-paseo-quote", "");
  for (const [property, value] of [
    ["position", "fixed"],
    ["top", "0"],
    ["left", "0"],
    ["z-index", "2147483000"],
    ["display", "none"],
    ["margin", "0"],
    ["padding", "0"],
  ] as const) {
    host.style.setProperty(property, value, "important");
  }
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = MARKUP;
  const panel = shadow.querySelector(".panel")!;
  const quotePreview = shadow.querySelector(".quote")!;
  const hint = shadow.querySelector(".hint")!;
  const error = shadow.querySelector(".card .error")!;
  const barError = shadow.querySelector(".note")!;
  const button = (action: string) =>
    shadow.querySelector(`[data-action="${action}"]`) as DomButton;

  const t = (
    key: keyof typeof messages.resources.en,
    args?: { mod: string },
  ): string => state.clients[0]!.i18n.t(messages, key, args ? { mod: args.mod } : undefined);

  const renderTexts = () => {
    shadow.querySelector(".bar")?.setAttribute("aria-label", t("ariaSelection"));
    button("quote").textContent = t("addToChat");
    button("side").textContent = t("sideChat");
    button("reply").textContent = t("reply");
    button("reply").setAttribute("title", t("replyTitle"));
    button("copy").textContent = t("copyShort");
    button("copy").setAttribute("title", t("copy"));
    button("cancel").textContent = t("cancel");
    button("add").textContent = t("addToChat");
    button("send").textContent = t("send");
  };

  renderTexts();

  const field = document.createElement("textarea");
  field.setAttribute("slot", "input");
  field.setAttribute("spellcheck", "true");
  field.rows = 3;
  for (const [property, value] of [
    ["all", "unset"],
    ["display", "block"],
    ["box-sizing", "border-box"],
    ["width", "100%"],
    ["min-height", "62px"],
    ["max-height", "220px"],
    ["padding", "8px 10px"],
    ["border", "1px solid var(--pq-border)"],
    ["border-radius", "8px"],
    ["background", "var(--pq-field)"],
    ["color", "var(--pq-fg)"],
    ["font-family", "var(--pq-font)"],
    ["font-size", "13px"],
    ["line-height", "19px"],
    ["white-space", "pre-wrap"],
    ["overflow-wrap", "anywhere"],
    ["overflow-y", "auto"],
    ["resize", "vertical"],
    ["user-select", "text"],
    ["-webkit-user-select", "text"],
    ["cursor", "text"],
  ] as const) {
    field.style.setProperty(property, value, "important");
  }
  host.appendChild(field);
  document.body.appendChild(host);

  let mode: Mode = "hidden";
  let snapshot: Snapshot | null = null;
  let busy = false;
  let alt = false;
  let pending = 0;
  let flashTimer = 0;
  let touchTranscript: DomElement | null = null;

  const moveTo = (left: number, top: number) => {
    host.style.setProperty("left", `${Math.round(left)}px`, "important");
    host.style.setProperty("top", `${Math.round(top)}px`, "important");
  };

  /**
   * Centered over the first visible line, a gap above it. Like Codex, the bar
   * never drops below the selection: with no room above it stays pinned under
   * the transcript's top edge.
   */
  const placeBar = (next: Snapshot) => {
    const width = panel.offsetWidth;
    const { first, viewportTop } = next;
    moveTo(
      clamp(first.left + first.width / 2 - width / 2, GAP, window.innerWidth - width - GAP),
      Math.max(first.top - GAP - panel.offsetHeight, viewportTop + GAP),
    );
  };

  /** Under the selection's last line, or above it when there is no room below. */
  const placeCard = (anchor: DomRect) => {
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const above = anchor.top - height - GAP;
    const below = anchor.bottom + GAP;
    const top = below + height <= window.innerHeight - GAP || above < GAP ? below : above;
    moveTo(
      clamp(anchor.left + anchor.width / 2 - width / 2, GAP, window.innerWidth - width - GAP),
      clamp(top, GAP, window.innerHeight - height - GAP),
    );
  };

  const setError = (message: string) => {
    error.textContent = message;
    barError.textContent = message;
    if (mode === "bar" && snapshot?.visible) placeBar(snapshot);
  };

  /** Reply and Copy join the bar while Option/Alt is held. */
  const setAlt = (value: boolean) => {
    if (alt === value) return;
    alt = value;
    button("reply").hidden = !value;
    button("copy").hidden = !value;
    if (mode === "bar" && snapshot?.visible) placeBar(snapshot);
  };

  const setBusy = (value: boolean) => {
    busy = value;
    field.readOnly = value;
    for (const action of ["add", "send", "cancel"]) {
      button(action).disabled = value;
    }
  };

  const hide = () => {
    window.clearTimeout(flashTimer);
    mode = "hidden";
    snapshot = null;
    setBusy(false);
    field.value = "";
    setError("");
    panel.setAttribute("data-mode", "bar");
    host.style.setProperty("display", "none", "important");
  };

  const showBar = (next: Snapshot) => {
    setError("");
    snapshot = next;
    mode = "bar";
    panel.setAttribute("data-mode", "bar");
    renderTexts();
    button("quote").disabled = !next.composer && !next.agentId;
    button("reply").disabled = !next.composer && !next.agentId;
    button("side").disabled = !next.agentId;
    applyPalette(host, next.anchor);
    host.style.setProperty("display", next.visible ? "block" : "none", "important");
    if (next.visible) placeBar(next);
  };

  const openCard = () => {
    if (!snapshot) return;
    mode = "reply";
    panel.setAttribute("data-mode", "card");
    quotePreview.textContent = snapshot.preview;
    setError("");
    field.value = "";
    const canSend = Boolean(snapshot.agentId);
    const canAdd = Boolean(snapshot.composer);
    button("add").hidden = !canAdd;
    button("send").hidden = !canSend;
    field.placeholder = t("replyPlaceholder");
    hint.textContent = canSend && canAdd
      ? t("hintSendAndAdd", { mod: modKey() })
      : canSend ? t("hintSend") : t("hintAdd");
    placeCard(snapshot.last);
    field.focus({ preventScroll: true });
  };

  const quote = () => {
    const current = snapshot;
    if (!current) return;
    void run(async () => {
      const snippet = `${formatQuote(current.source)}\n\n`;
      if (current.composer && appendToComposer(current.composer, snippet)) return;
      const agentId = current.agentId;
      if (!agentId) throw new Error(t("errorMessageBox"));
      const owner = await findOwner(state, agentId, t("agentNotFound"));
      const composer = owner.composers({ agentId })[0];
      if (!composer) throw new Error(t("errorMessageBox"));
      const text = composer.prompt + joinParagraph(composer.prompt, snippet);
      composer.setPrompt(text);
      await composer.focus({ selection: { start: text.length, end: text.length } });
    });
  };

  const copy = () => {
    if (!snapshot) return;
    const target = button("copy");
    void copyText(snapshot.source.text.trim()).then(() => {
      target.textContent = t("copied");
      window.clearTimeout(flashTimer);
      flashTimer = window.setTimeout(hide, 700);
    });
  };

  const addReply = () => {
    if (!snapshot?.composer || busy) return;
    if (appendToComposer(snapshot.composer, formatReply(snapshot.source, field.value))) {
      hide();
    } else {
      setError(t("errorMessageBox"));
    }
  };

  /** Runs `work`, then closes; a returned note stays on screen for a moment first. */
  const run = async (work: () => Promise<string | void>) => {
    if (busy) return;
    const original = snapshot;
    setBusy(true);
    setError("");
    try {
      const note = await work();
      if (snapshot !== original) return;
      if (!note) {
        hide();
        return;
      }
      hint.textContent = note;
      window.clearTimeout(flashTimer);
      flashTimer = window.setTimeout(hide, 1400);
    } catch (cause) {
      if (snapshot !== original) return;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : String(cause));
      if (mode === "reply") field.focus({ preventScroll: true });
    }
  };

  const send = () => {
    const current = snapshot;
    if (!current?.agentId || !field.value.trim()) return;
    const agentId = current.agentId;
    const text = formatReply(current.source, field.value);
    void run(async () => {
      const owner = await findOwner(state, agentId, t("agentNotFound"));
      const outcome = await sendReply(owner, agentId, text, readSendBehavior());
      return outcome === "queued" ? t("queuedNote") : undefined;
    });
  };

  const askSide = () => {
    const current = snapshot;
    if (!current?.agentId) return;
    const agentId = current.agentId;
    void run(async () => {
      const owner = await findOwner(state, agentId, t("agentNotFound"));
      const parent = owner.paseo.agents.ref(agentId);
      const agent = parent.current() ?? (await parent.refresh())?.agent;
      const openDraft = state.openDraft.get(owner);
      if (!agent || !openDraft) throw new Error(t("mainChatUnavailable"));
      if (!agent.workspaceId) throw new Error(t("mainChatNoWorkspace"));
      if (snapshot !== current) return;
      openDraft(agent.workspaceId, agentId, formatSelection(current.source));
      window.getSelection()?.removeAllRanges();
    });
  };

  const actions: Record<string, () => void> = {
    quote,
    reply: openCard,
    side: askSide,
    copy,
    cancel: hide,
    add: addReply,
    send,
  };

  // A press inside the panel must not move the caret, or the page selection is
  // gone by the time the click lands. The slotted field is exempt: it needs focus.
  const onPanelPointerDown: DomListener = (event) => {
    if (event.target !== field) event.preventDefault();
  };
  const onPanelClick: DomListener = (event) => {
    const target = elementOf(event.target)?.closest("button[data-action]") as DomButton | null;
    const action = target?.getAttribute("data-action");
    if (!busy && action && !target!.disabled) actions[action]?.();
  };
  // On the panel, inside the shadow tree: a listener on the host would only ever
  // see the host as the target.
  panel.addEventListener("mousedown", onPanelPointerDown);
  panel.addEventListener("click", onPanelClick);

  const onFieldKeyDown: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      hide();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Enter is the highlighted action, Send; the modifier defers into the composer.
    const defer = event.ctrlKey || event.metaKey;
    if (snapshot?.agentId && (!defer || !snapshot.composer)) {
      send();
    } else {
      addReply();
    }
  };
  field.addEventListener("keydown", onFieldKeyDown);

  const sync = () => {
    pending = 0;
    if (mode === "reply" || busy) return;
    const next = readSnapshot(host);
    if (next) showBar(next);
    else if (mode === "bar") hide();
  };
  const schedule = () => {
    if (pending === 0) pending = window.setTimeout(sync, 0);
  };

  const inside = (event: DomEvent) => event.target !== null && host.contains(event.target);

  const onPointerDown: DomListener = (event) => {
    if (inside(event)) return;
    touchTranscript =
      (event as DomPointerEvent).pointerType === "touch"
        ? elementOf(event.target)?.closest(CHAT_SCROLL) ?? null
        : null;
    if (mode === "hidden") return;
    // An unsent reply survives a stray click; Escape or Cancel discards it.
    if (mode === "reply" && field.value.trim()) return;
    hide();
  };
  const onPointerUp: DomListener = (event) => {
    setAlt(Boolean((event as DomPointerEvent).altKey));
    if (!inside(event)) schedule();
  };
  const onKeyDown: DomListener = (raw) => setAlt(Boolean((raw as DomKeyboardEvent).altKey));
  const onKeyUp: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    setAlt(Boolean(event.altKey));
    if (event.shiftKey && !inside(event)) schedule();
  };
  const onBlur: DomListener = () => setAlt(false);
  const onSelectionChange: DomListener = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      if (mode === "bar") hide();
      return;
    }
    // A long press or a selection handle may update the range after pointerup,
    // or after the browser cancels the pointer. Mouse selection still waits for release.
    if (
      touchTranscript && selection.rangeCount === 1 &&
      elementOf(selection.getRangeAt(0).startContainer)?.closest(CHAT_SCROLL) === touchTranscript
    ) schedule();
  };
  const onContextMenu: DomListener = (event) => {
    if ((mode !== "hidden" && mode !== "bar") || event.defaultPrevented || inside(event)) return;
    const target = elementOf(event.target);
    const transcript = target?.closest(CHAT_SCROLL);
    if (!transcript || transcript !== touchTranscript) return;
    const pointerType = (event as DomPointerEvent).pointerType;
    if (pointerType && pointerType !== "touch") return;
    if (target?.closest('a, button, input, textarea, [contenteditable="true"]')) return;
    const next = readSnapshot(host);
    // Preserve the default menu if the gesture has not produced a usable selection.
    if (!next?.composer || next.anchor.closest(CHAT_SCROLL) !== transcript) return;
    event.preventDefault();
    showBar(next);
  };
  const onViewportChange: DomListener = () => {
    if (mode === "bar") schedule();
  };

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerup", onPointerUp, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", onBlur);
  document.addEventListener("selectionchange", onSelectionChange);
  document.addEventListener("contextmenu", onContextMenu, true);
  window.addEventListener("scroll", onViewportChange, true);
  window.addEventListener("resize", onViewportChange);

  return () => {
    window.clearTimeout(pending);
    window.clearTimeout(flashTimer);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerup", onPointerUp, true);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("selectionchange", onSelectionChange);
    document.removeEventListener("contextmenu", onContextMenu, true);
    window.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange);
    panel.removeEventListener("mousedown", onPanelPointerDown);
    panel.removeEventListener("click", onPanelClick);
    field.removeEventListener("keydown", onFieldKeyDown);
    host.remove();
  };
}

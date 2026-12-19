# Paseo Quote — Codex Style

Select text in a Paseo chat and choose **Add to chat** or **Ask in side chat**.
The first action keeps you in the current conversation. The second opens a separate draft on the right.

The bar follows the Codex selection popup: two text-only actions, centered above the first
visible line of the selection. Hold **Option** (Alt) while the bar is showing to add **Reply** and
**Copy**.

This independent plugin is based on [Quote for Paseo](https://github.com/keefeere/paseo-quote)
by Chechulin Serhii, distributed under the [MIT license](LICENSE).

### Add to chat

Puts the selection into this chat's message box as a `> quote` and leaves the cursor under it.
Type your answer, select the next paragraph, quote again, and send everything as one message. The
quote always lands in the chat it came from, even with several tabs or split panes.

### Reply

Hold **Option** (Alt) and choose **Reply**. It opens a field right at the selection, like
Claude's "Reply". **Enter** sends the quote and your reply at once; **Ctrl/⌘+Enter** adds them to
the message box instead. While the agent is running, Enter follows **Settings → Default send**
(interrupt, steer, or queue), as the message box does.

### Side chat

**Ask in side chat** opens a draft on the right. Select more passages in the same chat to add
them to the draft without losing your question. Hover the selection count to read the selected
text, click it to list the passages as Markdown and remove individual ones, or use the × next to
the count to clear all of them.
Nothing is sent and no agent is created until you send a question.

The draft inherits the main chat's provider, model, reasoning effort, and permission mode.
Open the model control to browse Paseo's enabled, available harnesses or search across them
by provider, model label, or model ID. Pick a model to apply the change; browsing alone
does not change the draft. Narrow panels show provider icons instead of full names.
Within a harness, switching models keeps a supported reasoning level. Switching to a different
harness uses its own permission and reasoning defaults. Use the brain and permission controls
to adjust them for the side chat only. The main chat is unchanged.

Sending starts the side chat the way Codex does, as far as a plugin can:

- **Context.** The side chat receives the main chat's history: what you and the agent said, and
  each tool call as one line (`[Shell] npm test`). It is attached ahead of your message in the
  format Paseo's own fork uses, up to 100,000 characters; beyond that the oldest part is dropped.
- **Instructions.** The side chat is told it is a side conversation: the history is reference
  only, it must not carry on the main chat's tasks or start sub-agents, and it may read and
  search but changes nothing unless you ask for the change there.
- **Message.** Your selections and question go in Codex's layout:

  ```text
  # Selected text:

  ## Selection 1
  <first passage>

  ## My request:
  <your question>
  ```

Use **+** for images (PNG, JPEG, WebP, GIF) or text files. Attachments are held in memory
until you send (8 MB total, 256 KB per text file); reattach them if you reload the app.
Sending starts a child agent with the selected settings.
The same panel switches to Paseo's native chat, including streaming Markdown, tool calls,
permission requests, and the regular composer. **Open as tab** opens that conversation in a
regular chat tab. Selecting another passage in the main chat starts a fresh draft.

### Copy

Hold **Option** (Alt) and choose **Copy**. It copies the selection as Markdown: lists, tables,
emphasis, and code fences survive.

Quotes of assistant messages keep their Markdown. Multi-line code becomes a fenced block rather
than a quote.

## Languages

The selection bar and side chat follow the app language: English, Ukrainian, or Chinese
(`en`, `uk`, `zh`), with other languages falling back to English.

## Install

Requires Paseo 0.21.1 or later. Enable plugins under **Settings → Plugins**.

Paseo installs plugins per host. Install this one on every host whose chats you want to use it
in: on a chat that runs on a host without it, **Add to chat** still works, while **Reply** and
**Ask in side chat** tell you to install it there.

If the original `quote` plugin is enabled, disable it first to avoid duplicate selection bars.
From the root of this checkout, run:

```bash
paseo plugin install "$PWD"
paseo plugin ls quote-codex-style
```

Plugins are trusted code. This one runs only in the app: it reads the chat you select from and
writes into its message box. It has no daemon-side code.

## Keys

| Where        | Key                  | Effect                                        |
| ------------ | -------------------- | --------------------------------------------- |
| Reply field  | Enter                | Send the quote and reply                      |
| Reply field  | Ctrl/⌘+Enter         | Add the quote and reply to the message box    |
| Side chat    | Enter                | Ask                                           |
| Both         | Shift+Enter          | New line                                      |
| Reply field  | Esc                  | Cancel                                        |

Dismiss the bar by clicking elsewhere. Esc in the chat itself is Paseo's "interrupt agent".

## Limitations

- Desktop and web apps only. iOS and Android route selection through the system menu, which a
  plugin cannot extend.
- The selection toolbar depends on the app's markup. Selectors are listed at the top of
  `client/web.ts`; a later Paseo release may require an update.
- With **Default send** set to queue, a reply sent while the agent runs waits in the plugin, not in
  the message box's queue, and is lost if the app reloads first.
- A side chat is a fresh session, not a fork of the main one: Paseo does not let a plugin fork.
  It reads the main chat's history as text, so it sees which tools ran but not their output,
  and it may run on a different harness or model. Clearing selections removes the passages,
  not the history.

## Develop

```bash
npm ci
npm run typecheck
paseo plugin reload quote-codex-style
```

On the Linux AppImage, `paseo` treats an existing absolute directory argument as "open project".
Install from a local checkout with the parent-and-subpath form instead:
`paseo plugin install "$(dirname "$PWD"):$(basename "$PWD")"`.

## License

MIT

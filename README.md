# Quote — Codex style

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Paseo 0.21.1+](https://img.shields.io/badge/Paseo-0.21.1%2B-6b5bd6.svg)](https://paseo.sh)

A [Paseo](https://paseo.sh) plugin that brings the Codex desktop app's text selection to Paseo
chats: select part of an answer, then quote it into your next message or ask about it in a side
chat that leaves the main conversation alone.

![The selection bar above selected text, with Add to chat and Ask in side chat](assets/selection-bar.png)

<sub>Images on this page are rendered from the plugin's own components with sample text.</sub>

## Features

- **Add to chat** puts the selection into the message box as a quote, in the chat it came from.
- **Ask in side chat** opens a draft beside the chat. Collect several passages, pick a harness,
  model, reasoning level and permission mode, attach images or text files, then ask.
- A side chat starts with the main chat's history and Codex's side-conversation instructions, so
  it can answer about the work without continuing it.
- **Reply** and **Copy** appear while you hold **Option** (Alt).
- Quotes keep their Markdown: lists, tables, emphasis and code fences survive.
- English, Ukrainian and Chinese, following the app language.
- Runs only in the app. No daemon-side code, no network requests of its own.

## Install

Requires Paseo 0.21.1 or later, with plugins enabled under **Settings → Plugins**.

```bash
paseo plugin add git:JackLingjie/paseo-quote-codex-style
paseo plugin ls quote-codex-style
```

Or enter `git:JackLingjie/paseo-quote-codex-style` under **Settings → Plugins → Plugin source**.

Two things to know:

- **Paseo installs plugins per host.** Install this one on every host whose chats you want to
  use it in; for a remote daemon, run `paseo --host <host> plugin add …`. On a chat that runs
  on a host without it, **Add to chat** still works, while **Reply** and **Ask in side chat**
  tell you to install it there.
- **Disable the original `quote` plugin first** if you have it, or you get two selection bars.

## Usage

Select text in a chat. The bar appears above the first visible line of the selection.

### Add to chat

Puts the selection into this chat's message box as a `> quote` and leaves the cursor under it.
Type your answer, select the next paragraph, quote again, and send everything as one message. The
quote always lands in the chat it came from, even with several tabs or split panes.

### Ask in side chat

Opens a draft on the right. Nothing is sent and no agent is created until you send a question.

![The side chat draft with one selection and its hover preview](assets/side-chat-selection.png)

- Select more passages in the same chat to add them to the draft without losing your question.
- Hover the selection count to read the selected text. Click it to list the passages as Markdown
  and remove individual ones, or use the × to clear all of them.
- The draft inherits the main chat's provider, model, reasoning effort and permission mode. Open
  the model control to browse the enabled harnesses or search across them by provider, model
  label or model ID. Changes apply to the side chat only.
- Use **+** for images (PNG, JPEG, WebP, GIF) or text files: 8 MB in total, 256 KB per text
  file. They are held in memory until you send; reattach them if you reload the app.

Sending starts a child agent, and the panel switches to Paseo's native chat with streaming
Markdown, tool calls, permission requests and the regular composer. **Open as tab** moves the
conversation to a regular chat tab. Selecting another passage in the main chat starts a new draft.

### Reply and Copy

Hold **Option** (Alt) while the bar is showing.

![The selection bar with Reply and Copy while Option is held](assets/selection-bar-option.png)

- **Reply** opens a field at the selection. **Enter** sends the quote and your reply at once;
  **Ctrl/⌘+Enter** adds them to the message box instead. While the agent is running, Enter
  follows **Settings → Default send** (interrupt, steer or queue), as the message box does.
- **Copy** copies the selection as Markdown.

### Keys

| Where       | Key          | Effect                                     |
| ----------- | ------------ | ------------------------------------------ |
| Reply field | Enter        | Send the quote and reply                   |
| Reply field | Ctrl/⌘+Enter | Add the quote and reply to the message box |
| Reply field | Esc          | Cancel                                     |
| Side chat   | Enter        | Ask                                        |
| Both        | Shift+Enter  | New line                                   |

Dismiss the bar by clicking elsewhere. Esc in the chat itself is Paseo's "interrupt agent".

## What a side chat receives

A side chat starts the way a Codex side conversation does, as far as a plugin can:

- **Context.** The main chat's history: what you and the agent said, and each tool call as one
  line (`[Shell] npm test`). It is attached ahead of your message in the format Paseo's own fork
  uses, up to 100,000 characters; beyond that the oldest part is dropped.
- **Instructions.** The side chat is told that it is a side conversation: the history is
  reference only, it must not carry on the main chat's tasks or start sub-agents, and it may
  read and search but changes nothing unless you ask for the change there.
- **Message.** Your selections and question, in Codex's layout:

  ```text
  # Selected text:

  ## Selection 1
  <first passage>

  ## My request:
  <your question>
  ```

All of this goes to the harness and model you chose for the side chat, which may differ from the
main chat's.

## Privacy and trust

Paseo plugins are trusted, unsandboxed code. This one has client code only: it reads the chat
you select from, writes into its message box, and creates agents through Paseo. It stores
nothing outside Paseo and contacts no service itself. What you send in a side chat, including the
main chat's history, goes to the provider of the model you pick.

## Limitations

- Desktop and web apps only. iOS and Android route selection through the system menu, which a
  plugin cannot extend.
- The selection bar depends on the app's markup. The selectors are listed at the top of
  `client/web.ts`; a later Paseo release may require an update.
- A side chat is a new session, not a fork of the main one: Paseo does not let a plugin fork.
  It reads the main chat's history as text, so it sees which tools ran but not their output.
  Clearing selections removes the passages, not the history.
- With **Default send** set to queue, a reply sent while the agent runs waits in the plugin, not
  in the message box's queue, and is lost if the app reloads first.

## Development

```bash
git clone https://github.com/JackLingjie/paseo-quote-codex-style.git
cd paseo-quote-codex-style
npm ci
npm run typecheck
paseo plugin install "$PWD"
```

After each change, run `npm run typecheck` and `paseo plugin reload quote-codex-style`.

| Path                         | What it holds                                                       |
| ---------------------------- | ------------------------------------------------------------------- |
| `index.client.tsx`           | Registers the panels and the selection bar                          |
| `client/web.ts`              | The selection bar: plain DOM in a shadow root, web only             |
| `client/side-chat-panel.tsx` | The side chat draft and the running side chat                       |
| `client/draft-controls.tsx`  | Harness, model, reasoning and permission controls                   |
| `client/actions.ts`          | Sending replies, reading history, starting a side chat              |
| `client/format.ts`           | Quotes, the side chat message, history and instructions             |
| `client/locales/`            | Interface text in English, Ukrainian and Chinese                    |

On the Linux AppImage, `paseo` treats an existing absolute directory argument as "open project".
Install from a local checkout with the parent-and-subpath form instead:
`paseo plugin install "$(dirname "$PWD"):$(basename "$PWD")"`.

## Contributing

Issues and pull requests are welcome. For a bug, include your Paseo version, the platform, and
the steps that show it. For a change, run `npm run typecheck` and say how you tried it in the app.
New interface text needs an entry in each file under `client/locales/`.

## Acknowledgements

Based on [Quote for Paseo](https://github.com/keefeere/paseo-quote) by Chechulin Serhii. The
selection bar and side chat follow the design of the Codex desktop app. This project is
independent and is not affiliated with Paseo or OpenAI.

## License

[MIT](LICENSE)

Select text in a Paseo chat and a small bar appears above it, after the selection popup of the Codex desktop app. **Add to chat** puts the selection into the message box as a quote. **Ask in side chat** opens a draft beside the chat, where you can ask about the selection without interrupting the main conversation. Hold Option (Alt) to add **Reply** and **Copy**.

## Side chats

A side chat is a separate agent. In the draft you can collect several passages, choose the harness, model, reasoning level and permission mode, and attach images or text files. Nothing is sent and no agent is created until you ask.

When you send, the side chat receives:

- the main chat's history as text: what you and the agent said, and each tool call as one line, up to 100,000 characters, oldest dropped first;
- instructions that it is a side conversation: the history is reference only, it must not continue the main chat's tasks or start sub-agents, and it changes nothing unless you ask for the change there;
- your selections and your question.

The panel then shows Paseo's native chat for that agent, and you can open it as a regular tab.

## Setup

Works in the desktop and web apps with Paseo 0.21.1 or later. Paseo installs plugins per host, so install it on each host whose chats you want to use it in. If you use the original Quote plugin, disable it first to avoid two selection bars.

The interface follows the app language in English, Ukrainian and Chinese.

## Data and limitations

The plugin has client code only. It reads the chat you select from, writes into its message box, and creates agents through Paseo. It stores nothing outside Paseo and contacts no service itself. What you send in a side chat, including the main chat's history, goes to the provider of the model you choose for it.

- iOS and Android are not supported: selection there goes through the system menu, which a plugin cannot extend.
- The selection bar depends on the app's markup and may need an update after a Paseo release.
- A side chat is a new session, not a fork. It sees which tools ran in the main chat, not their output.

Based on Quote for Paseo by Chechulin Serhii.

import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  buildChatHistory, formatSideChatMessage, historyLine, HISTORY_LIMIT, SIDE_CHAT_INSTRUCTIONS, sideChatTitle,
} from "./format";
import { messages } from "./messages";

type PaseoApi = PluginClientContext["paseo"];
type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;

/** Settings → Sending → Default send: what Enter does while the agent runs. */
export type SendBehavior = "interrupt" | "steer" | "queue";

/**
 * The daemon accepts `activeTurnBehavior` and the SDK forwards it, but the
 * SDK's option type does not list it yet.
 */
type SendOptions = NonNullable<Parameters<AgentHandle["send"]>[1]> & {
  activeTurnBehavior: "interrupt" | "steer";
};

/** Long enough for any turn; the wait ends early when the agent needs attention. */
const QUEUE_WAIT_MS = 6 * 60 * 60 * 1000;

/**
 * Sends the text as an ordinary user message, the way the composer's Enter
 * would: steer or interrupt a running turn, or hold it until the turn ends.
 *
 * Paseo's own queue lives inside the composer, out of a plugin's reach, so a
 * queued reply waits here instead and is not shown in the composer's queue.
 */
export async function sendReply(
  client: PluginClientContext,
  agentId: string,
  text: string,
  behavior: SendBehavior,
): Promise<"sent" | "queued"> {
  const paseo = client.paseo;
  const agent = paseo.agents.ref(agentId);
  if (behavior === "queue") {
    const status = (await agent.refresh())?.agent.status;
    if (status === "running" || status === "initializing") {
      // A turn that stops for a permission ends the wait; the composer
      // interrupts in that case too.
      const interrupt: SendOptions = { activeTurnBehavior: "interrupt" };
      void agent
        .waitForFinish(QUEUE_WAIT_MS)
        .then(() => agent.send(text, interrupt))
        .catch((cause: unknown) => console.error("[quote-codex-style] Queued reply was not sent", cause));
      return "queued";
    }
  }
  const options: SendOptions = { activeTurnBehavior: behavior === "steer" ? "steer" : "interrupt" };
  await agent.send(text, options);
  return "sent";
}

export interface SideChat {
  agentId: string;
  workspaceId: string;
}

export interface SideChatSettings {
  provider?: string;
  modelId?: string;
  modeId?: string;
  thinkingOptionId?: string | null;
}

interface TextAttachment {
  type: "text";
  mimeType: "text/plain";
  title: string;
  text: string;
  /** `"chat_history"` makes the daemon place the text before the message, as it does for a fork. */
  contextKind?: "chat_history";
}

export interface SideChatFiles {
  images: { mimeType: string; data: string }[];
  attachments: TextAttachment[];
}

export async function startSideChat(
  client: PluginClientContext,
  input: { agentId: string; quotes: string[]; question: string; settings?: SideChatSettings; files?: SideChatFiles },
): Promise<SideChat> {
  const paseo = client.paseo;
  const t = (key: "mainChatUnavailable" | "mainChatNoWorkspace" | "chooseModel") => client.i18n.t(messages, key);
  const parent = paseo.agents.ref(input.agentId);
  const [refetched, history] = await Promise.all([parent.refresh(), readHistory(parent)]);
  const snapshot = refetched?.agent ?? parent.current();
  if (!snapshot) throw new Error(t("mainChatUnavailable"));
  const workspaceId = snapshot.workspaceId;
  if (!workspaceId) throw new Error(t("mainChatNoWorkspace"));

  const settings = input.settings;
  const provider = settings?.provider ?? snapshot.provider;
  const inherited = provider === snapshot.provider ? snapshot : undefined;
  let model = settings?.modelId ?? inherited?.model ?? inherited?.runtimeInfo?.model;
  if (!model) {
    const result = await paseo.providers.listModels(provider, { cwd: snapshot.cwd });
    model = result.models?.find((item) => item.isDefault && item.isSelectable !== false)?.id;
    if (!model) throw new Error(t("chooseModel"));
  }
  const thinking = settings?.thinkingOptionId === undefined
    ? inherited?.thinkingOptionId
    : settings.thinkingOptionId;
  // Codex forks the thread, so its side chat starts with the whole conversation. A plugin
  // cannot fork, so the history travels the way Paseo's own fork sends it: as a chat-history
  // attachment ahead of the first message.
  const chatHistory = buildChatHistory(history, { title: snapshot.title, cwd: snapshot.cwd });
  const attachments: TextAttachment[] = [
    ...(chatHistory
      ? [{ type: "text" as const, mimeType: "text/plain" as const, contextKind: "chat_history" as const, title: "Chat history", text: chatHistory }]
      : []),
    ...(input.files?.attachments ?? []),
  ];
  const child = await paseo.workspaces.ref(workspaceId).agents.create({
    config: {
      provider: `${provider}/${model}`,
      modeId: settings?.modeId ?? inherited?.currentModeId ?? undefined,
      thinkingOptionId: thinking ?? undefined,
      systemPrompt: SIDE_CHAT_INSTRUCTIONS,
    },
    parent: input.agentId,
    images: input.files?.images,
    attachments: attachments.length > 0 ? attachments : undefined,
    title: sideChatTitle(input.question),
    prompt: formatSideChatMessage(input.quotes, input.question),
  });
  return { agentId: child.id, workspaceId };
}

const HISTORY_PAGE = 200;
const HISTORY_PAGES = 12;

/**
 * The main chat as history lines, oldest first: user and assistant messages and
 * tool calls. Reads back from the latest entry a page at a time and stops once
 * it holds more than a side chat can take.
 */
export async function readHistory(agent: AgentHandle): Promise<string[]> {
  const lines: string[] = [];
  let size = 0;
  let cursor: Awaited<ReturnType<AgentHandle["timeline"]["refetch"]>>["startCursor"] = null;
  for (let page = 0; page < HISTORY_PAGES; page += 1) {
    const result = await agent.timeline.refetch(
      cursor
        ? { direction: "before", cursor, limit: HISTORY_PAGE, projection: "projected" }
        : { direction: "tail", limit: HISTORY_PAGE, projection: "projected" },
    );
    const batch = result.entries.flatMap((entry) => historyLine(entry.item) ?? []);
    lines.unshift(...batch);
    size += batch.reduce((sum, line) => sum + line.length + 1, 0);
    if (!result.hasOlder || !result.startCursor || size > HISTORY_LIMIT) break;
    cursor = result.startCursor;
  }
  return lines;
}

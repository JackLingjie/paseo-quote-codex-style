import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SideChatPanel, SideDraftPanel } from "./client/side-chat-panel";
import { installSelectionBar } from "./client/web";
import { messages } from "./client/messages";

export default function contribute(client: PluginClientContext) {
  const pending = new Map<string, string[]>();
  const removeDraft = client.addAgentPanel({
    id: "side-draft",
    title: messages.message("panelTitle"),
    icon: "MessageCirclePlus",
    locations: ["explorer", "workspace"],
    minWidth: 340,
    Component: (props) => <SideDraftPanel {...props} client={client} pending={pending} />,
  });
  const removePanel = client.addAgentPanel({
    id: "side-chat",
    title: messages.message("panelTitle"),
    icon: "MessagesSquare",
    minWidth: 340,
    locations: ["explorer", "workspace"],
    Component: SideChatPanel,
  });
  const removeBar = installSelectionBar(client, (workspaceId, agentId, quote) => {
    const previous = pending.get(agentId);
    pending.set(agentId, [...(previous ?? []), quote]);
    try {
      client.workspaceLayout(workspaceId).open(
        { panelId: "side-draft", params: { agentId } },
        { placement: { type: "explorer" } },
      );
    } catch (cause) {
      if (previous) pending.set(agentId, previous);
      else pending.delete(agentId);
      throw cause;
    }
  });
  return () => {
    removeBar();
    removeDraft();
    removePanel();
  };
}

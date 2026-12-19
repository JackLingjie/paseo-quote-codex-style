import {
  type PluginAgentPanelProps,
  type PluginClientContext,
  useAgent,
  useTabState,
  useTranslation,
} from "@getpaseo/plugin/client";
import { AgentChat, Icon, Markdown, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { z } from "zod";
import { startSideChat } from "./actions";
import { DraftControls } from "./draft-controls";
import { quotePreview } from "./format";
import { messages } from "./messages";
import { pickDraftFiles, readDraftFiles, SIDE_CHAT_PREFIX, validDraftFiles } from "./web";

export function SideChatPanel({ theme, params: { agentId }, navigation }: PluginAgentPanelProps) {
  const { t } = useTranslation(messages);
  const title = useAgent(agentId, (agent) => agent.title);
  const { colors } = theme;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }} testID={`${SIDE_CHAT_PREFIX}${agentId}`}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, gap: 8 }}>
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
          {title || t("panelTitle")}
        </Text>
        {navigation ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("openAsTabLabel")}
            onPress={() => navigation.openAgent({ agentId })}
          >
            <Text style={{ color: colors.accent, fontSize: 12 }}>{t("openAsTab")}</Text>
          </Pressable>
        ) : null}
      </View>
      {typeof AgentChat === "function" ? <AgentChat agentId={agentId} /> : null}
    </View>
  );
}

const draftSchema = z.object({
  question: z.string(),
  quotes: z.array(z.string()),
  settings: z.object({
    provider: z.string().optional(),
    modelId: z.string().optional(),
    modeId: z.string().optional(),
    thinkingOptionId: z.string().nullable().optional(),
  }).optional(),
});
const emptyDraft: z.infer<typeof draftSchema> = { question: "", quotes: [] };

interface DraftProps extends PluginAgentPanelProps {
  client: PluginClientContext;
  pending: Map<string, string[]>;
}

/**
 * Resolves once the host shows the tab as unmodified. The host publishes
 * `setModified` after its next render, and closing a tab it still counts as
 * modified asks the user about unsaved changes.
 */
async function unmodified(layout: ReturnType<PluginClientContext["workspaceLayout"]>, tabId: string): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!layout.get().tabs.find((item) => item.id === tabId)?.modified) return;
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 25));
  }
}

export function SideDraftPanel({ client, pending, params, tab, revision, theme, workspaceId, navigation }: DraftProps) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const { agentId } = params;
  const [draft, save] = useTabState(tab, draftSchema, emptyDraft);
  const { question, quotes } = draft;
  const [size, setSize] = useState({ width: 340, height: 480 });
  const [files, setFiles] = useState<File[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const { id: tabId, setModified } = tab;

  useEffect(() => {
    const additions = pending.get(agentId);
    if (!additions || sending) return;
    pending.delete(agentId);
    save({ ...draft, quotes: [...new Set([...quotes, ...additions])] });
    input.current?.focus();
  }, [pending, agentId, revision, save, draft, quotes, sending]);

  useEffect(() => {
    setModified(Boolean(question.trim() || files.length));
  }, [question, files.length, setModified]);

  const attach = () => pickDraftFiles((selection) => {
    if (inFlight.current || !selection.length) return;
    const next = [...files, ...selection];
    if (!validDraftFiles(next)) {
      setError(t("fileError"));
      return;
    }
    setError("");
    setFiles(next);
    input.current?.focus();
  });

  const send = async () => {
    if (!question.trim() || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError("");
    try {
      const layout = client.workspaceLayout(workspaceId);
      const child = await startSideChat(client, { agentId, ...draft, files: await readDraftFiles(files) });
      const current = layout.get().tabs.find((item) => item.id === tabId);
      if (!current) return;
      save(emptyDraft);
      setFiles([]);
      setModified(false);
      try {
        layout.open(
          { panelId: "side-chat", params: { agentId: child.agentId } },
          { placement: current.paneId ? { type: "pane", paneId: current.paneId } : { type: "explorer" } },
        );
      } catch {
        if (navigation) navigation.openAgent({ agentId: child.agentId });
        else layout.open({ panelId: "paseo/agent", params: { agentId: child.agentId } });
      }
      await unmodified(layout, tabId);
      if (pending.has(agentId)) layout.focus(tabId);
      else layout.close(tabId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const canSend = Boolean(question.trim()) && !sending;
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };
  const outline = { borderColor: colors.border, borderWidth: 1 };

  return (
    <View
      style={{ flex: 1, backgroundColor: colors.surface0, padding: 12 }}
      onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
    >
      <View style={{
        flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center", gap: 10, overflow: "hidden",
      }}>
        <Icon name="MessageCirclePlus" size={30} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foreground, fontSize: 17, fontWeight: "600" }}>{t("panelTitle")}</Text>
        <Text style={{ ...muted, textAlign: "center", fontSize: 14, lineHeight: 20 }}>{t("sideHint")}</Text>
      </View>
      <View style={{
        ...outline, maxHeight: "100%", width: "100%", maxWidth: 760, alignSelf: "center",
        borderRadius: 20, padding: 12, gap: 10, backgroundColor: colors.surface0,
        shadowColor: colors.foreground, shadowOpacity: 0.06, shadowOffset: { width: 0, height: 3 }, shadowRadius: 12,
      }}>
        {quotes.length > 0 ? (
          <SelectionChip
            theme={theme}
            label={t("selections", { count: quotes.length })}
            clearLabel={t("clearSelections")}
            quotes={quotes}
            expanded={expanded}
            disabled={sending}
            previewWidth={Math.min(304, size.width - 66)}
            onToggle={() => setExpanded(!expanded)}
            onClear={() => {
              save({ ...draft, quotes: [] });
              setExpanded(false);
            }}
          />
        ) : null}
        {expanded && quotes.length > 0 ? (
          <ScrollView style={{ maxHeight: 220, flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}>
            {quotes.map((quote, index) => (
              <View key={index} style={{ ...row, alignItems: "flex-start", backgroundColor: colors.surface2, borderRadius: 8, padding: 8 }}>
                <View style={{ flex: 1, minWidth: 0 }}><Markdown>{quote}</Markdown></View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("removeSelection", { number: index + 1 })}
                  disabled={sending}
                  hitSlop={5}
                  onPress={() => save({ ...draft, quotes: quotes.filter((item) => item !== quote) })}
                >
                  <Icon name="X" size={15} color={colors.foregroundMuted} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}
        {files.length > 0 ? (
          <ScrollView horizontal style={{ maxHeight: 36 }} contentContainerStyle={{ gap: 6 }}>
            {files.map((file, index) => (
              <Pressable
                key={`${file.name}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={t("removeFile", { name: file.name })}
                disabled={sending}
                onPress={() => setFiles(files.filter((_, position) => position !== index))}
                style={{ ...row, ...outline, padding: 6, borderRadius: 8, maxWidth: 200 }}
              >
                <Icon name={file.type.startsWith("image/") ? "Image" : "FileText"} size={14} color={colors.foregroundMuted} />
                <Text numberOfLines={1} style={{ ...muted, flexShrink: 1 }}>{file.name}</Text>
                <Icon name="X" size={14} color={colors.foregroundMuted} />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <TextInput
          ref={input}
          autoFocus
          multiline
          editable={!sending}
          placeholder={t("sidePlaceholder")}
          placeholderTextColor={colors.foregroundMuted}
          value={question}
          onChangeText={(text) => save({ ...draft, question: text })}
          onKeyPress={(event) => {
            if (Platform.OS !== "web") return;
            const key = event.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean; keyCode?: number };
            if (key.key !== "Enter" || key.shiftKey || key.isComposing || key.keyCode === 229) return;
            event.preventDefault();
            void send();
          }}
          style={{
            minHeight: 54, maxHeight: 160, fontSize: 15, lineHeight: 21,
            padding: 0, outlineWidth: 0, borderWidth: 0, color: colors.foreground, textAlignVertical: "top",
          }}
        />
        {error ? <Text accessibilityRole="alert" style={{ color: colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
        <View style={row}>
          {sending ? <Text style={{ ...muted, flex: 1 }}>{t("starting")}</Text> : (
            <DraftControls
              paseo={client.paseo}
              agentId={agentId}
              tabId={tabId}
              theme={theme}
              panelHeight={size.height}
              panelWidth={size.width}
              settings={draft.settings}
              onAttach={attach}
              onChange={(settings) => {
                save({ ...draft, settings });
                input.current?.focus();
              }}
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sendLabel")}
            accessibilityState={{ disabled: !canSend, busy: sending }}
            onPress={() => void send()}
            disabled={!canSend}
            style={{
              width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center",
              backgroundColor: colors.foreground, opacity: canSend ? 1 : 0.4,
            }}
          >
            <Icon name="ArrowUp" size={19} color={colors.surface0} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

interface SelectionChipProps {
  theme: PluginAgentPanelProps["theme"];
  label: string;
  clearLabel: string;
  quotes: string[];
  expanded: boolean;
  disabled: boolean;
  previewWidth: number;
  onToggle: () => void;
  onClear: () => void;
}

/**
 * The "N selections" chip, after the Codex composer: hovering shows the
 * selected text above the chip, and the preview stays for a moment after the
 * pointer leaves so it can be reached and scrolled.
 */
function SelectionChip({
  theme, label, clearLabel, quotes, expanded, disabled, previewWidth, onToggle, onClear,
}: SelectionChipProps) {
  const { colors } = theme;
  const [hovered, setHovered] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hover = (next: boolean) => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = next ? null : setTimeout(() => setHovered(false), 100);
    if (next) setHovered(true);
  };
  useEffect(() => () => {
    if (closing.current) clearTimeout(closing.current);
  }, []);

  return (
    <View
      onPointerEnter={() => hover(true)}
      onPointerLeave={() => hover(false)}
      style={{ alignSelf: "flex-start", maxWidth: "100%" }}
    >
      {hovered && !expanded ? (
        // Wider than the chip so the preview sizes to its text; the padding bridges
        // the gap to the chip, so the pointer never leaves on the way up.
        <View style={{ position: "absolute", left: 0, bottom: "100%", width: previewWidth + 16, paddingBottom: 5 }}>
          <View
            role="tooltip"
            style={{
              alignSelf: "flex-start", maxWidth: "100%", borderRadius: 12, backgroundColor: colors.surface0,
              paddingHorizontal: 8, paddingVertical: 4,
              boxShadow: `0 0 0 0.5px ${colors.border}, 0 4px 8px -2px rgba(0, 0, 0, 0.1)`,
            }}
          >
            <ScrollView style={{ maxHeight: 224 }} contentContainerStyle={{ gap: 4 }}>
              {quotes.map((quote, index) => (
                <Text
                  key={index}
                  numberOfLines={3}
                  style={{ maxWidth: previewWidth, color: colors.foreground, fontSize: 13, lineHeight: 18 }}
                >
                  {`\u201C${quotePreview(quote)}\u201D`}
                </Text>
              ))}
            </ScrollView>
          </View>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={{
          flexDirection: "row", alignItems: "center", gap: 4, maxWidth: 320,
          borderWidth: 1, borderColor: colors.border, borderRadius: 11,
          paddingVertical: 6, paddingLeft: 8, paddingRight: 24, backgroundColor: colors.surface0,
        }}
      >
        <Icon name="MessageSquareText" size={14} color={colors.foregroundMuted} />
        <Text numberOfLines={1} style={{ flexShrink: 1, paddingRight: 4, color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "500" }}>
          {label}
        </Text>
      </Pressable>
      <View style={{ position: "absolute", right: 6, top: 0, bottom: 0, justifyContent: "center" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          disabled={disabled}
          hitSlop={5}
          onPress={onClear}
          style={(state) => ({
            width: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center",
            backgroundColor: "hovered" in state && state.hovered ? colors.foregroundMuted : "transparent",
          })}
        >
          {(state) => (
            <Icon
              name="X"
              size={11}
              color={"hovered" in state && state.hovered ? colors.surface0 : colors.foregroundMuted}
            />
          )}
        </Pressable>
      </View>
    </View>
  );
}

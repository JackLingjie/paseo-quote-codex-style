import { type PluginAgentPanelProps, type PluginPaseoApi, useAgent, useTranslation } from "@getpaseo/plugin/client";
import { Icon, ProviderIcon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { SideChatSettings } from "./actions";
import { useDraftModels } from "./draft-models";
import { messages } from "./messages";
import { listenForMenuDismiss } from "./web";

type Control = "mode" | "model" | "thinking";
type Theme = PluginAgentPanelProps["theme"];
type Option = { id: string; label: string; description?: string; provider?: string };

interface DraftControlsProps {
  paseo: PluginPaseoApi;
  agentId: string;
  theme: Theme;
  settings?: SideChatSettings;
  onChange: (next: SideChatSettings) => void;
  panelHeight: number;
  panelWidth: number;
  tabId: string;
  onAttach: () => void;
}

export function DraftControls({
  paseo, agentId, theme, settings = {}, onChange, panelHeight, panelWidth, tabId, onAttach,
}: DraftControlsProps) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const [menu, setMenu] = useState<Control | null>(null);
  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<string>();
  const parent = useAgent(agentId, (agent) => ({
    provider: agent.provider, cwd: agent.cwd, hostId: agent.hostId,
    model: agent.model, mode: agent.currentModeId, thinking: agent.thinkingOptionId,
  }));
  const provider = settings.provider ?? parent?.provider;
  const inherited = provider === parent?.provider ? parent : undefined;
  const cwd = parent?.cwd;
  const catalog = useDraftModels({ paseo, hostId: parent?.hostId, cwd, provider }, menu === "model", preview, search);
  const { availableModels, providers, browsing, snapshot } = catalog;
  const modes = useQuery({
    enabled: Boolean(provider) && !catalog.currentModes?.length, staleTime: 60_000, retry: 1,
    queryKey: ["quote-codex-style", parent?.hostId, provider, cwd, "modes"],
    queryFn: async () => {
      const result = await paseo.providers.listModes(provider!, { cwd });
      if (result.error) throw new Error(result.error);
      return result.modes ?? [];
    },
  });
  const cached = inherited ? paseo.agents.ref(agentId).current() : undefined;
  const availableModes = catalog.currentModes?.length ? catalog.currentModes : modes.data?.length ? modes.data : cached?.availableModes ?? [];
  const modeId = settings.modeId ?? inherited?.mode ?? catalog.defaultModeId;
  const mode = availableModes.find((item) => item.id === modeId);
  const modelId = settings.modelId ?? inherited?.model ?? cached?.runtimeInfo?.model;
  const model = modelId
    ? availableModels.find((item) => item.id === modelId || item.aliases?.includes(modelId))
    : availableModels.find((item) => item.isDefault && item.isSelectable !== false);
  const levels = model?.thinkingOptions ?? [];
  const effort = settings.thinkingOptionId === undefined ? inherited?.thinking : settings.thinkingOptionId;
  const thinkingId = effort ?? model?.defaultThinkingOptionId ?? levels.find((item) => item.isDefault)?.id;
  const selected = { mode: modeId, model: model?.id ?? modelId, thinking: thinkingId };
  const labels = {
    mode: mode?.label ?? modeId ?? t("mode"),
    model: model?.label ?? modelId ?? provider ?? t("model"),
    thinking: levels.find((level) => level.id === thinkingId)?.label ?? thinkingId ?? t("thinking"),
  };
  const modeMenu = menu === "mode";
  const term = search.trim().toLowerCase();
  const visible: Option[] = modeMenu
    ? availableModes.filter((item) => `${item.label} ${item.id}`.toLowerCase().includes(term))
    : menu === "thinking" ? levels : catalog.results;
  const activeQuery = menu === "mode" ? modes : catalog.modelQuery;
  const searching = menu === "model" && Boolean(term);
  const showProviders = menu === "model" && providers.length > 1 && !searching;
  const compactProviders = panelWidth < 480;
  const controlsId = `side-chat-controls-${tabId}`;

  useEffect(() => {
    if (menu) return listenForMenuDismiss(controlsId, () => setMenu(null));
  }, [menu, controlsId]);

  const choose = ({ id, provider: target }: Option) => {
    if (menu === "mode") onChange({ ...settings, modeId: id });
    if (menu === "thinking" && model) onChange({ ...settings, modelId: model.id, thinkingOptionId: id });
    if (menu === "model") {
      const next = catalog.results.find((item) => item.provider === target && item.id === id);
      if (!target || !next) return;
      const sameProvider = provider === target;
      const returning = target === parent?.provider;
      const previous = sameProvider ? thinkingId : returning ? parent?.thinking : undefined;
      const choices = next?.thinkingOptions ?? [];
      const nextEffort = choices.find((item) => item.id === previous)?.id
        ?? next.defaultThinkingOptionId ?? choices.find((item) => item.isDefault)?.id ?? null;
      const defaults = providers.find((entry) => entry.provider === target)?.defaultModeId;
      const base = sameProvider ? settings : returning ? {} : { provider: target, ...(defaults ? { modeId: defaults } : {}) };
      onChange({ ...base, modelId: id, thinkingOptionId: nextEffort });
    }
    setMenu(null);
  };

  const fontSize = theme.fontSize?.sm ?? 13;
  const iconSize = fontSize + 2;
  const muted = { fontSize, color: colors.foregroundMuted };
  const row = { flexDirection: "row" as const, alignItems: "center" as const };
  const trigger = (control: Control) => {
    const active = menu === control;
    const color = active ? colors.foreground : colors.foregroundMuted;
    const compact = control === "mode" ? panelWidth < 422 : control === "thinking" && panelWidth < 360;
    const icon = control === "model" ? "Cpu" : control === "thinking" ? "Brain"
      : mode?.icon ?? (modeId === "full-access" ? "ShieldOff" : "Shield");
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t(control)}: ${labels[control]}`}
        accessibilityState={{ expanded: active }}
        onPress={() => {
          setSearch("");
          setPreview(undefined);
          setMenu(active ? null : control);
        }}
        style={(state) => ({
          ...row, gap: 4, height: 30, borderRadius: 7, paddingHorizontal: 5,
          minWidth: 0, flexShrink: compact ? 0 : 1, maxWidth: control === "mode" ? "38%" : undefined,
          backgroundColor: active || state.pressed || ("hovered" in state && state.hovered) ? colors.surface2 : "transparent",
        })}
      >
        {control === "model" && provider ? (
          <ProviderIcon provider={provider} hostId={parent?.hostId} size={iconSize} color={color} />
        ) : <Icon name={icon} size={iconSize} color={color} />}
        {!compact ? <Text numberOfLines={1} style={{ color, fontSize, flexShrink: 1 }}>{labels[control]}</Text> : null}
        <Icon name={active ? "ChevronUp" : "ChevronDown"} size={11} color={colors.foregroundMuted} />
      </Pressable>
    );
  };

  const renderProvider = (entry: typeof providers[number]) => {
    const active = entry === browsing;
    const color = active ? colors.foreground : colors.foregroundMuted;
    return (
      <Pressable
        key={entry.provider} accessibilityRole="tab" accessibilityState={{ selected: active }}
        accessibilityLabel={entry.label ?? entry.provider} onPress={() => setPreview(entry.provider)}
        style={(state) => ({
          ...row, gap: 6, padding: 9, marginRight: 3, borderRadius: 8,
          backgroundColor: active || state.pressed || ("hovered" in state && state.hovered) ? colors.surface2 : "transparent",
        })}
      >
        <ProviderIcon provider={entry.provider} hostId={parent?.hostId} size={iconSize + 1} color={color} />
        {!compactProviders ? <Text style={{ fontSize, color, flexShrink: 1 }} numberOfLines={1}>{entry.label ?? entry.provider}</Text> : null}
      </Pressable>
    );
  };

  const renderOption = (item: Option) => {
    const checked = menu !== null && selected[menu] === item.id && (menu !== "model" || item.provider === provider);
    return (
      <Pressable
        key={`${item.provider}/${item.id}`} accessibilityRole="radio" accessibilityState={{ checked }}
        accessibilityLabel={item.label} accessibilityHint={modeMenu ? item.description : searching ? item.provider : undefined}
        onPress={() => choose(item)}
        style={(state) => ({
          ...row, gap: 8, ...(modeMenu ? { minHeight: 33, paddingHorizontal: 12 } : { padding: 9, borderRadius: 8 }),
          backgroundColor: state.pressed || ("hovered" in state && state.hovered) || (modeMenu && checked)
            ? colors.surface2 : checked ? colors.surface1 : "transparent",
        })}
      >
        {searching && item.provider ? (
          <ProviderIcon provider={item.provider} hostId={parent?.hostId} size={iconSize} color={colors.foregroundMuted} />
        ) : null}
        {modeMenu ? (
          <Icon name={availableModes.find((option) => option.id === item.id)?.icon ?? "Shield"} size={iconSize} color={colors.foreground} />
        ) : null}
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text numberOfLines={modeMenu ? 1 : undefined} style={{ color: colors.foreground, fontSize: theme.fontSize?.base ?? 13 }}>{item.label}</Text>
          {searching ? <Text style={muted}>{item.provider}</Text> : null}
          {menu === "thinking" && item.description ? <Text style={muted}>{item.description}</Text> : null}
        </View>
        {checked ? <Icon name="Check" size={15} color={modeMenu ? colors.foregroundMuted : colors.foreground} /> : null}
      </Pressable>
    );
  };

  return (
    <View testID={controlsId} style={{ ...row, flex: 1, minWidth: 0, gap: panelWidth < 420 ? 1 : 7 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("attach")}
        onPress={() => { setMenu(null); onAttach(); }}
        style={(state) => ({
          width: 28, height: 30, borderRadius: 7, alignItems: "center", justifyContent: "center",
          backgroundColor: state.pressed || ("hovered" in state && state.hovered) ? colors.surface2 : "transparent",
        })}
      >
        <Icon name="Plus" size={iconSize + 1} color={colors.foregroundMuted} />
      </Pressable>
      {trigger("model")}
      {levels.length || (!model && effort) ? trigger("thinking") : null}
      {trigger("mode")}
      {menu ? (
        <View style={{
          position: "absolute", bottom: 38, ...(menu === "model" ? { left: 0 } : { right: 0 }),
          width: "100%", maxWidth: menu === "model" ? 510 : modeMenu ? 240 : 280, maxHeight: Math.max(112, Math.min(370, panelHeight - 88)),
          padding: modeMenu ? 0 : 5, borderRadius: modeMenu ? 8 : 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface0,
          shadowColor: colors.foreground, shadowOpacity: 0.13, shadowOffset: { width: 0, height: 5 }, shadowRadius: 14, zIndex: 10,
        }}>
          {modeMenu ? (
            <View style={{ ...row, gap: 8, height: 44, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: colors.border }}>
              <Icon name="Search" color={colors.foregroundMuted} size={iconSize - 2} />
              <TextInput
                autoFocus value={search} onChangeText={setSearch} placeholder={t("searchModes")}
                placeholderTextColor={colors.foregroundMuted} accessibilityLabel={t("searchModes")}
                style={{ flex: 1, minWidth: 0, padding: 0, fontSize, color: colors.foreground, outlineWidth: 0, borderWidth: 0 }}
              />
            </View>
          ) : menu === "model" ? (
            <TextInput
              autoFocus value={search} onChangeText={setSearch} placeholder={t("searchModels")}
              placeholderTextColor={colors.foregroundMuted} accessibilityLabel={t("searchModels")}
              style={{ padding: 8, margin: 3, fontSize, color: colors.foreground, backgroundColor: colors.surface1, borderRadius: 7, outlineWidth: 0 }}
            />
          ) : <Text style={{ ...muted, paddingHorizontal: 9, paddingVertical: 6, fontWeight: "600" }}>{t(menu)}</Text>}
          {menu === "model" && snapshot.isError ? (
            <Pressable accessibilityRole="button" onPress={() => void snapshot.refetch()}>
              <Text style={{ ...muted, padding: 6 }}>{t("providerError")} {t("retry")}</Text>
            </Pressable>
          ) : null}
          <View style={{ flexDirection: "row", flexShrink: 1, minHeight: 0 }}>
            {showProviders ? (
              <ScrollView
                style={{ width: compactProviders ? 40 : 132, flexGrow: 0, flexShrink: 0, borderRightWidth: 1, borderColor: colors.border }}
                keyboardShouldPersistTaps="handled"
              >
                {providers.map(renderProvider)}
              </ScrollView>
            ) : null}
            <ScrollView key={`${menu}-${browsing?.provider}-${searching}`} style={{ flex: 1, minWidth: 0 }}
              contentContainerStyle={modeMenu ? { paddingVertical: 4 } : undefined} keyboardShouldPersistTaps="handled">
              {showProviders && compactProviders ? (
                <Text style={{ ...muted, paddingHorizontal: 9, paddingVertical: 5, fontWeight: "600" }}>{browsing?.label ?? browsing?.provider}</Text>
              ) : null}
              {visible.map(renderOption)}
              {!visible.length ? (
                <Text style={{ ...muted, padding: 9 }}>
                  {activeQuery.isFetching || (menu === "model" && snapshot.isFetching) ? t("loadingOptions") : activeQuery.error?.message ?? t("noOptions")}
                </Text>
              ) : null}
              {activeQuery.isError ? (
                <Pressable accessibilityRole="button" onPress={() => void activeQuery.refetch()}>
                  <Text style={{ color: colors.accent, fontSize, padding: 9 }}>{t("retry")}</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </View>
      ) : null}
    </View>
  );
}

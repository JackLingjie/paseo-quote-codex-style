import type { PluginPaseoApi } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";

type Provider = Awaited<ReturnType<PluginPaseoApi["providers"]["snapshot"]>>["entries"][number];

interface ModelSource {
  paseo: PluginPaseoApi;
  hostId?: string;
  cwd?: string;
  provider?: string;
}

function useModels({ paseo, hostId, cwd, provider }: ModelSource, enabled: boolean) {
  return useQuery({
    queryKey: ["quote-codex-style", hostId, provider, cwd, "models"],
    enabled: enabled && Boolean(provider), staleTime: 60_000, retry: 1,
    queryFn: async () => {
      const result = await paseo.providers.listModels(provider!, { cwd });
      if (result.error) throw new Error(result.error);
      return result.models ?? [];
    },
  });
}

export function useDraftModels(source: ModelSource, open: boolean, preview: string | undefined, search: string) {
  const { paseo, hostId, cwd, provider } = source;
  const snapshot = useQuery({
    queryKey: ["quote-codex-style", hostId, cwd, "providers"],
    enabled: open && Boolean(provider), staleTime: 30_000, retry: 1,
    queryFn: async () => (await paseo.providers.snapshot({ cwd })).entries,
    refetchInterval: (query) => query.state.data?.some((entry) => entry.enabled && entry.status === "loading")
      ? 2_000 : false,
  });
  const entries = snapshot.data ?? [];
  const current = entries.find((entry) => entry.provider === provider);
  const models = useModels(source, !current?.models?.length);
  const availableModels = current?.models?.length ? current.models : models.data ?? [];
  const providers = entries.filter((entry) => entry.enabled && entry.status === "ready");
  if (provider && (!current || (current.enabled && current.status === "loading" && availableModels.length))) {
    providers.unshift({ provider, label: current?.label, enabled: true, status: "ready" });
  }
  const browsing = providers.find((entry) => entry.provider === preview)
    ?? providers.find((entry) => entry.provider === provider) ?? providers[0];
  const otherProvider = open && browsing?.provider !== provider ? browsing?.provider : undefined;
  const other = useModels({ ...source, provider: otherProvider }, !browsing?.models?.length);
  const rowsFor = (entry: Provider) => {
    if (entry.provider === provider) return availableModels;
    if (entry.models?.length) return entry.models;
    return entry === browsing ? other.data ?? [] : [];
  };
  const term = search.trim().toLowerCase();
  const results = open ? providers.flatMap((entry) => {
    if (!term && entry !== browsing) return [];
    const rows = rowsFor(entry).filter((item) => item.isSelectable !== false);
    const preferred = entry.shownModels ?? [];
    const rank = (id: string) => preferred.includes(id) ? preferred.indexOf(id) : preferred.length;
    if (preferred.length) rows.sort((left, right) => rank(left.id) - rank(right.id));
    return rows.filter((item) => !term || `${entry.provider} ${entry.label ?? ""} ${item.label} ${item.id}`.toLowerCase().includes(term))
      .map((item) => ({ ...item, provider: entry.provider }));
  }) : [];
  return {
    providers, browsing, availableModels, results, snapshot,
    modelQuery: otherProvider ? other : models,
    currentModes: current?.modes, defaultModeId: current?.defaultModeId,
  };
}

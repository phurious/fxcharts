import { parseCustomScriptDocuments } from './customScript';
import { parseDrawings, parseDrawingStyle } from './drawings';
import { chartCount, visibleCharts } from './layouts';
import { liveLayout } from './live-workspace';
import type { ChartLayout, CustomScriptDocument, LayoutWorkspaceSnapshot, SavedChartLayout, Workspace } from './types';
import { randomId } from './uuid';
import { parseChartLayout } from './validation';

const LOCAL_LAYOUTS_KEY = 'fxcharts:saved-layouts:v1';

export function extractLayoutSnapshot(workspace: Workspace): LayoutWorkspaceSnapshot {
  return {
    drawings: structuredClone(workspace.drawings ?? []),
    ...(workspace.customScripts?.length ? { customScripts: structuredClone(workspace.customScripts) } : {}),
    ...(workspace.drawingDefaults ? { drawingDefaults: structuredClone(workspace.drawingDefaults) } : {}),
    ...(workspace.drawingSync ? { drawingSync: workspace.drawingSync } : {}),
    ...(workspace.indicatorsHidden !== undefined ? { indicatorsHidden: workspace.indicatorsHidden } : {}),
    ...(workspace.drawingsHidden !== undefined ? { drawingsHidden: workspace.drawingsHidden } : {}),
    ...(workspace.theme ? { theme: workspace.theme } : {}),
  };
}

export function parseLayoutSnapshot(raw: unknown): LayoutWorkspaceSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  const drawings = Array.isArray(v.drawings) ? parseDrawings(v.drawings) : [];
  const snap: LayoutWorkspaceSnapshot = { drawings };
  if (v.customScripts !== undefined) snap.customScripts = parseCustomScriptDocuments(v.customScripts);
  if (v.drawingDefaults !== undefined) snap.drawingDefaults = parseDrawingStyle(v.drawingDefaults);
  if (v.drawingSync === 'symbol' || v.drawingSync === 'chart') snap.drawingSync = v.drawingSync;
  if (typeof v.indicatorsHidden === 'boolean') snap.indicatorsHidden = v.indicatorsHidden;
  if (typeof v.drawingsHidden === 'boolean') snap.drawingsHidden = v.drawingsHidden;
  if (v.theme === 'light' || v.theme === 'dark') snap.theme = v.theme;
  return snap;
}

export function applySavedLayoutToWorkspace(current: Workspace, layout: SavedChartLayout): Partial<Workspace> {
  const nextConfig = liveLayout(layout.config);
  const patch: Partial<Workspace> = {
    multiChart: nextConfig,
    selectedLayoutId: layout.id,
  };
  if (layout.snapshot) {
    patch.drawings = structuredClone(layout.snapshot.drawings ?? []);
    if (layout.snapshot.customScripts?.length) {
      const merged = new Map<string, CustomScriptDocument>((current.customScripts ?? []).map(doc => [doc.id, doc]));
      for (const doc of layout.snapshot.customScripts) merged.set(doc.id, structuredClone(doc));
      patch.customScripts = [...merged.values()];
    }
    if (layout.snapshot.drawingDefaults) patch.drawingDefaults = structuredClone(layout.snapshot.drawingDefaults);
    if (layout.snapshot.drawingSync) patch.drawingSync = layout.snapshot.drawingSync;
    if (layout.snapshot.indicatorsHidden !== undefined) patch.indicatorsHidden = layout.snapshot.indicatorsHidden;
    if (layout.snapshot.drawingsHidden !== undefined) patch.drawingsHidden = layout.snapshot.drawingsHidden;
    if (layout.snapshot.theme) patch.theme = layout.snapshot.theme;
  }
  return patch;
}

export function summarizeChartSetup(config: ChartLayout, drawingsCount: number) {
  const charts = visibleCharts(config);
  const symbols = [...new Set(charts.map(c => c.symbol.replace(/^[a-z0-9_-]+:/i, '')))];
  let indicators = 0;
  for (const slot of charts) {
    indicators += slot.indicators.length + (slot.customIndicators?.length ?? 0) + (slot.customStrategies?.length ?? 0) + (slot.showVolume ? 1 : 0);
  }
  return { charts: chartCount(config.arrangement), symbols, indicators, drawings: drawingsCount };
}

export function summarizeSavedLayout(layout: SavedChartLayout) {
  return summarizeChartSetup(layout.config, layout.snapshot?.drawings?.length ?? 0);
}

export function readLocalSavedLayouts(): SavedChartLayout[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_LAYOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedChartLayout[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.name !== 'string') continue;
      try {
        out.push({
          id: item.id,
          name: item.name,
          config: parseChartLayout(item.config),
          ...(item.snapshot ? { snapshot: parseLayoutSnapshot(item.snapshot) } : {}),
          createdAt: Number(item.createdAt) || Date.now(),
          updatedAt: Number(item.updatedAt) || Date.now(),
        });
      } catch { /* skip corrupt entry */ }
    }
    return out;
  } catch {
    return [];
  }
}

export function writeLocalSavedLayouts(layouts: SavedChartLayout[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_LAYOUTS_KEY, JSON.stringify(layouts.slice(0, 20)));
  } catch { /* quota/private mode */ }
}

export function upsertLocalSavedLayout(
  id: string | null,
  value: { name: string; config: ChartLayout; workspace?: Workspace; snapshot?: LayoutWorkspaceSnapshot },
): SavedChartLayout {
  const existing = readLocalSavedLayouts();
  const trimmed = value.name.trim();
  if (!trimmed || trimmed.length > 60) throw new Error('Layout name must be 1–60 characters');
  const duplicate = existing.find(item => item.name.toLowerCase() === trimmed.toLowerCase() && item.id !== id);
  if (duplicate) throw new Error('A layout with this name already exists');
  if (!id && existing.length >= 20) throw new Error('Maximum 20 saved layouts');
  const now = Date.now();
  const prev = id ? existing.find(item => item.id === id) : undefined;
  const snapshot = value.snapshot ?? (value.workspace ? extractLayoutSnapshot(value.workspace) : prev?.snapshot);
  const record: SavedChartLayout = {
    id: prev?.id ?? randomId(),
    name: trimmed,
    config: structuredClone(value.config),
    ...(snapshot ? { snapshot } : {}),
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  const next = [record, ...existing.filter(item => item.id !== record.id)];
  writeLocalSavedLayouts(next);
  return record;
}

export function deleteLocalSavedLayout(id: string): boolean {
  const existing = readLocalSavedLayouts();
  const next = existing.filter(item => item.id !== id);
  writeLocalSavedLayouts(next);
  return next.length !== existing.length;
}

export function exportSavedLayoutJson(layout: Pick<SavedChartLayout, 'name' | 'config' | 'snapshot'>): string {
  return JSON.stringify({
    version: 1,
    kind: 'fxcharts-layout',
    name: layout.name,
    config: layout.config,
    ...(layout.snapshot ? { snapshot: layout.snapshot } : {}),
    exportedAt: Date.now(),
  }, null, 2);
}

export function parseImportedLayoutJson(raw: string): { name: string; config: ChartLayout; snapshot?: LayoutWorkspaceSnapshot } {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid layout file');
  const name = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 60) : 'Imported layout';
  const config = parseChartLayout(parsed.config);
  const snapshot = parsed.snapshot !== undefined ? parseLayoutSnapshot(parsed.snapshot) : undefined;
  return { name, config, ...(snapshot ? { snapshot } : {}) };
}

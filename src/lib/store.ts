'use client';
import { create } from 'zustand';
import { DEFAULT_WORKSPACE } from './instruments';
import type { ChartLayout, ChartSlot, Drawing, Workspace } from './types';
import { arrangeCharts, layoutFromWorkspace, linkTimeframes, updateChart, updateWorkspace, visibleCharts, withLayout } from './layouts';
export const workspaceCacheKey = (userId: string) => `firstchartview-workspace-v2:${userId}`;

type State = {
  workspace: Workspace; hydrated: boolean; past: Drawing[][]; future: Drawing[][];
  hydrate: (workspace: Workspace, preserveHistory?: boolean) => void;
  patch: (patch: Partial<Workspace>) => void;
  setDrawings: (drawings: Drawing[]) => void;
  undo: () => void; redo: () => void;
  reset: () => void;
  arrange: (arrangement: ChartLayout['arrangement']) => void;
  activate: (id: string) => void;
  patchChart: (id: string, changes: Partial<Omit<ChartSlot, 'id'>>) => void;
  linkTimeframes: (enabled: boolean) => void;
};
export const useWorkspace = create<State>((set) => ({
  workspace: structuredClone(DEFAULT_WORKSPACE), hydrated: false, past: [], future: [],
  reset: () => set({ workspace: structuredClone(DEFAULT_WORKSPACE), hydrated: false, past: [], future: [] }),
  hydrate: (workspace, preserveHistory = false) => set(state => ({ workspace, hydrated: true, past: preserveHistory ? state.past : [], future: preserveHistory ? state.future : [] })),
  patch: patch => set(s => ({ workspace: updateWorkspace(s.workspace, patch) })),
  arrange: arrangement => set(s => ({ workspace: arrangeCharts(s.workspace, arrangement) })),
  activate: id => set(s => { const config = layoutFromWorkspace(s.workspace); return visibleCharts(config).some(c => c.id === id) && config.activeChartId !== id ? { workspace: withLayout(s.workspace, { ...config, activeChartId: id }) } : {}; }),
  patchChart: (id, changes) => set(s => ({ workspace: updateChart(s.workspace, id, changes) })),
  linkTimeframes: enabled => set(s => ({ workspace: linkTimeframes(s.workspace, enabled) })),
  setDrawings: drawings => set(s => ({ workspace: { ...s.workspace, drawings }, past: [...s.past.slice(-49), s.workspace.drawings], future: [] })),
  undo: () => set(s => s.past.length ? { workspace: { ...s.workspace, drawings: s.past.at(-1)! }, past: s.past.slice(0, -1), future: [s.workspace.drawings, ...s.future] } : {}),
  redo: () => set(s => s.future.length ? { workspace: { ...s.workspace, drawings: s.future[0] }, past: [...s.past, s.workspace.drawings], future: s.future.slice(1) } : {}),
}));

import { activeChart, layoutFromWorkspace, updateChart, visibleCharts } from './layouts';
import { assertSupportedStrategy, parseCustomStrategies } from './customScript';
import type { CustomScriptDocument, Workspace } from './types';
import { randomId } from './uuid';

export function addChartStrategy(workspace: Workspace, chartId: string, document: CustomScriptDocument) {
  assertSupportedStrategy(document.source);
  const chart = visibleCharts(layoutFromWorkspace(workspace)).find(chart => chart.id === chartId);
  if (!chart) throw new Error('Select a visible chart before adding a strategy.');
  if (workspace.indicatorsLocked) throw new Error('Unlock chart scripts before adding a strategy.');
  const existing = chart.customStrategies ?? [];
  const current = existing.find(strategy => strategy.scriptId === document.id);
  const strategy = { id: current?.id ?? randomId(), scriptId: document.id, name: document.name, source: document.source, inputs: current?.inputs ?? {}, ...(current?.hidden === undefined ? {} : { hidden: current.hidden }) };
  const next = parseCustomStrategies([strategy, ...existing.filter(value => value.scriptId !== document.id)]);
  return { workspace: updateChart(workspace, chartId, { customStrategies: next }), strategy };
}

export function currentChartStrategies(workspace: Workspace) { return activeChart(layoutFromWorkspace(workspace)).customStrategies ?? []; }

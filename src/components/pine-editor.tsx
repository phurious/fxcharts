'use client';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { CustomScriptDocument, CustomScriptInput, CustomScriptInputValue, CustomScriptResult } from '@/lib/types';
import { MAX_CUSTOM_SCRIPT_SOURCE, parseCustomScriptDocuments } from '@/lib/customScript';
import { joinHexAlpha, splitHexAlpha } from '@/lib/indicator-style';
import { ColorSwatch } from './color-picker';
import { Modal } from './modal';
import { randomId } from '@/lib/uuid';

export const PINE_STARTER = `//@version=5
indicator("My Script", overlay=false)
length = input.int(14, "Length", minval=1)
src = input.source(close, "Source")
plot(ta.rsi(src, length), "RSI", color=color.purple)`;

const COMPILE_DEBOUNCE_MS = 500;

type CompileState = { status: 'idle' | 'compiling' | 'ok' | 'error'; message: string | null; result: CustomScriptResult | null };

function compileErrorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Pine compile failed';
}

export const PineEditor = memo(function PineEditor({
  document: initialDocument, inputsDefaults, onSave, onClose, onApply,
}: {
  document: CustomScriptDocument | null;
  inputsDefaults?: Record<string, CustomScriptInputValue>;
  onSave: (document: CustomScriptDocument) => void;
  onClose: () => void;
  onApply?: (source: string, name: string, inputs: Record<string, CustomScriptInputValue>) => void;
}) {
  const [name, setName] = useState(initialDocument?.name ?? 'My Script');
  const [source, setSource] = useState(initialDocument?.source ?? PINE_STARTER);
  const [compile, setCompile] = useState<CompileState>({ status: 'idle', message: null, result: null });
  const [inputs, setInputs] = useState<Record<string, CustomScriptInputValue>>(inputsDefaults ?? {});
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const compileTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const compileSeq = useRef(0);

  const runCompile = useCallback(async (text: string) => {
    const sequence = ++compileSeq.current;
    setCompile({ status: 'compiling', message: null, result: null });
    try {
      const response = await fetch('/api/pine/compile', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: text }),
      });
      const body = await response.json() as CustomScriptResult & { error?: string };
      if (sequence !== compileSeq.current) return;
      if (!response.ok) {
        setCompile({ status: 'error', message: body.error ?? `Compile failed (${response.status})`, result: null });
        return;
      }
      setCompile({ status: 'ok', message: null, result: body });
      setInputs(previous => {
        const next: Record<string, CustomScriptInputValue> = {};
        for (const input of body.inputs) next[input.id] = previous[input.id] ?? input.defval;
        return next;
      });
    } catch (cause) {
      if (sequence === compileSeq.current) setCompile({ status: 'error', message: compileErrorText(cause), result: null });
    }
  }, []);

  useEffect(() => {
    if (!source.trim()) { setCompile({ status: 'idle', message: null, result: null }); return; }
    clearTimeout(compileTimer.current);
    compileTimer.current = setTimeout(() => { void runCompile(source); }, COMPILE_DEBOUNCE_MS);
    return () => clearTimeout(compileTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const lineCount = source.split('\n').length;
  const canApply = compile.status === 'ok' && !!compile.result && !!onApply;
  const apply = () => {
    if (!canApply || !compile.result) return;
    onApply!(source, name.trim() || compile.result.title || 'My Script', inputs);
    onClose();
  };
  const save = () => {
    if (!name.trim()) { setError('Script name is required.'); return; }
    if (source.length > MAX_CUSTOM_SCRIPT_SOURCE) { setError(`Script is over the ${MAX_CUSTOM_SCRIPT_SOURCE.toLocaleString()} character limit.`); return; }
    try {
      const document = { id: initialDocument?.id ?? randomId(), name: name.trim(), source, updatedAt: Date.now() };
      onSave(document);
      setSaveMessage('Saved. Find it under My scripts in the indicators dialog.');
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save script.');
    }
  };

  const inputControl = (input: CustomScriptInput) => {
    const value = inputs[input.id] ?? input.defval;
    const attrs = { 'aria-label': input.name };
    const change = (next: CustomScriptInputValue) => setInputs(previous => ({ ...previous, [input.id]: next }));
    if (input.type === 'bool') return <input key={input.id} {...attrs} type="checkbox" checked={value === true} onChange={event => change(event.target.checked)} />;
    if (input.options || input.type === 'source') return <select key={input.id} {...attrs} value={String(value)} onChange={event => change(['int', 'float'].includes(input.type) ? Number(event.target.value) : event.target.value)}>{(input.options ?? ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'volume']).map(option => <option key={String(option)} value={String(option)}>{String(option)}</option>)}</select>;
    if (input.type === 'color') { const parsed = splitHexAlpha(value); return <ColorSwatch key={input.id} ariaLabel={`Pick ${input.name} color`} value={{ color: parsed.color, opacity: parsed.opacity }} slots={{ opacity: true }} onChange={patch => { const encoded = joinHexAlpha(patch.color, patch.opacity ?? parsed.opacity); if (encoded) change(encoded); }} />; }
    const numeric = ['int', 'float', 'price'].includes(input.type);
    return <input key={input.id} {...attrs} type={numeric ? 'number' : 'text'} min={input.minval} max={input.maxval} step={input.type === 'int' ? 1 : 'any'} value={String(value)} onChange={event => change(numeric && event.target.value !== '' ? Number(event.target.value) : event.target.value)} />;
  };

  return <Modal title="Pine editor" onClose={onClose} wide className="pine-editor">
    <div className="pine-editor-toolbar">
      <label className="pine-editor-name">Name<input aria-label="Script name" value={name} maxLength={80} onChange={event => { setName(event.target.value); setSaveMessage(null); }} /></label>
      <span className={'pine-compile-state' + (compile.status === 'error' ? ' error' : '')} role="status">
        {compile.status === 'compiling' ? 'Compiling…' : compile.status === 'ok' ? `✓ ${compile.result?.title ?? 'Compiles'}` : compile.status === 'error' ? compile.message : 'Idle'}
      </span>
    </div>
    <div className="pine-editor-body">
      <div className="pine-gutter" aria-hidden="true">{Array.from({ length: lineCount }, (_, index) => <span key={index}>{index + 1}</span>)}</div>
      <textarea aria-label="Pine source" className="pine-source" spellCheck={false} value={source} onChange={event => { setSource(event.target.value); setSaveMessage(null); }} rows={Math.min(28, Math.max(14, lineCount + 2))} />
    </div>
    {compile.status === 'ok' && compile.result && !!compile.result.inputs.length && <div className="pine-editor-inputs">
      <h3>Inputs</h3>
      {compile.result.inputs.map(input => <label key={input.id} className={input.type === 'bool' ? 'checkbox-row' : ''}><span>{input.name}</span>{inputControl(input)}</label>)}
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {saveMessage && <p className="modal-footnote" role="status">{saveMessage}</p>}
    <div className="modal-actions">
      <button type="button" className="secondary-button" onClick={save}>Save script</button>
      {onApply && <button type="button" className="primary-button" disabled={!canApply} onClick={apply}>{compile.status === 'ok' ? 'Add to chart' : 'Fix errors to add'}</button>}
      <button type="button" className="secondary-button" onClick={onClose}>Close</button>
    </div>
  </Modal>;
});

export function mergeSavedScripts(existing: CustomScriptDocument[] | undefined, document: CustomScriptDocument): CustomScriptDocument[] {
  const without = (existing ?? []).filter(item => item.id !== document.id);
  return parseCustomScriptDocuments([document, ...without]);
}

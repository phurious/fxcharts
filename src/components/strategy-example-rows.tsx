import { Code, Plus } from 'lucide-react';
import { searchStrategyExamples, strategyExampleDocument } from '@/lib/strategy-examples';
import type { CustomScriptDocument } from '@/lib/types';
import { strategyChartHref } from '@/lib/strategy-example-ids';
import { TrackedLink } from './tracked-link';

export function StrategyExampleRows({ query = '', onAdd, onView, selectedSources = [], locked = false }: { query?: string; onAdd?: (document: CustomScriptDocument) => void; onView?: (document: CustomScriptDocument) => void; selectedSources?: string[]; locked?: boolean }) {
  const examples = searchStrategyExamples(query);
  return <div className="strategy-example-list" aria-label="Open-source strategy examples">
    {examples.map(example => {
      const document = strategyExampleDocument(example), added = selectedSources.includes(example.source);
      return <article className="strategy-example-row" key={example.id} data-strategy-example={example.slug}>
        <Code size={19} aria-hidden="true" />
        <div className="strategy-example-summary"><a href={'/scripts/strategies/' + example.slug}><strong>{example.name}</strong></a><p>{example.description}</p><small>{example.approach} · Open-source · MIT · FirstChartView</small></div>
        <div className="strategy-example-actions">
          {onView ? <button className="text-button" aria-label={'View source for ' + example.name} onClick={() => onView(document)}>View source</button> : <a className="text-button" href={'/scripts/strategies/' + example.slug}>View source</a>}
          {onAdd ? <button className="secondary-button" aria-label={'Add ' + example.name + ' to chart'} disabled={locked || added} onClick={() => onAdd(document)}><Plus size={14} />{added ? 'Added to chart' : 'Add to chart'}</button> : <TrackedLink className="secondary-button" href={strategyChartHref(example.slug)} event="strategy_example_action" parameters={{strategy_example:example.slug,action:'add'}}><Plus size={14} />Add to chart</TrackedLink>}
        </div>
      </article>;
    })}
    {!examples.length && <p className="modal-footnote">No strategies match this search.</p>}
  </div>;
}

import type { StrategyExample } from './strategy-examples';
import { STRATEGY_PROOF_NOTE, strategyProofRows } from './strategy-proof';
import { strategyChartHref } from './strategy-example-ids';
export { strategyChartHref } from './strategy-example-ids';

export const STRATEGY_DOCUMENTATION:Record<string,{rules:string;inputs:[string,string][];review:string}>={
 'ema-crossover':{rules:'Enter long when the fast EMA crosses above the slow EMA. Close that entry when it crosses below.',inputs:[['Fast length','9'],['Slow length','21']],review:'Inspect the two moving-average lines around each entry and exit. A crossing can occur frequently in a sideways market.'},
 'rsi-mean-reversion':{rules:'Enter long as RSI crosses above the oversold threshold. Close when RSI crosses above the target.',inputs:[['RSI length','14'],['Oversold threshold','30'],['Exit RSI','50']],review:'Review whether the RSI recovery occurs during a sustained downtrend. The template does not guarantee that an oversold market will recover.'},
 'bollinger-re-entry':{rules:'Enter long when the close crosses back above the lower band. Close the entry when the close crosses above the middle band.',inputs:[['Band length','20'],['Band deviation','2']],review:'Compare the bands, close and signal candles. A band touch alone is not the same as the crossover rule used by this template.'},
 'donchian-breakout':{rules:'Enter long above the previous channel high when no position is open. Close below the previous channel low. Exclude the current candle from the channel.',inputs:[['Channel length','20']],review:'Check that the plotted channel uses the previous candles. Including the current high would change the breakout rule.'},
 'ema-atr-exits':{rules:'Enter long on a fast/slow EMA crossover. Use ATR-based stop and target exits; close on a reverse EMA cross.',inputs:[['Fast EMA length','10'],['Slow EMA length','30'],['ATR length','14'],['Stop ATR multiple','2'],['Target ATR multiple','3']],review:'Inspect the bracket exit assumptions and whether stop or target conditions occur inside a candle. Candle-based simulation cannot reproduce every intrabar price path.'}
};

export const STRATEGY_REVIEW: Record<string, { conditions: string; failure: string; signal: string; related: string[] }> = {
 'ema-crossover': { conditions: 'A directional move that persists after the fast EMA crosses the slow EMA is a useful test case for this trend-following rule.', failure: 'Sideways price can cross the averages repeatedly, producing short-lived entries and fee-heavy exits. A late crossover can miss the start of a move.', signal: 'Long follows a fast-over-slow crossover. Exit Long follows a fast-under-slow cross. With next-bar execution, the trade marker can be later than the signal candle.', related: ['ema-atr-exits', 'donchian-breakout'] },
 'rsi-mean-reversion': { conditions: 'A recovery from an oversold reading in a range-bound market is a useful case to inspect. The entry requires a recovery above the threshold, not simply a low RSI.', failure: 'A sustained downtrend can keep RSI weak or create false recoveries. This example has no stop-loss rule; an open trade can lose while it waits for its RSI exit.', signal: 'Long follows RSI crossing up through 30 by default. Exit Long follows RSI crossing up through 50. Inspect RSI in addition to the price candles.', related: ['bollinger-re-entry', 'ema-crossover'] },
 'bollinger-re-entry': { conditions: 'A temporary move below the lower band followed by a return toward the middle band is a useful mean-reversion test case.', failure: 'A persistent decline can produce a re-entry signal before another drop. Band width changes with volatility, and the example does not include a protective stop.', signal: 'Long follows the close crossing back above the lower band. Exit Long follows the close crossing above the middle band. A wick or a band touch alone is not an entry.', related: ['rsi-mean-reversion', 'ema-atr-exits'] },
 'donchian-breakout': { conditions: 'A close above the previous channel high followed by sustained price expansion is a useful breakout test case.', failure: 'False breakouts can reverse into the range. The channel exit can be far below entry, and fees/slippage can reduce a small breakout’s result.', signal: 'Long follows a close above the previous 20-bar high while flat. Exit Long follows a close below the previous channel low. The current candle is excluded from both bounds.', related: ['ema-crossover', 'ema-atr-exits'] },
 'ema-atr-exits': { conditions: 'A directional EMA crossover with enough movement to reach the ATR target is a useful case for checking volatility-scaled exits.', failure: 'Gaps or a candle touching both stop and target make intrabar assumptions material. ATR is recalculated, so the brackets change as volatility and average entry change.', signal: 'Long follows the EMA crossover. ATR exit can close at the stop or limit; a reverse EMA cross also closes Long. Inspect the trade’s exit ID to distinguish these paths.', related: ['ema-crossover', 'donchian-breakout'] },
};

export const STRATEGY_TEST_CHECKLIST = [
 'Open the Binance BTC/USDT spot example at 15 minutes and use the default inputs below.',
 'Record the actual completed-candle start and end dates. Available history changes with the source; do not assume another run loaded the same period.',
 'For a comparable run, set initial capital to 100,000, order size to 10% of equity, commission to 0.1%, slippage to one tick and pyramiding to one. Record the instrument tick size.',
 'Use standard candles. The simulator evaluates completed bars, uses next-bar order execution and does not reconstruct tick-by-tick fills.',
 'Compare signal candles with the trade list. Inspect a losing or still-open trade as well as any winning trade, and test another period without changing the rules.',
];

export function strategyMarkdown(example: StrategyExample) {
  const doc = STRATEGY_DOCUMENTATION[example.slug], review = STRATEGY_REVIEW[example.slug];
  return ['# ' + example.name, example.description, '[Load the BTC/USDT example](' + strategyChartHref(example.slug) + ')',
    '## Entry and exit rules', doc.rules, '## Default inputs', '| Input | Default |\n| --- | --- |\n' + doc.inputs.map(([name, value]) => '| ' + name + ' | ' + value + ' |').join('\n'),
    '## Conditions to investigate', review.conditions, '## Where the rules can fail', review.failure, '## Read the chart signals', review.signal, doc.review,
    '## Reproduce a test', STRATEGY_TEST_CHECKLIST.map((step, i) => (i + 1) + '. ' + step).join('\n'),
    'These are original long-only MIT examples. Simulations do not establish future returns. Option and inverse-contract backtesting are unavailable.',
    '## Recorded test and losing trade', STRATEGY_PROOF_NOTE, '| Test detail | Recorded value |\n| --- | --- |\n' + strategyProofRows(example.slug).map(([label,value])=>'| '+label+' | '+value+' |').join('\n'),
    '## Related strategies', review.related.map(slug => '- [' + slug.replaceAll('-', ' ') + '](/scripts/strategies/' + slug + ')').join('\n'),
    '## CustomScript source', '~~~customScript\n' + example.source + '\n~~~', '[Backtesting workflow](/guides/backtest-ema-crossover)', '[CustomScript compatibility](/docs/customScript-compatibility)',
  ].join('\n\n') + '\n';
}

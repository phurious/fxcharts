'use client';
import { useEffect } from 'react';
import { recordFeatureEventOnce, type FeatureParameters } from '@/lib/feature-analytics';

export function StrategyAnalytics({ slug }: { slug: NonNullable<FeatureParameters['strategy_example']> }) {
  useEffect(() => { recordFeatureEventOnce('strategy_example_viewed', slug, { strategy_example: slug }); }, [slug]);
  return null;
}

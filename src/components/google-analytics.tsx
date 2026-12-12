'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { analyticsPage, analyticsAttribution } from '@/lib/google-analytics';
import { configureFeatureAnalytics } from '@/lib/feature-analytics';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function GoogleAnalytics({ measurementId }: { measurementId: string | null }) {
  const pathname = usePathname();
  const initializedId = useRef<string | null>(null);
  const previousPage = useRef<{ pathname: string; location: string } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!measurementId || !pathname) return;
    const page = analyticsPage(pathname, window.location.origin);
    const attribution = analyticsAttribution(document.referrer, window.location.search);
    window.dataLayer ??= [];
    window.gtag ??= function (..._args: unknown[]) {
      // Google's command queue uses the arguments object, including when the
      // external tag has not finished loading yet.
      window.dataLayer!.push(arguments);
    };

    if (initializedId.current !== measurementId) {
      initializedId.current = measurementId;
      previousPage.current = null;
      window.gtag('js', new Date());
      // Set global defaults before configuration can initialize automatic
      // measurement. The explicit manual page_view still follows below.
      window.gtag('set', {
        ...page,
        ...attribution,
        send_page_view: false,
      });
      window.gtag('config', measurementId, {
        ...page,
        ...attribution,
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      setReady(true);
    }

    if (previousPage.current?.pathname === pathname) return;
    const parameters = {
      ...page,
      page_referrer: previousPage.current?.location ?? attribution.page_referrer,
    };
    window.gtag('set', parameters);
    window.gtag('event', 'page_view', { ...parameters, send_to: measurementId });
    configureFeatureAnalytics(measurementId);
    previousPage.current = { pathname, location: page.page_location };
  }, [measurementId, pathname]);

  if (!measurementId || !ready) return null;
  return <Script
    id="firstchartview-google-analytics"
    src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
    strategy="afterInteractive"
    referrerPolicy="origin"
  />;
}

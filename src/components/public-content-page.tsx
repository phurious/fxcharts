import Image from 'next/image';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { SiteShell } from './site-shell';
import { TrackedLink } from './tracked-link';
import { breadcrumbSchema, jsonLd } from '@/lib/seo';
import { absoluteUrl, CONTENT_UPDATED, SITE_NAME, type ContentFigure, type ContentTable, type PublicPage } from '@/lib/site';

function ProductFigure({ figure, lead = false }: { figure: ContentFigure; lead?: boolean }) {
  return <figure className={'fcv-content-figure' + (lead ? ' fcv-content-figure-lead' : '')}>
    <a href={figure.src} target="_blank" rel="noreferrer" aria-label={'View full-size screenshot: ' + figure.alt}>
      <Image src={figure.src} alt={figure.alt} width={figure.width} height={figure.height} unoptimized loading={lead ? 'eager' : 'lazy'} fetchPriority={lead ? 'high' : undefined} />
    </a>
    <figcaption>{figure.caption} <a href={figure.src} target="_blank" rel="noreferrer">View full size<ArrowUpRight size={13} aria-hidden="true" /></a></figcaption>
  </figure>;
}

function CoverageTable({ table }: { table: ContentTable }) {
  return <div className="fcv-table-scroll" role="region" aria-label={table.caption} tabIndex={0}>
    <table>
      <caption>{table.caption}</caption>
      <thead><tr>{table.columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{table.rows.map(row => <tr key={row[0]}><th scope="row">{row[0]}</th>{row.slice(1).map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

export function PublicContentPage({ page }: { page: PublicPage }) {
  const updated = page.updatedAt ?? CONTENT_UPDATED;
  const updatedLabel = new Date(updated + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const crumbs = [{ name: 'Home', path: '/' }, ...((page.category === 'guide' && page.path !== '/guides') ? [{ name: 'Guides', path: '/guides' }] : []), { name: page.title, path: page.path }];
  return <SiteShell><main id="main-content" className="fcv-content">
    <nav className="fcv-breadcrumbs" aria-label="Breadcrumb"><a href="/">FirstChartView</a>{page.category === 'guide' && page.path !== '/guides' && <><span>/</span><a href="/guides">Guides</a></>}<span>/</span><span>{page.title}</span></nav>
    <header className="fcv-content-heading">
      <h1>{page.title}</h1><p>{page.intro}</p>
      <div className="fcv-content-meta"><span>FirstChartView</span><time dateTime={updated}>Updated {updatedLabel}</time></div>
      {page.actions && <div className="fcv-content-actions">{page.actions.map((action, index) => <TrackedLink href={action.href} event="open_chart" className={index === 0 ? 'fcv-primary' : 'fcv-secondary'} key={action.href}>{action.label}<ArrowUpRight size={17} aria-hidden="true" /></TrackedLink>)}</div>}
    </header>
    {page.figure && <ProductFigure figure={page.figure} lead />}
    <div className="fcv-content-layout">
      <article>{page.sections.map((section, index) => <section id={'section-' + index} key={section.title}>
        <h2>{section.title}</h2>{section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        {section.steps && <ol>{section.steps.map(step => <li key={step}>{step}</li>)}</ol>}
        {section.table && <CoverageTable table={section.table} />}
        {section.figure && <ProductFigure figure={section.figure} />}
        {section.links && <div className="fcv-reading-links">{section.links.map(link => link.href.startsWith('/?')?<TrackedLink href={link.href} event="open_chart" key={link.href}>{link.label}<ArrowRight size={15} aria-hidden="true" /></TrackedLink>:<a href={link.href} key={link.href} {...(link.href.startsWith('https:') ? { target: '_blank', rel: 'noreferrer' } : {})}>{link.label}<ArrowRight size={15} aria-hidden="true" /></a>)}</div>}
      </section>)}</article>
      <aside>
        <h2>On this page</h2><nav aria-label="Article contents">{page.sections.map((section, index) => <a href={'#section-' + index} key={section.title}>{section.title}</a>)}</nav>
        <TrackedLink href="/" event="open_chart" className="fcv-primary">Open chart<ArrowUpRight size={17} aria-hidden="true" /></TrackedLink>
        <a href={'/docs-text' + page.path + '.md'} className="fcv-markdown-link">Read as Markdown</a><p>Real market data. Simulated trades. Check source and execution assumptions.</p>
      </aside>
    </div>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbSchema(crumbs)) }} />
    {page.category === 'guide' && page.path !== '/guides' && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd({ '@context': 'https://schema.org', '@type': 'Article', headline: page.title, description: page.description, datePublished: CONTENT_UPDATED, dateModified: updated, mainEntityOfPage: absoluteUrl(page.path), author: { '@type': 'Organization', name: SITE_NAME, url: absoluteUrl('/about') }, publisher: { '@id': absoluteUrl('/#publisher') } }) }} />}
  </main></SiteShell>;
}

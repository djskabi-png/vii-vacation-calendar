import { SiteLoadingMark } from "./site-loading-mark";

export function RegionalSearchLoading({ title, status = title }: { title: string; status?: string }) {
  return <main id="main-content" className="results-page regional-search-loading" data-vii-route-loading="results" aria-busy="true" aria-label={title}>
    <section className="results-heading shell"><div role="heading" aria-level={1} style={{ margin: 0, fontSize: "clamp(2rem, 3.2vw, 3rem)", lineHeight: 1.08, fontWeight: 700 }}>{title}</div></section>
    <div className="regional-search-loading__feedback"><SiteLoadingMark /><span className="sr-only" role="status">{status}</span></div>
  </main>;
}

import { SiteLoadingMark } from "./site-loading-mark";

export function ResultsLoading({ label }: { label: string }) {
  return <div className="vii-results-loading" data-vii-results-loading>
    <SiteLoadingMark />
    <span role="status">{label}</span>
  </div>;
}

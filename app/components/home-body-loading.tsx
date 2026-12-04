import "./home-body-loading.css";
import { SiteLoadingMark } from "./site-loading-mark";

export function HomeBodyLoading({ label }: { label: string }) {
  return <div className="home-body-loading" data-vii-home-body-loading aria-busy="true">
    <span className="sr-only" role="status">{label}</span>
    <SiteLoadingMark />
  </div>;
}

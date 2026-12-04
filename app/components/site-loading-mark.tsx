/* eslint-disable @next/next/no-img-element */
import "./home-body-loading.css";

export function SiteLoadingMark() {
  return <span className="vii-loading-mark" aria-hidden="true">
    <img src="/vii-logo.png" alt="" title="" data-image-role="decorative" width={69} height={54} />
  </span>;
}

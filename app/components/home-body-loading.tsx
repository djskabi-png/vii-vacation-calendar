import "./home-body-loading.css";

export function HomeBodyLoading({ label }: { label: string }) {
  return <div className="home-body-loading" data-vii-home-body-loading aria-busy="true">
    <span className="sr-only" role="status">{label}</span>
    <div className="home-body-loading__mark" aria-hidden="true">
      <img src="/vii-logo.png" alt="" title="" data-image-role="decorative" width={84} height={60} />
    </div>
  </div>;
}

import Link from "next/link";

export type BreadcrumbTrailItem = {
  name: string;
  path?: string;
};

export function BreadcrumbTrail({ items, className = "", mobileParent }: { items: BreadcrumbTrailItem[]; className?: string; mobileParent?: BreadcrumbTrailItem & { path: string } }) {
  return (
    <nav className={`shell breadcrumbs ${className}`.trim()} data-mobile-parent={mobileParent ? "" : undefined} aria-label="פירורי לחם">
      {mobileParent && <Link className="breadcrumbs__mobile-parent" href={mobileParent.path} prefetch={false}>
        <span className="breadcrumbs__separator" aria-hidden="true">
          <svg viewBox="0 0 12 16" focusable="false"><path d="M4 3.5 8.5 8 4 12.5" /></svg>
        </span>
        {mobileParent.name}
      </Link>}
      <ol className="breadcrumbs__list">
        {items.map((item, index) => {
          const current = index === items.length - 1;
          return (
            <li className="breadcrumbs__item" key={`${item.name}-${index}`}>
              {index > 0 ? (
                <span className="breadcrumbs__separator" aria-hidden="true">
                  <svg viewBox="0 0 12 16" focusable="false">
                    <path d="M8.5 3.5 4 8l4.5 4.5" />
                  </svg>
                </span>
              ) : null}
              {!current && item.path ? <Link href={item.path} prefetch={false}>{item.name}</Link> : <span aria-current={current ? "page" : undefined}>{item.name}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

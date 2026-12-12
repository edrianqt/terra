import Link from 'next/link';

const NAV = [
  { href: '/monitor', label: 'Monitor' },
  { href: '/observe', label: 'Observe' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/satellites', label: 'Satellites' },
  { href: '/philippines', label: 'Philippines' },
  { href: '/about', label: 'About' },
];
export { NAV };

export function Header({ view, current, status }: { view: string; current: string; status?: React.ReactNode }) {
  return (
    <header className="topbar">
      <div className="brand">
        <Link href="/" className="brand-mark" aria-label="TERRA home">TERRA.</Link>
        <span className="brand-sep" aria-hidden>/</span>
        <h1 className="brand-view">{view}</h1>
      </div>
      <nav className="topnav" aria-label="Sections">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} aria-current={n.href === current ? 'page' : undefined}>
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="topstatus">{status}</div>
      {/* ≤900 px: the inline nav is hidden, so offer every section here (works without JS) */}
      <details className="mnav">
        <summary aria-label="Menu">Menu</summary>
        <nav aria-label="Sections (menu)">
          <Link href="/">Home</Link>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={n.href === current ? 'page' : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
      </details>
    </header>
  );
}

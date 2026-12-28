import { useEffect, useState } from 'react';
import { Overview } from './pages/Overview.tsx';
import { Puts } from './pages/Puts.tsx';
import { Writers } from './pages/Writers.tsx';
import { TryIt } from './pages/TryIt.tsx';

const PAGES = [
  { path: '#/', label: 'Overview', page: Overview },
  { path: '#/try', label: 'Try it', page: TryIt },
  { path: '#/puts', label: 'Puts', page: Puts },
  { path: '#/writer', label: 'Writers', page: Writers },
];

export function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => {
      setHash(location.hash);
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const current = PAGES.find((p) => p.path === hash) ?? PAGES[0];
  const Page = current.page;
  return (
    <>
      <header className="bar">
        <a className="brand" href="#/">
          Hardfloor
        </a>
        <nav aria-label="Pages">
          {PAGES.map((p) => (
            <a key={p.path} href={p.path} aria-current={p === current ? 'page' : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
        <span className="net">Stellar testnet</span>
      </header>
      <main>
        <Page />
      </main>
    </>
  );
}

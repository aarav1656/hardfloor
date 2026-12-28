import { useEffect, useRef } from 'react';
import { EXPLORER } from './config.ts';
import { DEPLOYMENT } from './deployment.ts';
import { PAGES } from './pages.ts';
import { BeforeYouSend } from './pages/BeforeYouSend.tsx';
import { Home } from './pages/Home.tsx';
import { HowItWorks } from './pages/HowItWorks.tsx';
import { NoOracle } from './pages/NoOracle.tsx';
import { Proof } from './pages/Proof.tsx';
import { Puts } from './pages/Puts.tsx';
import { TryIt } from './pages/TryIt.tsx';
import { Why } from './pages/Why.tsx';
import { Writers } from './pages/Writers.tsx';
import { Link, usePath } from './router.tsx';

const NAV = [
  ['/how-it-works', 'How it works'],
  ['/why', 'Who needs it'],
  ['/no-oracle', 'No oracle'],
  ['/before-you-send', 'Before you send'],
  ['/proof', 'Proof'],
  ['/puts', 'Puts'],
];

function page(path: string) {
  if (path.startsWith('/puts')) return <Puts view={path === '/puts/write' ? 'write' : path === '/puts/headers' ? 'headers' : 'list'} />;
  if (path === '/how-it-works') return <HowItWorks />;
  if (path === '/why') return <Why />;
  if (path === '/no-oracle') return <NoOracle />;
  if (path === '/before-you-send') return <BeforeYouSend />;
  if (path === '/proof') return <Proof />;
  if (path === '/writers') return <Writers />;
  if (path === '/try') return <TryIt />;
  return <Home />;
}

const Links = ({ path }: { path: string }) =>
  NAV.map(([to, label]) => (
    <Link key={to} to={to} aria-current={path === to || path.startsWith(`${to}/`) ? 'page' : undefined}>
      {label}
    </Link>
  ));

export function App() {
  const asked = usePath();
  const path = PAGES.some((p) => p.path === asked) ? asked : '/';
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.title = PAGES.find((p) => p.path === path)!.title;
    if (menu.current?.matches(':popover-open')) menu.current.hidePopover();
  }, [path]);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className={path === '/' ? 'top over' : 'top'}>
        <div className="wrap">
          <Link className="brand" to="/">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="7" fill="#ff8a1f" />
              <path d="M0 16h24v7H0z" fill="#0f3b2c" />
            </svg>
            Hardfloor
          </Link>
          <nav aria-label="Main">
            <Links path={path} />
          </nav>
          <Link className="btn" to="/try">
            Try it
          </Link>
          <button type="button" className="menu-button" popoverTarget="menu">
            Menu
          </button>
          <div id="menu" popover="auto" ref={menu}>
            <nav aria-label="Menu">
              <Links path={path} />
            </nav>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className={path === '/' ? 'home' : 'wrap'}>
        {page(path)}
      </main>
      <footer>
        <div className="wrap">
          <p className="close">Falls on the floor, not through it.</p>
          <nav aria-label="Footer">
            <div>
              <h2>Learn</h2>
              <Link to="/how-it-works">How it works</Link>
              <Link to="/why">Who needs it</Link>
              <Link to="/no-oracle">No oracle</Link>
              <Link to="/before-you-send">Before you send</Link>
            </div>
            <div>
              <h2>Use</h2>
              <Link to="/try">Try it</Link>
              <Link to="/puts">Puts on sale</Link>
              <Link to="/puts/write">Write a put</Link>
              <Link to="/writers">Writer accounts</Link>
            </div>
            <div>
              <h2>Check</h2>
              <Link to="/proof">Proof</Link>
              <a href="https://github.com/aarav1656/hardfloor" target="_blank" rel="noreferrer">
                Source
              </a>
              {DEPLOYMENT && (
                <a href={`${EXPLORER}/contract/${DEPLOYMENT.puts.id}`} target="_blank" rel="noreferrer">
                  Put contract
                </a>
              )}
            </div>
          </nav>
          <p className="fine">Runs on Stellar testnet. Do not send real bitcoin. The payout is test USDC with no value.</p>
        </div>
      </footer>
    </>
  );
}

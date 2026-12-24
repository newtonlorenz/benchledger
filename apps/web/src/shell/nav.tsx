/** Getting around: a labelled sidebar on a desk, a tab bar under the thumb on a phone. */
import { Link, useLocation } from "wouter";
import { Boxes, Cable, FolderKanban, Hammer, Printer, Search, Settings, ShoppingCart, WifiOff } from "lucide-react";
import { useConnected } from "../api/live.js";
import { useNow, waitingFor } from "../api/queue.js";
import { useOp } from "../api/hooks.js";
import { Button, Cover, IconButton, Mat, cx } from "../kit/index.js";
import { DemoNote } from "../screens/settings/demo-note.js";
import { purchasesOf } from "../screens/shopping/purchases.js";
import { AddButton, AddMenu } from "./add.js";
import css from "./nav.module.css";

const PLACES = [
  { href: "/", label: "Bench", icon: Hammer },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/stock", label: "Stock", icon: Boxes },
  { href: "/shopping", label: "Shopping", icon: ShoppingCart },
  { href: "/machines", label: "Machines", icon: Printer }
] as const;

const isHere = (location: string, href: string): boolean => (href === "/" ? location === "/" : location === href || location.startsWith(`${href}/`));

function useCounts(): { waiting: number; toBuy: number; name: string; projects: { id: string; slug: string; name: string; coverId: string | null; forYou: number }[] } {
  const overview = useOp("workshop_overview", {});
  const shopping = useOp("get_shopping", {});
  const now = useNow(60_000);
  return {
    waiting: overview.data ? waitingFor(overview.data, now).length : 0, toBuy: shopping.data ? purchasesOf(shopping.data).length : 0, name: overview.data?.workshop.name ?? "BenchLedger",
    projects: (overview.data?.projects ?? []).filter((project) => project.stage !== "done" && project.stage !== "idea").slice(0, 5)
  };
}

interface BarProps {
  sample: boolean;
  onSearch: () => void;
}

export function Sidebar({ sample, onSearch }: BarProps) {
  const [location] = useLocation();
  const { waiting, toBuy, name, projects } = useCounts();
  const connected = useConnected();
  const count: Record<string, number> = { "/": waiting, "/shopping": toBuy };
  return (
    <aside className={css.side}>
      <Link href="/" className={css.brand}>
        <img src="/mark.svg" alt="" width="34" height="34" />
        <span><b>BenchLedger</b><small>{name}</small></span>
      </Link>
      <div className={css.quick}>
        <Button icon={<Search aria-hidden />} onClick={onSearch} className={css.search!} aria-keyshortcuts="Meta+K Control+K">Search<kbd aria-hidden>{/mac/iu.test(navigator.userAgent) ? "⌘K" : "Ctrl K"}</kbd></Button>
        <AddMenu />
      </div>
      <nav aria-label="Main" className={css.places}>
        {PLACES.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} aria-current={isHere(location, href) ? "page" : undefined}>
            <Icon aria-hidden />
            {label}
            {count[href] ? <span className={cx(css.badge, href === "/" && css.badgeYou)}>{count[href]}<span className="visually-hidden">{href === "/" ? " waiting for you" : " to buy"}</span></span> : null}
          </Link>
        ))}
      </nav>
      {projects.length > 0 && (
        <nav aria-label="Working on" className={css.projects}>
          <h2>Working on</h2>
          {projects.map((project) => (
            <Link key={project.id} href={`/projects/${project.slug}`} aria-current={isHere(location, `/projects/${project.slug}`) ? "page" : undefined}>
              <Mat scale={5} className={css.mini}><Cover id={project.coverId} name={project.name} /></Mat>
              <span>{project.name}</span>
              {project.forYou > 0 && <i title={`${project.forYou} waiting for you`} />}
            </Link>
          ))}
        </nav>
      )}
      <div className={css.foot}>
        {!connected && <p className={css.offline} role="status"><WifiOff aria-hidden />Not connected. Trying again.</p>}
        {sample && <div className={css.sample}><DemoNote /></div>}
        <nav aria-label="More" className={css.places}>
          <Link href="/connect" aria-current={isHere(location, "/connect") ? "page" : undefined}><Cable aria-hidden />Connect an assistant</Link>
          <Link href="/settings" aria-current={isHere(location, "/settings") ? "page" : undefined}><Settings aria-hidden />Settings</Link>
        </nav>
      </div>
    </aside>
  );
}

export function PhoneBar({ sample, onSearch }: BarProps) {
  const { name } = useCounts();
  const connected = useConnected();
  return (
    <>
      <header className={css.phoneBar}>
        <Link href="/" className={css.phoneBrand}><img src="/mark.svg" alt="" width="28" height="28" /><b>{connected ? name : "Not connected"}</b></Link>
        <IconButton label="Search" onClick={onSearch}><Search /></IconButton>
        <Link href="/settings" className={css.phoneGear} aria-label="Settings and assistants"><Settings aria-hidden /></Link>
      </header>
      {/* Scrolls away with the page: it is worth reading once, not a strip of every screen. */}
      {sample && <aside aria-label="About this workshop" className={css.phoneSample}><DemoNote /></aside>}
    </>
  );
}

export function TabBar() {
  const [location] = useLocation();
  const { waiting } = useCounts();
  return (
    <div className={css.tabBar}>
      <nav aria-label="Main">
        {PLACES.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} aria-current={isHere(location, href) ? "page" : undefined}>
            <span><Icon aria-hidden />{href === "/" && waiting > 0 && <i>{waiting}<span className="visually-hidden"> waiting for you</span></i>}</span>
            {label}
          </Link>
        ))}
      </nav>
      <AddButton />
    </div>
  );
}

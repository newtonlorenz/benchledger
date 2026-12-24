/** Which screen answers which address. */
import { Suspense, lazy } from "react";
import type { ReactNode } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import type { OpOutput } from "@benchledger/core/contract";
import { useLiveUpdates } from "./api/live.js";
import { useOp } from "./api/hooks.js";
import { useStatus } from "./api/status.js";
import { FlowProvider } from "./flows/index.js";
import { Boundary, Page, Problem, Waiting, useKeptFocus } from "./kit/index.js";
import { Bench } from "./screens/bench/bench.js";
import { useKeptScroll } from "./shell/scroll.js";
import { Alone, Shell } from "./shell/shell.js";

const AllActivity = lazy(() => import("./screens/bench/activity.js"));
const Projects = lazy(() => import("./screens/projects/projects.js"));
const Project = lazy(() => import("./screens/project/project.js"));
const Build = lazy(() => import("./screens/project/build.js"));
const Stock = lazy(() => import("./screens/stock/stock.js"));
const Labels = lazy(() => import("./screens/stock/labels.js"));
const Count = lazy(async () => ({ default: (await import("./screens/stock/stocktake.js")).Stocktake }));
const Shopping = lazy(() => import("./screens/shopping/shopping.js"));
const Machines = lazy(() => import("./screens/machines/machines.js"));
const Connect = lazy(() => import("./screens/connect/connect.js"));
const Settings = lazy(() => import("./screens/settings/settings.js"));
const Welcome = lazy(() => import("./screens/welcome/welcome.js"));
const SignIn = lazy(() => import("./screens/welcome/sign-in.js"));

export function App() {
  const status = useStatus();
  useLiveUpdates(status.data?.access.signedIn ?? false);
  useKeptScroll();
  useKeptFocus();
  if (status.isPending) return null;
  if (!status.data) return <Page title="BenchLedger"><Problem error={status.error} onRetry={() => void status.refetch()} /></Page>;
  if (status.data.access.mode === "setup") return <Suspense fallback={null}><Welcome status={status.data} /></Suspense>;
  if (!status.data.access.signedIn) return <Suspense fallback={null}><SignIn status={status.data} /></Suspense>;
  return (
    <FlowProvider>
      <Suspense fallback={null}>
        <Switch>
          {/* Building and counting take the whole screen: big type, one thing at a time, nothing else to touch by accident. */}
          <Route path="/projects/:project/build"><Guard><Build /></Guard></Route>
          <Route path="/stock/count"><Guard><Alone leave="Stop counting" href="/stock"><Count /></Alone></Guard></Route>
          <Route path="/stock/labels"><Guard><Labels /></Guard></Route>
          <Route>
            <Shell demo={status.data.demo}>
              <Guard>
                <Suspense fallback={<Page title=""><Waiting /></Page>}>
                  <Screens />
                </Suspense>
              </Guard>
            </Shell>
          </Route>
        </Switch>
      </Suspense>
    </FlowProvider>
  );
}

function Screens() {
  return (
    <Switch>
      <Route path="/"><Bench /></Route>
      <Route path="/activity"><AllActivity /></Route>
      <Route path="/projects"><Projects /></Route>
      <Route path="/projects/:project/:tab?/:open?"><Project /></Route>
      <Route path="/stock/:item?"><Stock /></Route>
      <Route path="/shopping/:order?"><Shopping /></Route>
      <Route path="/machines/:machine?"><Machines /></Route>
      <Route path="/connect"><Connect /></Route>
      <Route path="/settings"><Settings /></Route>
      <Route path="/go/:id">{({ id }) => <Go id={id} />}</Route>
      <Route path="/signin"><AfterSignIn /></Route>
      <Route><Page title="Not here"><Problem error={null} /></Page></Route>
    </Switch>
  );
}

/** Where a sign-in link leads once you are in: back to the page that asked for it. */
function AfterSignIn() {
  const next = new URLSearchParams(window.location.search).get("next") ?? "/";
  // Only paths on this server. Anything else could send people to a stranger's page.
  if (!/^\/(?![/\\])/u.test(next)) return <Redirect to="/" replace />;
  if (next.startsWith("/oauth/")) {
    window.location.replace(next);
    return null;
  }
  return <Redirect to={next} replace />;
}

/** Turns any code, from a label, a chat or a link, into the screen that shows it. */
function Go({ id }: { id: string }) {
  const { data, error } = useOp("fetch", { id: decodeURIComponent(id) });
  const projects = useOp("list_projects", {});
  const archived = useOp("list_projects", { archived: true }, { enabled: Boolean(data?.projectId) && projects.isSuccess && !projects.data.projects.some((row) => row.id === data?.projectId) });
  const failed = error ?? projects.error ?? archived.error;
  if (failed) return <Page title="Not here"><Problem error={failed} /></Page>;
  if (!data) return <Page title=""><Waiting /></Page>;
  if (data.type === "item") {
    const { item } = data.data as { item: { id: string; kind: string } };
    return <Redirect to={item.kind === "machine" ? `/machines/${item.id}` : `/stock/${item.id}`} replace />;
  }
  if (data.type === "order") return <Redirect to={`/shopping/${data.id}`} replace />;
  if (data.type === "activity") return <Redirect to={`/activity?change=${data.id}`} replace />;
  if (!data.projectId) return <Redirect to={withoutProject(data)} replace />;
  const project = [...(projects.data?.projects ?? []), ...(archived.data?.projects ?? [])].find((row) => row.id === data.projectId);
  if (!project) return archived.isSuccess ? <Page title="Not here"><Problem error={null} /></Page> : <Page title=""><Waiting /></Page>;
  const tab = { project: "", version: "/versions", need: "/parts", step: "/steps", check: "/checks", task: "/tasks", run: "/runs", file: "/files", note: "/notes" }[data.type];
  return <Redirect to={`/projects/${project.slug}${tab}${tab ? `/${data.id}` : ""}`} replace />;
}

/** Runs, notes and tasks that belong to no project live at their machine, under Recipes and lessons, on the Bench or with a stock item. */
function withoutProject({ id, type, data }: OpOutput<"fetch">): string {
  const about = data as { machineId?: string | null; itemId?: string | null; status?: string; who?: string };
  if (type === "run") return `/machines/${about.machineId ?? "what-worked"}?run=${id}`;
  if (type === "note") return `/machines/what-worked?note=${id}`;
  if (type === "task" && about.status === "open" && about.who === "you") return `/?task=${id}`;
  return about.itemId ? `/stock/${about.itemId}` : "/";
}

/** One broken screen should not take the rest down. Moving somewhere else clears it. */
function Guard({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <Boundary key={location.split("/")[1]} fallback={(error, retry) => <Page title="Something broke"><Problem error={error} onRetry={retry} /></Page>}>{children}</Boundary>;
}

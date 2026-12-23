import { lazy, Suspense, useSyncExternalStore } from "react";
import { Workspace } from "../features/workspace/Workspace";

const SampleDashboard = lazy(() =>
  import("../features/overview/SampleDashboard").then((module) => ({
    default: module.SampleDashboard,
  })),
);

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  if (hash === "#sample")
    return (
      <Suspense fallback={<p role="status">Opening sample dashboard…</p>}>
        <SampleDashboard />
      </Suspense>
    );
  return (
    <Workspace
      key={hash}
      demo={hash === "#demo" || hash === "#demo-analytics"}
    />
  );
}

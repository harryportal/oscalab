import { lazy } from "react";
import UnifiedCpu from "./UnifiedCpu";
import { Home, Experiments } from "./Home";
import { Concepts, Exercises, Reference } from "./Library";
import { Race, Scheduling } from "./OsLabs";
import { useCompiledTrace } from "./store";
import { PageHeader, Unavailable } from "./workspace";
import type { PageId } from "./ui-logic";

// Heavy workspaces (CodeMirror, large SVGs, engines) load on first visit.
const BranchLab = lazy(() => import("./BranchLab"));
const CoherenceLab = lazy(() => import("./CoherenceLab"));
const OooWorkspace = lazy(() => import("./OooWorkspace"));
const MultiCore = lazy(() => import("./MultiCore"));
const Motherboard = lazy(() => import("./Motherboard"));
const DeepCpu = lazy(() => import("./DeepCpu"));
const Workbench = lazy(() => import("./Workbench"));
const CpuExplorer = lazy(() => import("./CpuExplorer"));
const CpuReference = lazy(() => import("./CpuReference"));
const VirtualMemory = lazy(() => import("./VirtualMemory"));
const Insights = lazy(() => import("./Insights"));
const Learn = lazy(() => import("./Learn"));
const OstepLab = lazy(() => import("./OstepLab"));

type Go = (id: PageId, param?: string) => void;

function UnifiedPage({ go }: { go: Go }) {
  const compiled = useCompiledTrace();
  return (
    <>
      <PageHeader
        eyebrow="CPU Architecture"
        title="Unified Execution"
        description="Your latest trace on a simulated multicore with ROB, caches and a scheduler."
        fidelity={["emulated", "simulated"]}
        actions={
          compiled && (
            <span className="tb-readout">
              Compiled {new Date(compiled.compiledAt).toLocaleTimeString()} · -O{compiled.optimization}
            </span>
          )
        }
      />
      {compiled ? (
        <UnifiedCpu trace={compiled.trace} />
      ) : (
        <Unavailable title="No compiled trace yet">
          Compile in{" "}
          <button className="link-button" onClick={() => go("codecpu")}>
            C++ to CPU
          </button>{" "}
          first.
        </Unavailable>
      )}
    </>
  );
}

export function renderPage(id: PageId, go: Go, param: string | null) {
  switch (id) {
    case "home":
      return <Home go={go} />;
    case "experiments":
      return <Experiments go={go} />;
    case "ostep":
      return <OstepLab key={param ?? "4"} chapterId={param} go={go} />;
    case "codecpu":
      return <Workbench />;
    case "unified":
      return <UnifiedPage go={go} />;
    case "insights":
      return <Insights go={go} />;
    case "ooo":
      return <OooWorkspace />;
    case "branch":
      return <BranchLab />;
    case "coherence":
      return <CoherenceLab />;
    case "cpu":
      return <DeepCpu />;
    case "multicore":
      return <MultiCore />;
    case "vm":
      return <VirtualMemory />;
    case "race":
      return <Race />;
    case "scheduling":
      return <Scheduling />;
    case "board":
      return <Motherboard openLab={go} />;
    case "explorer":
      return <CpuExplorer go={go} />;
    case "cpu-reference":
      return <CpuReference componentId={param} go={go} />;
    case "learn":
      return <Learn go={go} lessonId={param} renderLab={(lab) => renderPage(lab, go, null)} />;
    case "exercises":
      return <Exercises go={go} />;
    case "concepts":
      return <Concepts go={go} />;
    case "reference":
      return <Reference focus={param} />;
  }
}

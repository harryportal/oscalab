import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

type Props = { title: string; resetKey?: unknown; onReset?: () => void; children: React.ReactNode };
type State = { error: Error | null };

/** Contains render/simulation errors to one panel; clears automatically when resetKey changes. */
export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error(`${this.props.title} failed:`, error, info.componentStack);
  }
  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  reset = () => {
    this.props.onReset?.();
    this.setState({ error: null });
  };
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="panel" role="alert" style={{ display: "grid", gap: 10 }}>
        <div className="panel-title">
          <span>
            <AlertTriangle size={16} /> {this.props.title.toUpperCase()} UNAVAILABLE
          </span>
        </div>
        <p className="aside-copy">
          This panel hit an unexpected error while simulating or rendering the trace. The rest of the lab is
          unaffected.
        </p>
        <pre style={{ color: "#ff9f9f", whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 }}>
          {error.message}
        </pre>
        <div className="transport">
          <button className="primary" onClick={this.reset}>
            <RotateCcw size={16} /> Reset panel
          </button>
        </div>
      </div>
    );
  }
}

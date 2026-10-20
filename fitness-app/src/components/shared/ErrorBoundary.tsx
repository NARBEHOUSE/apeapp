import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface State {
  error: Error | null;
}

// Catches a crash in a screen so it shows what happened and a way out instead of
// going blank. Keyed by route in Layout, so moving to another tab starts fresh.
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen crashed:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="bg-surface rounded-2xl p-4 space-y-3">
        <div className="text-sm font-medium">This screen hit an error</div>
        <p className="text-[0.6875rem] text-text-muted">
          Your data is safe. Reload to try again. If it keeps happening, send this message along with your report:
        </p>
        <pre className="text-[0.625rem] text-text-muted whitespace-pre-wrap break-words">{this.state.error.message}</pre>
        <button onClick={() => window.location.reload()} className="btn-primary w-full text-sm">
          Reload
        </button>
      </div>
    );
  }
}

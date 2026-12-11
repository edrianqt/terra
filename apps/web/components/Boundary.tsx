'use client';
import { Component, type ReactNode } from 'react';

/** Local boundary so a failure in one panel (e.g. inspector) never takes the globe down with it. */
export class Boundary extends Component<{ label: string; children: ReactNode; resetKey?: unknown }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  componentDidCatch(err: Error) {
    console.error(`[TERRA] ${this.props.label} failed`, err);
  }
  componentDidUpdate(prev: { resetKey?: unknown }) {
    if (prev.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null });
  }
  render() {
    if (this.state.err)
      return (
        <div className="card" role="alert" style={{ margin: 12 }}>
          <p className="card-main">{this.props.label} could not be displayed.</p>
          <button className="btn ghost" onClick={() => this.setState({ err: null })}>Retry</button>
        </div>
      );
    return this.props.children;
  }
}

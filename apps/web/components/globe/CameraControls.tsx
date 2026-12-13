'use client';
import type { RefObject } from 'react';
import type { GlobeController } from './controller';

/** Zoom, pan and reset buttons: single-pointer alternatives to dragging and scrolling the globe (WCAG 2.5.7). */
export function CameraControls({ ctl }: { ctl: RefObject<GlobeController | null> }) {
  return (
    <div className="globe-ctrls" role="group" aria-label="Camera">
      <button className="icon-btn" aria-label="Zoom in" onClick={() => ctl.current?.zoom(0.6)}>+</button>
      <button className="icon-btn" aria-label="Zoom out" onClick={() => ctl.current?.zoom(1.6)}>−</button>
      <div className="pan-pad" role="group" aria-label="Pan">
        <button className="icon-btn n" aria-label="Pan north" onClick={() => ctl.current?.pan(0, 1)}>↑</button>
        <button className="icon-btn w" aria-label="Pan west" onClick={() => ctl.current?.pan(-1, 0)}>←</button>
        <button className="icon-btn e" aria-label="Pan east" onClick={() => ctl.current?.pan(1, 0)}>→</button>
        <button className="icon-btn s" aria-label="Pan south" onClick={() => ctl.current?.pan(0, -1)}>↓</button>
      </div>
      <button className="icon-btn" aria-label="Reset view" title="Reset view" onClick={() => ctl.current?.flyHome()}>⌂</button>
    </div>
  );
}

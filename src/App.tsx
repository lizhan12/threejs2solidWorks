import { useEffect, useRef, useState } from 'react';
import { CADApp } from './app/CADApp';
import { TopBar } from './components/TopBar';
import { FeatureTree } from './components/FeatureTree';
import { PropertyPanel } from './components/PropertyPanel';
import { StatusBar } from './components/StatusBar';
import { ViewportOverlay } from './components/ViewportOverlay';
import { ContextMenu } from './components/ContextMenu';

const DEBUG_HOOK = (() => {
  if (typeof window === 'undefined') return false;
  return (
    import.meta.env.DEV ||
    new URLSearchParams(window.location.search).has('debug')
  );
})();

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [app, setApp] = useState<CADApp | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    let instance: CADApp | null = null;
    try {
      instance = new CADApp(hostRef.current);
      setApp(instance);
      if (DEBUG_HOOK) {
        (window as unknown as { __cad?: CADApp }).__cad = instance;
      }
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : '无法初始化 WebGL 场景');
    }
    return () => {
      instance?.dispose();
      if (DEBUG_HOOK) {
        const w = window as unknown as { __cad?: CADApp };
        if (w.__cad === instance) delete w.__cad;
      }
    };
  }, []);

  return (
    <div className="app-shell">
      {app ? <TopBar app={app} /> : <div className="topbar topbar-placeholder" />}

      <div className="workspace">
        {app && <FeatureTree app={app} />}

        <main className="viewport-host" ref={hostRef}>
          {!app && !error && (
            <div className="viewport-message">
              <div className="spinner" />
              <span>正在初始化 WebGL 场景…</span>
            </div>
          )}
          {error && (
            <div className="viewport-message error">
              <strong>无法启动三维视口</strong>
              <span>{error}</span>
              <small>请确认浏览器已启用 WebGL / 硬件加速。</small>
            </div>
          )}
          {app && <ViewportOverlay app={app} />}
          {app && <ContextMenu app={app} />}
        </main>

        {app && <PropertyPanel app={app} />}
      </div>

      {app ? <StatusBar app={app} /> : <footer className="statusbar" />}
    </div>
  );
}

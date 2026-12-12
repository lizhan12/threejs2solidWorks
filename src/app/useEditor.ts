import { useSyncExternalStore } from 'react';
import { CADApp, EditorSnapshot } from './CADApp';

export function useEditor(app: CADApp): EditorSnapshot {
  return useSyncExternalStore(app.subscribe, app.getSnapshot, app.getSnapshot);
}

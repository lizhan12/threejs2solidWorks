import { CADDocument } from '../model/CADDocument';
import { CADDocumentData } from '../model/types';

export interface CommandEntry {
  label: string;
  before: CADDocumentData;
  after: CADDocumentData;
}

/**
 * 命令系统（T11）。
 * 采用“文档快照”事务：拖动开始时 begin()，结束时 commit()，
 * 因此一次拖动只产生一条撤销记录，而不是每帧一条。
 */
export class CommandManager {
  private undoStack: CommandEntry[] = [];
  private redoStack: CommandEntry[] = [];
  private readonly limit = 120;

  constructor(private doc: CADDocument) {}

  begin(): CADDocumentData {
    return this.doc.toJSON();
  }

  /** 提交一次事务。无变化时返回 false。 */
  commit(label: string, before: CADDocumentData): boolean {
    const after = this.doc.toJSON();
    if (JSON.stringify(before) === JSON.stringify(after)) return false;
    this.undoStack.push({ label, before, after });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    return true;
  }

  /** 立即执行并记录一条命令 */
  run(label: string, mutate: () => void): boolean {
    const before = this.begin();
    mutate();
    return this.commit(label, before);
  }

  undo(): string | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    this.doc.load(entry.before);
    return entry.label;
  }

  redo(): string | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    this.doc.load(entry.after);
    return entry.label;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  redoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

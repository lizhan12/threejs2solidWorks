import { useEffect, useRef, useState } from 'react';

interface NumberFieldProps {
  value: number;
  onCommit: (value: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  disabled?: boolean;
  title?: string;
}

function format(value: number, precision: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(precision));
  return String(rounded);
}

/**
 * 精确输入框：回车 / 失焦提交；Esc 取消。
 * 拖动时外部值变化会被同步，但不会覆盖正在输入的内容。
 */
export function NumberField({
  value,
  onCommit,
  unit,
  min,
  max,
  step = 1,
  precision = 2,
  disabled,
  title,
}: NumberFieldProps) {
  const [text, setText] = useState(() => format(value, precision));
  const focused = useRef(false);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(format(value, precision));
  }, [value, precision]);

  const commit = () => {
    const raw = text.trim();
    if (!raw) {
      setText(format(value, precision));
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setText(format(value, precision));
      return;
    }
    let v = parsed;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    // 先恢复为当前受控值；若 onCommit 接受修改，useEffect 会同步为最新值；若被拒绝或钳位回原值，不会残留错误文本
    setText(format(value, precision));
    if (v !== value) onCommit(v);
  };

  return (
    <div className={`num-field${disabled ? ' disabled' : ''}`} title={title}>
      <input
        type="number"
        value={text}
        step={step}
        disabled={disabled}
        onFocus={() => {
          focused.current = true;
          cancelled.current = false;
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          focused.current = false;
          if (cancelled.current) {
            cancelled.current = false;
            setText(format(value, precision));
            return;
          }
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            cancelled.current = true;
            setText(format(value, precision));
            (e.target as HTMLInputElement).blur();
          }
          e.stopPropagation();
        }}
      />
      {unit && <span className="num-unit">{unit}</span>}
    </div>
  );
}

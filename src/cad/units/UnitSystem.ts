/**
 * 单位系统（T02）。
 * 世界单位 = mm。所有模块不允许自行换算，只能通过这里。
 */

export const MM = 1;
export const UNIT_NAME = 'mm';

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function snapTo(value: number, step: number): number {
  if (!Number.isFinite(step) || step <= 0) return value;
  return Math.round(value / step) * step;
}

/** 去掉浮点误差，用于输入框展示 */
export function round(value: number, digits = 3): number {
  const p = Math.pow(10, digits);
  return Math.round(value * p) / p;
}

/** 毫米格式化：123.4 mm */
export function formatMm(value: number, digits = 2): string {
  return `${round(value, digits).toFixed(digits)} mm`;
}

/** 从用户输入解析毫米数，支持 "100" / "100mm" / "100 mm" */
export function parseMm(input: string): number | null {
  const m = input.trim().match(/^(-?\d+(?:\.\d+)?)\s*(?:mm)?$/i);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

/** 从用户输入解析角度（度） */
export function parseDeg(input: string): number | null {
  const m = input.trim().match(/^(-?\d+(?:\.\d+)?)\s*(?:°|deg)?$/i);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

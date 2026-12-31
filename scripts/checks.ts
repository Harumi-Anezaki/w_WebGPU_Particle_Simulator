/** 検証1項目の結果 */
export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export const checks: Check[] = [];

export const check = (name: string, ok: boolean, detail: string): void => void checks.push({ name, ok, detail });

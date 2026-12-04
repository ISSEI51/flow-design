export type ContrastPair = readonly [foreground: string, background: string, minimum: number, kind: "text" | "ui", note: string]
export type ColorToken = (name: string) => number[]
export declare const pairs: ContrastPair[]
export declare function hex(value: string, token: string): number[]
export declare function ratio(a: number[], b: number[]): number
export declare function evaluateContrastPair(pair: ContrastPair, token: ColorToken, page: number[]): { ratio: number; pass: boolean }
export declare function evaluateChartPair(i: number, j: number, token: ColorToken): {
  deltaE: Record<string, number>
  minDeltaE: number
  lightness: number
  primary: boolean
  pass: boolean
}

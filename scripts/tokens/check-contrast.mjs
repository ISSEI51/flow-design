#!/usr/bin/env node
// Flow Design tokens: WCAG 2.x contrast and reference check for theme.css.
//
// Usage:  node scripts/tokens/check-contrast.mjs [path/to/theme.css]
// Output: one JSON object per line. Exit code 1 if a required pair fails
//         or a var() reference is undefined or circular.
//
// Scope
// - Reads custom properties from top-level :root blocks (blocks inside @media are ignored).
// - Checks every var() reference in those blocks for undefined and circular references.
// - Computes contrast for the pairs listed in `pairs` below.
//
// Constraints
// - Colors must resolve to 6-digit hex (#rrggbb). oklch(), rgb() and named colors
//   are not evaluated, so pairs must not use tokens with those values.
// - chart-1..chart-5 are also checked against each other (see `chartSeries` below):
//   CIEDE2000 color difference for normal vision and for simulated protanopia,
//   deuteranopia and tritanopia (Machado et al. 2009, severity 1.0), and the
//   CIELAB lightness difference (grayscale).
// - "token/NN" is the token at NN% opacity. It is composited over the color
//   underneath: the pair's background for a foreground, the page background
//   (--background) for a background. This matches Tailwind's /NN modifier.
// - "mix(token,black,NN)" is color-mix(in srgb, var(--token) NN%, black).
// - "token/NN@surface" composites the background over --surface instead of --background.
// - Compositing uses unrounded channel values. Pass/fail uses the unrounded ratio;
//   the ratio is rounded to 2 decimals only in the output.
// - Only the listed pairs are checked. Add a pair when a component uses a new
//   combination of foreground and background.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { hex, pairs, evaluateContrastPair, evaluateChartPair } from "./contrast-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] ?? resolve(here, "../../registry/foundation/theme.css");
const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const vars = {};
const top = css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
for (const block of top.matchAll(/:root\s*\{([^}]*)\}/g)) {
  for (const [, name, value] of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[name] = value.trim();
  }
}

function resolveVar(name, seen = []) {
  if (seen.includes(name)) throw new Error(`circular reference: ${[...seen, name].join(" -> ")}`);
  const v = vars[name];
  if (v === undefined) throw new Error(`undefined token: ${name}`);
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolveVar(ref[1], [...seen, name]) : v;
}

const token = (name) => hex(resolveVar(`--${name}`), `--${name}`);

let failed = 0;

for (const name of Object.keys(vars)) {
  for (const [, ref] of vars[name].matchAll(/var\((--[\w-]+)\)/g)) {
    try {
      resolveVar(ref, [name]);
    } catch (e) {
      failed++;
      console.log(JSON.stringify({ check: "reference", token: name, error: e.message }));
    }
  }
}

let page;
try {
  page = token("background");
} catch (e) {
  console.log(JSON.stringify({ check: "summary", error: e.message, failed: failed + 1 }));
  process.exit(1);
}
for (const [fg, bg, min, kind, note] of pairs) {
  let result;
  try {
    result = evaluateContrastPair([fg, bg, min, kind, note], token, page);
  } catch (e) {
    failed++;
    console.log(JSON.stringify({ check: "contrast", fg, bg, error: e.message, pass: false, note }));
    continue;
  }
  const { ratio: r, pass } = result;
  if (!pass) failed++;
  console.log(JSON.stringify({ check: "contrast", fg, bg, ratio: Math.round(r * 100) / 100, min, kind, pass, note }));
}

let seriesPairs = 0;
for (let i = 1; i <= 5; i++) {
  for (let j = i + 1; j <= 5; j++) {
    seriesPairs++;
    let result;
    try {
      result = evaluateChartPair(i, j, token);
    } catch (e) {
      failed++;
      console.log(JSON.stringify({ check: "chart-series", pair: `chart-${i}/chart-${j}`, error: e.message, pass: false }));
      continue;
    }
    const { deltaE, lightness, primary, pass } = result;
    if (!pass) failed++;
    const round = (v) => Math.round(v * 10) / 10;
    console.log(
      JSON.stringify({
        check: "chart-series",
        pair: `chart-${i}/chart-${j}`,
        deltaE: Object.fromEntries(Object.entries(deltaE).map(([k, v]) => [k, round(v)])),
        lightness: round(lightness),
        rule: primary ? "primary (1-3)" : "other",
        pass,
      })
    );
  }
}

console.log(JSON.stringify({ check: "summary", tokens: Object.keys(vars).length, pairs: pairs.length, chartSeriesPairs: seriesPairs, failed }));
process.exit(failed ? 1 : 0);

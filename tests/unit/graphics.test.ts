import { describe, expect, it } from "vitest";
import { explainerToStory, type ExplainerRequest } from "@/core/explainer";
import { mockExplainer } from "@/core/mock-stories";
import { buildTimeline } from "@/core/timeline";
import { GRAPHIC_ICONS, GRAPHIC_LAYOUTS } from "@/core/vocab";
import type { Graphic } from "@/core/story";
import { countUp, graphicSlots, layoutGraphic, placeText, sceneBoxes, type Box, type Measure } from "@/engine/graphics/layout";
import { ICON_NODES } from "@/engine/graphics/icons";
import { needsRtlFont } from "@/engine/renderer";

const request = (o: Partial<ExplainerRequest> = {}): ExplainerRequest => ({ topic: "internet", language: "en", durationSec: 45, recent: [], seed: 2, ...o });

describe("graphicSlots", () => {
  for (const layout of GRAPHIC_LAYOUTS) {
    for (let n = 1; n <= 4; n++) {
      it(`${layout} with ${n} icon(s) stays inside the frame and nothing overlaps`, () => {
        const slots = graphicSlots(layout, n);
        expect(slots).toHaveLength(n);
        for (const s of slots) {
          expect(s.size).toBeGreaterThan(60);
          expect(s.x - s.size / 2).toBeGreaterThanOrEqual(60); expect(s.x + s.size / 2).toBeLessThanOrEqual(1020);
          expect(s.y - s.size / 2 - 6).toBeGreaterThanOrEqual(180); expect(s.y + s.size / 2 + 6).toBeLessThanOrEqual(1430); // 6 px of float; a two-line caption reaches up to about y 1440
        }
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const a = slots[i]!, b = slots[j]!;
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(Math.max(a.size, b.size));
        }
      });
    }
  }
  it("ignores icons beyond four and never returns fewer than one slot", () => {
    expect(graphicSlots("steps", 7)).toHaveLength(4);
    expect(graphicSlots("cycle", 0)).toHaveLength(1);
  });
});

describe("icons", () => {
  it("has lucide node data for every icon id", () => {
    expect(Object.keys(ICON_NODES).sort()).toEqual([...GRAPHIC_ICONS].sort());
    for (const id of GRAPHIC_ICONS) {
      expect(ICON_NODES[id].length).toBeGreaterThan(0);
      for (const [tag] of ICON_NODES[id]) expect(["path", "circle", "rect", "line", "polyline", "polygon", "ellipse"]).toContain(tag);
    }
  });
});

describe("countUp", () => {
  it("counts the number in a stat up and keeps its words", () => {
    expect(countUp("2.4 GHz", 1)).toBe("2.4 GHz");
    expect(countUp("2.4 GHz", 0)).toBe("0.0 GHz");
    expect(countUp("2.4 GHz", 0.5)).toBe("1.2 GHz");
    expect(countUp("90%", 0.5)).toBe("45%");
    expect(countUp("5G", 0.2)).toBe("1G");
    expect(countUp("1,000+", 1)).toBe("1,000+");
    expect(countUp("1,000+", 0.5)).toBe("500+");
    expect(countUp("WOW", 0.3)).toBe("WOW");
  });
});

describe("needsRtlFont", () => {
  it("is true when only a graphic's heading or labels are Urdu", () => {
    const tl = buildTimeline(explainerToStory(mockExplainer(request()), request()));
    expect(needsRtlFont({ title: "English", timeline: tl })).toBe(false);
    const scenes = tl.scenes.map((s, i) => (i === 1 && s.graphic ? { ...s, graphic: { ...s.graphic, labels: ["راؤٹر"] } } : s));
    expect(needsRtlFont({ title: "English", timeline: { ...tl, scenes } })).toBe(true);
    const heading = tl.scenes.map((s, i) => (i === 0 && s.graphic ? { ...s, graphic: { ...s.graphic, heading: "لہریں" } } : s));
    expect(needsRtlFont({ title: "English", timeline: { ...tl, scenes: heading } })).toBe(true);
  });
});

// A stand-in for the canvas: Nastaliq is given tall ascent and deep descent, so the checks are on the safe side.
const measure: Measure = (text, size, rtl) => ({ w: [...text].length * size * (rtl ? 0.5 : 0.55), ascent: size * (rtl ? 1.3 : 0.78), descent: size * (rtl ? 0.8 : 0.3) });
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const LONG_UR = "سرور میں محفوظ کیا گیا بہت لمبا پیغام ہے", LONG_EN = "Playing games all day long on a phone";
const HEAD_UR = "ڈیٹا کا سفر بہت لمبا ہوتا ہے کیونکہ یہ ہر جگہ جاتا", HEAD_EN = "Why your phone gets warm when it charges";
const ICONS: Graphic["icons"] = ["laptop", "cloud", "server", "smartphone"];

describe("layoutGraphic", () => {
  const cases: { name: string; g: Graphic }[] = [];
  for (const layout of GRAPHIC_LAYOUTS) for (let n = 1; n <= 4; n++) for (const [lang, head, long] of [["ur", HEAD_UR, LONG_UR], ["en", HEAD_EN, LONG_EN]] as const) {
    const icons = ICONS.slice(0, n);
    cases.push({ name: `${layout} ${n} icons, ${lang} long labels`, g: { layout, heading: head, icons, labels: icons.map(() => long), stat: null, accent: "blue" } });
    cases.push({ name: `${layout} ${n} icons, ${lang} one short label and a stat`, g: { layout, heading: head.slice(0, 12), icons, labels: [long.slice(0, 6)], stat: "2.4 GHz", accent: "blue" } });
    cases.push({ name: `${layout} ${n} icons, no labels`, g: { layout, heading: head, icons, labels: [], stat: null, accent: "blue" } });
  }
  for (const { name, g } of cases) {
    it(`${name}: every text fits its box, above the captions and clear of tiles and other text`, () => {
      const l = layoutGraphic(g, measure), { tiles, texts } = sceneBoxes(l);
      for (const b of texts) {
        expect(b.x).toBeGreaterThanOrEqual(60 - 0.5); expect(b.x + b.w).toBeLessThanOrEqual(1020 + 0.5);
        expect(b.y).toBeGreaterThanOrEqual(180); expect(b.y + b.h).toBeLessThanOrEqual(1430 + 0.5);
        for (const t of tiles) expect(overlap(b, t)).toBe(false);
      }
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) expect(overlap(texts[i]!, texts[j]!)).toBe(false);
      for (const p of [l.heading, l.big, ...l.labels]) if (p) { expect(p.f.lines.length).toBeLessThanOrEqual(2); expect(p.f.lines.join(" ")).not.toMatch(/undefined|null/); }
    });
  }

  it("places only the labels that exist, and nothing for missing or blank ones", () => {
    const g: Graphic = { layout: "steps", heading: "Four steps", icons: ICONS, labels: ["Only one"], stat: null, accent: "pink" };
    expect(layoutGraphic(g, measure).labels.map((p) => p?.f.lines.join(" ") ?? null)).toEqual(["Only one", null, null, null]);
    const blanks: Graphic = { ...g, layout: "cycle", labels: ["", "  ", "Third"] };
    expect(layoutGraphic(blanks, measure).labels.map((p) => p?.f.lines.join(" ") ?? null)).toEqual([null, null, "Third", null]);
    expect(placeText(measure, undefined, { x: 540, align: "center", maxW: 300, start: 50, top: 500, bottom: 600, anchor: "top" })).toBeNull();
  });

  it("shrinks a label to one line rather than wrapping when its band is short", () => {
    const p = placeText(measure, LONG_UR, { x: 540, align: "center", maxW: 280, start: 48, top: 1319, bottom: 1430, anchor: "top", pill: true })!;
    expect(p.box.y + p.box.h).toBeLessThanOrEqual(1430);
    expect(p.f.lines.length).toBeLessThanOrEqual(2);
  });

  it("uses the stat as the big text when there is one, else the heading", () => {
    const g: Graphic = { layout: "stat", heading: "آدھی دنیا آن لائن", icons: ["globe", "wifi", "signal"], labels: [LONG_UR], stat: null, accent: "teal" };
    const l = layoutGraphic(g, measure);
    expect(l.heading).toBeNull(); expect(l.big?.f.lines.join(" ")).toBe(g.heading);
    expect(layoutGraphic({ ...g, stat: "90%" }, measure).big?.f.lines).toEqual(["90%"]);
  });
});

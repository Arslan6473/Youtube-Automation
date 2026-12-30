import { describe, expect, it } from "vitest";
import { explainerToStory, type ExplainerRequest } from "@/core/explainer";
import { mockExplainer } from "@/core/mock-stories";
import { buildTimeline } from "@/core/timeline";
import { GRAPHIC_ICONS, GRAPHIC_LAYOUTS } from "@/core/vocab";
import { countUp, graphicSlots } from "@/engine/graphics/explainer";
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

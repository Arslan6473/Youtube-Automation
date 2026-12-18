import type { Background } from "@/core/vocab";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Sets are painted once with overscan so the camera can pan and zoom without revealing an edge. */
export const BG = { x: -220, y: -120, w: 1520, h: 2160 } as const;
export const FLOOR_Y = 1190;
const L = BG.x, R = BG.x + BG.w, T = BG.y, B = BG.y + BG.h;
const INK = "#1c1426";

function kit(c: Ctx) {
  const grad = (y0: number, y1: number, ...stops: string[]) => {
    const g = c.createLinearGradient(0, y0, 0, y1);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    return g;
  };
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient, r = 0, ink = 0) => {
    c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill();
    if (ink) { c.strokeStyle = INK; c.lineWidth = ink; c.stroke(); }
  };
  const circle = (x: number, y: number, r: number, fill: string, ink = 0, ry = r) => {
    c.beginPath(); c.ellipse(x, y, r, ry, 0, 0, 7); c.fillStyle = fill; c.fill();
    if (ink) { c.strokeStyle = INK; c.lineWidth = ink; c.stroke(); }
  };
  const poly = (pts: number[], fill: string, ink = 0) => {
    c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i]!, pts[i + 1]!); c.closePath(); c.fillStyle = fill; c.fill();
    if (ink) { c.strokeStyle = INK; c.lineWidth = ink; c.lineJoin = "round"; c.stroke(); }
  };
  const line = (pts: number[], color: string, w: number) => {
    c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i]!, pts[i + 1]!); c.strokeStyle = color; c.lineWidth = w; c.lineCap = "round"; c.stroke();
  };
  const label = (s: string, x: number, y: number, size: number, color: string) => { c.font = `800 ${size}px "Baloo 2", sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = color; c.fillText(s, x, y); };
  const room = (wall: [string, string], floor: [string, string], skirting: string) => {
    rect(L, T, BG.w, FLOOR_Y - T, grad(T, FLOOR_Y, ...wall)); rect(L, FLOOR_Y, BG.w, B - FLOOR_Y, grad(FLOOR_Y, B, ...floor)); rect(L, FLOOR_Y - 34, BG.w, 34, skirting);
  };
  const boards = (color: string) => { for (let i = -8; i <= 20; i++) line([540 + (i - 6) * 120, FLOOR_Y, 540 + (i - 6) * 330, B], color, 4); };
  const window = (x: number, y: number, w: number, h: number, sky: [string, string], frame: string) => {
    rect(x - 18, y - 18, w + 36, h + 36, frame, 14, 6); rect(x, y, w, h, grad(y, y + h, ...sky), 4, 5);
    rect(x + w / 2 - 7, y, 14, h, frame); rect(x, y + h * 0.45, w, 14, frame); rect(x - 34, y + h + 18, w + 68, 26, frame, 8, 6);
  };
  const plant = (x: number, y: number, s: number) => {
    for (const [a, l] of [[-1.1, 150], [-0.6, 190], [-0.1, 215], [0.4, 195], [0.95, 150]] as const) {
      c.save(); c.translate(x, y - 80 * s); c.rotate(a); circle(0, (-l / 2) * s, 26 * s, a > 0 ? "#2f9e5b" : "#3bb56c", 5, (l / 2) * s); c.restore();
    }
    poly([x - 58 * s, y - 95 * s, x + 58 * s, y - 95 * s, x + 42 * s, y, x - 42 * s, y], "#d9693b", 6);
  };
  const cloud = (x: number, y: number, s: number, color = "#ffffff") => { for (const [dx, dy, r] of [[-70, 12, 46], [-20, -18, 62], [42, -6, 54], [92, 16, 38]] as const) circle(x + dx * s, y + dy * s, r * s, color); rect(x - 110 * s, y + 12 * s, 236 * s, 44 * s, color, 22 * s); };
  const tree = (x: number, y: number, s: number, leaf: string) => { rect(x - 22 * s, y - 250 * s, 44 * s, 250 * s, "#8a5a36", 8, 6); for (const [dx, dy, r] of [[-80, -290, 95], [80, -300, 90], [0, -390, 120]] as const) circle(x + dx * s, y + dy * s, r * s, leaf, 6); circle(x, y - 320 * s, 96 * s, leaf); };
  const building = (x: number, w: number, h: number, color: string, lit: string, dark: string) => {
    rect(x, FLOOR_Y - h, w, h, color, 6, 6);
    const cols = Math.floor((w - 30) / 70);
    for (let i = 0; i < cols; i++) for (let y = FLOOR_Y - h + 45; y < FLOOR_Y - 110; y += 105) rect(x + 28 + i * 70, y, 42, 60, (i * 7 + Math.round(y)) % 5 < 2 ? lit : dark, 6, 4);
  };
  return { c, grad, rect, circle, poly, line, label, room, boards, window, plant, cloud, tree, building };
}
type Kit = ReturnType<typeof kit>;

const SETS: Record<Background, (k: Kit) => void> = {
  living_room(k) {
    k.room(["#ffcf9c", "#ffb57d"], ["#b9714a", "#8c4f33"], "#fff0dc"); k.boards("#a1603d");
    for (let x = L; x < R; x += 110) k.rect(x, T, 44, FLOOR_Y - T - 34, "rgba(255,255,255,.09)");
    k.window(90, 420, 300, 380, ["#8fd8ff", "#dff5ff"], "#fff7ea"); k.cloud(230, 540, 0.6);
    k.rect(620, 440, 190, 230, "#fff7ea", 8, 6); k.rect(644, 464, 142, 182, "#4ab3a5", 4); k.circle(715, 540, 38, "#ffd166"); k.poly([644, 646, 700, 570, 786, 646], "#25756b");
    k.rect(850, 520, 130, 160, "#fff7ea", 8, 6); k.rect(870, 540, 90, 120, "#ef6f6c", 4);
    k.rect(180, 850, 720, 210, "#3f7cac", 60, 7); k.rect(120, 950, 150, 230, "#356b96", 50, 7); k.rect(810, 950, 150, 230, "#356b96", 50, 7); k.rect(230, 1010, 620, 150, "#4b8cbf", 30, 7); k.line([540, 1020, 540, 1150], "#356b96", 6);
    k.rect(300, 900, 130, 120, "#ffd166", 24, 6); k.plant(1060, 1210, 1.3); k.circle(540, 1450, 620, "#d94f55", 0, 170); k.circle(540, 1450, 540, "#f4a7a0", 0, 140); k.circle(540, 1450, 490, "#d94f55", 0, 120);
  },
  kitchen(k) {
    k.room(["#d6f3ea", "#b4e3d5"], ["#f3e9d8", "#d9c7aa"], "#ffffff");
    for (let y = 760; y < 960; y += 66) for (let x = L; x < R; x += 66) k.rect(x + 3, y + 3, 60, 60, (x + y) % 4 ? "#ffffff" : "#eafaf5", 6);
    for (let i = -8; i < 16; i++) for (let j = 0; j < 6; j++) if ((i + j) % 2) k.poly([540 + (i - 4) * (140 + j * 34), FLOOR_Y + j * 150, 540 + (i - 3) * (140 + j * 34), FLOOR_Y + j * 150, 540 + (i - 3) * (174 + j * 34), FLOOR_Y + (j + 1) * 150, 540 + (i - 4) * (174 + j * 34), FLOOR_Y + (j + 1) * 150], "rgba(196,170,130,.35)");
    for (const x of [-120, 100, 620]) { k.rect(x, 400, 210, 290, "#f28b50", 14, 7); k.rect(x + 20, 420, 170, 250, "#f7a26d", 10); k.circle(x + 176, 640, 9, "#fff3df", 4); }
    k.window(360, 430, 210, 240, ["#8fd8ff", "#e6f8ff"], "#ffffff");
    k.rect(L, 960, 1060, 40, "#7a4a2d", 8, 7); for (const x of [-200, 30, 260, 490]) { k.rect(x, 1000, 220, 190, "#f28b50", 8, 7); k.rect(x + 80, 1030, 60, 12, "#fff3df", 6, 3); }
    k.rect(150, 872, 130, 88, "#e63946", 18, 6); k.line([130, 905, 300, 905], INK, 12); k.circle(215, 862, 14, INK); for (const x of [190, 240]) k.line([x, 835, x + 12, 800, x - 4, 765], "rgba(255,255,255,.8)", 9);
    k.rect(860, 470, 300, 730, "#e8eef4", 24, 8); k.line([860, 730, 1160, 730], INK, 7); k.rect(890, 600, 16, 90, "#9aa8b8", 8, 4); k.rect(890, 770, 16, 150, "#9aa8b8", 8, 4); k.rect(980, 540, 70, 70, "#ffd166", 4, 4); k.circle(1080, 640, 22, "#ef6f6c", 4);
  },
  bedroom(k) {
    k.room(["#8f86d8", "#b6a3ea"], ["#6b5ba8", "#4c3f82"], "#e6dcff"); k.boards("#5d4e96");
    for (let y = 60; y < 1120; y += 120) for (let x = L; x < R; x += 120) k.circle(x + ((y / 120) % 2 >= 1 ? 60 : 0), y, 8, "rgba(255,255,255,.16)");
    k.window(660, 380, 300, 360, ["#1d2457", "#4a4fa0"], "#f3ecff"); k.circle(860, 460, 38, "#fff1b8"); for (const [x, y] of [[700, 430], [750, 520], [920, 590], [710, 660]] as const) k.circle(x, y, 5, "#ffffff");
    k.rect(-60, 720, 80, 470, "#8a5230", 20, 7); k.rect(-40, 960, 720, 190, "#f7f3ff", 30, 7); k.rect(150, 930, 560, 200, "#ff8fa3", 40, 7); k.rect(150, 930, 560, 60, "#ffc2cc", 30, 7); k.rect(0, 880, 190, 100, "#ffffff", 40, 7); k.rect(680, 900, 60, 290, "#8a5230", 16, 7);
    k.rect(810, 980, 190, 210, "#a5673f", 12, 7); k.line([810, 1080, 1000, 1080], INK, 6); k.circle(905, 1030, 9, "#ffd166", 4); k.line([905, 980, 905, 890], INK, 12); k.poly([840, 890, 970, 890, 940, 790, 870, 790], "#ffd166", 7);
    k.circle(540, 1480, 560, "#8675cf", 0, 150);
  },
  office(k) {
    k.room(["#dfe9f5", "#c3d4ea"], ["#7387a8", "#56698a"], "#f5f9ff");
    for (let x = L; x < R; x += 260) k.line([x, T, x, FLOOR_Y - 34], "rgba(90,115,150,.18)", 6);
    k.window(40, 400, 460, 340, ["#79c5f2", "#d9f1ff"], "#f7fafd"); k.rect(80, 590, 70, 150, "#6f8fb5"); k.rect(170, 540, 90, 200, "#5c7ba3"); k.rect(330, 610, 110, 130, "#7f9dc2");
    k.rect(620, 420, 360, 240, "#ffffff", 10, 8); k.line([660, 610, 730, 560, 790, 590, 860, 500, 930, 470], "#e63946", 10); k.line([660, 460, 760, 460], "#9db2cc", 8); k.line([660, 490, 720, 490], "#9db2cc", 8);
    k.rect(60, 980, 520, 34, "#b98252", 8, 7); k.rect(90, 1014, 34, 180, "#8f5f39", 4, 6); k.rect(520, 1014, 34, 180, "#8f5f39", 4, 6);
    k.rect(190, 780, 240, 160, "#252b3a", 14, 7); k.rect(206, 796, 208, 122, "#59d0c2", 6); k.rect(290, 940, 40, 40, "#252b3a"); k.line([226, 826, 340, 826], "#ffffff", 8); k.line([226, 856, 300, 856], "#ffffff", 8); k.rect(462, 924, 46, 56, "#ffd166", 8, 5);
    k.rect(790, 900, 200, 290, "#97a6bd", 10, 7); for (const y of [920, 1010, 1100]) { k.rect(806, y, 168, 74, "#b5c2d5", 6, 5); k.rect(866, y + 28, 48, 12, INK, 6); } k.plant(880, 905, 0.85); k.plant(1140, 1210, 1.4);
  },
  classroom(k) {
    k.room(["#ffe9a8", "#ffd97a"], ["#c98b54", "#a36a3b"], "#8a5a34"); k.boards("#b3774a");
    k.rect(90, 400, 760, 440, "#9b6238", 14, 8); k.rect(118, 428, 704, 384, "#23614d", 6, 5); k.label("2 + 2 = FISH ?", 470, 540, 78, "#f2fff7"); k.line([250, 620, 690, 620], "rgba(242,255,247,.75)", 7); k.circle(310, 720, 40, "#ffe08a"); k.label("see me!", 560, 710, 54, "#ffc2cc"); k.rect(380, 812, 180, 22, "#7c4c2b", 4, 5);
    k.circle(965, 480, 72, "#ffffff", 9); k.line([965, 480, 965, 432], INK, 8); k.line([965, 480, 998, 498], INK, 8);
    k.rect(900, 620, 190, 140, "#5fb3e8", 6, 6); k.circle(960, 690, 40, "#5dbb63"); k.circle(1035, 670, 26, "#5dbb63");
    k.rect(150, 990, 460, 34, "#e0a25f", 8, 7); k.rect(180, 1024, 400, 170, "#c98645", 6, 7); k.rect(210, 918, 120, 22, "#e63946", 4, 5); k.rect(200, 940, 140, 24, "#3f7cac", 4, 5); k.rect(214, 964, 120, 26, "#f2b134", 4, 5); k.circle(510, 962, 28, "#e63946", 6); k.line([510, 936, 520, 918], "#3c7a3c", 7);
  },
  street(k) {
    k.rect(L, T, BG.w, BG.h, k.grad(T, FLOOR_Y, "#58b7f0", "#c8ecff")); k.circle(880, 330, 84, "#ffe066"); k.cloud(240, 380, 1.1); k.cloud(720, 560, 0.75);
    k.building(-210, 300, 640, "#e98a6b", "#fff0c2", "#8b4d4a"); k.building(90, 260, 820, "#6f8fd0", "#fff0c2", "#3d568c"); k.building(350, 320, 560, "#f2c15c", "#ffffff", "#9c6b28"); k.building(670, 260, 740, "#7dbb92", "#fff0c2", "#3f7556"); k.building(930, 360, 600, "#d580a8", "#fff0c2", "#87466a");
    k.rect(400, 960, 220, 230, "#7a4a2d", 8, 7); for (let i = 0; i < 6; i++) k.poly([370 + i * 47, 920, 417 + i * 47, 920, 417 + i * 47, 985, 370 + i * 47, 985], i % 2 ? "#ffffff" : "#e63946", 5);
    k.rect(L, FLOOR_Y, BG.w, 300, k.grad(FLOOR_Y, FLOOR_Y + 300, "#d8d3cc", "#bdb6ad")); for (let i = -2; i < 12; i++) k.line([i * 150, FLOOR_Y, i * 170 - 70, FLOOR_Y + 300], "#a49c92", 5);
    k.rect(L, FLOOR_Y + 290, BG.w, 34, "#efeae2", 0, 6); k.rect(L, FLOOR_Y + 324, BG.w, 600, "#4b5060"); for (let x = L; x < R; x += 260) k.rect(x, FLOOR_Y + 520, 150, 26, "#ffe066", 6);
    k.line([70, 1230, 70, 560], INK, 26); k.line([70, 1230, 70, 560], "#5c6274", 14); k.rect(30, 500, 80, 80, "#fff3c4", 18, 7);
  },
  park(k) {
    k.rect(L, T, BG.w, BG.h, k.grad(T, FLOOR_Y, "#6cc9f5", "#e4f8ff")); k.circle(180, 340, 88, "#ffe066"); k.cloud(650, 400, 1.2); k.cloud(980, 600, 0.7);
    k.circle(160, 1260, 620, "#8fd16f", 0, 330); k.circle(960, 1280, 640, "#79c25c", 0, 360); k.tree(30, 1200, 1.15, "#3f9d4f"); k.tree(1000, 1190, 1.35, "#4cae5c"); k.tree(800, 1130, 0.75, "#5dbb63");
    k.rect(L, FLOOR_Y, BG.w, B - FLOOR_Y, k.grad(FLOOR_Y, B, "#86cc5e", "#4e9a3c")); k.poly([360, FLOOR_Y, 640, FLOOR_Y, 1180, B, -160, B], "#ecd3a0"); 
    k.rect(310, 1010, 400, 34, "#b5713d", 8, 6); k.rect(310, 1060, 400, 34, "#b5713d", 8, 6); k.rect(296, 1120, 430, 30, "#c98348", 8, 6); k.rect(330, 1150, 24, 70, "#4a4f5c", 4, 5); k.rect(666, 1150, 24, 70, "#4a4f5c", 4, 5);
    for (let i = 0; i < 26; i++) { const x = L + ((i * 277) % BG.w), y = FLOOR_Y + 40 + ((i * 163) % 620); if (Math.abs(x - 520) > 210 + (y - FLOOR_Y) * 0.6) { k.circle(x, y, 11, ["#ffffff", "#ffd166", "#ff8fa3"][i % 3]!); k.circle(x, y, 4, "#f2a900"); } }
  },
  shop(k) {
    k.room(["#f9d9a6", "#f2bd75"], ["#a9a299", "#8a837b"], "#8d4e2a");
    for (let s = 0; s < 4; s++) {
      const y = 520 + s * 150; k.rect(-160, y, 1400, 22, "#8d4e2a", 4, 6);
      for (let i = 0; i < 17; i++) { const x = -140 + i * 82, h = 58 + ((i * 37 + s * 23) % 48), col = ["#e63946", "#2a9d8f", "#ffd166", "#457b9d", "#f4845f", "#8e5bb5"][(i * 5 + s * 3) % 6]!; if ((i + s) % 4 === 0) { k.rect(x + 8, y - h - 12, 34, 16, "#f7f3ea", 4, 4); } k.rect(x, y - h, 54, h, col, (i + s) % 3 ? 6 : 22, 5); k.rect(x + 9, y - h * 0.62, 36, h * 0.3, "#fff7ea", 4); }
    }
    k.rect(150, 270, 780, 130, "#c1121f", 20, 8); k.label("SUPER STORE", 540, 342, 96, "#fff3c4");
    for (let i = 0; i < 9; i++) k.circle(200 + i * 86, 430, 11, ["#ffd166", "#7fe0c6"][i % 2]!, 4);
    k.rect(L, 1070, BG.w, 40, "#d28b4c", 8, 7); k.rect(L, 1110, BG.w, 110, "#a9622f", 0, 7); for (const [x, c1] of [[90, "#ff8fa3"], [190, "#9be564"], [900, "#ffd166"], [1000, "#7cc6fe"]] as const) { k.rect(x, 976, 76, 94, "rgba(255,255,255,.65)", 14, 6); k.rect(x + 8, 1012, 60, 52, c1, 8); k.rect(x - 4, 960, 84, 22, "#e63946", 6, 5); }
  },
  cafe(k) {
    k.room(["#6b4a3e", "#8a5f4b"], ["#d8b48a", "#b98d60"], "#46302a"); k.boards("#c59d70");
    for (let y = 120; y < 1100; y += 62) for (let i = -2; i < 13; i++) k.rect(i * 124 + (Math.floor(y / 62) % 2 ? 62 : 0), y, 116, 54, (i * 3 + y) % 5 ? "rgba(255,255,255,.045)" : "rgba(255,255,255,.1)", 4);
    k.rect(90, 400, 380, 400, "#262c2a", 12, 9); k.label("MENU", 280, 462, 62, "#ffe9b8"); [["chai", 540], ["more chai", 610], ["regret", 680]].forEach(([s, y]) => k.label(String(s), 280, Number(y), 46, "#e9f5ee"));
    k.window(610, 420, 340, 360, ["#ffb37b", "#ffe0b5"], "#3b2823"); for (const x of [180, 540, 900]) { k.line([x, T, x, 250], INK, 7); k.poly([x - 70, 320, x + 70, 320, x + 34, 245, x - 34, 245], "#f4a340", 7); k.circle(x, 330, 24, "#fff5cf"); }
    k.rect(L, 960, 560, 36, "#e9c08f", 8, 7); k.rect(L, 996, 530, 200, "#5a3c31", 0, 7); k.rect(60, 820, 190, 140, "#b9c3cc", 14, 7); k.rect(90, 845, 70, 40, INK, 8); k.circle(205, 865, 13, "#e63946", 4); k.rect(130, 910, 50, 50, "#ffffff", 6, 5);
    k.rect(760, 1040, 320, 28, "#e9c08f", 12, 7); k.rect(905, 1068, 28, 130, INK, 4); k.rect(850, 985, 54, 54, "#ffffff", 8, 5); k.plant(1140, 1200, 1.25);
  },
  rooftop_night(k) {
    k.rect(L, T, BG.w, BG.h, k.grad(T, FLOOR_Y, "#0d1038", "#2c2a6e", "#8a4f9e")); for (let i = 0; i < 90; i++) k.circle(L + ((i * 419) % BG.w), T + ((i * 271) % 900), 2 + (i % 3) * 1.6, "rgba(255,255,255,.85)");
    k.circle(820, 360, 104, "#fff3c9"); k.circle(790, 336, 20, "#eadfae"); k.circle(856, 396, 28, "#eadfae");
    k.building(-210, 240, 430, "#1a1c4d", "#ffd86b", "#2d3070"); k.building(40, 200, 560, "#23265f", "#ffd86b", "#343885"); k.building(250, 260, 380, "#1a1c4d", "#ffd86b", "#2d3070"); k.building(520, 190, 620, "#23265f", "#ffd86b", "#343885"); k.building(720, 280, 450, "#1a1c4d", "#ffd86b", "#2d3070"); k.building(1010, 290, 540, "#23265f", "#ffd86b", "#343885");
    k.rect(L, 1050, BG.w, 46, "#8087ad", 6, 7); k.rect(L, 1096, BG.w, 110, "#646b93", 0, 7); k.rect(L, FLOOR_Y, BG.w, B, k.grad(FLOOR_Y, B, "#4f5580", "#353a60")); for (let i = -8; i <= 20; i++) k.line([540 + (i - 6) * 170, FLOOR_Y, 540 + (i - 6) * 400, B], "#434970", 5);
    k.rect(30, 900, 170, 150, "#7b5a4a", 60, 7); k.line([60, 1050, 60, 1200], INK, 14); k.line([170, 1050, 170, 1200], INK, 14); k.line([960, 1060, 960, 820], INK, 12); for (const y of [840, 880, 920]) k.line([900, y, 1020, y - 16], INK, 8);
  },
  bus_stop(k) {
    k.rect(L, T, BG.w, BG.h, k.grad(T, FLOOR_Y, "#f7845f", "#ffc48a", "#ffe7c2")); k.circle(540, 900, 170, "#fff0b8"); k.cloud(200, 400, 1, "#ffd9c0"); k.cloud(860, 540, 0.8, "#ffd9c0"); k.building(-210, 320, 330, "#b5627a", "#ffe7a3", "#8a4560"); k.building(870, 420, 390, "#a5577a", "#ffe7a3", "#7c3d5c"); k.building(600, 270, 250, "#c4728a", "#ffe7a3", "#8a4560");
    k.rect(130, 560, 800, 60, "#2c7da0", 14, 8); k.rect(160, 620, 26, 590, "#3d4457", 4, 6); k.rect(874, 620, 26, 590, "#3d4457", 4, 6); k.rect(186, 640, 688, 420, "rgba(210,240,255,.42)", 4, 6); k.rect(640, 680, 190, 290, "#ffffff", 8, 6); k.rect(660, 700, 150, 150, "#ffd166", 4); k.label("SALE", 735, 775, 54, "#c1121f"); k.line([666, 890, 800, 890], "#9aa8b8", 8); k.line([666, 924, 760, 924], "#9aa8b8", 8); k.rect(230, 1060, 560, 30, "#e0a25f", 8, 6); k.rect(260, 1090, 22, 110, "#3d4457"); k.rect(730, 1090, 22, 110, "#3d4457");
    k.line([1030, 1220, 1030, 600], INK, 24); k.line([1030, 1220, 1030, 600], "#8894a8", 13); k.circle(1030, 560, 72, "#1f6feb", 8); k.label("BUS", 1030, 566, 50, "#ffffff");
    k.rect(L, FLOOR_Y, BG.w, 290, k.grad(FLOOR_Y, FLOOR_Y + 290, "#cfc2b8", "#b5a69b")); k.rect(L, FLOOR_Y + 290, BG.w, 30, "#efe4d8", 0, 6); k.rect(L, FLOOR_Y + 320, BG.w, 600, "#4e4a5c");
  },
  gym(k) {
    k.room(["#2f3e5c", "#48608a"], ["#39404f", "#252a36"], "#f2b134"); k.rect(40, 420, 1000, 430, "#a9d4ea", 10, 9); for (const x of [120, 480, 780]) k.poly([x, 840, x + 90, 840, x + 330, 430, x + 240, 430], "rgba(255,255,255,.28)"); k.rect(200, 250, 680, 110, "#e63946", 16, 8); k.label("NO PAIN NO PAIN", 540, 312, 74, "#ffffff");
    for (const y of [930, 1060]) { k.rect(60, y, 480, 24, "#8592a8", 6, 6); for (let i = 0; i < 5; i++) { const x = 92 + i * 92; k.rect(x, y - 26, 62, 14, "#c3ccda", 4, 4); k.rect(x - 8, y - 48, 24, 56, ["#e63946", "#f2b134", "#2a9d8f"][i % 3]!, 6, 5); k.rect(x + 46, y - 48, 24, 56, ["#e63946", "#f2b134", "#2a9d8f"][i % 3]!, 6, 5); } } k.rect(60, 900, 22, 300, "#5d6980", 4, 6); k.rect(520, 900, 22, 300, "#5d6980", 4, 6);
    k.rect(660, 1060, 380, 46, "#c1121f", 18, 7); k.rect(700, 1106, 26, 100, "#8592a8", 4, 6); k.rect(970, 1106, 26, 100, "#8592a8", 4, 6); k.line([600, 900, 1100, 900], INK, 20); k.line([600, 900, 1100, 900], "#c3ccda", 10); for (const x of [620, 660, 1030, 1070]) k.rect(x - 15, 820, 30, 160, "#252a36", 8, 6);
    k.circle(540, 1470, 600, "#2a9d8f", 0, 150); k.circle(540, 1470, 560, "#34b3a4", 0, 132);
  },
};

export function paintBackground(ctx: Ctx, bg: Background): void { SETS[bg](kit(ctx)); }

const cache = new Map<Background, OffscreenCanvas>();
export function backgroundBitmap(bg: Background): OffscreenCanvas {
  let c = cache.get(bg);
  if (!c) {
    c = new OffscreenCanvas(BG.w * 1.15, BG.h * 1.15);
    const ctx = c.getContext("2d")!;
    ctx.scale(1.15, 1.15); ctx.translate(-BG.x, -BG.y);
    paintBackground(ctx, bg);
    cache.set(bg, c);
  }
  return c;
}

/* Page logic for Alan's Heart: step views, stage controls, signal lab, downloads. */
'use strict';
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const jsonOf = id => JSON.parse(document.getElementById(id).textContent);
  function bytesOf(id) {
    const bin = atob(document.getElementById(id).textContent.trim()), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FILES = jsonOf('files-json'), PRINT = jsonOf('print-json'), SCENE = jsonOf('viewer-json');
  const M = SCENE.meta, A = M.air;

  // =====================================================================
  // parts, groups and views
  // =====================================================================
  const steel = [0.74, 0.75, 0.78], tube = [0.50, 0.09, 0.13], black = [0.13, 0.13, 0.15];
  const PARTS = {
    heart: { color: [0.72, 0.16, 0.19], gloss: 0.8, crease: 85, hatch: 0 },
    core: { color: [0.94, 0.74, 0.27], gloss: 0.25, crease: 50, ex: [0, 0, 190] },
    moldA: { color: [0.55, 0.67, 0.85], gloss: 0.2, crease: 45, ex: [0, 130, 0] },
    moldP: { color: [0.40, 0.65, 0.66], gloss: 0.2, crease: 45, ex: [0, -130, 0] },
    bolts: { color: steel, gloss: 0.85, crease: 30, hatch: 1.2, ex: [0, 225, 0] },
    xbolt: { color: steel, gloss: 0.85, crease: 30, hatch: 1.2, ex: [0, 225, 0] },
    plug: { color: [0.23, 0.24, 0.29], gloss: 0.4, crease: 30, hatch: 1.8, ex: [0, 0, 70] },
    ziptie: { color: [0.92, 0.92, 0.87], gloss: 0.3, crease: 30, hatch: 0, ex: [75, 0, 0] },
    tubeA: { color: tube, gloss: 0.65, crease: 60, hatch: 0, ex: [0, 0, 135] },
    tubeB: { color: tube, gloss: 0.65, crease: 60, hatch: 0, ex: [-70, 0, 0] },
    tubegap: { color: tube, gloss: 0.3, crease: 60, hatch: 0, ex: [-35, 0, 68] },
    board: { color: [0.80, 0.67, 0.47], gloss: 0.1, crease: 30, hatch: 3, ex: [0, 0, -30] },
    blocks: { color: [0.72, 0.58, 0.39], gloss: 0.1, crease: 30, hatch: 3 },
    clamps: { color: steel, gloss: 0.7, crease: 30, hatch: 1.2, ex: [0, 0, 60] },
    barrel: { color: [0.78, 0.88, 0.93], gloss: 0.95, crease: 30, glass: true, ex: [-25, 0, 0] },
    seal: { color: [0.09, 0.09, 0.10], gloss: 0.3, crease: 30, hatch: 0, anim: 'plunger', ex: [85, 0, 0] },
    plunger: { color: [0.90, 0.91, 0.92], gloss: 0.5, crease: 30, hatch: 2, anim: 'plunger', ex: [85, 0, 0] },
    pushrod: { color: steel, gloss: 0.85, crease: 30, hatch: 1.2, anim: 'pushrod', ex: [85, 60, 0] },
    servo: { color: black, gloss: 0.45, crease: 30, hatch: 2, ex: [85, 0, 0] },
    horn: { color: [0.82, 0.82, 0.84], gloss: 0.85, crease: 30, hatch: 1.2, anim: 'horn', ex: [85, 28, 0] },
    bracket: { color: [0.60, 0.61, 0.65], gloss: 0.6, crease: 30, hatch: 1.2, ex: [85, 0, 0] },
    perf: { color: [0.76, 0.62, 0.38], gloss: 0.15, crease: 30, hatch: 2 },
    pico: { color: [0.08, 0.42, 0.24], gloss: 0.4, crease: 30, hatch: 2, ex: [0, 0, 34] },
    picoparts: { color: black, gloss: 0.5, crease: 30, hatch: 2, ex: [0, 0, 34] },
    jack: { color: black, gloss: 0.5, crease: 30, hatch: 2, ex: [0, 0, 16] },
    power: { color: black, gloss: 0.5, crease: 30, hatch: 2, ex: [0, 0, 16] },
    bigcap: { color: [0.15, 0.22, 0.48], gloss: 0.6, crease: 30, hatch: 2, ex: [0, 0, 16] },
    lead: { color: [0.62, 0.33, 0.10], gloss: 0.3, crease: 60, hatch: 0 },
    powercable: { color: black, gloss: 0.3, crease: 60, hatch: 0 },
    phone: { color: [0.12, 0.12, 0.14], gloss: 0.7, crease: 30, hatch: 2 },
    screen: { color: [0.19, 0.29, 0.40], gloss: 0.98, crease: 30, hatch: 0 },
    audiocable: { color: [0.22, 0.22, 0.25], gloss: 0.3, crease: 60, hatch: 0 },
  };
  const GROUPS = [
    { id: 'heart', name: 'Silicone heart', parts: ['heart'] },
    { id: 'core', name: 'Core (printed)', parts: ['core'] },
    { id: 'moldA', name: 'Mold, front half (printed)', parts: ['moldA'] },
    { id: 'moldP', name: 'Mold, back half (printed)', parts: ['moldP'] },
    { id: 'screws', name: 'Mold screws', parts: ['bolts', 'xbolt'] },
    { id: 'plug', name: 'Aortic plug (printed) and zip tie', parts: ['plug', 'ziptie'] },
    { id: 'tube', name: 'Air tube', parts: ['tubeA', 'tubeB', 'tubegap'] },
    { id: 'syringe', name: 'Syringe', parts: ['barrel', 'seal', 'plunger'] },
    { id: 'servo', name: 'Servo, horn and pushrod', parts: ['servo', 'horn', 'pushrod', 'bracket'] },
    { id: 'base', name: 'Baseboard, blocks and clamps', parts: ['board', 'blocks', 'clamps'] },
    { id: 'ctrl', name: 'Controller', parts: ['perf', 'pico', 'picoparts', 'jack', 'power', 'bigcap', 'lead', 'powercable'] },
    { id: 'phone', name: 'Audio source', parts: ['phone', 'screen', 'audiocable'] },
  ];
  const GP = Object.fromEntries(GROUPS.map(g => [g.id, g.parts]));
  const G = (...ids) => ids.flatMap(i => GP[i] || [i]);
  const AIR = G('syringe', 'servo', 'base', 'tubeB');
  const SYSTEM = G('heart', 'plug', 'tube', 'syringe', 'servo', 'base', 'ctrl', 'phone');
  const zT = M.zTop, svcN = (() => { const l = Math.hypot(M.svc[0], M.svc[1]); return [-M.svc[1] / l, M.svc[0] / l, 0]; })();
  const vent = M.vents[0];
  // the plane that holds both the aorta's axis and the air chamber's axis: the core moves in it when pulled
  const axN = (() => { const x = M.chamberB[0] - M.chamberA[0], y = M.chamberB[1] - M.chamberA[1], l = Math.hypot(x, y); return [y / l, -x / l, 0]; })();
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const chamber = mid(M.chamberA, M.chamberB);
  const PULL = 150;                       // mm the core travels in the pull-out animation

  const VIEWS = {
    hero: {
      show: G('heart', 'plug', 'tubeA'), cam: { yaw: -22, pitch: 10, fit: ['heart'], zoom: 0.96 }, anim: 'beat', spin: true,
      caption: 'Drag to turn it, scroll or pinch to zoom. The beat is drawn 3× larger than life.',
    },
    overview: {
      show: SYSTEM, cam: { yaw: -50, pitch: 32 }, anim: 'beat',
      caption: 'The whole system. The beat is drawn 3× larger than life.',
      labels: [
        { t: 'Silicone heart', p: [-30, 44, -30], part: 'heart', o: [40, 46] },
        { t: 'Air tube, shown short: really 1.5 to 2 m', p: M.tubeBreak[2], o: [-30, -44] },
        { t: '150 mL syringe', p: [270, 0, A.zp + 22], part: 'barrel', o: [-10, -52] },
        { t: 'Servo', p: [A.xs - 12, -12, A.zs + 10], part: 'servo', o: [-34, -58] },
        { t: 'Controller', p: M.pico, part: 'pico', o: [-40, 56] },
        { t: 'Phone, laptop or player', p: M.phone, part: 'phone', o: [30, 50] },
      ],
    },
    inside: {
      show: G('heart', 'plug', 'tubeA'), cut: { n: [0, 1, 0], d: 0 }, cam: { yaw: 8, pitch: 6, fit: ['heart'], zoom: 0.9 }, anim: 'beat',
      caption: 'Cut through the middle, seen from the front. The beat is drawn 3× larger than life.',
      labels: [
        { t: 'Air chamber, 180 mL', p: [chamber[0] + 4, 0, chamber[2] + 4], o: [-70, 70] },
        { t: 'Wall: 12 mm or more of soft silicone', p: [chamber[0] + M.chamberR + 9, 0, chamber[2] - 4], part: 'heart', o: [-36, 60] },
        { t: 'Aortic plug, the only rigid part', p: [-(M.shaftR - 2), 0, M.plugZ0 + 11], part: 'plug', o: [50, -4] },
        { t: 'Air in and out', p: [0, 0, zT + 14], part: 'tubeA', o: [-60, 6] },
      ],
    },
    signal: {
      show: G('syringe', 'servo', 'base', 'tubeB', 'ctrl', 'phone'), focus: G('ctrl', 'phone'), cam: { yaw: 34, pitch: 32, fit: G('ctrl', 'phone', 'servo', 'seal') }, anim: 'beat',
      caption: 'The controller listens to the audio and moves the servo to match its loudness.',
      labels: [
        { t: 'Audio in: 3.5 mm jack', p: M.jack, part: 'jack', o: [70, -44] },
        { t: 'Raspberry Pi Pico', p: M.pico, part: 'pico', o: [-24, -96] },
        { t: 'Servo follows the loudness', p: [A.xs, A.yh, A.zs + 20], part: 'horn', o: [-60, -70] },
      ],
    },
    supplies: {
      show: SYSTEM, explode: 1, cam: { yaw: -40, pitch: 26 },
      caption: 'Everything in the build, pulled apart. Use the Parts button to hide groups.',
    },
    print: {
      show: ['moldA', 'moldP', 'core', 'plug'], focus: ['moldA', 'moldP', 'core', 'plug'],
      off: { moldA: [0, 105, 0], moldP: [0, -105, 0], core: [0, 0, 0], plug: [-95, 0, -75], ziptie: [0, 0, 0] },
      cam: { yaw: 62, pitch: 16, zoom: 1.08 },
      caption: 'The four parts to print.',
      labels: [
        { t: 'Mold, front half', p: [30, 40, -40], part: 'moldA', o: [-20, 70] },
        { t: 'Mold, back half', p: [-45, 0, 30], part: 'moldP', o: [30, -60] },
        { t: 'Core', p: [0, 0, zT + 40], part: 'core', o: [44, -30] },
        { t: 'Aortic plug', p: [0, 0, M.plugZ0 + 20], part: 'plug', o: [-40, -40] },
      ],
    },
    dryfit: {
      show: G('moldP', 'core', 'moldA', 'xbolt'), focus: ['core', 'xbolt'],
      off: { moldA: [0, 150, 0], xbolt: [0, 78, 0] }, from: { moldA: [0, 150, 0], xbolt: [0, 78, 0] },
      cam: { yaw: 48, pitch: 14, fit: ['moldP', 'core', 'xbolt'] }, anim: 'dryfit',
      caption: 'The core sits in the back half; the front half closes over it.',
      labels: [
        { t: 'Flat on the shaft faces the front half', p: [0, M.shaftR - 2.5, zT + 27], part: 'core', o: [50, -46] },
        { t: 'M4 × 50 screw through clamp and shaft', p: [0, M.clampY + 2, M.cross[1]], part: 'xbolt', o: [56, 16] },
        { t: 'Back half: clamp block holds the shaft', p: [-16, -12, zT + 34], part: 'moldP', o: [-30, -44] },
      ],
    },
    assemble: {
      show: G('moldA', 'moldP', 'core', 'screws'), focus: ['bolts', 'xbolt'],
      from: { bolts: [0, 60, 0], xbolt: [0, 60, 0] },
      cam: { yaw: 28, pitch: 12 },
      caption: 'Closed mold standing on its foot.',
      labels: [
        { t: '10 × M4 × 16 around the flange', p: [M.flange[6][0], 8, M.flange[6][1]], part: 'bolts', o: [-50, -30] },
        { t: 'Cross screw locks the core', p: [0, M.clampY + 3, M.cross[1]], part: 'xbolt', o: [-56, -10] },
        { t: 'Seal the seam with tape or hot glue', p: [M.flange[0][0] - 9, 0, M.flange[0][1]], part: 'moldA', o: [40, 40] },
      ],
    },
    mix: {
      show: G('moldA', 'moldP', 'core', 'screws'), cam: { yaw: 152, pitch: 50, fit: ['moldA', 'moldP'], zoom: 1.2 },
      caption: 'Seen from above and behind: where the silicone goes in.',
      labels: [
        { t: 'Pour opening (vena cava)', p: [M.svc[0], M.svc[1], zT + 4], part: 'moldP', o: [60, 30] },
        { t: 'Hollow core shaft: keep silicone out', p: [0, 0, zT + 46], part: 'core', o: [-56, -40] },
      ],
    },
    pour: {
      show: G('moldA', 'moldP', 'core', 'heart', 'screws'), cut: { n: svcN, d: 0 }, focus: ['heart'],
      cam: { yaw: Math.atan2(svcN[0], svcN[1]) * 180 / Math.PI, pitch: 8, fit: ['moldA', 'moldP'] }, anim: 'pour',
      caption: 'Cut through the pour opening and the core. Silicone fills from the bottom up.',
      labels: [
        { t: 'Pour here in a thin stream', p: [M.svc[0], M.svc[1], zT + 5], part: 'moldP', o: [-56, -44] },
        { t: 'Not into the hollow shaft', p: [0, 0, zT + 46], part: 'core', o: [50, -28] },
        { t: 'Stop at this rim', p: [-(M.shaftR + 3) * svcN[1], (M.shaftR + 3) * svcN[0], zT + 4], part: 'moldA', o: [56, 4] },
        { t: 'Core forms the air chamber', p: [chamber[0] * 0.3, 0, chamber[2]], part: 'core', o: [60, 60] },
      ],
    },
    vent: {
      show: G('moldA', 'moldP', 'core', 'screws'),
      cam: { yaw: -40, pitch: 36, fit: ['moldA', 'moldP'], zoom: 1.7, target: [vent.x + 8, 12, vent.z1 - 34] },
      caption: 'The air vent runs up through the flange of the front half.',
      labels: [
        { t: 'Vent, 2.5 mm: leave it open', p: [vent.x, vent.y, vent.z1 + 1], part: 'moldA', o: [50, -50] },
        { t: 'Thin wall: tape this face before pouring', p: [vent.x, 5, zT - 6], part: 'moldA', o: [60, 30] },
      ],
    },
    demold: {
      show: G('heart', 'core', 'moldA', 'moldP'), off: { moldA: [0, 125, 0], moldP: [0, -125, 0] },
      from: { moldA: [0, 0, 0], moldP: [0, 0, 0] }, cam: { yaw: 64, pitch: 14, zoom: 1.08 }, anim: 'once',
      caption: 'The halves come apart; the heart still holds the core.',
      labels: [
        { t: 'Trim the flash along the seam', p: [-52, 0, -30], part: 'heart', o: [40, 60] },
        { t: 'Core is still inside', p: [0, 0, zT + 40], part: 'core', o: [46, -24] },
      ],
    },
    corepull: {
      show: G('heart', 'core', 'xbolt'), cut: { n: axN, d: 0 },
      cam: { yaw: Math.atan2(axN[0], axN[1]) * 180 / Math.PI, pitch: 6, target: [-8 * axN[1], 8 * axN[0], 62], dist: 640 }, anim: 'pull',
      caption: 'Cut along the core. The silicone stretches round it and springs back.',
      labels: [
        { t: 'Cross screw as a pull handle', p: [0, 0, M.cross[1]], part: 'xbolt', o: [56, -10] },
        { t: 'Aorta: stretches to about 2.7×', p: [-(M.aortaR + 4) * axN[1], (M.aortaR + 4) * axN[0], zT - 6], o: [-70, -8] },
        { t: 'Soapy water between core and silicone', p: [chamber[0], chamber[1], chamber[2] - M.chamberR + 4], o: [60, 70] },
      ],
    },
    plug: {
      show: G('heart', 'plug', 'tubeA'), cut: { n: [0, 1, 0], d: 0 }, focus: ['plug', 'ziptie', 'tubeA'],
      from: { plug: [0, 0, 55], tubeA: [0, 0, 55], ziptie: [60, 0, 0] },
      cam: { yaw: 6, pitch: 10, target: [4, 0, zT - 2], dist: 330 },
      caption: 'Cut through the aorta with the plug glued in.',
      labels: [
        { t: 'Ribs coated with Sil-Poxy', p: [M.shaftR + 0.6, 0, M.plugZ0 + 3.6], part: 'plug', o: [-50, 34] },
        { t: 'Zip tie over the groove', p: [-(M.aortaR - 0.4), 0, M.tieZ], part: 'ziptie', o: [60, 26] },
        { t: 'Shoulder 4 mm below the rim', p: [-7, 0, M.plugZ0 + 16], part: 'plug', o: [64, -22] },
        { t: 'Tube over the hose barb', p: [-4.4, 0, M.plugZ0 + 25], part: 'tubeA', o: [50, -40] },
        { t: 'Vena cava stub: trim to taste', p: [M.svc[0], M.svc[1], zT], part: 'heart', o: [-40, -50] },
      ],
    },
    paint: {
      show: G('heart', 'plug', 'tubeA'), cam: { yaw: -30, pitch: 12, fit: ['heart'], zoom: 0.95 }, spin: true,
      caption: 'The cast heart. The ridges are the coronary vessels: follow them with the brush.',
    },
    airunit: {
      show: AIR, cam: { yaw: 38, pitch: 30 }, anim: 'beat',
      caption: 'The air unit. Dimensions are those of typical parts: measure your own.',
      labels: [
        { t: 'Rest: seal at the 100 mL mark', p: [A.frontMid, 0, A.zp + 20], part: 'seal', o: [10, -60] },
        { t: 'Two blocks raise the syringe', p: [226, 24, A.zb + 14], part: 'blocks', o: [-10, 62] },
        { t: 'Pipe clamps', p: [310, 0, A.zp + 23.5], part: 'clamps', o: [0, -44] },
        { t: 'Pushrod with ball links, about 100 mm', p: [A.e0 + 50, 0, A.zp], part: 'pushrod', o: [-20, -74] },
        { t: 'Horn hole 35 mm from the centre', p: [A.xs, A.yh, A.zs + A.R], part: 'horn', o: [-60, -40] },
        { t: 'Servo on its side', p: [A.xs - 26, A.yh - 5, A.zs - 6], part: 'servo', o: [-50, 54] },
        { t: 'Tube over the tip, zip-tied', p: [A.tip0 + 10, 0, A.zp], part: 'tubeB', o: [30, 56] },
      ],
    },
    wiring: {
      show: G('ctrl', 'servo', 'base', 'phone', 'syringe'), focus: G('ctrl'),
      cam: { yaw: 40, pitch: 44, fit: ['perf', 'pico', 'jack', 'power', 'bigcap'], zoom: 0.5 },
      caption: 'The controller on its perfboard, next to the servo.',
      labels: [
        { t: 'Raspberry Pi Pico', p: M.pico, part: 'pico', o: [70, -70] },
        { t: '3.5 mm audio jack', p: M.jack, part: 'jack', o: [70, 6] },
        { t: '5 V, 5 A in', p: M.power, part: 'power', o: [-70, 50] },
        { t: '1000 µF across the servo supply', p: M.cap, part: 'bigcap', o: [-50, -100] },
        { t: 'Servo lead', p: [A.xs - 40, -4, A.zb + 12], o: [-70, 20] },
      ],
    },
    firmware: {
      show: G('ctrl', 'servo', 'base', 'syringe'), focus: ['pico', 'picoparts'],
      cam: { yaw: 60, pitch: 40, fit: ['perf', 'pico', 'jack', 'power'], zoom: 0.5 },
      caption: 'The Pico takes the firmware over its USB socket.',
      labels: [{ t: 'USB to the computer; hold BOOTSEL while plugging in', p: [M.pico[0] - 26, M.pico[1], M.pico[2] + 3], part: 'picoparts', o: [-30, -60] }],
    },
    calibrate: {
      show: G('heart', 'plug', 'tube', 'syringe', 'servo', 'base', 'ctrl'), focus: ['seal', 'plunger', 'horn', 'pushrod'],
      cam: { yaw: 14, pitch: 26, fit: G('syringe', 'servo') }, anim: 'beat',
      caption: 'rest and full set the two ends of the plunger stroke.',
      labels: [
        { t: 'rest: horn leans away, seal at 100 mL', p: [A.xs, A.yh, A.zs + A.R], part: 'horn', o: [-40, -60] },
        { t: 'full: up to 45 mm further in', p: [A.frontMid, 0, A.zp + 20], part: 'seal', o: [20, -56] },
      ],
    },
    play: {
      show: SYSTEM, cam: { yaw: -16, pitch: 14, fit: ['heart', 'tubeA'], zoom: 0.85 }, anim: 'beat',
      caption: 'Change the sliders in the signal lab: this heart follows them. Drawn 3× larger than life.',
    },
  };

  // =====================================================================
  // stage
  // =====================================================================
  const stage = $('.stage'), canvas = $('#gl');
  let viewer = null, current = 'hero', currentEl = null, animT = 0, userCut = false, touched = false, first = true;
  try {
    viewer = new HeartViewer(canvas, $('#overlay'), bytesOf('viewer-bin'), SCENE, PARTS);
  } catch (err) {
    const n = document.createElement('div');
    n.className = 'nogl';
    n.textContent = 'The 3D view needs WebGL2, which this browser did not provide. The instructions below are complete without it.';
    stage.appendChild(n);
    $$('.hud, .dock, .panel', stage).forEach(e => { e.hidden = true; e.style.display = 'none'; });
  }

  function themeColors() {
    const t = document.documentElement.dataset.theme;
    const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    if (viewer) {
      viewer.dimTo = dark ? [0.10, 0.09, 0.10] : [0.62, 0.60, 0.62];
      viewer.hi = dark ? [1.0, 0.42, 0.52] : [0.86, 0.10, 0.22];
      viewer.needs = true;
    }
  }
  themeColors();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeColors);
  new MutationObserver(themeColors).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const dock = $('.dock'), explodeIn = $('#explode'), cutPos = $('#cutpos'), cutBtns = $$('.seg button');
  const AX = { y: [0, 1, 0], x: [1, 0, 0], z: [0, 0, 1] };
  function syncDock(view) {
    explodeIn.value = view.explode || 0;
    let mode = 'off';
    if (view.cut) {
      const n = view.cut.n;
      mode = Math.abs(n[1]) > 0.999 ? 'y' : Math.abs(n[0]) > 0.999 ? 'x' : Math.abs(n[2]) > 0.999 ? 'z' : 'step';
    }
    setCutUI(mode, view.cut ? view.cut.n : null, view.cut ? view.cut.d || 0 : 0);
    for (const g of GROUPS) {
      const box = $('#pg-' + g.id);
      if (box) box.checked = g.parts.some(id => viewer.byId[id] && viewer.byId[id].show);
    }
  }
  function setCutUI(mode, n, d) {
    cutBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cut === mode)));
    cutPos.disabled = mode === 'off';
    if (mode !== 'off' && n) {
      const [lo, hi] = viewer.extent(n);
      cutPos.min = Math.floor(lo); cutPos.max = Math.ceil(hi); cutPos.value = d;
    }
  }

  function keepClear() {            // labels stay off the heads-up boxes
    const box = canvas.getBoundingClientRect();
    viewer.avoid = $$('.hud .where, .hud .iconbtn', stage).map(e => {
      const r = e.getBoundingClientRect();
      return [r.left - box.left, r.top - box.top, r.right - box.left, r.bottom - box.top];
    });
  }

  function applyView(name, opts) {
    const view = VIEWS[name];
    if (!view || !viewer) return;
    current = name;
    animT = 0;
    userCut = false;
    touched = false;
    viewer.insetBottom = dock.offsetHeight + 16;
    const v = Object.assign({}, view);
    if (reduceMotion) delete v.from;
    viewer.setView(v, first || (opts && opts.instant));
    first = false;
    viewer.spin = view.spin && !reduceMotion ? 0.12 : 0;
    $('#where-c').textContent = view.caption || '';
    keepClear();
    syncDock(view);
  }

  if (viewer) {
    // parts panel
    const list = $('#parts-list');
    for (const g of GROUPS) {
      const row = document.createElement('label'), box = document.createElement('input'), sw = document.createElement('span');
      box.type = 'checkbox'; box.id = 'pg-' + g.id;
      sw.className = 'sw';
      const c = PARTS[g.parts[0]].color;
      sw.style.background = `rgb(${c.map(x => Math.round(x * 255)).join(',')})`;
      row.append(box, sw, document.createTextNode(g.name));
      list.appendChild(row);
      box.addEventListener('change', () => {
        for (const id of g.parts) if (viewer.byId[id]) { viewer.byId[id].show = box.checked; viewer.byId[id].ghost = false; }
        viewer.needs = true;
      });
    }
    $('#btn-parts').addEventListener('click', e => {
      const p = $('#parts'), open = p.hidden;
      p.hidden = !open;
      e.currentTarget.setAttribute('aria-expanded', String(open));
    });
    $('#btn-reset').addEventListener('click', () => applyView(current));
    $('#btn-zin').addEventListener('click', () => viewer.zoomBy(0.8));
    $('#btn-zout').addEventListener('click', () => viewer.zoomBy(1.25));
    explodeIn.addEventListener('input', () => viewer.setExplode(+explodeIn.value));
    cutBtns.forEach(b => b.addEventListener('click', () => {
      const mode = b.dataset.cut;
      userCut = true;
      if (mode === 'off') { viewer.setCut(false); setCutUI('off'); return; }
      const n = AX[mode], [lo, hi] = viewer.extent(n), d = mode === 'y' ? 0 : (lo + hi) / 2;
      viewer.setCut(true, n, d);
      viewer.lookFrom(...{ y: [24, 10], x: [62, 10], z: [viewer.cam.yaw * 180 / Math.PI, 52] }[mode]);   // face the cut
      setCutUI(mode, n, d);
    }));
    cutPos.addEventListener('input', () => { userCut = true; viewer.cutD = viewer.cutDGoal = +cutPos.value; viewer.needs = true; });
    $('#labels-on').addEventListener('change', e => { $('#overlay').style.visibility = e.target.checked ? '' : 'hidden'; });
    viewer.onInteract = () => { viewer.spin = 0; touched = true; };
    // the stage changed size (window, rotation, a phone's address bar): frame the view again unless the reader has moved it
    let sizeTimer = 0;
    new ResizeObserver(() => {
      clearTimeout(sizeTimer);
      sizeTimer = setTimeout(() => {
        viewer.insetBottom = dock.offsetHeight + 16;
        keepClear();
        if (!touched && VIEWS[current].cam) viewer.setCam(VIEWS[current].cam, true);
        viewer.needs = true;
      }, 60);
    }).observe(canvas);
  }

  // which section is being read
  const blocks = $$('[data-view]');
  let locked = false, frozenT = null;
  function pickSection() {
    if (locked) return;
    const narrow = matchMedia('(max-width: 900px)').matches;
    const line = narrow ? stage.getBoundingClientRect().bottom + innerHeight * 0.18 : innerHeight * 0.42;
    let best = blocks[0];
    for (const b of blocks) if (b.getBoundingClientRect().top <= line) best = b;
    if (best !== currentEl) {
      currentEl = best;
      const k = $('.kicker', best), h = $('h1, h2', best);
      $('#where-n').textContent = k ? k.textContent : 'Build guide';
      $('#where-t').textContent = best.dataset.title || (h ? h.textContent : '');
      applyView(best.dataset.view);
    }
  }
  let scrollQueued = false;
  addEventListener('scroll', () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => { scrollQueued = false; pickSection(); });
  }, { passive: true });
  let resizeTimer = 0;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(pickSection, 200); });
  $$('.see').forEach(b => b.addEventListener('click', () => {
    const sec = b.closest('[data-view]');
    applyView(b.dataset.view || sec.dataset.view);
    if (matchMedia('(max-width: 900px)').matches) sec.scrollIntoView({ block: 'start' });
  }));

  // =====================================================================
  // signal lab: the same tone bursts the firmware expects, simulated
  // =====================================================================
  const lab = { bpm: 60, strength: 0.7, dur: 280, lubdub: false };
  const PRESETS = {
    resting: { bpm: 60, strength: 0.7, dur: 280, lubdub: false },
    racing: { bpm: 120, strength: 1.0, dur: 180, lubdub: false },
    lubdub: { bpm: 72, strength: 0.8, dur: 300, lubdub: true },
    calibration: { bpm: 60, strength: 1.0, dur: 300, lubdub: false },
  };
  const RAMP = 0.015, CARRIER = 220, RATE = 44100, PEAK = 0.9;
  function burstEnv(x, durMs) {
    const len = Math.max(2 * RAMP, durMs / 1000 + RAMP);
    if (x < 0 || x > len) return 0;
    if (x < RAMP) return 0.5 - 0.5 * Math.cos(Math.PI * x / RAMP);
    if (x > len - RAMP) return 0.5 - 0.5 * Math.cos(Math.PI * (len - x) / RAMP);
    return 1;
  }
  const sim = { t: 0, next: 0.35, events: [], env: 0, cmd: 0, pos: 0, hist: [], histT: 0, audio: null };
  const slew = (a, b, up, down) => b > a ? Math.min(b, a + up) : Math.max(b, a - down);
  function schedule() {
    const period = 60 / lab.bpm, t0 = sim.next, list = lab.lubdub
      ? [[t0, lab.strength, lab.dur * 0.55], [t0 + Math.min(0.32, period * 0.4), lab.strength * 0.6, lab.dur * 0.35]]
      : [[t0, lab.strength, lab.dur]];
    for (const [t, s, d] of list) {
      sim.events.push({ t, s, d });
      if (sim.audio) playBurst(t, s, d);
    }
    sim.next += period;
  }
  function simAdvance(dt) {
    const steps = Math.max(1, Math.round(dt / 0.0025)), h = dt / steps;
    for (let k = 0; k < steps; k++) {
      sim.t += h;
      while (sim.t >= sim.next - 0.25) schedule();
      let env = 0;
      for (const e of sim.events) env += e.s * burstEnv(sim.t - e.t, e.d);
      sim.env = env;
      const target = env > 0.05 ? Math.min(1, (env - 0.05) / 0.95) : 0;   // noise gate, as in the firmware
      sim.cmd = slew(sim.cmd, target, 14 * h, 7 * h);                      // firmware rate limits
      sim.pos = slew(sim.pos, sim.cmd, 5 * h, 5 * h);                      // a 0.15 s/60° servo over an 80° stroke
      sim.histT += h;
      if (sim.histT >= 0.01) { sim.histT -= 0.01; sim.hist.push(sim.env, sim.pos); if (sim.hist.length > 600) sim.hist.splice(0, 2); }
    }
    while (sim.events.length && sim.t - sim.events[0].t > 2.5) sim.events.shift();
  }
  function playBurst(t, s, durMs) {
    const a = sim.audio, when = t - a.offset;
    if (when < a.ctx.currentTime) return;
    const len = Math.max(2 * RAMP, durMs / 1000 + RAMP), n = Math.ceil(len * a.ctx.sampleRate);
    const buf = a.ctx.createBuffer(1, n, a.ctx.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const x = i / a.ctx.sampleRate;
      ch[i] = s * PEAK * burstEnv(x, durMs) * Math.sin(2 * Math.PI * CARRIER * x);
    }
    const src = a.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(a.gain);
    src.start(when);
  }
  const soundBtn = $('#lab-sound');
  if (soundBtn) soundBtn.addEventListener('click', async () => {
    if (sim.audio) {
      try { await sim.audio.ctx.close(); } catch (e) { /* already closed */ }
      sim.audio = null;
      soundBtn.textContent = 'Play the signal';
      return;
    }
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      await ctx.resume();
      const gain = ctx.createGain();
      gain.gain.value = 0.5;
      gain.connect(ctx.destination);
      sim.audio = { ctx, gain, offset: sim.t - ctx.currentTime };
      soundBtn.textContent = 'Stop the sound';
    } catch (e) {
      soundBtn.textContent = 'Sound is not available here';
      soundBtn.disabled = true;
    }
  });

  const scope = $('#scope');
  function drawScope() {
    if (!scope) return;
    const dpr = Math.min(devicePixelRatio || 1, 2), W = scope.clientWidth, H = scope.clientHeight;
    if (scope.width !== Math.round(W * dpr)) { scope.width = Math.round(W * dpr); scope.height = Math.round(H * dpr); }
    const g = scope.getContext('2d'), cs = getComputedStyle(document.documentElement);
    if (!g) return;
    const ink = cs.getPropertyValue('--ink').trim(), muted = cs.getPropertyValue('--muted').trim();
    const line = cs.getPropertyValue('--line').trim(), red = cs.getPropertyValue('--artery').trim();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const n = sim.hist.length / 2, x0 = 8, x1 = W - 8, mid1 = H * 0.27, amp1 = H * 0.19, base2 = H - 16, amp2 = H * 0.30;
    const X = i => x1 - (n - 1 - i) * (x1 - x0) / 299;
    g.strokeStyle = line; g.lineWidth = 1;
    g.beginPath();
    for (const y of [mid1, base2, base2 - amp2]) { g.moveTo(x0, y); g.lineTo(x1, y); }
    g.stroke();
    g.fillStyle = red;
    g.beginPath();
    for (let i = 0; i < n; i++) g.lineTo(X(i), mid1 - sim.hist[2 * i] * amp1);
    for (let i = n - 1; i >= 0; i--) g.lineTo(X(i), mid1 + sim.hist[2 * i] * amp1);
    g.fill();
    g.strokeStyle = ink; g.lineWidth = 2; g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < n; i++) g.lineTo(X(i), base2 - sim.hist[2 * i + 1] * amp2);
    g.stroke();
    g.fillStyle = muted;
    g.font = '11px ' + cs.getPropertyValue('--mono');
    g.fillText('TONE BURSTS ON THE JACK', x0, 13);
    g.fillText('PLUNGER STROKE', x0, base2 - amp2 - 5);
    g.textAlign = 'right';
    g.fillText('100 %', x1, base2 - amp2 - 5);
    g.fillText('last 3 s', x1, 13);
    g.textAlign = 'left';
  }
  function bindRange(id, key, fmt) {
    const el = $('#' + id), out = $('#' + id + '-out');
    if (!el) return () => {};
    const show = () => { out.textContent = fmt(lab[key]); };
    el.addEventListener('input', () => { lab[key] = +el.value; show(); });
    return () => { el.value = lab[key]; show(); };
  }
  const syncLab = [
    bindRange('lab-strength', 'strength', v => Math.round(v * 100) + ' %'),
    bindRange('lab-dur', 'dur', v => Math.round(v) + ' ms'),
    bindRange('lab-bpm', 'bpm', v => Math.round(v) + ' per minute'),
  ];
  const lubBox = $('#lab-lubdub');
  if (lubBox) lubBox.addEventListener('change', () => { lab.lubdub = lubBox.checked; });
  const syncAll = () => { syncLab.forEach(f => f()); if (lubBox) lubBox.checked = lab.lubdub; };
  $$('[data-preset]').forEach(b => b.addEventListener('click', () => { Object.assign(lab, PRESETS[b.dataset.preset]); syncAll(); }));
  syncAll();

  // =====================================================================
  // frame loop
  // =====================================================================
  const beatBox = $('#beat-on');
  if (beatBox && reduceMotion) beatBox.checked = false;
  let last = performance.now(), scopeVisible = true;
  if (scope && 'IntersectionObserver' in window)
    new IntersectionObserver(es => { scopeVisible = es[0].isIntersecting; }).observe(scope);
  const ease = x => x * x * (3 - 2 * x);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
    let dtSim = dt;
    if (sim.audio) dtSim = Math.max(0, Math.min(0.25, sim.audio.ctx.currentTime + sim.audio.offset - sim.t));
    const beating = !beatBox || beatBox.checked;
    if ((beating || sim.audio) && dtSim > 0) simAdvance(dtSim);
    if (scopeVisible) drawScope();
    if (!viewer) return;
    const view = VIEWS[current] || {};
    animT = frozenT !== null ? frozenT : animT + dt;
    let animating = false;
    viewer.beat = view.anim === 'beat' && beating ? sim.pos : 0;
    if (view.anim === 'beat' && beating) animating = true;
    if (view.anim === 'pour') {
      const z0 = M.zFloor + 14, z1 = zT + 4.2, T = 13, ph = reduceMotion ? 9 : animT % T;
      viewer.fill = ph < 1 ? z0 : ph < 9 ? z0 + (z1 - z0) * ease((ph - 1) / 8) : z1;
      animating = !reduceMotion;
    } else viewer.fill = null;
    if (view.anim === 'pull') {
      const T = 10, ph = reduceMotion ? 3.4 : animT % T, x = ph < 1.2 ? 0 : ph < 6.2 ? (ph - 1.2) / 5 : ph < 8.4 ? 1 : 1 - ease((ph - 8.4) / 1.4);
      const lift = PULL * x;
      viewer.lift = lift;
      viewer.place('core', [0, 0, lift]);
      viewer.place('xbolt', [0, 0, lift]);
      animating = !reduceMotion;
    }
    if (view.anim === 'dryfit' && !reduceMotion) {
      const T = 9, ph = animT % T, a = ph < 1.5 ? 0 : ph < 3.5 ? ease((ph - 1.5) / 2) : ph < 7 ? 1 : 1 - ease((ph - 7) / 2);
      const b = ph < 3.6 ? 0 : ph < 4.8 ? ease((ph - 3.6) / 1.2) : ph < 7 ? 1 : 1 - ease((ph - 7) / 2);
      viewer.place('moldA', [0, 150 * (1 - a), 0]);
      viewer.place('xbolt', [0, 78 * (1 - b), 0]);
      animating = true;
    }
    if (animating || viewer.needs || viewer.moving) viewer.moving = viewer.frame(dt || 0.016);
    window.__alan.frames = (window.__alan.frames || 0) + 1;
  }

  // =====================================================================
  // files: STL from the embedded meshes, WAV from the signal rules, ZIP without compression
  // =====================================================================
  const enc = new TextEncoder();
  let printBytes = null;
  function stlOf(name) {
    if (!printBytes) printBytes = bytesOf('print-bin');
    const e = PRINT.parts.find(p => p.id === name), nv = e.nv, nf = e.nf;
    const q = new Uint16Array(printBytes.buffer.slice(e.off, e.off + nv * 6));
    const ib = printBytes.buffer.slice(e.off + nv * 6, e.off + nv * 6 + nf * 3 * (e.wide ? 4 : 2));
    const idx = e.wide ? new Uint32Array(ib) : new Uint16Array(ib), k = e.size / 65535;
    const out = new ArrayBuffer(84 + nf * 50), dv = new DataView(out);
    new Uint8Array(out).set(enc.encode(("Alan's Heart " + name + ', millimetres. Geometry derived from BodyParts3D, CC BY-SA 2.1 JP').slice(0, 79)));
    dv.setUint32(80, nf, true);
    const p = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let f = 0; f < nf; f++) {
      for (let c = 0; c < 3; c++) { const v = idx[3 * f + c] * 3; for (let d = 0; d < 3; d++) p[c][d] = Math.fround(e.lo[d] + q[v + d] * k); }
      const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2];
      const wx = p[2][0] - p[0][0], wy = p[2][1] - p[0][1], wz = p[2][2] - p[0][2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1, o = 84 + f * 50;
      dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
      for (let c = 0; c < 3; c++) for (let d = 0; d < 3; d++) dv.setFloat32(o + 12 + c * 12 + d * 4, p[c][d], true);
    }
    return new Uint8Array(out);
  }
  function beatsFor(o, seconds) {
    const beats = [];
    if (o.calibration) { for (let t = 0; t < Math.floor(seconds); t++) beats.push([t + 0.2, 1.0, 300]); return beats; }
    const period = 60 / o.bpm;
    for (let t = 0.2; t + o.dur / 1000 < seconds; t += period) {
      if (o.lubdub) { beats.push([t, o.strength, o.dur * 0.55]); beats.push([t + Math.min(0.32, period * 0.4), o.strength * 0.6, o.dur * 0.35]); }
      else beats.push([t, o.strength, o.dur]);
    }
    return beats;
  }
  function wavOf(o, seconds) {            // same rules as tools/make_beats.py
    const n = Math.floor(RATE * seconds), s = new Float64Array(n), ramp = Math.max(1, Math.floor(RATE * RAMP));
    for (const [t, strength, durMs] of beatsFor(o, seconds)) {
      const len = Math.max(2 * ramp, Math.floor(RATE * durMs / 1000) + ramp), i0 = Math.floor(RATE * t), a = Math.max(0, Math.min(1, strength));
      for (let i = 0; i < len && i0 + i < n; i++) {
        const env = i < ramp ? 0.5 - 0.5 * Math.cos(Math.PI * i / ramp) : i >= len - ramp ? 0.5 - 0.5 * Math.cos(Math.PI * (len - i) / ramp) : 1;
        s[i0 + i] += a * env * Math.sin(2 * Math.PI * CARRIER * i / RATE);
      }
    }
    const out = new ArrayBuffer(44 + n * 2), dv = new DataView(out), tag = (o, t) => { for (let i = 0; i < 4; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
    tag(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, RATE, true);
    dv.setUint32(28, RATE * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); tag(36, 'data'); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.trunc(Math.max(-1, Math.min(1, s[i])) * PEAK * 32767), true);
    return new Uint8Array(out);
  }
  const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
  function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipOf(entries) {               // [{name, data: Uint8Array}] -> Blob, stored without compression
    const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const chunks = [], central = [];
    let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.name), crc = crc32(e.data), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
      h.setUint32(18, e.data.length, true); h.setUint32(22, e.data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      chunks.push(new Uint8Array(h.buffer), name, e.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
      c.setUint32(20, e.data.length, true); c.setUint32(24, e.data.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + e.data.length;
    }
    const csize = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  const text = path => ({ name: path, data: enc.encode(FILES[path]) });
  const STL = ['mold_anterior', 'mold_posterior', 'core', 'aortic_plug'];
  const SIGNALS = { 'calibration.wav': [{ calibration: true }, 20], 'resting_60bpm.wav': [PRESETS.resting, 30], 'racing_120bpm.wav': [PRESETS.racing, 30], 'lubdub_72bpm.wav': [PRESETS.lubdub, 30] };
  const BUNDLES = {
    print: () => STL.map(n => ({ name: n + '.stl', data: stlOf(n) })),
    firmware: () => ['firmware/heart_controller/heart_controller.ino', 'firmware/heart_controller/beat_core.h'].map(p => ({ name: p.replace('firmware/', ''), data: enc.encode(FILES[p]) })),
    signals: () => Object.entries(SIGNALS).map(([n, [o, s]]) => ({ name: n, data: wavOf(o, s) })),
    all: () => [
      text('README.txt'),
      ...STL.map(n => ({ name: 'print/' + n + '.stl', data: stlOf(n) })),
      ...Object.keys(FILES).filter(p => p !== 'README.txt').map(text),
      ...Object.entries(SIGNALS).map(([n, [o, s]]) => ({ name: 'signals/' + n, data: wavOf(o, s) })),
    ],
  };
  const single = name => {
    if (name.endsWith('.stl')) return stlOf(name.replace('.stl', ''));
    if (name === 'this-signal.wav') return wavOf(lab, 30);
    return enc.encode(FILES[name]);
  };

  // Hosted inside Claude the page cannot start a download itself: it asks the host, which accepts .zip.
  const hosted = !!(window.claude && typeof window.claude.use === 'function');
  const hostSave = hosted ? window.claude.use('downloads').catch(() => null) : null;
  const HOST_OK = new Set(['zip', 'txt', 'md', 'json', 'csv', 'html', 'svg']);
  async function save(filename, makeData, msg) {
    const say = (t, err) => { if (msg) { msg.textContent = t; msg.classList.toggle('err', !!err); } };
    say('Preparing ' + filename + ' …');
    await new Promise(r => setTimeout(r, 30));
    try {
      let data = makeData();
      if (hosted) {
        const ns = await hostSave;
        if (!ns) { say('This viewer cannot save files. Open the page in a browser on a computer to download.', true); return; }
        const ext = filename.split('.').pop().toLowerCase();
        if (!HOST_OK.has(ext)) { data = zipOf([{ name: filename.split('/').pop(), data }]); filename = filename.split('/').pop() + '.zip'; }
        await ns.save({ filename: filename.split('/').pop(), data: data instanceof Blob ? data : new Blob([data]) });
        say('Saved ' + filename.split('/').pop() + '.');
      } else {
        const blob = data instanceof Blob ? data : new Blob([data]);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename.split('/').pop();
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 20000);
        say('Saved ' + a.download + ' (' + (blob.size / 1e6).toFixed(blob.size > 1e5 ? 1 : 2) + ' MB).');
      }
    } catch (e) {
      const code = e && e.code;
      say(code === 'declined' ? 'Download cancelled.' : code === 'rate_limited' ? 'Another download is waiting for an answer. Try again in a moment.'
        : 'Could not save the file' + (code ? ' (' + code + ')' : '') + '. Open this page in a browser on a computer and try again.', true);
    }
  }
  $$('[data-bundle]').forEach(b => b.addEventListener('click', () => {
    const msg = $('.save-msg', b.closest('.block, .masthead') || document);
    save(b.dataset.zip, () => zipOf(BUNDLES[b.dataset.bundle]()), msg);
  }));
  $$('[data-file]').forEach(b => b.addEventListener('click', () => {
    const msg = $('.save-msg', b.closest('.block, .masthead') || document);
    save(b.dataset.as || b.dataset.file, () => single(b.dataset.file), msg);
  }));
  // code listings and copy buttons
  $$('[data-code]').forEach(pre => { pre.textContent = FILES[pre.dataset.code]; });
  $$('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    const t = b.dataset.copy.startsWith('#') ? $(b.dataset.copy).textContent : FILES[b.dataset.copy];
    try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; } catch (e) { b.textContent = 'Copy failed: select the text instead'; }
    setTimeout(() => { b.textContent = b.dataset.label || 'Copy'; }, 1800);
  }));
  $$('[data-print]').forEach(td => {
    const e = PRINT.meta[td.dataset.print];
    if (e) td.textContent = e.faces.toLocaleString('en-US');
  });

  // ---- start ----
  window.__alan = { viewer, VIEWS, applyView, sim, lab, zipOf, stlOf, wavOf, BUNDLES };
  const params = new URLSearchParams(location.search), q = params.get('view');   // for testing: ?view=pour&t=6
  pickSection();
  if (q && VIEWS[q]) {
    locked = true;
    if (params.has('t')) frozenT = +params.get('t');
    applyView(q, { instant: true });
  }
  requestAnimationFrame(frame);
})();

# Alan's Heart

A life-size silicone heart you can hold, which swells and firms up with every beat.
Any phone, laptop or audio player sets the strength, length and rate of each beat
through a 3.5 mm audio jack.

[![The build guide: instructions on the left, a 3D model of the heart on the right](docs/screenshot.png)](alans-heart.html)

> [!WARNING]
> **Not built yet.** The design has been checked on a computer only: the parts as 3D
> models and the firmware in desktop tests. Nobody has printed, cast or run it. See
> [What is and isn't verified](#what-is-and-isnt-verified).

## Start with the build guide

[`alans-heart.html`](alans-heart.html) is the whole project in one page: an
Instructables-style guide next to a live 3D model. Download it (the download button on
that page, or clone this repository) and open it in any current browser. It is a single
6.6 MB file, needs no internet connection and loads nothing from the network.

- **3D model of all 32 parts.** Drag to rotate, scroll or pinch to zoom, pull the parts
  apart with the Explode slider, cut the model open from the front, side or top, and hide
  parts one by one.
- **14 build steps.** As you scroll, the model turns to the view that step needs, with
  the right cross-section and the parts in question outlined and labelled.
- **Signal lab.** Sliders for strength, duration and rate drive the 3D heart, play the
  tone, and save it as a WAV file.
- **Every file.** The printable parts, firmware, example signals, CAD script and tests
  download from the page, one at a time or as one ZIP.

<p>
  <img src="docs/view-cutaway.png" width="32%" alt="The heart cut open: air chamber, 12 mm silicone wall and the aortic plug">
  <img src="docs/view-pour.png" width="32%" alt="Step 5: the mold cut open while silicone rises around the core">
  <img src="docs/view-core-pull.png" width="32%" alt="Step 7: the core being pulled out through the aorta">
</p>

![Step 11 in the guide: the wiring diagram beside the controller in 3D](docs/step-wiring.png)

The rest of this README is the short version of the same instructions.

## How it works

```
phone / laptop ──3.5 mm jack──► controller ──► servo ──► syringe ═══ air tube ═══► hollow silicone heart
                                (Pi Pico)                (hidden box, 1.5-2 m away)
```

- **Heart:** one soft silicone casting, 692 mL outside volume, with a 180 mL air chamber
  inside and walls at least 12 mm thick. The only rigid part is a small plug hidden in
  the aorta. It weighs about 550 g.
- **Air unit:** a servo pushes a 150 mL syringe. The air is sealed in, so pushing the
  plunger makes the heart swell and harden, and pulling it back relaxes it.
- **Controller:** a Raspberry Pi Pico listens to the jack and moves the servo to follow
  the loudness of the signal.

The design aims for a swell of 25-40 mL per beat (4-6 % of the heart's volume, a millimetre
or two at the front wall) at a pressure of a few kPa. Those figures are calculated, not
measured.

## What is in this repository

| Path | What it is |
|---|---|
| `alans-heart.html` | The build guide, one self-contained page |
| `cad/out/` | The four STL files to print, the heart they produce, and preview images |
| `cad/build_cad.py` | Regenerates every printed part from the parameters at the top of the file |
| `cad/source_meshes/` | The BodyParts3D anatomy meshes the script starts from |
| `firmware/heart_controller/` | Arduino sketch for the Raspberry Pi Pico |
| `tools/make_beats.py` | Writes heartbeat signals as WAV files |
| `signals/` | Four example signals, ready to play into the jack |
| `tests/` | Desktop tests of the firmware's signal-following logic |
| `tutorial/` | Source of the build guide and the two scripts that assemble it |
| `docs/` | The screenshots on this page |

## The signal on the jack

Each heartbeat is a burst of tone, and the heart follows its loudness.

| You send | The heart does |
|---|---|
| Burst amplitude | Strength: how far it swells |
| Burst length | Duration: how long it stays contracted |
| Burst rate | Frequency: the heart rate |

- Connector: 3.5 mm stereo jack. Left and right are added together, so send a mono file.
- Tone: any pitch from 100 Hz to 1 kHz. The examples use 220 Hz.
- Level: 1.0 V peak means 100 % strength by default (`level` command changes it). Most
  phones reach that below full volume.
- Response: the heart starts moving within about 10 ms. A full-strength squeeze takes
  the servo roughly 0.2-0.3 s; weaker beats are quicker.
- A tone held longer than 3 s is treated as a fault and released.

`tools/make_beats.py` writes these signals as WAV files; four examples are in `signals/`.

```sh
python3 tools/make_beats.py --bpm 60 --strength 0.7 --duration 280 --seconds 60 -o resting.wav
python3 tools/make_beats.py --lubdub --bpm 72 -o lubdub.wav
python3 tools/make_beats.py --pattern beats.csv -o custom.wav   # rows: time_s,strength,duration_ms
```

## Parts to buy

Budget about $250-425 in total with FDM-printed parts, before tax and shipping on the
bought parts. Prices were checked in December 2026 from retail listings; items marked
"estimate" had no price I could confirm.

| Group | USD | Basis |
|---|---|---|
| Silicone and casting supplies | 125-155 | Ecoflex kit 40-55, Sil-Poxy 3 oz 34-52, Ease Release about 21, pigment about 19, screws and zip ties about 10 (estimate) |
| Air unit | 50-85 | Servo 16-28; syringes, tubing, bracket, pushrod, clamps and grease are estimates |
| Electronics | 27-45 | Pico H about 5, 5 V 5 A supply 6.50-15; jack, passives, board and cables are estimates |
| Printing, FDM | 45-140 | About 470 g of PLA at typical service rates of $0.05-0.15 per gram plus setup and shipping; not a quote |

Nylon (MJF) from JLC3DP would be roughly $90-140 plus shipping at its published 2025
rate; Western services charge several times that. Upload the four STL files to a
service for an exact figure.

### Heart

| Item | Qty | Notes |
|---|---|---|
| Smooth-On Ecoflex 00-50, 2 lb trial kit | 1 | The heart takes about 550 g; you mix 580 g. Buy 2 if you want a second attempt. |
| Silicone pigment (Silc Pig red, plus a little blue or brown) | 1 set | A few drops tint the whole pour. |
| Mold release (Ease Release 200 or similar) | 1 | |
| Sil-Poxy silicone adhesive | 1 tube | Seals the plug into the aorta. |
| M4 x 16 mm screws with nuts | 10 | Mold flange. |
| M4 x 50 mm screw with nut | 1 | Locks the core in the mold; doubles as a pull handle. |
| Zip tie, about 4 mm wide | 2 | Clamps the aorta onto the plug. |
| Optional: Psycho Paint and pigments | | For painting vessels and fat after casting. |

### Air unit

| Item | Qty | Notes |
|---|---|---|
| 150 mL catheter-tip syringe | 2 | Catheter tip, not Luer: a Luer bore is too narrow. One is a spare. |
| Silicone grease | 1 | For the plunger seal. |
| Silicone tubing, 6 mm inside diameter, wall 1.5 mm or more | 2 m | Dark red looks like a vessel. |
| Standard-size digital servo, 20 kg·cm or more, rated for 5 V | 1 | For example DS3225 (0.15 s/60° at 5 V). |
| Metal servo horn, about 35 mm hole radius | 1 | Often included with the servo. |
| Standard servo mounting bracket | 1 | |
| M3 pushrod with two ball links or clevises, about 100 mm | 1 | Servo horn to plunger. |
| Pipe clamps for the syringe barrel, about 45 mm | 2 | |
| Board, about 450 x 150 mm, and two wood blocks about 30 mm high | 1 | Everything screws to the board. The blocks raise the syringe to the height of the servo horn. |
| Optional: airline T-piece and valve | 1 | Lets you re-equalise the air without pulling the tube. |

### Electronics

| Item | Qty | Notes |
|---|---|---|
| Raspberry Pi Pico with headers (or Pico 2) | 1 | |
| 3.5 mm stereo panel jack | 1 | |
| Resistors 10 kΩ and 100 kΩ | 2 each | |
| Capacitor 1 µF, ceramic or film | 1 | |
| Capacitor 1000 µF, 10 V or more | 1 | Across the servo supply. |
| Schottky diode 1N5817 | 1 | |
| 5 V, 5 A power supply with a screw-terminal barrel adapter | 1 | |
| Perfboard, hook-up wire, 3.5 mm audio cable, USB cable | | |

## Printed parts

Order these four files from `cad/out/` (units are millimetres):

<img src="docs/view-printed-parts.png" width="70%" alt="The four printed parts: back mold half, core, aortic plug and front mold half">

| File | Size, mm | Material, cm³ | What it is |
|---|---|---|---|
| `mold_anterior.stl` | 146 x 63 x 189 | 160 | Front half of the mold |
| `mold_posterior.stl` | 145 x 59 x 188 | 151 | Back half of the mold; has the pour opening |
| `core.stl` | 79 x 66 x 171 | 60 | Hollow core that forms the air chamber |
| `aortic_plug.stl` | 24 x 24 x 31 | 6 | Plug for the aorta with a barb for the tube |

`heart_reference.stl` is the heart the mold produces. It is for viewing, not for printing.

- **Cheapest:** FDM in PLA or PETG, 0.2 mm layers, 3 or more walls, mold halves printed
  with the cavity facing up so the supports end up on the outside. The layer lines
  transfer to the silicone as a faint texture; sanding and a coat of clear acrylic on the
  cavity removes most of it.
- **Smoother and more accurate:** MJF or SLS nylon (PA12). In published comparisons this
  costs several times more than FDM.
- **Avoid bare SLA resin.** Uncured resin can stop platinum silicone from curing. If you
  use it, post-cure fully and seal the surfaces with clear acrylic.

Upload the files to an instant-quote service (Craftcloud, JLC3DP, Xometry and similar) to
compare prices and delivery.

## Build

### 1. Cast the heart

1. **Dry fit.** Bolt the halves together around the core. The flat on the core shaft
   faces the anterior half, and the M4 x 50 screw passes through the clamp block and the
   shaft. Printed holes are often tight: ream or sand until the core seats without force.
2. **Release.** Take it apart and coat the cavity, the core and the flange faces with
   mold release.
3. **Assemble** with all 10 flange screws and the cross screw. Run tape or a bead of hot
   glue along the outside of the seam. Stand the mold on its foot.
4. **Mix** 290 g of part A and 290 g of part B with pigment for 3 minutes, scraping the
   sides. You have about 18 minutes of working time.
5. **Pour** in a thin stream into the open tube next to the core shaft (the vena cava,
   on the posterior half; the clamp block above it is cut away to leave it clear). Do
   not pour into the hollow shaft itself. The opening is about 14 mm across, so a
   small funnel helps. Stop when silicone reaches the rim around the shaft. Tap the
   mold, wait 10 minutes for bubbles to rise, and top up. A 2.5 mm air vent runs
   straight up through the flange of the anterior half, from a pocket that would
   otherwise trap air to the top of the mold. Its top is above the fill line, so leave
   it open. The wall beside it is only about 0.6 mm thick: before pouring, put a strip
   of tape on the outside of the flange there as a precaution.
6. **Cure** for at least 4 hours at room temperature.
7. **Open** the mold and trim the seam flash and the thin pin of silicone left by the vent.
8. **Pull the core.** Put the M4 screw back through the shaft as a handle, work soapy
   water between core and silicone, and pull while stretching the aorta open. The
   opening has to stretch to about 2.7 times its size, which this silicone tolerates
   (it breaks at about 10 times). If it will not come out, cut a slit along the back
   of the heart, remove the core, and glue the slit with Sil-Poxy.
9. **Trim** the vena cava stub to the length you like with a sharp blade.
10. **Plug.** Push the tube onto the plug's barb and zip-tie it. Coat the plug's ribs
    with Sil-Poxy, push it into the aorta until it sits about 4 mm below the rim, and
    tighten a zip tie around the aorta over the plug's groove. Leave it 24 hours.
11. **Paint** if you want: arteries, veins, fat along the grooves, then a gloss coat.

### 2. Air unit

<img src="docs/view-air-unit.png" width="70%" alt="The air unit: servo, pushrod and syringe on a board, with the tube leaving the syringe tip">

1. Grease the syringe seal lightly and work the plunger until it slides smoothly.
2. Screw the servo to one end of the board, lying on its side, with its shaft pointing
   across the board. Fit the horn so that it points straight up at mid-travel.
3. Measure how high the horn's 35 mm hole is above the board (about 51 mm for a
   standard servo in a typical bracket) and cut two blocks that bring the centre line
   of the syringe to that height (about 29 mm for a 45 mm barrel).
4. Strap the barrel onto the blocks with the pipe clamps, tip pointing away from the
   servo, plunger in line with the horn.
5. Drill a 3 mm hole in the centre of the plunger's thumb plate and join it to the
   horn's 35 mm hole with the pushrod and its two ball links.
6. Slide the barrel until the seal sits at the 100 mL mark while the horn leans about
   40 degrees away from the syringe, then tighten the clamps.
7. Push the tube onto the syringe tip and zip-tie it. Fit the optional T-piece and
   valve here.

A 150 mL syringe moves about 12 mL per centimetre of travel, so 40-50 mm of stroke
displaces 50-60 mL. Measure your syringe; bores vary.

### 3. Electronics

```
5 V supply (+) ──┬──────────────────────► servo red
                 ├──►|── 1N5817 ────────► Pico VSYS (pin 39)
                 └── 1000 µF (+)
5 V supply (−) ──┬── 1000 µF (−) ───────► servo brown/black
                 └──────────────────────► Pico GND (pin 38)
Pico GP16 (pin 21) ─────────────────────► servo signal (orange/yellow)

jack tip  (left)  ── 10 kΩ ──┐
jack ring (right) ── 10 kΩ ──┴── 1 µF ──┬── Pico GP26 / ADC0 (pin 31)
                                        ├── 100 kΩ ── Pico 3V3 OUT (pin 36)
                                        └── 100 kΩ ── Pico AGND (pin 33)
jack sleeve ──────────────────────────────── Pico AGND (pin 33)

optional: Pico GP14 (pin 19) to GND runs a built-in 60 bpm demo beat
```

The diode lets you plug in USB while the 5 V supply is on. Do not use a supply above
5.5 V: the Pico's VSYS input does not allow it.

### 4. Firmware

1. Install the Arduino IDE and add the "Raspberry Pi Pico/RP2040/RP2350" boards package
   by Earle F. Philhower III (Additional Boards Manager URL:
   `https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json`).
2. Open `firmware/heart_controller/heart_controller.ino`, select "Raspberry Pi Pico",
   hold BOOTSEL while plugging in USB, and upload.

### 5. Calibrate

Open the Serial Monitor at 115200 baud with newline line endings. `help` lists the commands.

1. **Travel, tube disconnected.** `rest 1500` sets the relaxed position; adjust the
   number until the plunger sits near the 100 mL mark. `full` sets the position at
   100 % strength: move it in whichever direction pushes the plunger in. It starts only
   200 µs away from rest on purpose. `beat 1 300` fires a test beat.
2. **Connect the tube** with the servo at rest. That fixes the relaxed volume.
3. **Widen the stroke** by moving `full` in steps of 50 while firing test beats, until
   the swell looks right. Stop well before the heart balloons.
4. **Signal level.** Type `monitor 1`, play `signals/calibration.wav`, and set the player
   volume so `level` peaks near 1.00. If the player cannot reach that, lower the target
   with `level 0.5`.
5. `save` stores the settings in the Pico.

To make the heart shrink on each beat instead of swell, connect the tube with the
plunger pushed in and swap the `rest` and `full` positions.

If the heart looks sucked-in at rest after a long run, air has leaked past the plunger:
open the valve (or pull the tube off) for a second at rest.

## What is and isn't verified

- **Printed parts:** all four meshes are watertight, and the script checks wall
  thickness, air vents and loose fragments. Nothing has been printed or test-fitted, so
  expect to adjust tight holes by hand.
- **Firmware:** the signal-following logic passes desktop tests with simulated jack
  signals and a generated WAV file (`sh tests/run_tests.sh`). The sketch compiles
  against stand-in Arduino headers. It has not been run on a real Pico or servo.
- **Pneumatics:** swell volume and pressure come from a simplified elastic model. The
  real numbers depend on your silicone, syringe and servo.
- **Core removal:** the 2.7x stretch is computed from the geometry and within the
  silicone's rating, but I have not pulled a core out of this mold.
- **Air unit:** the layout in the build guide uses typical dimensions for a 150 mL
  syringe and a standard servo, not measured parts.
- **Build guide page:** every 3D view was rendered in headless Chrome without script
  errors. The files it exports were checked: the ZIP archives pass an integrity test,
  the STL files are closed solids within 0.03 mm and 0.01 cm3 of the full-resolution
  parts, and the example signals are byte-identical to `tools/make_beats.py`.

## Rebuilding the build guide

`alans-heart.html` is assembled from `tutorial/src/` and the project's own files:

```
pip install -r cad/requirements.txt rtree
python tutorial/make_assets.py     # 3D data from cad/out/*.stl, about 2 minutes
python tutorial/make_page.py       # writes alans-heart.html
```

Run the second command alone after changing only text, styles or scripts.

## Changing the heart

`cad/build_cad.py` regenerates every part from the parameters at the top of the file:
`SCALE` (overall size), `WALL` (thinnest wall, 13 mm), `CHAMBER_R` (air chamber radius),
`AORTA_EXT` (aorta stub length) and the mold details.

```sh
cd cad
pip install -r requirements.txt
python build_cad.py                 # about 2 minutes, 7 GB of memory
python build_cad.py --pitch 1.0     # 15-second draft
```

A softer silicone (Ecoflex 00-30) gives a bigger swell for the same stroke but tears
more easily.

## Size

The heart is an adult male heart at 1:1, in its filled, living shape. Without the
vessel stubs it fits a 112 x 110 x 114 mm box and measures 91 mm from aortic valve to
apex. That is larger than the often-quoted 12 x 9 x 6 cm. Set `SCALE` to about 0.9 for
a smaller heart.

## Credits and licence

- **Heart geometry:** BodyParts3D, © The Database Center for Life Science, licensed
  under [CC Attribution-Share Alike 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/).
  The meshes in `cad/source_meshes/` are unmodified copies, obtained from the
  [BodyParts3D repository by Kevin Moerman](https://github.com/Kevin-Mattheus-Moerman/BodyParts3D).
  The STL files in `cad/out/`, and the 3D data in `tutorial/assets/` and inside
  `alans-heart.html`, are derived from them and carry the same licence.
- **Typefaces in the build guide:** Bricolage Grotesque and IBM Plex, under the SIL Open
  Font License 1.1. The licence texts are in `tutorial/assets/fonts/`.

// ProDeck Lighting: the fixture library. One profile per fixture type in the
// rig, each channel map taken from the Open Fixture Library (MIT) or from the
// maker's own manual (named, with the page, on each profile). Wrong channel
// orders point heads at the wrong place or fire strobes, so nothing here is
// written from memory.
//
// Choices made the same way for every profile:
// - Fine channels for dimmer, colour and zoom use attr "other", so the engine
//   (which acts on the first channel of each attr) only drives the coarse one.
// - A real colour wheel is "colorWheel". A colour preset or macro channel on a
//   fixture that also mixes RGB is "colorMacro", so the engine mixes the colour
//   instead of snapping to the nearest preset. Where presets are the only way
//   to make colour (Mega QA PAR38 in Mode 1) it stays "colorWheel".
// - Defaults: pan and tilt coarse 128, fine 0, shutters on a value the manual
//   calls open, everything else 0 unless the comment on that channel says why.

import type { Attr, Capability, ChannelDef, FixtureMode, FixtureProfile } from "./types";

const ch = (name: string, attr: Attr, extra: Partial<ChannelDef> = {}): ChannelDef => ({ name, attr, default: 0, ...extra });
const cap = (from: number, to: number, label: string): Capability => ({ from, to, label });
/** Equal steps of `width` values from `start`, one per label. */
const steps = (start: number, width: number, labels: string[]): Capability[] =>
  labels.map((label, i) => cap(start + i * width, start + i * width + width - 1, label));

const PAN = (name = "Pan") => ch(name, "pan", { default: 128 });
const TILT = (name = "Tilt") => ch(name, "tilt", { default: 128 });

// ---------------------------------------------------------------- Generic

const genericBulb: FixtureProfile = {
  id: "generic/bulb",
  maker: "Generic",
  model: "Bulb",
  kind: "dimmer",
  modes: [{ name: "Mode 1", channels: [ch("Intensity", "intensity")] }],
};

const genericParRgbw: FixtureProfile = {
  id: "generic/par-wash-rgbw",
  maker: "Generic",
  model: "PAR Wash (RGBW)",
  kind: "par",
  modes: [{ name: "Mode 1", channels: [ch("Red", "red"), ch("Green", "green"), ch("Blue", "blue"), ch("White", "white")] }],
};

// Pea Soup Phantom Hazer (PS48DMX, PS49DMX) through Pea Soup's DMX-R
// interface: operating instructions, DMX section. One channel, and only
// full or nothing: "always give either full 100% or 0% and not any level
// in between". The heater runs whenever the hazer is powered; haze comes
// once its Ready light is on, about 5 minutes after power up.
const peaSoupPhantom: FixtureProfile = {
  id: "pea-soup/phantom-hazer-dmx",
  maker: "Pea Soup",
  model: "Phantom Hazer (DMX)",
  kind: "haze",
  modes: [{ name: "DMX-R", channels: [ch("Haze", "haze", { capabilities: [cap(0, 254, "Off"), cap(255, 255, "On")] })] }],
  source: "https://www.manualslib.com/manual/4388185/Pea-Soup-Ps49dmx.html?page=12",
};

const genericFog: FixtureProfile = {
  id: "generic/fog-machine",
  maker: "Generic",
  model: "Fog Machine",
  kind: "fog",
  modes: [{ name: "Mode 1", channels: [ch("Fog", "fog")] }],
};

// ---------------------------------------------------------------- ETC

// ETC ColorSource Spot V datasheet (Rev A 2022-10), page 4, "DMX Input
// Channel Profiles": RGB = 1 Red, 2 Green, 3 Blue. The OFL file for the
// earlier ColorSource Spot (etc/colorsource-spot.json, mode "RGB") has the
// same three channels.
const etcSpotV: FixtureProfile = {
  id: "etc/colorsource-spot-v-v1-1",
  maker: "ETC",
  model: "ColorSource Spot V v1.1",
  kind: "spot",
  modes: [{ name: "RGB", channels: [ch("Red", "red"), ch("Green", "green"), ch("Blue", "blue")] }],
  source: "https://www.fullcompass.com/common/files/84872-ColorSourceSpotVDatasheet.pdf",
};

// ---------------------------------------------------------------- Chauvet

// COLORado 1-Quad Tour User Manual Rev. 4, page 21, "DMX Values", AR2.S.
// (Not in OFL.)
const colorado1QuadTour: FixtureProfile = {
  id: "chauvet/colorado-1-quad-tour",
  maker: "Chauvet",
  model: "COLORado 1-Quad Tour",
  kind: "par",
  modes: [
    {
      name: "AR2.S",
      channels: [
        ch("Dimmer", "intensity"),
        ch("Red", "red"),
        ch("Green", "green"),
        ch("Blue", "blue"),
        ch("White", "white"),
        ch("Strobe", "strobe", { capabilities: [cap(0, 9, "No function"), cap(10, 255, "Strobe 0 to 20 Hz")] }),
      ],
    },
  ],
  source: "https://cdn01.4wall.com/cms/rentals/files/f55e77a1b5c79d.pdf",
};

// COLORado Batten 72 Tour User Manual Rev. 8 (June 2017), page 19, ARC1.
// (Not in OFL.) ARC1 drives only the red, green and blue LEDs.
const coloradoBatten72Tour: FixtureProfile = {
  id: "chauvet/colorado-batten-72-tour",
  maker: "Chauvet",
  model: "COLORado Batten 72 Tour",
  kind: "batten",
  modes: [{ name: "ARC1", channels: [ch("Red", "red"), ch("Green", "green"), ch("Blue", "blue")] }],
  source: "https://oxiluz.cl/wp-content/uploads/2022/06/COLORado_Batten_72_Tour_UM_Rev8_WO.pdf",
};

// Rogue R1 Spot User Manual Rev. 5 (September 2014), pages 20 and 21, the
// 16CH personality (the patch list calls it Mode 2). (Not in OFL.)
const rogueR1Spot: FixtureProfile = {
  id: "chauvet/rogue-r1-spot",
  maker: "Chauvet",
  model: "Rogue R1 Spot",
  kind: "spot",
  modes: [
    {
      name: "Mode 2",
      channels: [
        PAN(),
        ch("Fine Pan", "panFine"),
        TILT(),
        ch("Fine Tilt", "tiltFine"),
        ch("Pan/Tilt Speed", "ptSpeed"),
        ch("Dimmer", "intensity"),
        ch("Shutter", "shutter", {
          default: 255,
          capabilities: [
            cap(0, 3, "Closed"),
            cap(4, 7, "Open"),
            cap(8, 76, "Strobe slow to fast"),
            cap(77, 145, "Pulse effect slow to fast"),
            cap(146, 215, "Random effect slow to fast"),
            cap(216, 255, "Open"),
          ],
        }),
        ch("Color Wheel", "colorWheel", {
          capabilities: [
            cap(0, 6, "Open"),
            cap(7, 13, "Red"),
            cap(14, 20, "Orange"),
            cap(21, 27, "Green"),
            cap(28, 34, "Yellow"),
            cap(35, 41, "Blue"),
            cap(42, 48, "CTO 3200 K"),
            cap(49, 55, "Magenta"),
            cap(56, 63, "Purple"),
            cap(64, 127, "Split colors"),
            cap(128, 191, "Clockwise color scroll, slow to fast"),
            cap(192, 255, "Counter-clockwise color scroll, slow to fast"),
          ],
        }),
        ch("Gobo Wheel 1", "gobo", {
          capabilities: [
            cap(0, 7, "Open"),
            ...steps(8, 8, ["Gobo 1", "Gobo 2", "Gobo 3", "Gobo 4", "Gobo 5", "Gobo 6", "Gobo 7"]),
            cap(64, 119, "Gobo shake 1 to 7, slow to fast"),
            cap(120, 127, "Open"),
            cap(128, 191, "Clockwise gobo scroll, slow to fast"),
            cap(192, 255, "Counter-clockwise gobo scroll, slow to fast"),
          ],
        }),
        ch("Gobo Wheel 1 Rotate", "goboRotate", {
          capabilities: [
            cap(0, 63, "Gobo index"),
            cap(64, 147, "Clockwise rotation, slow to fast"),
            cap(148, 231, "Counter-clockwise rotation, slow to fast"),
            cap(232, 255, "Boomerang effect, slow to fast"),
          ],
        }),
        ch("Gobo Wheel 2", "gobo2", {
          capabilities: [
            cap(0, 6, "Open"),
            ...steps(7, 7, ["Gobo 1", "Gobo 2", "Gobo 3", "Gobo 4", "Gobo 5", "Gobo 6", "Gobo 7"]),
            cap(56, 63, "Gobo 8"),
            cap(64, 120, "Gobo shake 1 to 8, slow to fast"),
            cap(121, 127, "Open"),
            cap(128, 191, "Clockwise gobo scroll, slow to fast"),
            cap(192, 255, "Counter-clockwise gobo scroll, slow to fast"),
          ],
        }),
        ch("Focus", "focus"),
        ch("Prism", "prism", { capabilities: [cap(0, 4, "No function"), cap(5, 255, "Prism insert")] }),
        ch("Prism Rotate", "prismRotate", {
          capabilities: [
            cap(0, 127, "Prism index"),
            cap(128, 189, "Counter-clockwise rotation, fast to slow"),
            cap(190, 193, "Stop"),
            cap(194, 255, "Clockwise rotation, slow to fast"),
          ],
        }),
        ch("Iris", "iris", {
          capabilities: [
            cap(0, 63, "Wide to narrow"),
            cap(64, 127, "Iris effect, slow to fast"),
            cap(128, 191, "Iris effect, in slow, out fast"),
            cap(192, 255, "Iris effect, out slow, in fast"),
          ],
        }),
        ch("Control", "control", {
          capabilities: [
            cap(0, 7, "No function"),
            cap(8, 15, "Blackout during pan/tilt (3 sec hold)"),
            cap(16, 23, "Blackout while color wheel moving (3 sec hold)"),
            cap(24, 31, "Blackout while gobo wheels moving (3 sec hold)"),
            cap(32, 39, "Disable pan/tilt blackout (3 sec hold)"),
            cap(40, 47, "Disable color wheel blackout (3 sec hold)"),
            cap(48, 55, "Disable gobo wheel blackout (3 sec hold)"),
            cap(56, 95, "No function"),
            cap(96, 103, "Pan reset"),
            cap(104, 111, "Tilt reset"),
            cap(112, 119, "Color wheel reset"),
            cap(120, 127, "Gobo wheel reset"),
            cap(128, 135, "Gobo rotation reset"),
            cap(136, 143, "Prism reset"),
            cap(144, 151, "Focus reset"),
            cap(152, 159, "All reset"),
            cap(160, 167, "Iris reset"),
            cap(168, 239, "No function"),
            cap(240, 247, "Pan/Tilt movement ramp speed, increase on"),
            cap(248, 255, "Pan/Tilt movement ramp speed, increase off"),
          ],
        }),
      ],
    },
  ],
  source: "https://www.la-bs.com/Objets/ROGUE_R1SPOT_me.pdf",
};

// Open Fixture Library: chauvet-professional/rogue-r2-wash.json, mode
// "15-channel" (15ch). Ranges agree with the QLC+ definition of the same mode.
const rogueR2Wash: FixtureProfile = {
  id: "chauvet/rogue-r2-wash",
  maker: "Chauvet",
  model: "Rogue R2 Wash",
  kind: "wash",
  modes: [
    {
      name: "15CH",
      channels: [
        PAN(),
        ch("Pan fine", "panFine"),
        TILT(),
        ch("Tilt fine", "tiltFine"),
        ch("Pan/Tilt Speed", "ptSpeed"),
        ch("Dimmer", "intensity"),
        ch("Dimmer fine", "other"),
        ch("Shutter", "shutter", {
          default: 255,
          capabilities: [
            cap(0, 19, "Closed"),
            cap(20, 24, "Open"),
            cap(25, 64, "Strobe fast to slow"),
            cap(65, 69, "Open"),
            cap(70, 84, "Fast on, ramp off"),
            cap(85, 89, "Open"),
            cap(90, 104, "Ramp on, fast off"),
            cap(105, 109, "Open"),
            cap(110, 124, "Random strobe"),
            cap(125, 129, "Open"),
            cap(130, 144, "Random ramp off"),
            cap(145, 149, "Open"),
            cap(150, 164, "Random ramp on"),
            cap(165, 169, "Open"),
            cap(170, 184, "Pulse"),
            cap(185, 189, "Open"),
            cap(190, 204, "Random pulse"),
            cap(205, 209, "Open"),
            cap(210, 224, "Fade on and off"),
            cap(225, 229, "Open"),
            cap(230, 244, "Pulse"),
            cap(245, 255, "Open"),
          ],
        }),
        ch("Red", "red"),
        ch("Green", "green"),
        ch("Blue", "blue"),
        ch("White", "white"),
        ch("Color", "colorMacro", {
          capabilities: [
            cap(0, 4, "Open"),
            ...steps(5, 5, Array.from({ length: 34 }, (_, i) => `Color ${i + 1}`)),
            cap(175, 179, "Closed"),
            cap(180, 201, "Clockwise color scroll, fast to slow"),
            cap(202, 207, "Stop on current color"),
            cap(208, 229, "Counter-clockwise color scroll, slow to fast"),
            cap(230, 234, "Closed"),
            cap(235, 249, "Color scroll"),
            cap(250, 255, "Closed"),
          ],
        }),
        // 0 is the tightest beam (12°) and 255 the widest (49°). Left at 0, a
        // look that never set the zoom played this wash as a narrow spot and
        // it barely showed (Cornerstone's riser washes, 2026-12-03). About
        // 40° unless a look sets its own on the Beam tab.
        ch("Zoom", "zoom", { default: 190 }),
        ch("Control", "control", {
          capabilities: [
            cap(0, 9, "No function"),
            cap(10, 14, "Blackout during pan/tilt"),
            cap(15, 49, "No function"),
            cap(50, 54, "Pan reset (hold 5 s)"),
            cap(55, 59, "Tilt reset (hold 5 s)"),
            cap(60, 64, "Zoom reset (hold 5 s)"),
            cap(65, 69, "No function"),
            cap(70, 74, "All reset (hold 5 s)"),
            cap(75, 79, "No function"),
            cap(80, 84, "Pan/Tilt movement reverse (hold 5 s)"),
            cap(85, 89, "Pan movement reverse (hold 5 s)"),
            cap(90, 94, "Tilt movement reverse (hold 5 s)"),
            cap(95, 99, "Disable pan movement reverse (hold 5 s)"),
            cap(100, 104, "Disable tilt movement reverse (hold 5 s)"),
            cap(105, 109, "Disable pan/tilt movement reverse (hold 5 s)"),
            cap(110, 119, "No function"),
            cap(120, 124, "Eco fan (hold 5 s)"),
            cap(125, 129, "Full fan (hold 5 s)"),
            cap(130, 134, "Auto fan (hold 5 s)"),
            cap(135, 139, "Fast dimmer curve (hold 5 s)"),
            cap(140, 144, "Smooth dimmer curve (hold 5 s)"),
            cap(145, 255, "No function"),
          ],
        }),
      ],
    },
  ],
  source: "https://github.com/OpenLightingProject/open-fixture-library/blob/master/fixtures/chauvet-professional/rogue-r2-wash.json",
};

// COLORstrip and COLORstrip Mini share one manual and one 4-CH map:
// COLORstrip/COLORstrip Mini User Manual Rev. 3 (2017), page 10, "DMX Channel
// Assignments and Values". (Neither is in OFL.) Channels 2 to 4 are red, green
// and blue only while channel 1 sits at 210 to 219 ("RGB Color Mixing"); at 0
// the strip is dark whatever 2 to 4 say. So channel 1 defaults to 215, which
// lets the console mix colour on 2 to 4 like any RGB fixture.
const stripChannels = (): ChannelDef[] => [
  ch("Static Colors / Color Chases / RGB Color Mixing", "colorMacro", {
    default: 215,
    capabilities: [
      cap(0, 9, "No function"),
      ...steps(10, 10, ["Red", "Green", "Blue", "Yellow", "Magenta", "Cyan", "White"]),
      ...steps(80, 10, Array.from({ length: 13 }, (_, i) => `Color Chase ${i + 1}`)),
      cap(210, 219, "RGB Color Mixing (channels 2 to 4)"),
      cap(220, 229, "Color Fade"),
      cap(230, 255, "Sound-Active"),
    ],
  }),
  ch("Red / Run Speed / Fade Speed", "red", {
    capabilities: [cap(0, 255, "Red 0 to 100% when channel 1 is 210 to 219; run speed when 80 to 209; fade speed when 220 to 229")],
  }),
  ch("Green / Strobe", "green", {
    capabilities: [cap(0, 255, "Green 0 to 100% when channel 1 is 210 to 219; strobe (3 to 249 slow to fast, 250 to 255 sound) when 10 to 119")],
  }),
  ch("Blue", "blue", { capabilities: [cap(0, 255, "Blue 0 to 100% when channel 1 is 210 to 219")] }),
];

const colorstrip: FixtureProfile = {
  id: "chauvet/colorstrip",
  maker: "Chauvet",
  model: "COLORstrip",
  kind: "strip",
  modes: [{ name: "Mode 1", channels: stripChannels() }],
  source: "https://www.fullcompass.com/common/files/32595-ChauvetDJColostripMiniUserManual.pdf",
};

const colorstripMini: FixtureProfile = {
  id: "chauvet/colorstrip-mini",
  maker: "Chauvet",
  model: "COLORstrip Mini",
  kind: "strip",
  modes: [{ name: "Mode 1", channels: stripChannels() }],
  source: "https://www.fullcompass.com/common/files/32595-ChauvetDJColostripMiniUserManual.pdf",
};

// ---------------------------------------------------------------- American DJ

// Mega QA Par38 User Instructions (8/12), "DMX Values & Functions", pages
// 15 to 19. The patch list's Mode 1, 5 and 8 are the manual's 1, 5 and 8
// Channel Modes (display Ch.01, Ch.05, Ch.08). (Not in OFL.)
const QA_MACROS: Capability[] = steps(0, 16, [
  "Off", "Red", "Green", "Blue", "Amber",
  "Red & Green", "Red & Blue", "Red & Amber", "Green & Blue", "Green & Amber", "Blue & Amber",
  "Red & Green & Blue", "Red & Green & Amber", "Red & Blue & Amber", "Green & Blue & Amber",
  "Red & Green & Blue & Amber",
]);

const megaQaPar38: FixtureProfile = {
  id: "american-dj/mega-qa-par38",
  maker: "American DJ",
  model: "Mega QA PAR38",
  kind: "par",
  modes: [
    // The only colour control in this mode, so it's the wheel the programmer picks from.
    { name: "Mode 1", channels: [ch("Color Macros", "colorWheel", { capabilities: QA_MACROS })] },
    {
      name: "Mode 5",
      channels: [ch("Red", "red"), ch("Green", "green"), ch("Blue", "blue"), ch("Amber", "amber"), ch("Master Dimmer", "intensity")],
    },
    {
      name: "Mode 8",
      channels: [
        ch("Red", "red"),
        ch("Green", "green"),
        ch("Blue", "blue"),
        ch("Amber", "amber"),
        ch("Master Dimmer", "intensity"),
        ch("Strobing / Program Speed / Sound Sensitivity", "strobe", {
          // Strobing while channel 7 is 0 to 102; program speed (0 to 255) at
          // 103 to 204; sound sensitivity (off 0 to 31, then least to most) at 205 up.
          capabilities: [cap(0, 15, "Strobing off"), cap(16, 255, "Strobing slow to fast")],
        }),
        // 0 to 51 keeps channels 1 to 4 in charge of the colour.
        ch("Dimming / Static Color / Color Change / Color Fade Select", "effect", {
          capabilities: [
            cap(0, 51, "Dimmer mode"),
            cap(52, 102, "Color macro mode"),
            cap(103, 153, "Color change mode"),
            cap(154, 204, "Color fade mode"),
            cap(205, 255, "Sound active mode"),
          ],
        }),
        ch("Color Macros & Modes", "colorMacro", {
          // Which list applies depends on channel 7: macros, or color change,
          // color fade or sound active program 1 to 16 in the same 16 value steps.
          capabilities: QA_MACROS.map((c, i) => ({ ...c, label: `${c.label} (or program ${i + 1})` })),
        }),
      ],
    },
  ],
  source: "https://cdb.s3-us-west-1.amazonaws.com/ItemRelatedFiles/7003/mega_qa_par38.pdf",
};

// ---------------------------------------------------------------- Robe

// Robe "Robin Spikie+/Robin Spikie DMX protocol" Version 1.5, Mode 1
// (Standard 16-bit). (Not in OFL.) Channels 10 to 17 are red, green, blue,
// white in RGBW mixing (or cyan, magenta, yellow in CMY mixing, picked in the
// menu or on channel 8); this profile treats them as RGBW.
const SPIKIE_FILTERS = [
  "Filter 4 (Medium Bastard Amber)", "Filter 25 (Sunset Red)", "Filter 19 (Fire)", "Filter 26 (Bright Red)",
  "Filter 58 (Lavender)", "Filter 68 (Sky Blue)", "Filter 36 (Medium Pink)", "Filter 89 (Moss Green)",
  "Filter 88 (Lime Green)", "Filter 90 (Dark Yellow Green)", "Filter 49 (Medium Purple)", "Filter 52 (Light Lavender)",
  "Filter 102 (Light Amber)", "Filter 103 (Straw)", "Filter 140 (Summer Blue)", "Filter 124 (Dark Green)",
  "Filter 106 (Primary Red)", "Filter 111 (Dark Pink)", "Filter 115 (Peacock Blue)", "Filter 126 (Mauve)",
  "Filter 117 (Steel Blue)", "Filter 118 (Light Blue)", "Filter 122 (Fern Green)", "Filter 182 (Light Red)",
  "Filter 121 (Filter Green)", "Filter 128 (Bright Pink)", "Filter 131 (Marine Blue)", "Filter 132 (Medium Blue)",
  "Filter 134 (Golden Amber)", "Filter 135 (Deep Golden Amber)", "Filter 136 (Pale Lavender)", "Filter 137 (Special Lavender)",
  "Filter 138 (Pale Green)", "Filter 798 (Chrysalis Pink)", "Filter 141 (Bright Blue)", "Filter 147 (Apricot)",
  "Filter 148 (Bright Rose)", "Filter 152 (Pale Gold)", "Filter 154 (Pale Rose)", "Filter 157 (Pink)",
  "Filter 143 (Pale Navy Blue)", "Filter 162 (Bastard Amber)", "Filter 164 (Flame Red)", "Filter 165 (Daylight Blue)",
  "Filter 169 (Lilac Tint)", "Filter 170 (Deep Lavender)", "Filter 172 (Lagoon Blue)", "Filter 194 (Surprise Pink)",
  "Filter 180 (Dark Lavender)", "Filter 181 (Congo Blue)", "Filter 197 (Alice Blue)", "Filter 201 (Full C.T. Blue)",
  "Filter 202 (Half C.T. Blue)", "Filter 203 (Quarter C.T. Blue)", "Filter 204 (Full C.T. Orange)", "Filter 219 (Fluorescent Green)",
  "Filter 206 (Quarter C.T. Orange)", "Filter 247 (Filter Minus Green)", "Filter 248 (Half Minus Green)", "Filter 281 (Three Quarter C.T. Blue)",
  "Filter 285 (Three Quarter C.T. Orange)", "Filter 352 (Glacier Blue)", "Filter 353 (Lighter Blue)", "Filter 507 (Madge)",
  "Filter 778 (Millennium Gold)", "Filter 793 (Vanity Fair)",
];

const spikieRotation = (what: string, range: string): Capability[] => [
  cap(0, 0, `${what} range ${range}, shortcut off`),
  cap(1, 1, `${what} range 360°, shortcut on`),
  cap(2, 127, `No function (${what.toLowerCase()} range ${range}, shortcut off)`),
  cap(128, 189, "Continuous rotation fast to slow, forwards"),
  cap(190, 193, "Stop rotation"),
  cap(194, 255, "Continuous rotation slow to fast, backwards"),
];

const robinSpikie: FixtureProfile = {
  id: "robe/robin-spikie",
  maker: "Robe",
  model: "Robin Spikie",
  kind: "beam",
  modes: [
    {
      name: "Mode 1",
      channels: [
        PAN("Pan (8 bit)"),
        ch("Pan Fine (16 bit)", "panFine"),
        TILT("Tilt (8 bit)"),
        ch("Tilt fine (16 bit)", "tiltFine"),
        ch("Pan control", "other", { capabilities: spikieRotation("Pan", "540°") }),
        ch("Tilt control", "other", { capabilities: spikieRotation("Tilt", "360°") }),
        ch("Pan/Tilt speed, Pan/Tilt time", "ptSpeed", {
          capabilities: [cap(0, 0, "Max. speed (standard mode)"), cap(1, 255, "Speed max. to min., or time 0.1 s to 25.5 s")],
        }),
        ch("Power/Special functions", "control", {
          capabilities: [
            cap(0, 19, "Reserved"),
            cap(20, 24, "Display ON"),
            cap(25, 29, "Display OFF"),
            cap(30, 34, "RGBW colour mixing mode"),
            cap(35, 39, "CMY colour mixing mode"),
            cap(40, 44, "Pan/Tilt speed mode"),
            cap(45, 49, "Pan/Tilt time mode"),
            cap(50, 54, "Blackout while pan/tilt moving"),
            cap(55, 59, "Disabled blackout while pan/tilt moving"),
            cap(60, 64, "Dimmer curve: square law"),
            cap(65, 69, "Dimmer curve: linear"),
            cap(70, 74, "Fans mode: Auto"),
            cap(75, 79, "Fans mode: High"),
            cap(80, 84, "White point 8000K ON"),
            cap(85, 89, "White point 8000K OFF"),
            cap(90, 129, "Reserved"),
            cap(130, 139, "Fixture reset (except pan/tilt)"),
            cap(140, 149, "Pan/Tilt reset"),
            cap(150, 159, "Zoom reset"),
            cap(160, 169, "Flower effect/prism reset"),
            cap(170, 171, "Tungsten effect simulation (750W) On"),
            cap(172, 173, "Tungsten effect simulation (1000W) On"),
            cap(174, 175, "Tungsten effect simulation (1200W) On"),
            cap(176, 177, "Tungsten effect simulation (2000W) On"),
            cap(178, 179, "Tungsten effect simulation (2500W) On"),
            cap(180, 181, "Tungsten effect simulation Off"),
            cap(182, 184, "Reserved"),
            cap(185, 185, "PWM output frequency of LEDs: Standard (300Hz)"),
            cap(186, 186, "PWM output frequency of LEDs: High (600Hz)"),
            ...[-6, -5, -4, -3, -2, -1].map((s, i) => cap(187 + i, 187 + i, `LED Frequency (step ${s})`)),
            cap(193, 193, "LED Frequency (Standard or High)"),
            ...[1, 2, 3, 4, 5, 6].map((s, i) => cap(194 + i, 194 + i, `LED Frequency (step +${s})`)),
            cap(200, 209, "Total fixture reset"),
            cap(210, 255, "Reserved"),
          ],
        }),
        ch("Virtual colour wheel", "colorMacro", {
          capabilities: [
            cap(0, 0, "No function"),
            ...steps(1, 2, SPIKIE_FILTERS),
            cap(133, 235, "Reserved"),
            cap(236, 245, "Rainbow effect (with fade time) slow to fast"),
            cap(246, 255, "Rainbow effect (without fade time) slow to fast"),
          ],
        }),
        ch("Red/Cyan (8 bit)", "red"),
        ch("Red/Cyan (16 bit)", "other"),
        ch("Green/Magenta (8 bit)", "green"),
        ch("Green/Magenta (16 bit)", "other"),
        ch("Blue/Yellow (8 bit)", "blue"),
        ch("Blue/Yellow (16 bit)", "other"),
        ch("White (8 bit)", "white"),
        ch("White (16 bit)", "other"),
        ch("CTC", "cto"),
        // Robe's default 45 (addition: virtual wheel plus colour channels), so
        // the RGBW channels mix whatever the virtual wheel is doing.
        ch("Colour Mix control", "other", {
          default: 45,
          capabilities: [
            cap(0, 9, "Virtual colors (Virtual has priority)"),
            cap(10, 19, "Maximum mode (highest values have priority)"),
            cap(20, 29, "Minimum mode (lowest values have priority)"),
            cap(30, 39, "Multiply mode (multiply Virtual and Colour Mix)"),
            cap(40, 49, "Addition mode (Virtual + Colour mix)"),
            cap(50, 59, "Subtraction mode (Virtual minus Colour mix)"),
            cap(60, 69, "Inverted Subtraction mode (Colour mix minus Virtual)"),
            cap(70, 128, "Reserved"),
            cap(129, 129, "Virtual colors (Virtual has priority)"),
            cap(130, 254, "Crossfade between Virtual and Colour mix"),
            cap(255, 255, "Colour channels (Colour mix has priority)"),
          ],
        }),
        ch("Rotating Prism", "prism", {
          capabilities: [
            cap(0, 0, "Open position, without prism"),
            cap(1, 127, "Prism inserted, forwards rotation fast to slow"),
            cap(128, 128, "No rotation, prism inserted"),
            cap(129, 255, "Prism inserted, backwards rotation slow to fast"),
          ],
        }),
        ch("Flower Effect", "effect", {
          capabilities: [
            cap(0, 0, "Open position, without Flower Effect"),
            cap(1, 127, "Flower effect on, forwards rotation fast to slow"),
            cap(128, 128, "Flower effect on, no rotation"),
            cap(129, 255, "Flower effect on, backwards rotation slow to fast"),
          ],
        }),
        ch("Flower Effect & Rotating prism macros", "effect", {
          capabilities: [
            cap(0, 0, "Open position, without macros"),
            ...steps(1, 2, Array.from({ length: 10 }, (_, i) => `Macro ${i + 1}`)),
            cap(21, 255, "Reserved"),
          ],
        }),
        ch("Zoom", "zoom"),
        ch("Zoom fine", "other"),
        ch("Shutter/strobe", "shutter", {
          default: 255,
          capabilities: [
            cap(0, 31, "Shutter closed"),
            cap(32, 63, "Shutter open"),
            cap(64, 95, "Strobe effect slow to fast"),
            cap(96, 127, "Shutter open"),
            cap(128, 143, "Opening pulse in sequences slow to fast"),
            cap(144, 159, "Closing pulse in sequences fast to slow"),
            cap(160, 191, "Shutter open"),
            cap(192, 223, "Random strobe effect slow to fast"),
            cap(224, 255, "Shutter open"),
          ],
        }),
        ch("Dimmer intensity (8 bit)", "intensity"),
        ch("Dimmer intensity fine (16 bit)", "other"),
      ],
    },
  ],
  source: "https://www.robe.cz/res/downloads/dmx_charts/Robin_Spikie_Spikie%2B_DMX_charts.pdf",
};

// ---------------------------------------------------------------- Martin

// RUSH MH 10 Beam FX User Manual, "DMX protocol, Basic (24-channel) mode",
// pages 32 to 36. (Not in OFL.) Channels 1 to 15 are the beam, 16 to 24 the
// LED ring around it.
const RUSH_STROBE: Capability[] = [
  cap(0, 31, "Close"),
  cap(32, 63, "Open"),
  cap(64, 95, "Strobe slow to fast"),
  cap(96, 127, "Fast close, slow open"),
  cap(128, 159, "Fast open, slow close"),
  cap(160, 191, "Pulse effects"),
  cap(192, 223, "Random strobe slow to fast"),
  cap(224, 255, "Shutter open"),
];

const RUSH_COLORS: Capability[] = [
  cap(0, 9, "Open"),
  ...steps(10, 5, [
    "LEE790 - Moroccan Pink", "LEE157 - Pink", "LEE332 - Special Rose Pink", "LEE328 - Follies Pink",
    "LEE345 - Fuchsia Pink", "LEE194 - Surprise Pink", "LEE181 - Congo Blue", "LEE071 - Tokyo Blue",
    "LEE120 - Deep Blue", "LEE079 - Just Blue", "LEE132 - Medium Blue", "LEE200 - Double CT Blue",
    "LEE0161 - Slate Blue", "LEE0201 - Full CT Blue", "LEE202 - Half CT Blue", "LEE117 - Steel Blue",
    "LEE353 - Lighter Blue", "LEE118 - Light Blue", "LEE116 - Medium Blue Green", "LEE124 - Dark Green",
    "LEE139 - Primary Green", "LEE089 - Moss Green", "LEE122 - Fern Green", "LEE738 - JAS Green",
    "LEE088 - Lime Green", "LEE100 - Spring Yellow", "LEE104 - Deep Amber", "LEE179 - Chrome Orange",
    "LEE105 - Orange", "LEE021 - Gold Amber", "LEE778 - Millennium Gold", "LEE135 - Deep Golden Amber",
    "LEE164 - Flame Red",
  ]),
  cap(175, 179, "Open"),
  cap(180, 201, "Color wheel rotation, clockwise fast to slow"),
  cap(202, 207, "Stop"),
  cap(208, 229, "Color wheel rotation, clockwise slow to fast"),
  cap(230, 234, "Open"),
  cap(235, 239, "Random color, fast"),
  cap(240, 244, "Random color, medium"),
  cap(245, 249, "Random color, slow"),
  cap(250, 255, "Open"),
];

const rushRotate: Capability[] = [
  cap(0, 2, "No function (positioning mode)"),
  cap(3, 126, "Rotation clockwise, fast to slow"),
  cap(127, 129, "No rotation (stops at its current position)"),
  cap(130, 253, "Rotation counter-clockwise, slow to fast"),
  cap(254, 255, "No rotation (stops at its current position)"),
];

const rushMh10: FixtureProfile = {
  id: "martin/rush-mh-10-beam-fx",
  maker: "Martin",
  model: "RUSH MH 10 Beam FX",
  kind: "beam",
  modes: [
    {
      name: "Basic",
      channels: [
        ch("Strobe", "shutter", { default: 255, capabilities: RUSH_STROBE }),
        ch("Dimmer Coarse", "intensity"),
        ch("Dimmer Fine", "other"),
        ch("Red", "red"),
        ch("Green", "green"),
        ch("Blue", "blue"),
        ch("White", "white"),
        ch("Color", "colorMacro", { capabilities: RUSH_COLORS }),
        PAN(),
        ch("Pan fine", "panFine"),
        TILT(),
        ch("Tilt Fine", "tiltFine"),
        ch("Pan Rotate", "other", { capabilities: rushRotate }),
        ch("Tilt Rotate", "other", { capabilities: rushRotate }),
        ch("Special Functions", "control", {
          capabilities: [
            cap(0, 9, "No function (disables calibration)"),
            cap(10, 14, "Reset fixture"),
            cap(15, 54, "No function"),
            cap(55, 59, "Enable Calibration (5 sec.)"),
            cap(60, 64, "Linear dimmer curve (1 sec.)"),
            cap(65, 69, "Square law dimmer curve (default) (1 sec.)"),
            cap(70, 74, "Inverse square law dimmer curve (1 sec.)"),
            cap(75, 79, "S-Curve dimmer curve (1 sec.)"),
            cap(80, 84, "Pan/Tilt Speed = Normal (1 sec.)"),
            cap(85, 89, "Pan/Tilt Speed = Smooth (1 sec.)"),
            cap(90, 94, "Pixel FX = Snap (default) (1 sec.)"),
            cap(95, 99, "Pixel FX = Fade (1 sec.)"),
            cap(100, 144, "No function"),
            cap(145, 149, "Auto-blackout on (1 sec.)"),
            cap(150, 154, "Auto-blackout off (default) (1 sec.)"),
            cap(155, 159, "Turn On Display On Fixture (1 sec.)"),
            cap(160, 164, "Turn Off Display On Fixture (1 sec.)"),
            cap(165, 169, "Store Pan/Tilt Calibration (5 sec.)"),
            cap(170, 244, "No function"),
            cap(245, 249, "Reset all calibration values to factory default (5 sec.)"),
            cap(250, 255, "No function"),
          ],
        }),
        ch("Ring Strobe", "shutter", { default: 255, capabilities: RUSH_STROBE }),
        ch("Ring Dimmer", "intensity"),
        ch("Ring Dimmer Fine", "other"),
        ch("Ring Red", "red"),
        ch("Ring Green", "green"),
        ch("Ring Blue", "blue"),
        ch("Ring Color Presets", "colorMacro", { capabilities: RUSH_COLORS }),
        ch("Ring Color FX", "effect", {
          capabilities: [
            cap(0, 9, "Open"),
            ...steps(10, 11, [
              "FX 1 (Pixel chase, clockwise)", "FX 2 (Pixel chase, counterclockwise)", "FX 3 (Pixel bounce effect)",
              "FX 4 (Pixel fill, horizontal)", "FX 5 (Pixel fill, vertical)", "FX 6 (Dual bounce effect)",
              "FX 7 (Pixel wave, horizontal)", "FX 8 (Pixel wave, vertical)", "FX 9 (Sparkle)",
              "FX 10 (Quarter rotation, clockwise)", "FX 11 (Quarter rotation, counterclockwise)",
              "FX 12 (Eights rotation, clockwise)", "FX 13 (Eights rotation, counterclockwise)",
              "FX 14 (Split rotation, clockwise)", "FX 15 (Split rotation, counterclockwise)",
              "FX 16 (Quarter flip)", "FX 17 (Half flip, vertical)", "FX 18 (Half flip, horizontal)",
              "FX 19 (RGB color flash)", "FX 20 (Rainbow flash)", "FX 21 (Hot and cold flash)",
              "FX 22 (White and blue flash)",
            ]),
            cap(252, 255, "Open"),
          ],
        }),
        ch("Ring Color FX speed", "effectSpeed", { capabilities: [cap(0, 9, "Open"), cap(10, 255, "Color FX speed slow to fast")] }),
      ],
    },
  ],
  source: "https://inquirecontent2.ingrammicro.com/User-Manual/1048720218.pdf",
};

// JEM Compact Hazer Pro User manual, P/N 35010033 Rev. E, page 18, "DMX
// functions". (Not in OFL.) Haze and fan run in 5% steps of 10 values.
const pctSteps = (what: string): Capability[] => [
  cap(0, 19, "Idle range"),
  ...steps(20, 10, Array.from({ length: 19 }, (_, i) => `${what} ${(i + 1) * 5}%`)),
  cap(210, 255, `${what} 100%`),
];

const jemCompactHazerPro: FixtureProfile = {
  id: "martin/jem-compact-hazer-pro",
  maker: "Martin",
  model: "Jem Compact Hazer Pro",
  kind: "haze",
  modes: [
    {
      name: "Mode 1",
      channels: [
        ch("Haze output level", "haze", { capabilities: pctSteps("Haze") }),
        ch("Fan output level", "fan", { capabilities: pctSteps("Fan") }),
        // Held at "Heater on" all the time: in the idle range the heater is
        // off and the hazer makes nothing, whatever the output level says.
        ch("Special functions", "control", {
          default: 230,
          capabilities: [
            cap(0, 50, "Idle range"),
            cap(51, 100, "Prime (hold 5 s, runs once)"),
            cap(101, 150, "Auto Fan mode"),
            cap(151, 200, "Heater off and shutdown (hold 5 s, runs once)"),
            cap(201, 255, "Heater on (normal operation)"),
          ],
        }),
      ],
    },
  ],
  source: "https://inquirecontent2.ingrammicro.com/User-Manual/1050297761.pdf",
};

// ---------------------------------------------------------------- Blizzard

// Colorise Zoom RGBAW Manual Rev. B (2016), "DMX Values In-Depth", page 17.
// (Not in OFL.) The manual's modes are 5, 7, 9 and 11 channel; the patch
// list's Mode 4 is the 11-channel mode (11CH on the fixture's menu).
const coloriseZoom: FixtureProfile = {
  id: "blizzard-lighting/colorise-zoom",
  maker: "Blizzard Lighting",
  model: "Colorise Zoom",
  kind: "par",
  modes: [
    {
      name: "Mode 4",
      channels: [
        ch("Dimmer", "intensity"),
        ch("Red Intensity", "red"),
        ch("Green Intensity", "green"),
        ch("Blue Intensity", "blue"),
        ch("Amber Intensity", "amber"),
        ch("White Intensity", "white"),
        ch("Strobe", "strobe", { capabilities: [cap(0, 10, "No function"), cap(11, 255, "Strobe slow to fast")] }),
        ch("Zoom", "zoom", { capabilities: [cap(0, 255, "Focus/Zoom wide to narrow")] }),
        ch("Built-In Programs", "effect", {
          capabilities: [
            cap(0, 10, "No function"),
            ...steps(11, 10, Array.from({ length: 10 }, (_, i) => `Custom Color ${i + 1}`)),
            ...steps(111, 10, Array.from({ length: 10 }, (_, i) => `Auto ${i + 1}`)),
            cap(211, 255, "No function"),
          ],
        }),
        ch("Auto Speed", "effectSpeed", { capabilities: [cap(0, 255, "Auto 1 to 10 speed slow to fast")] }),
        ch("32-Bit Dimmer", "control", {
          capabilities: [
            cap(0, 10, "As set in the control menu display"),
            cap(11, 20, "Dimmer off (no delay)"),
            cap(21, 30, "Mode 1"),
            cap(31, 40, "Mode 2"),
            cap(41, 50, "Mode 3"),
            cap(51, 60, "Mode 4 (slowest delay)"),
            cap(61, 254, "As set in the control menu display"),
            cap(255, 255, "Fixture reset after 5 seconds"),
          ],
        }),
      ],
    },
  ],
  source: "https://www.fullcompass.com/common/files/28821-ColoriseZoomUserManual.pdf",
};

export const LIBRARY: FixtureProfile[] = [
  genericBulb,
  peaSoupPhantom,
  etcSpotV,
  colorado1QuadTour,
  genericParRgbw,
  coloradoBatten72Tour,
  rogueR1Spot,
  megaQaPar38,
  colorstrip,
  colorstripMini,
  rogueR2Wash,
  robinSpikie,
  rushMh10,
  coloriseZoom,
  genericFog,
  jemCompactHazerPro,
];

const norm = (s: string) => s.trim().toLowerCase();

/** The profile for a maker and model as a patch list names them, any case. */
/** Profiles a show brought in from the fixture libraries or built by hand
 *  (Show.profiles). The store keeps this in step with the show. */
let extra: FixtureProfile[] = [];
export function setShowProfiles(list: FixtureProfile[]) {
  extra = list;
}
/** Everything ProDeck knows: the show's own profiles first, so a church's
 *  edits win over the built-in ones. */
export function allProfiles(): FixtureProfile[] {
  return extra.length ? [...extra, ...LIBRARY] : LIBRARY;
}
export function profileById(id: string): FixtureProfile | undefined {
  return extra.find((p) => p.id === id) ?? LIBRARY.find((p) => p.id === id);
}

export function findProfile(maker: string, model: string): FixtureProfile | undefined {
  const mk = norm(maker), md = norm(model);
  return allProfiles().find((p) => norm(p.maker) === mk && norm(p.model) === md);
}

/** A profile's mode by name, any case. */
export function modeOf(p: FixtureProfile, mode: string): FixtureMode | undefined {
  const m = norm(mode);
  return p.modes.find((x) => norm(x.name) === m);
}

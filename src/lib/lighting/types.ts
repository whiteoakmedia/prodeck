// ProDeck Lighting: the shapes everything shares (fixture profiles, the
// patch, looks). Profiles describe what each DMX channel of a fixture does;
// the patch places fixtures at addresses; the engine at the booth
// (src-tauri/src/lighting.rs) turns looks into DMX.

/** What a channel controls. The programmer and the engine act on these, not
 *  on channel numbers, so every fixture type works the same way. */
export type Attr =
  | "intensity"
  | "red"
  | "green"
  | "blue"
  | "white"
  | "amber"
  | "uv"
  | "lime"
  | "cyan"
  | "magenta"
  | "yellow"
  | "cto"
  | "colorWheel"
  | "colorMacro"
  | "pan"
  | "panFine"
  | "tilt"
  | "tiltFine"
  | "ptSpeed"
  | "gobo"
  | "goboRotate"
  | "gobo2"
  | "prism"
  | "prismRotate"
  | "focus"
  | "zoom"
  | "iris"
  | "frost"
  | "shutter"
  | "strobe"
  | "effect"
  | "effectSpeed"
  | "control"
  | "haze"
  | "fan"
  | "fog"
  | "other";

/** One range of a channel that does one thing, from the fixture's manual
 *  ("Open", "Strobe slow to fast", "Gobo 3"). */
export interface Capability {
  from: number;
  to: number;
  label: string;
}

export interface ChannelDef {
  /** As the manual names it: "Red", "Pan fine", "Shutter / strobe". */
  name: string;
  attr: Attr;
  /** Value when nothing sets it (0 to 255): pan and tilt centre, shutter open. */
  default?: number;
  /** For wheels and shutters: what each range of values does. */
  capabilities?: Capability[];
}

export interface FixtureMode {
  /** Exactly as the fixture's menu and the patch list name it ("AR2.S", "Mode 2"). */
  name: string;
  channels: ChannelDef[];
}

/** What it is, for icons, the stage view and default groups. */
export type FixtureKind = "dimmer" | "par" | "spot" | "wash" | "beam" | "strip" | "batten" | "haze" | "fog" | "other";

export interface FixtureProfile {
  /** "maker/model" in lower case with dashes, stable forever (saved in shows). */
  id: string;
  maker: string;
  model: string;
  kind: FixtureKind;
  modes: FixtureMode[];
  /** Where the definition came from, for credit and updates. */
  source?: string;
}

/** A fixture in the rig. */
export interface PatchedFixture {
  /** Stable id within the show. */
  id: string;
  /** What volunteers see: "Spot 65", "Back wash 3". */
  name: string;
  profileId: string;
  mode: string;
  universe: number;
  /** First DMX channel, 1 to 512. */
  address: number;
  /** Where it sits on the stage view, 0 to 1 across and down. */
  x: number;
  y: number;
  /** How a moving light is hung (lib/lighting/aim.ts). */
  mount?: Partial<Mount>;
  /** Where it is in the room, seen from above (Setup's room plan), 0 to 1
   *  across (left to right as the room sees it) and down (back wall to the
   *  back of the room). Missing: not placed yet. */
  plan?: { x: number; y: number };
  /** For lamps that don't dim evenly (house bulbs on old dimmer packs, LED
   *  lamps): the level, 0 to 1, where it first glows and where it's at full,
   *  or a circuit that only switches. Missing: dims as sent. */
  dimming?: { from: number; to: number; switchOnly: boolean };
}

/** How a moving light is hung, so "point it there" comes out right. */
export interface Mount {
  /** Under a truss (upside down) or standing on the floor. */
  hang: "truss" | "floor";
  /** Which way its front faces. */
  facing: "audience" | "back";
  /** The same, in degrees, set by turning it on the room plan: 0 faces the
   *  room, 90 the right side as the room sees it, 180 the back. Wins over
   *  `facing` when set. */
  turn?: number;
  /** For a light that still goes the wrong way. */
  flipPan: boolean;
  flipTilt: boolean;
  /** Degrees of travel across the whole DMX range. */
  panRange: number;
  tiltRange: number;
}

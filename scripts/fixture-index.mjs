// Builds src/lib/lighting/fixture-index.json: a searchable list of every
// light in two free fixture libraries, so Setup can find a church's lights
// without the internet; each light's full definition is fetched when
// someone adds it.
//   Open Fixture Library, open-fixture-library.org (MIT licence)
//   QLC+ fixture library, github.com/mcallegari/qlcplus (Apache 2.0)
// Run: node scripts/fixture-index.mjs
import { writeFileSync } from "node:fs";

const UA = { headers: { "User-Agent": "prodeck-fixture-index" } };
const json = async (u) => (await fetch(u, UA)).json();
const text = async (u) => (await fetch(u, UA)).text();
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = await fn(items[k]); } catch { out[k] = null; }
    }
  }));
  return out;
}

// Open Fixture Library
const oflTree = await json("https://api.github.com/repos/OpenLightingProject/open-fixture-library/git/trees/master?recursive=1");
const makers = await json("https://raw.githubusercontent.com/OpenLightingProject/open-fixture-library/master/fixtures/manufacturers.json");
const oflKeys = oflTree.tree.map((t) => /^fixtures\/([^/]+)\/([^/]+)\.json$/.exec(t.path)).filter(Boolean).map((m) => `${m[1]}/${m[2]}`);
const ofl = await pool(oflKeys, 16, async (ref) => {
  const f = await json(`https://raw.githubusercontent.com/OpenLightingProject/open-fixture-library/master/fixtures/${ref}.json`);
  if (f.redirectTo) return null;
  return [makers[ref.split("/")[0]]?.name ?? ref.split("/")[0], f.name, (f.categories ?? [])[0] ?? "", "o", ref];
});

// QLC+
const res = await json("https://api.github.com/repos/mcallegari/qlcplus/contents/resources");
const sha = res.find((x) => x.name === "fixtures").sha;
const qTree = await json(`https://api.github.com/repos/mcallegari/qlcplus/git/trees/${sha}?recursive=1`);
const qRefs = qTree.tree.filter((t) => t.path.endsWith(".qxf")).map((t) => t.path);
const qlc = await pool(qRefs, 16, async (ref) => {
  const x = await text(`https://raw.githubusercontent.com/mcallegari/qlcplus/master/resources/fixtures/${ref}`);
  const tag = (t) => (new RegExp(`<${t}>([^<]*)</${t}>`).exec(x) ?? [])[1]?.trim() ?? "";
  return [tag("Manufacturer"), tag("Model"), tag("Type"), "q", ref];
});

const entries = [...ofl, ...qlc].filter((e) => e && e[0] && e[1]).sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
const out = {
  made: new Date().toISOString().slice(0, 10),
  sources: { o: "Open Fixture Library, open-fixture-library.org (MIT)", q: "QLC+ fixture library, qlcplus.org (Apache 2.0)" },
  // [maker, model, type, source, ref]
  entries,
};
writeFileSync(new URL("../src/lib/lighting/fixture-index.json", import.meta.url), JSON.stringify(out));
console.log(entries.length, "lights:", ofl.filter(Boolean).length, "OFL,", qlc.filter(Boolean).length, "QLC+");

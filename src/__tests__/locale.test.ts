import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import es from "../locales/es.json";

// Keeps the Spanish dictionary in step with the source. See LOCALIZATION.md.
const words = es as Record<string, string>;
const SRC = join(process.cwd(), "src");

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__") sources(p, out);
    } else if (/\.tsx?$/.test(name) && name !== "i18n.ts") out.push(p);
  }
  return out;
}

function templateKey(t: ts.TemplateLiteral): string {
  if (ts.isNoSubstitutionTemplateLiteral(t)) return t.text;
  return t.templateSpans.reduce((k, s, i) => `${k}{${i}}${s.literal.text}`, t.head.text);
}

// Every text the source asks for, and every plain string in it (texts that are
// stored in English are only translated when they are shown).
const asked = new Map<string, string>();
const strings = new Set<string>();
for (const file of sources(SRC)) {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const ask = (text: string, context?: string) => {
    const key = text.trim();
    const own = context && `${key}::${context}`;
    asked.set(own && own in words ? own : key, file.slice(SRC.length + 1));
  };
  const visit = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n)) strings.add(n.text.trim());
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const [a, b, c] = n.arguments;
      if (n.expression.text === "tr" && a && ts.isStringLiteralLike(a)) ask(a.text, b && ts.isStringLiteralLike(b) ? b.text : undefined);
      if (n.expression.text === "trn") for (const x of [b, c]) if (x && ts.isStringLiteralLike(x)) ask(x.text);
    }
    if (ts.isTaggedTemplateExpression(n) && n.tag.getText(sf) === "tr") ask(templateKey(n.template));
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

const holes = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join();
const bad = (test: (en: string, spanish: string) => boolean) =>
  Object.entries(words).filter(([en, s]) => test(en, s)).map(([en, s]) => `${en.slice(0, 60)} => ${s.slice(0, 80)}`);

describe("Spanish dictionary", () => {
  it("has every text the app asks for", () => {
    const missing = [...asked].filter(([key]) => /[a-z]{2}/i.test(key) && !(key in words));
    expect(missing).toEqual([]);
  });

  it("holds no text the app stopped using", () => {
    const unused = Object.keys(words).filter((key) => {
      const [base, context] = key.split("::");
      return context !== "help aliases" && !asked.has(key) && !strings.has(base);
    });
    expect(unused).toEqual([]);
  });

  it("keeps the same blanks as the English", () => {
    expect(bad((en, s) => holes(en) !== holes(s))).toEqual([]);
  });

  it("follows the wording rules", () => {
    expect(bad((_, s) => /(^|[^\p{L}])(tú|puedes|quieres|tienes|necesitas|debes|contigo|cuéntame|aquí)($|[^\p{L}])/iu.test(s))).toEqual([]);
    expect(bad((_, s) => /\b(cabina|silenciamientos?|peticiones|browser access)\b/i.test(s))).toEqual([]);
    expect(bad((_, s) => (s.split("\n\n").some((p) => (p.match(/!/g) ?? []).length > 1)))).toEqual([]);
  });
});

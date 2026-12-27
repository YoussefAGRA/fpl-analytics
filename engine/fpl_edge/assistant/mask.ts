// Hides the names and numbers of a question file, with the site's own reader: `node mask.ts exam.tsv` prints one
// JSON line per question. Used by train.py.
import { readFileSync } from "node:fs";
import { buildIndex, read } from "../../../web/src/lib/assistant/understand.ts";

const [file, words] = process.argv.slice(2);
const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const index = buildIndex(json("../../../web/tests/assistant-names.json").players, json("../../../web/tests/assistant-names.json").clubs, { words: JSON.parse(readFileSync(words, "utf8")) });
for (const line of readFileSync(file, "utf8").trim().split(/\r?\n/)) {
  const [label, lang, text] = line.split("\t");
  console.log(JSON.stringify({ label, lang, text, ...read(text, index) }));
}

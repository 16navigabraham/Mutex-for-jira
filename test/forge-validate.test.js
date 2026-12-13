// Runs Atlassian's own manifest validator (the @forge/manifest package that `forge lint` uses) offline.
// `forge register` adds the real app.id; here a throwaway id is added to a temp copy so the schema check can run.
// A negative control proves the validator really is looking at the file.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validate } from "@forge/manifest";

const original = fs.readFileSync(new URL("../manifest.yml", import.meta.url), "utf8");
const withId = (text) => text.replace(/^app:/m, "app:\n  id: ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000000");

async function run(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mutex-manifest-"));
  const file = path.join(dir, "manifest.yml");
  fs.writeFileSync(file, text);
  // the validator also checks that handler and resource files exist
  for (const rel of ["src/index.js", "src/frontend/index.jsx"]) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.copyFileSync(new URL(`../${rel}`, import.meta.url), path.join(dir, rel));
  }
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    return await validate(false, file);
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("manifest.yml passes Atlassian's own manifest validator", async () => {
  const r = await run(withId(original));
  assert.deepEqual((r.errors ?? []).map((e) => e.message), []);
  assert.equal(r.success, true);
});

test("negative control: a broken manifest is rejected by the same validator", async () => {
  const r = await run(withId(original).replace("actionVerb: GET", "actionVerb: FETCH_EVERYTHING"));
  assert.equal(r.success, false);
});

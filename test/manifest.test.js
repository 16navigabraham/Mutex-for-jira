// Static checks that manifest.yml and the code agree. This does NOT replace `forge lint` (which needs a login):
// run that on your laptop (docs/RUNBOOK.md).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parse } from "yaml";
import * as entry from "../src/index.js";
import { ENTITY_SCHEMA } from "../src/forge-store.js";

const m = parse(fs.readFileSync(new URL("../manifest.yml", import.meta.url), "utf8"));
const mods = m.modules;
const actions = new Map(mods.action.map((a) => [a.key, a]));
const functions = new Map(mods.function.map((f) => [f.key, f]));

test("manifest: every MCP tool is a declared action, within the documented limits", () => {
  const mcp = mods["rovo:mcp"];
  assert.equal(mcp.length, 1, "an app can have at most one rovo:mcp module");
  assert.ok(mcp[0].name.length <= 30);
  assert.ok(mcp[0].tools.length <= 50);
  for (const k of mcp[0].tools) { assert.ok(actions.has(k), `action ${k} missing`); assert.ok(k.length < 64); }
  assert.equal(mcp[0].tools.length, 12);
});

test("manifest: actions have required fields, scalar inputs only and a description on every input", () => {
  for (const a of actions.values()) {
    for (const f of ["key", "name", "function", "actionVerb", "description", "inputs"]) assert.ok(a[f], `${a.key}.${f}`);
    assert.ok(["GET", "CREATE", "UPDATE", "DELETE", "TRIGGER"].includes(a.actionVerb));
    assert.ok(functions.has(a.function), `${a.key} -> function ${a.function}`);
    for (const [name, inp] of Object.entries(a.inputs)) {
      assert.ok(["string", "integer", "number", "boolean"].includes(inp.type), `${a.key}.${name} type ${inp.type}`);
      assert.equal(typeof inp.required, "boolean");
      assert.ok(inp.title && inp.description, `${a.key}.${name} needs title and description`);
    }
  }
});

test("manifest: every function handler is exported by src/index.js", () => {
  for (const f of functions.values()) {
    const [file, exp] = f.handler.split(".");
    assert.equal(file, "index");
    assert.equal(typeof entry[exp], "function", `${f.handler} is not exported`);
  }
});

test("manifest: scopes, storage entity and licensing match what the code needs", () => {
  assert.deepEqual(m.permissions.scopes.sort(), ["read:jira-user", "read:jira-work", "storage:app", "write:jira-work"]);
  assert.equal(m.app.licensing, undefined, "no licensing: licensed apps cannot be shared by installation link");
  const e = m.app.storage.entities[0];
  assert.equal(e.name, ENTITY_SCHEMA.name);
  for (const [attr, type] of Object.entries(ENTITY_SCHEMA.attributes)) assert.equal(e.attributes[attr].type, type);
  assert.deepEqual(e.indexes[0].partition, ENTITY_SCHEMA.indexes[0].partition);
  assert.deepEqual(e.indexes[0].range, ENTITY_SCHEMA.indexes[0].range);
  assert.equal(e.indexes[0].name, ENTITY_SCHEMA.indexes[0].name);
});

test("manifest: every tool input the handler reads is declared", async () => {
  const src = fs.readFileSync(new URL("../src/tools.js", import.meta.url), "utf8");
  const read = new Set([...src.matchAll(/\bp\.(\w+)/g)].map((x) => x[1]));
  read.delete("context");
  const declared = new Set([...actions.values()].flatMap((a) => Object.keys(a.inputs)));
  for (const r of read) assert.ok(declared.has(r), `tools.js reads p.${r} but no action declares it`);
});

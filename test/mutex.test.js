import { createMemoryStore } from "../src/store.js";
import { createForgeStore, ENTITY_SCHEMA } from "../src/forge-store.js";
import { createFakeForge } from "./support/fake-forge-kvs.js";
import { runMutexSuite } from "./mutex.suite.js";

runMutexSuite("memory", (opts) => createMemoryStore(opts));
runMutexSuite("forge adapter", () => createForgeStore({ api: createFakeForge({ schemas: [ENTITY_SCHEMA] }) }));

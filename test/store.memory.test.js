import { createMemoryStore } from "../src/store.js";
import { runStoreContract } from "./store.contract.js";

runStoreContract("memory", () => createMemoryStore({ beforePut: () => new Promise((r) => setImmediate(r)) }));

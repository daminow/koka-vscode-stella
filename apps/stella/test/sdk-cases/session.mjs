import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {exercise, fail_later} from "./generated/session_dash_api.mjs";
import host from "@koka-vscode/sdk";
const require = createRequire(import.meta.url);
assert.throws(() => require("@koka-vscode/sdk/language-session.cjs"),
              {code: "ERR_PACKAGE_PATH_NOT_EXPORTED"});
const calls = [];
const manager = host.createLanguageSession({
  onState() {},
  recoveryDelay: () => -1,
  bind(target, owner) {
    assert.equal(target, "fixture");
    owner.use(() => { calls.push("cleaned"); });
    return {
      value: {target},
      async start() { calls.push("started"); },
      async stop() { calls.push("stopped"); },
      async dispose() { calls.push("disposed"); },
      terminate() {},
      async waitForExit() {},
    };
  },
});
assert.equal(await host.runKoka((signal, resolve, reject) => {
  exercise(manager, "fixture", signal, resolve, reject);
}), "started-and-stopped");
assert.deepEqual(calls, ["started", "cleaned", "stopped", "disposed"]);
await manager.dispose();
await assert.rejects(manager.ready(), {code: "RESOURCE_CLOSED"});
await assert.rejects(host.runKoka((signal, resolve, reject) => {
  fail_later(host.promiseOperation(() => Promise.resolve(), () => undefined), signal, resolve, reject);
}), {message: "late Koka exception"});

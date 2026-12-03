import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../lib/args.mjs";

test("a folder on its own is not mistaken for the --port value", () => {
  assert.deepEqual(parseArgs(["/videos/my film", "--no-open"], {}), { folder: "/videos/my film", port: 4848, open: false });
  assert.deepEqual(parseArgs(["/videos/my film"], {}), { folder: "/videos/my film", port: 4848, open: true });
  assert.deepEqual(parseArgs([], {}), { folder: null, port: 4848, open: true });
});

test("--port and LITE_PORT", () => {
  assert.deepEqual(parseArgs(["/videos", "--port", "5000"], {}), { folder: "/videos", port: 5000, open: true });
  assert.deepEqual(parseArgs([], { LITE_PORT: "5001" }), { folder: null, port: 5001, open: true });
});

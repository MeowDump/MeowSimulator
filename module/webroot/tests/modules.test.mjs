import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const JS = fileURLToPath(new URL("../js/", import.meta.url));
const files = fs.readdirSync(JS, { recursive: true }).filter((name) => name.endsWith(".js")).map((name) => path.join(JS, name));

test("every module parses", () => {
  for (const file of files) {
    const result = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: fs.readFileSync(file) });
    assert.equal(result.status, 0, `${path.relative(JS, file)}\n${result.stderr}`);
  }
});

test("every import names a file that exists and something it exports", () => {
  const exported = (source) => new Set([
    ...[...source.matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)].map((m) => m[1]),
    ...[...source.matchAll(/^export \{([^}]*)\}/gm)].flatMap((m) => m[1].split(",").map((n) => n.trim().split(" as ").pop())),
  ]);
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const [, names, target] of source.matchAll(/^import (?:\{([^}]*)\} from )?"(\.[^"]+)"/gm)) {
      const from = path.resolve(path.dirname(file), target);
      assert.ok(fs.existsSync(from), `${path.relative(JS, file)} imports ${target}`);
      const available = exported(fs.readFileSync(from, "utf8"));
      for (const name of (names || "").split(",").map((n) => n.trim().split(" as ")[0]).filter(Boolean)) {
        assert.ok(available.has(name), `${path.relative(JS, file)} imports ${name} from ${target}`);
      }
    }
  }
});

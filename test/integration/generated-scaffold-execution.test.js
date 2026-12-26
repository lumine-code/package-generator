const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

describe("Package Generator runnable scaffolds", () => {
  let scratch, generatePackage;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"]) {
      t.mock.method(lumine.shell, method, async () => {});
    }
    t.mock.method(lumine.application, "openWindow", async () => {});
    scratch = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "scaffold-specs-")));
    const pack = await lumine.packages.activatePackage("package-generator");
    ({ generatePackage } = require(path.join(pack.path, "lib", "templates.js")));
  });

  afterEach(async () => {
    if (lumine.packages.isPackageActive("package-generator")) {
      await lumine.packages.deactivatePackage("package-generator");
    }
    if (lumine.packages.getLoadedPackage("package-generator")) {
      await lumine.packages.unloadPackage("package-generator");
    }
    await lumine.fileWatchClient.settlePendingTeardown();
    const relative = path.relative(
      fs.realpathSync.native(os.tmpdir()),
      fs.realpathSync.native(scratch),
    );
    if (
      !relative ||
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    ) {
      throw new Error("Owned scaffold directory escaped the private temporary root");
    }
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  async function runScaffold(mode, name) {
    const generated = path.join(scratch, name);
    await generatePackage(mode, generated);
    const home = path.join(scratch, "home");
    const temporary = path.join(home, "tmp");
    for (const directory of [
      temporary,
      path.join(home, "electronUserData"),
      path.join(home, "packages"),
    ]) {
      fs.mkdirSync(directory, { recursive: true });
    }
    fs.symlinkSync(
      generated,
      path.join(home, "packages", name),
      process.platform === "win32" ? "junction" : "dir",
    );
    // Load the unmodified generated tests in the same suite as their guards.
    // The editor isolates hooks registered by different test files.
    const harness = path.join(generated, "test", "owned-scaffold.test.js");
    fs.writeFileSync(
      harness,
      `const { beforeEach, afterEach } = require("node:test");
beforeEach((t) => {
  for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"]) {
    t.mock.method(lumine.shell, method, async () => {});
  }
  t.mock.method(lumine.application, "openWindow", async () => {});
});
afterEach(async () => {
  if (lumine.packages.isPackageActive(${JSON.stringify(name)})) await lumine.packages.deactivatePackage(${JSON.stringify(name)});
  if (lumine.packages.getLoadedPackage(${JSON.stringify(name)})) await lumine.packages.unloadPackage(${JSON.stringify(name)});
  await lumine.fileWatchClient.settlePendingTeardown();
});
require(${JSON.stringify("./integration/" + name + ".test.js")});
`,
    );
    // Fleet CI runs the source artifact directly and need not override its
    // location through the environment. Launch the editor actually under test.
    const editorRoot = lumine.application.getResourcePath();
    if (!editorRoot || !fs.existsSync(path.join(editorRoot, "package.json"))) {
      throw new Error("Actual editor source checkout is required for the owned scaffold test");
    }
    const env = {
      ...process.env,
      LUMINE_HOME: home,
      TEMP: temporary,
      TMP: temporary,
      TMPDIR: temporary,
      LUMINE_RESOURCE_PATH: editorRoot,
      LUMINE_TEST_PACKAGES: "",
      LUMINE_DISABLE_SHELLING_OUT_FOR_ENVIRONMENT: "true",
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.NODE_TEST_CONTEXT;
    const logPath = path.join(scratch, "scaffold-runtime.log");
    const electronRoot = path.join(editorRoot, "node_modules", "electron");
    const electronDist = fs.realpathSync.native(path.join(electronRoot, "dist"));
    const relativeBinary = fs.readFileSync(path.join(electronRoot, "path.txt"), "utf8").trim();
    const electronPath = fs.realpathSync.native(path.resolve(electronDist, relativeBinary));
    const binaryRelative = path.relative(electronDist, electronPath);
    if (
      !relativeBinary ||
      !binaryRelative ||
      binaryRelative === ".." ||
      binaryRelative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(binaryRelative) ||
      !fs.statSync(electronPath).isFile()
    ) {
      throw new Error("The installed main Electron binary must stay inside its known distribution");
    }
    const fd = fs.openSync(logPath, "wx");
    let result;
    try {
      result = spawnSync(
        electronPath,
        ["--no-sandbox", "--enable-logging", ".", "-f", "--dev", "--test", harness],
        {
          cwd: editorRoot,
          env,
          windowsHide: true,
          stdio: ["ignore", fd, fd],
          timeout: 30000,
          killSignal: "SIGKILL",
        },
      );
    } finally {
      fs.closeSync(fd);
    }
    const log = fs.readFileSync(logPath, "utf8");
    const lines = log.split(/\r?\n/);
    assert.ifError(result.error);
    assert.equal(result.status, 0, log);
    assert.deepEqual(
      lines.filter((line) => line.startsWith("LUMINE_TEST_EXIT_STATUS=")),
      ["LUMINE_TEST_EXIT_STATUS=0"],
      log,
    );
    const summary = lines.find((line) => line.startsWith('{"tests":'));
    assert.ok(summary, log);
    const counts = JSON.parse(summary);
    assert.equal(counts.tests, 1, log);
    assert.equal(counts.passed, 1, log);
  }

  it(
    "executes the generated editor-package test in the running editor",
    { timeout: 45000 },
    async () => {
      await runScaffold("package", "owned-generated-package");
    },
  );

  it("keeps the generated syntax-theme spec runnable", { timeout: 45000 }, async () => {
    await runScaffold("theme", "owned-generated-theme-syntax");
  });
});

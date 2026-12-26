const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

describe("Package Generator empty destination", () => {
  let scratch, cwd, previousCwd, previousProjects, view;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"]) {
      t.mock.method(lumine.shell, method, async () => {});
    }
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    scratch = fs.realpathSync.native(
      fs.mkdtempSync(path.join(os.tmpdir(), "package-empty-destination-")),
    );
    cwd = path.join(scratch, "Current Folder");
    fs.mkdirSync(cwd);
    previousCwd = process.cwd();
    previousProjects = lumine.project.getPaths();
    process.chdir(cwd);
    const pack = await lumine.packages.activatePackage("package-generator");
    view = pack.mainModule.ensureView();
    // Keep the real symlink writer confined to this fixture's own directory.
    const getLinkDirectoryResult = path.join(scratch, "install");
    t.mock.method(view, "getLinkDirectory", () => getLinkDirectoryResult);
    lumine.commands.dispatch(
      lumine.views.getView(lumine.workspace),
      "package-generator:generate-package",
    );
    t.mock.method(view.inputDialog, "setStatus");
  });

  afterEach(async () => {
    if (previousCwd) process.chdir(previousCwd);
    if (previousProjects) lumine.project.setPaths(previousProjects);
    if (lumine.packages.isPackageActive("package-generator")) {
      await lumine.packages.deactivatePackage("package-generator");
    }
    if (lumine.packages.isPackageLoaded("package-generator")) {
      await lumine.packages.unloadPackage("package-generator");
    }
    await lumine.fileWatchClient.settlePendingTeardown();
    if (!scratch) return;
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
      throw new Error("Empty destination fixture escaped the private temporary root");
    }
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  async function refusesEmptyQuery(query) {
    view.miniEditor.setText(query);
    await view.confirm();
    assert.equal(fs.existsSync(path.join(scratch, "current-folder")), false);
    assert.equal(fs.existsSync(path.join(scratch, "current-folder", "package.json")), false);
    assert.equal(fs.existsSync(path.join(scratch, "install")), false);
    assert.deepEqual(lumine.project.getPaths(), previousProjects);
    assert.equal(view.panel.isVisible(), true);
    assert.ok(
      ((calls, expected) => calls.some((call) => isDeepStrictEqual(call.arguments, expected)))(
        view.inputDialog.setStatus.mock.calls,
        [
          {
            type: "error",
            message: "Enter a package name.",
          },
        ],
      ),
    );
  }

  it("refuses an empty query before cwd normalization can create a sibling scaffold", async () => {
    await refusesEmptyQuery("");
  });

  it("refuses a whitespace-only query with the same owned filesystem boundary", async () => {
    await refusesEmptyQuery("   ");
  });

  it("keeps explicit destination normalization and the real confirmed scaffold/link", async () => {
    const target = path.join(cwd, "explicit-package");
    view.miniEditor.setText(path.join(cwd, "Explicit Package"));
    await view.confirm();
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf8")).name,
      "explicit-package",
    );
    assert.equal(
      fs.realpathSync.native(path.join(scratch, "install", "explicit-package")),
      fs.realpathSync.native(target),
    );
    assert.ok(lumine.project.getPaths().includes(target));
    assert.equal(view.panel.isVisible(), false);
    assert.deepEqual(
      view.inputDialog.setStatus.mock.calls
        .map((call) => call.arguments)
        .filter(([status]) => status?.type === "error"),
      [],
    );
  });
});

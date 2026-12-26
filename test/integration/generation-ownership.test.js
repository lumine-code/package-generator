const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

describe("package-generator confirmed job ownership", () => {
  let view, directory, configDirectory, destination, gates, starts;

  function deferred() {
    let resolve, reject;
    const promise = new Promise((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  }

  async function flush() {
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  }

  function pause(target) {
    const gate = deferred();
    gates.set(target, gate);
    return gate;
  }

  beforeEach(async (t) => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    const pack = await lumine.packages.activatePackage("package-generator");
    view = pack.mainModule.ensureView();
    // These cases hold filesystem work after the native template import. Import
    // ownership is exercised separately by the lazy template suite.
    await view.loadTemplates();
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "generator-owned-"));
    configDirectory = path.join(directory, "config");
    destination = path.join(directory, "scaffold");
    const getConfigDirPathResult = configDirectory;
    t.mock.method(lumine, "getConfigDirPath", () => getConfigDirPathResult);
    t.mock.method(lumine.project, "addPath", () => {});
    t.mock.method(lumine.notifications, "addSuccess");
    gates = new Map();
    starts = new Map();
    const mkdir = fs.promises.mkdir.bind(fs.promises);
    t.mock.method(fs.promises, "mkdir", async (target, options) => {
      if (gates.has(target) && options?.recursive === false) {
        starts.set(target, (starts.get(target) ?? 0) + 1);
        await gates.get(target).promise;
      }
      return mkdir(target, options);
    });
    view.attach("package");
    view.miniEditor.setText(destination);
  });

  afterEach(async () => {
    if (lumine.packages.isPackageActive("package-generator")) {
      await lumine.packages.deactivatePackage("package-generator");
    }
    const relative = path.relative(os.tmpdir(), directory);
    if (path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) {
      throw new Error("Temporary directory escaped the test root");
    }
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  it("finishes the confirmed scaffold and install link after deactivation without project or UI effects", async (t) => {
    const gate = pause(destination);
    const pending = view.confirm();
    await flush();
    await lumine.packages.deactivatePackage("package-generator");
    t.mock.method(view.inputDialog, "setStatus");
    t.mock.method(view.inputDialog, "clearLoadingState");
    gate.resolve();
    await pending;

    assert.equal(fs.existsSync(path.join(destination, "lib/main.js")), true);
    assert.equal(
      fs.realpathSync(path.join(configDirectory, "packages/scaffold")),
      fs.realpathSync(destination),
    );
    assert.equal(lumine.project.addPath.mock.callCount(), 0);
    assert.equal(lumine.notifications.addSuccess.mock.callCount(), 0);
    assert.equal(view.inputDialog.setStatus.mock.callCount(), 0);
    assert.equal(view.inputDialog.clearLoadingState.mock.callCount(), 0);
  });

  it("keeps the confirmed link directory when configuration changes during generation", async () => {
    const gate = pause(destination);
    const pending = view.confirm();
    await flush();
    const mockResult = path.join(directory, "new-config");
    lumine.getConfigDirPath.mock.mockImplementation(() => mockResult);
    lumine.config.set("package-generator.createInDevMode", true);
    gate.resolve();
    await pending;

    assert.equal(fs.existsSync(path.join(configDirectory, "packages/scaffold")), true);
    assert.equal(fs.existsSync(path.join(directory, "new-config/packages-dev/scaffold")), false);
  });

  it("leaves a newer prompt and its loading state untouched when an older confirmed job finishes", async (t) => {
    const firstGate = pause(destination);
    const first = view.confirm();
    await flush();
    const newerDestination = path.join(directory, "new-theme");
    const nextGate = pause(newerDestination);
    view.attach("theme");
    view.miniEditor.setText(newerDestination);
    const second = view.confirm();
    await flush();
    t.mock.method(view.inputDialog, "clearLoadingState");
    firstGate.resolve();
    await first;

    assert.equal(view.inputDialogHost.isVisible(), true);
    assert.equal(view.miniEditor.getText(), newerDestination);
    assert.equal(view.inputDialog.clearLoadingState.mock.callCount(), 0);
    assert.equal(lumine.project.addPath.mock.callCount(), 0);
    nextGate.resolve();
    await second;
    assert.deepEqual(
      lumine.project.addPath.mock.calls.map((call) => call.arguments),
      [[newerDestination]],
    );
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(destination, "package.json"))).engines.lumine,
      "^1.0.0",
    );
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(newerDestination, "package.json"))).themes.length,
      1,
    );
  });

  it("keeps already confirmed files after cancellation without changing the project", async () => {
    const gate = pause(destination);
    const pending = view.confirm();
    await flush();
    view.inputDialogHost.cancel("test-cancel");
    gate.resolve();
    await pending;
    assert.equal(fs.existsSync(path.join(destination, "package.json")), true);
    assert.equal(lumine.project.addPath.mock.callCount(), 0);
    assert.equal(lumine.notifications.addSuccess.mock.callCount(), 0);
  });

  it("starts only one filesystem job for repeated confirmation in the same session", async () => {
    const gate = pause(destination);
    const first = view.confirm();
    const second = view.confirm();
    await flush();
    assert.equal(starts.get(destination), 1);
    gate.resolve();
    await Promise.all([first, second]);
    assert.equal(lumine.project.addPath.mock.callCount(), 1);
  });

  it("does not publish a failure or clear loading state into a retired dialog", async (t) => {
    const gate = pause(destination);
    const pending = view.confirm();
    await flush();
    await lumine.packages.deactivatePackage("package-generator");
    t.mock.method(view.inputDialog, "setStatus");
    t.mock.method(view.inputDialog, "clearLoadingState");
    gate.reject(new Error("Held scaffold failed"));
    await pending;
    assert.equal(view.inputDialog.setStatus.mock.callCount(), 0);
    assert.equal(view.inputDialog.clearLoadingState.mock.callCount(), 0);
    assert.equal(fs.existsSync(destination), false);
  });

  it("requires a real install directory boundary", () => {
    assert.equal(
      view.isStoredInLumine(path.join(configDirectory, "packages", "nested", "pkg")),
      true,
    );
    assert.equal(view.isStoredInLumine(path.join(configDirectory, "packages-other", "pkg")), false);
    assert.equal(
      view.isStoredInLumine(path.join(configDirectory, "packages", "..", "outside")),
      false,
    );
  });

  if (process.platform === "win32") {
    it("treats another drive as outside the install directories", () => {
      const currentDrive = path.parse(configDirectory).root.charAt(0).toUpperCase();
      const drive = currentDrive === "D" ? "C" : "D";
      assert.equal(view.isStoredInLumine(`${drive}:\\package`), false);
    });
  }
});

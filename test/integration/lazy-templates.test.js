const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
describe("package-generator native template loading", () => {
  let main, view;

  beforeEach(async () => {
    if (lumine.packages.isPackageLoaded("package-generator")) {
      await lumine.packages.unloadPackage("package-generator");
    }
    main = (await lumine.packages.activatePackage("package-generator")).mainModule;
    view = main.ensureView();
  });

  afterEach(async () => {
    await lumine.packages.unloadPackage("package-generator");
  });

  it("opens its dialog without loading the scaffold templates", (t) => {
    t.mock.method(view, "loadTemplates");
    view.attach("package");
    assert.equal(view.inputDialogHost.isVisible(), true);
    assert.equal(view.loadTemplates.mock.callCount(), 0);
  });

  it("shares native CommonJS template exports across concurrent requests", async () => {
    const [first, second] = await Promise.all([view.loadTemplates(), view.loadTemplates()]);
    assert.equal(first, second);
    assert.equal(first, require("../../lib/templates"));
    assert.equal(typeof first.generatePackage, "function");
  });

  it("keeps a confirmed job owned while templates load, without publishing into a retired prompt", async (t) => {
    const templates = await view.loadTemplates();
    let release;
    const loadTemplatesResult = new Promise((resolve) => (release = () => resolve(templates)));
    t.mock.method(view, "loadTemplates", () => loadTemplatesResult);
    t.mock.method(view, "validPackagePath", () => true);
    t.mock.method(view, "isStoredInLumine", () => true);
    t.mock.method(templates, "generatePackage", async () => {});
    t.mock.method(lumine.project, "addPath", () => {});
    view.attach("package");
    const pending = view.confirm();
    assert.notEqual(view.pendingJob, null);
    await lumine.packages.deactivatePackage("package-generator");
    release();
    await pending;
    assert.equal(templates.generatePackage.mock.callCount(), 1);
    assert.equal(lumine.project.addPath.mock.callCount(), 0);
  });

  it("presents import failures in the current dialog and allows another confirmation", async (t) => {
    const templates = await view.loadTemplates();
    const loadTemplatesFailure = new Error("Held template import failed");
    t.mock.method(view, "loadTemplates", () => Promise.reject(loadTemplatesFailure));
    t.mock.method(view, "validPackagePath", () => true);
    t.mock.method(view, "isStoredInLumine", () => true);
    t.mock.method(templates, "generatePackage", async () => {});
    t.mock.method(lumine.project, "addPath", () => {});
    t.mock.method(view.inputDialog, "setStatus");
    view.attach("package");
    await view.confirm();
    assert.ok(
      ((calls, expected) => calls.some((call) => isDeepStrictEqual(call.arguments, expected)))(
        view.inputDialog.setStatus.mock.calls,
        [
          {
            type: "error",
            message: "Held template import failed",
          },
        ],
      ),
    );
    assert.equal(view.pendingJob, null);
    view.loadTemplates.mock.mockImplementation(async () => templates);
    await view.confirm();
    assert.equal(templates.generatePackage.mock.callCount(), 1);
    assert.equal(lumine.project.addPath.mock.callCount(), 1);
  });
});

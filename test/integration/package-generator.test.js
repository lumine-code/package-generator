const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const PackageGeneratorView = require("../../lib/package-generator-view");
const { generatePackage } = require("../../lib/templates");

describe("Package Generator", () => {
  let view;

  beforeEach(() => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    view = new PackageGeneratorView();
  });

  afterEach(() => {
    delete process.env.LUMINE_REPOS_HOME;
    view.destroy();
  });

  it("opens the package prompt with the expected name selected", () => {
    process.env.LUMINE_REPOS_HOME = path.join(os.tmpdir(), "lumine-repositories");
    view.attach("package");
    assert.equal(view.panel.isVisible(), true);
    assert.equal(view.miniEditor.getText(), path.join(process.env.LUMINE_REPOS_HOME, "my-package"));
    assert.equal(view.miniEditor.getSelectedText(), "my-package");
  });

  it("rejects the removed language generator mode", () => {
    assert.throws(
      () => view.attach("language"),
      (error) => error instanceof Error && /Unknown generator mode/.test(error.message),
    );
  });

  it("normalizes package names to lowercase dashes", () => {
    view.miniEditor.setText(path.join(os.tmpdir(), "CamelCase_is Great"));
    assert.equal(path.basename(view.getPackagePath()), "camel-case-is-great");
  });
});

describe("generated scaffolds", () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "lumine-package-generator-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function generate(mode, name) {
    const target = path.join(root, name);
    await generatePackage(mode, target);
    return target;
  }

  function expectPrivateFilesIgnored(target) {
    const git = (args, input) =>
      spawnSync("git", ["-c", "core.excludesFile=", ...args], {
        cwd: target,
        encoding: "utf8",
        input,
      });
    const initialized = git(["init", "--quiet", "--template="]);
    assert.ok(initialized.status === 0);
    const privateFiles = [
      "node_modules/demo/index.js",
      ".env",
      ".env.local",
      ".npmrc",
      ".pypirc",
      ".netrc",
      "id_rsa",
      "id_ed25519",
      "secret-store.json",
      ".aws/credentials",
      ".ssh/id_rsa",
      ".ipython/profile_default/history.sqlite",
      ".jupyter/jupyter_server_config.json",
      ".dev/session.json",
      "capture-profile/config.json",
      "state-store/state.json",
      ".idea/workspace.xml",
      "project.creator.user",
      "spec/fixtures/.env",
      "spec/fixtures/.env.local",
      "spec/fixtures/.npmrc",
      "spec/fixtures/id_rsa",
      "spec/fixtures/secret-store.json",
      "spec/fixtures/project.creator.user",
    ];
    const ignored = git(
      ["check-ignore", "--no-index", "--stdin", "-z"],
      `${privateFiles.join("\0")}\0`,
    );
    assert.ok(ignored.status === 0);
    assert.deepEqual(ignored.stdout.split("\0").filter(Boolean).sort(), privateFiles.toSorted());
    const examples = [
      ".env.example",
      ".env.sample",
      ".env.template",
      "spec/fixtures/.env.example",
      "spec/fixtures/.env.sample",
      "spec/fixtures/.env.template",
    ];
    const allowed = git(
      ["check-ignore", "--no-index", "--stdin", "-z"],
      `${examples.join("\0")}\0`,
    );
    assert.equal(allowed.status, 1);
    assert.equal(allowed.stdout, "");
  }

  it("creates a modern editor package", async () => {
    const target = await generate("package", "sample-tools");
    expectPrivateFilesIgnored(target);
    const manifest = JSON.parse(fs.readFileSync(path.join(target, "package.json")));
    assert.ok(manifest.files.includes("THIRD_PARTY_NOTICES"));
    assert.deepEqual(manifest.engines, { lumine: "^1.0.0" });
    assert.equal(
      manifest.providedServices["background-tips.provider"].versions["1.0.0"],
      "provideBackgroundTips",
    );
    assert.equal(fs.existsSync(path.join(target, "lib", "main.js")), true);
    const main = fs.readFileSync(path.join(target, "lib", "main.js"), "utf8");
    assert.ok(main.includes('packageName: "sample-tools"'));
    assert.ok(main.includes("sample-tools:toggle"));
    const stylesheet = fs.readFileSync(path.join(target, "styles", "main.css"), "utf8");
    assert.ok(stylesheet.includes("--sample-tools-accent-color: var(--accent-indicator-color);"));
  });

  it("does not offer a parserless language scaffold", async () => {
    const target = path.join(root, "language-sample");
    await assert.rejects(
      generatePackage("language", target),
      (error) => error instanceof Error && /Unknown generator mode/.test(error.message),
    );
    assert.equal(fs.existsSync(target), false);
  });

  it("creates a CSS syntax theme", async () => {
    const target = await generate("theme", "sample-syntax");
    expectPrivateFilesIgnored(target);
    const manifest = JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf8"));
    assert.ok(manifest.files.includes("THIRD_PARTY_NOTICES"));
    assert.deepEqual(manifest.themes, [
      { name: "sample-syntax-night", theme: "syntax", styles: "styles" },
    ]);
    const stylesheet = fs.readFileSync(path.join(target, "styles", "variables.css"), "utf8");
    assert.ok(stylesheet.includes("--syntax-background-color"));
    await lumine.packages.activatePackage(target);
    try {
      await lumine.packages.activatePackage("sample-syntax-night");
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--syntax-background-color)";
      document.body.appendChild(probe);
      try {
        assert.equal(getComputedStyle(probe).backgroundColor, "rgb(24, 28, 37)");
      } finally {
        probe.remove();
      }
    } finally {
      await lumine.packages.deactivatePackage("sample-syntax-night");
      await lumine.packages.unloadPackage("sample-syntax");
    }
  });
});

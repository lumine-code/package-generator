const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { TextBuffer } = require("lumine");
const View = require("../../lib/package-generator-view");

describe("Package generator path budget", () => {
  let view;
  beforeEach(() => {
    view = new View();
  });
  afterEach(() => view.destroy());
  it("preserves giant path drafts and rejects confirmation before text reads or filesystem work", async (t) => {
    let source = TextBuffer.createTextSnapshot("x".repeat(32768));
    while (source.canMaterialize()) source = source.replace(source.length, source.length, source);
    view.miniEditor.getBuffer().setText(source);
    const originalGetText = view.miniEditor.getText;
    const read = t.mock.method(view.miniEditor, "getText", () => {
      throw new Error("must not read giant path");
    });
    const load = t.mock.method(view, "loadTemplates", () => {
      throw new Error("must not generate");
    });
    view.selectPathText("name");
    assert.equal(view.getPackagePath(), null);
    await view.confirm();
    assert.equal(read.mock.callCount(), 0);
    assert.equal(load.mock.callCount(), 0);
    assert.equal(view.miniEditor.getBuffer().getTextSnapshot().equals(source), true);
    read.mock.mockImplementation(originalGetText);
    view.miniEditor.setText("valid-package");
    assert.ok(view.getPackagePath().includes("valid-package"));
  });
});

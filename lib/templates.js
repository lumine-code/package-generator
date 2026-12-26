const fs = require("node:fs/promises");
const path = require("node:path");

const LICENSE = `MIT License

Copyright (c) 2026

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

const ESLINT_CONFIG = `const js = require("@eslint/js");
const n = require("eslint-plugin-n");
const globals = require("globals");
const prettier = require("eslint-config-prettier");

module.exports = [
  js.configs.recommended,
  n.configs["flat/recommended-script"],
  {
    settings: { n: { version: ">=24.0.0" } },
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: { ...globals.browser, ...globals.node, lumine: "readonly" },
    },
    rules: { "no-unused-vars": ["error", { argsIgnorePattern: "^_" }] },
  },
  {
    files: ["eslint.config.js", "test/**"],
    rules: {
      "n/no-unpublished-require": "off",
      "n/no-extraneous-require": "off",
    },
  },
  prettier,
];
`;

const PRETTIER_CONFIG = `module.exports = {
  semi: true,
  singleQuote: false,
  trailingComma: "all",
  tabWidth: 2,
  printWidth: 100,
  bracketSpacing: true,
  arrowParens: "always",
  endOfLine: "lf",
};
`;

const GITATTRIBUTES = `# Text uses LF on every platform; Windows command scripts require CRLF.
* text=auto eol=lf
*.cmd text eol=crlf
*.bat text eol=crlf
`;

const GITIGNORE = `node_modules

# Local credentials and profiles
.env
.env.*
!.env.example
!.env.sample
!.env.template
.npmrc
.pypirc
.netrc
id_rsa
id_ed25519
secret-store.json
/.aws/
/.ssh/
/.ipython/
/.jupyter/
/.dev/
/capture-profile/
/state-store/
.idea/workspace.xml
*.creator.user
`;

const DEV_DEPENDENCIES = {
  "@eslint/js": "^10.0.1",
  eslint: "^10.8.0",
  "eslint-config-prettier": "^10.1.8",
  "eslint-plugin-n": "^18.2.2",
  globals: "^17.9.0",
  prettier: "^3.9.6",
};

const SCRIPTS = {
  test: "lumine --test test/integration",
  lint: "eslint . --max-warnings 0",
  format: "prettier --write .",
  "format:check": "prettier --check .",
};

function titleFromName(name) {
  return name
    .replace(/-syntax$/g, "")
    .split("-")
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

function metadata(name, description, keywords) {
  return {
    name,
    author: "",
    version: "1.0.0",
    description,
    keywords,
    repository: `https://github.com/your-account/${name}`,
    bugs: { url: `https://github.com/your-account/${name}/issues` },
    license: "MIT",
    engines: { lumine: "^1.0.0" },
  };
}

function commonFiles(name, description, featureLines, commands = null) {
  const commandSection = commands
    ? `\n## Commands\n\nCommands available in \`lumine-workspace\`:\n\n${commands}\n`
    : "";
  return {
    ".gitignore": GITIGNORE,
    ".gitattributes": GITATTRIBUTES,
    LICENSE,
    "eslint.config.js": ESLINT_CONFIG,
    "prettier.config.js": PRETTIER_CONFIG,
    "README.md": `# ${name}

${description}

## Features

${featureLines}

## Installation

To install \`${name}\` search for _${name}_ in the Install pane of the Lumine settings or run \`lumine --install your-account/${name}\`.
${commandSection}
## Contributing

Got ideas to make this package better, found a bug, or want to help add new features? Just drop your thoughts on GitHub. Any feedback is welcome!
`,
  };
}

function editorPackage(name) {
  const title = titleFromName(name);
  const description = `Add ${title} commands and editing behavior.`;
  const command = `${name}:toggle`;
  const manifest = {
    ...metadata(name, description, ["editing", "productivity", "workflow"]),
    main: "./lib/main",
    files: ["lib", "test", "styles", "LICENSE", "THIRD_PARTY_NOTICES"],
    scripts: SCRIPTS,
    providedServices: {
      "background-tips.provider": {
        versions: { "1.0.0": "provideBackgroundTips" },
      },
    },
    devDependencies: DEV_DEPENDENCIES,
  };
  return {
    ...commonFiles(
      name,
      description,
      `- **Main command**: exposes a ready-to-customize workspace action.\n- **Modern source**: starts with JavaScript, JSON, and CSS configured for Node 24.\n- **Test scaffold**: includes a Lumine integration spec and current lint tooling.`,
      `- \`${command}\`: run the package's main action.`,
    ),
    "package.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "lib/main.js": `let commandDisposable = null;

module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "${name}",
      tips: ["{% if keys['${command}'] %}Run the main ${title} action with {{ '${command}' | keystroke }}{% else %}Run the main ${title} action from the Command Palette.{% endif %}"],
    };
  },

  activate() {
    commandDisposable = lumine.commands.add("lumine-workspace", "${command}", () => {
      lumine.notifications.addInfo("${title} is ready to customize.");
    });
  },

  deactivate() {
    commandDisposable?.dispose();
    commandDisposable = null;
  },
};
`,
    "styles/main.css": `:root {
  --${name}-accent-color: var(--accent-indicator-color);
}
`,
    [`test/integration/${name}.test.js`]: `const { test } = require("node:test");
const assert = require("node:assert/strict");

test("${title} registers its workspace command", async () => {
  const pack = await lumine.packages.activatePackage("${name}");
  assert.ok(pack.mainModule);
  assert.equal(lumine.commands.canDispatch(lumine.workspace.getElement(), "${command}"), true);
});
`,
  };
}

function syntaxTheme(name) {
  const title = titleFromName(name);
  const description = `Provide a customizable ${title} syntax color palette.`;
  const themeName = name.endsWith("-syntax") ? `${name}-night` : `${name}-syntax`;
  const manifest = {
    ...metadata(name, description, ["colors", "syntax", "palette", "dark"]),
    files: ["test", "styles", "LICENSE", "THIRD_PARTY_NOTICES"],
    themes: [{ name: themeName, theme: "syntax", styles: "styles" }],
    scripts: SCRIPTS,
    devDependencies: DEV_DEPENDENCIES,
  };
  return {
    ...commonFiles(
      name,
      description,
      `- **Complete palette**: defines editor, gutter, guide, selection, and terminal colors.\n- **CSS variables**: uses native custom properties for straightforward customization.\n- **Theme manifest**: registers a syntax theme directly with Lumine.`,
    ),
    "package.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "styles/variables.css": `:root {
  --syntax-text-color: hsl(220, 16%, 78%);
  --syntax-cursor-color: hsl(205, 90%, 62%);
  --syntax-selection-color: hsl(220, 24%, 24%);
  --syntax-selection-flash-color: hsl(205, 90%, 62%);
  --syntax-background-color: hsl(220, 22%, 12%);
  --syntax-gutter-background-color: var(--syntax-background-color);
  --syntax-gutter-background-color-selected: hsl(220, 22%, 18%);
  --syntax-invisible-character-color: hsla(220, 16%, 78%, 0.18);
  --wrap-guide-color: hsla(220, 16%, 78%, 0.1);
  --indent-guide-color: hsla(220, 16%, 78%, 0.12);
  --indent-guide-stack-color: hsla(220, 16%, 78%, 0.2);
  --indent-guide-active-color: hsla(205, 90%, 62%, 0.32);
  --syntax-result-marker-color: hsla(205, 90%, 62%, 0.25);
  --syntax-result-marker-color-selected: hsl(205, 90%, 62%);
  --terminal-selection-background-color: var(--syntax-selection-color);
  --terminal-cursor-color: var(--syntax-cursor-color);
}
`,
    [`test/integration/${name}.test.js`]: `const { test } = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../../package.json");

test("${title} registers a syntax theme", () => {
  const entry = manifest.themes.find((item) => item.name === "${themeName}");
  assert.equal(entry?.theme, "syntax");
});
`,
  };
}

async function generatePackage(mode, packagePath) {
  const name = path.basename(packagePath);
  const factories = { package: editorPackage, theme: syntaxTheme };
  const factory = factories[mode];
  if (!factory) throw new Error(`Unknown generator mode: ${mode}`);

  const files = factory(name);
  await fs.mkdir(packagePath, { recursive: false });
  await Promise.all(
    Object.entries(files).map(async ([relativePath, contents]) => {
      const target = path.join(packagePath, relativePath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, contents, "utf8");
    }),
  );
  return Object.keys(files).sort();
}

module.exports = { generatePackage };

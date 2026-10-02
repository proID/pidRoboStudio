'use strict';
const esbuild = require('esbuild');
const fs = require('node:fs/promises');
async function main() {
  await esbuild.build({ entryPoints: ['frontend/ladder-editor.js'], outfile: 'resources/ladder-editor.js', bundle: true, format: 'iife', platform: 'browser', target: 'chrome120', minify: true });
  await esbuild.build({ entryPoints: ['iconv-lite'], outfile: 'src/vendor/name-encoding.cjs', supported: { 'template-literal': false }, bundle: true, format: 'cjs', platform: 'node', target: 'node18', minify: true, legalComments: 'eof' });
  let encodingNotices = '# Name-file encoding components\n\n';
  for (const name of ['iconv-lite', 'safer-buffer']) encodingNotices += '## ' + name + '\n\n' + await fs.readFile('node_modules/' + name + '/LICENSE', 'utf8') + '\n\n';
  await fs.writeFile('docs/THIRD-PARTY-ENCODING.md', encodingNotices);
  await fs.mkdir('src/vendor/occt', { recursive: true });
  for (const file of ['occt-import-js.js', 'occt-import-js.wasm']) await fs.copyFile('node_modules/occt-import-js/dist/' + file, 'src/vendor/occt/' + file);
  await fs.copyFile('node_modules/occt-import-js/LICENSE.md', 'docs/OCCT-IMPORT-LICENSE.md');
  const mcp = await esbuild.build({ entryPoints: ['frontend/mcp-server.cjs'], outfile: 'src/vendor/mcp-server.cjs', bundle: true, format: 'cjs', platform: 'node', target: 'node18', minify: true, legalComments: 'eof', metafile: true });
  const packages = new Set();
  for (const file of Object.keys(mcp.metafile.inputs)) { const match = /^node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file); if (match) packages.add(match[1]); }
  let mcpNotices = '# Bundled MCP components\n\n';
  for (const name of [...packages].sort()) {
    const root = `node_modules/${name}`, pkg = JSON.parse(await fs.readFile(`${root}/package.json`, 'utf8'));
    const license = (await fs.readdir(root)).find(n => /^licen[sc]e(?:\.md|\.txt)?$/i.test(n));
    if (!license) throw new Error(`Missing bundled license for ${name}`);
    mcpNotices += `## ${name} ${pkg.version}\n\n${await fs.readFile(`${root}/${license}`, 'utf8')}\n\n`;
  }
  await fs.writeFile('docs/THIRD-PARTY-MCP.md', mcpNotices);
  await esbuild.build({ entryPoints: ['frontend/robot-viewer.js'], outfile: 'resources/robot-viewer.js', bundle: true, format: 'iife', platform: 'browser', target: 'chrome120', minify: true, legalComments: 'eof' });
  await esbuild.build({ entryPoints: ['@xmldom/xmldom'], outfile: 'src/vendor/xml.cjs', bundle: true, format: 'cjs', platform: 'node', target: 'node18', minify: true, legalComments: 'eof' });
  let notices = '# Bundled 3D and XML components\n\n## occt-import-js 0.0.23 / Open CASCADE\n\nUnmodified JS and WebAssembly binaries from occt-import-js 0.0.23 (LGPL-2.1). Source and build instructions: https://github.com/kovacsv/occt-import-js/tree/c2148e54b456b571238d35cac037d304053d64b2 . Open CASCADE (commit d2abb6d844231cb8f29be6894440874a4700e4a5) is linked by that upstream build, under LGPL-2.1 with [the OCCT exception](OCCT-LGPL-EXCEPTION.txt). OCCT source: https://github.com/Open-Cascade-SAS/OCCT/tree/d2abb6d844231cb8f29be6894440874a4700e4a5 . License: [OCCT-IMPORT-LICENSE.md](OCCT-IMPORT-LICENSE.md). The separate files in src/vendor/occt can be replaced with a compatible rebuilt version without rebuilding pidRoboStudio.\n\n';
  for (const name of ['three', 'urdf-loader', '@xmldom/xmldom']) {
    const root = `node_modules/${name}`;
    const pkg = JSON.parse(await fs.readFile(`${root}/package.json`, 'utf8'));
    const license = (await fs.readdir(root)).find(n => /^licen[sc]e(\.md|\.txt)?$/i.test(n));
    notices += `## ${name} ${pkg.version}\n\n${await fs.readFile(license ? `${root}/${license}` : 'docs/URDF-LOADER-LICENSE.txt', 'utf8')}\n\n`;
  }
  await fs.writeFile('docs/THIRD-PARTY-3D.md', notices);
}
main().catch(error => { console.error(error); process.exitCode = 1; });

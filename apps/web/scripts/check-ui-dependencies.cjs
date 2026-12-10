const fs = require('node:fs');
const path = require('node:path');
const web = path.resolve(__dirname, '..');
const forbidden = /\bantd\b|@ant-design\/|\.ant-|\banticon\b|AntDesignProvider/;
const failures = [];
function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(file);
    else if (/\.(?:tsx?|css|[cm]?js|html)$/.test(entry.name)) {
      fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, index) => {
        if (forbidden.test(line)) failures.push(`${path.relative(web, file)}:${index + 1}`);
      });
    }
  }
}
visit(path.join(web, 'src')); visit(path.join(web, 'test'));
for (const file of [path.join(web, 'package.json'), path.resolve(web, '../../pnpm-lock.yaml')]) {
  if (forbidden.test(fs.readFileSync(file, 'utf8'))) failures.push(path.relative(web, file));
}
if (failures.length) { console.error('Forbidden UI dependency references:\n' + failures.join('\n')); process.exitCode = 1; }
else console.log('PASS: application source, styles, all test fixtures, manifest and lockfile are free of the removed UI library.');

import fs from 'node:fs';
import path from 'node:path';

const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const rows = [];
const dir = 'public/licenses';
fs.mkdirSync(dir, { recursive: true });

for (const [key, entry] of Object.entries(lock.packages)) {
  if (!key || entry.dev || key.split('node_modules/').length !== 2 || !fs.existsSync(path.join(key, 'package.json'))) {
    continue;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(key, 'package.json'), 'utf8'));
  const name = pkg.name;
  const files = [];
  for (const file of fs.readdirSync(key).filter((n) => /^(license|licence|notice|copying)(\..*)?$/i.test(n))) {
    const full = path.join(key, file);
    if (!fs.statSync(full).isFile()) continue;
    const target = name.replaceAll('/', '-').replace('@', '') + '-' + file;
    fs.copyFileSync(full, path.join(dir, target));
    files.push(target);
  }
  if (!files.length) {
    const target = name.replaceAll('/', '-').replace('@', '') + '-package.json';
    fs.writeFileSync(
      path.join(dir, target),
      JSON.stringify(
        {
          name,
          version: pkg.version,
          license: pkg.license,
          author: pkg.author,
          repository: pkg.repository,
        },
        null,
        2
      )
    );
    files.push(target);
  }
  if (name === '@react-three/fiber') {
    const r3fUpstream = path.join(dir, 'react-three-fiber-upstream-LICENSE.txt');
    const evidenceR3f = 'Evidence/licenses/react-three-fiber-MIT.txt';
    if (fs.existsSync(evidenceR3f)) {
      fs.copyFileSync(evidenceR3f, r3fUpstream);
    }
    if (fs.existsSync(r3fUpstream)) {
      files.push('react-three-fiber-upstream-LICENSE.txt');
    }
  }
  rows.push({
    name,
    version: pkg.version,
    license: pkg.license ?? entry.license,
    files,
    integrity: entry.integrity,
  });
}

rows.sort((a, b) => a.name.localeCompare(b.name));

if (fs.existsSync('Evidence/licenses')) {
  fs.writeFileSync('Evidence/licenses/runtime-manifest.json', JSON.stringify(rows, null, 2));
}

const table = rows
  .map(
    (r) =>
      `| ${r.name} | ${r.version} | ${r.license} | ${r.files.map((f) => `[${f}](public/licenses/${f})`).join(', ')} |`
  )
  .join('\n');

const text = `# Third-party notices

本工具是纯前端本地动态壁纸工作室。所有运行时包的锁定版本和实际授权声明如下，原始授权文件随网页放在 \`public/licenses/\` 并进入 \`dist/licenses/\`。

| 包 | 版本 | 实际声明 | 保留文件 |
|---|---|---|---|
${table}

## 三引擎与封装库来源

- **Paper Shaders**: https://github.com/paper-design/shaders ，Apache-2.0，保留 core/react 的 LICENSE 与 NOTICE。
- **LUMEN Shaders**: https://github.com/Leonxlnx/lumenshaders ，MIT，静态副本存于 \`public/lumen/\`，保留原始 LICENSE。
- **ShaderGradient**: https://github.com/ruucm/shadergradient ，\`@shadergradient/react@2.4.20\` 声明 MIT；保留实际包元数据，R3F 额外保留 v8.18.0 上游 MIT 许可文本。
- **mp4-muxer**: https://github.com/Vanilagy/mp4-muxer ，\`mp4-muxer@5.2.2\`，MIT，用于浏览器端纯 JS 封装标准 H.264 MP4。

## 本地改动说明

- LUMEN 保留原始静态程序，\`public/lumen/index.html\` 仅移除外网统计/字体脚本并注入同源 \`studio-bridge.js\`；\`engine.js\` 采用单一可取消 RAF 链避免重复调度。
- ShaderGradient 使用真实组件，通过 Three r169 兼容 shader chunk 别名与本地 3D 光照实现 100% 离线渲染（免远程 HDR）。
- 可选本地转码兜底（\`/api/encode-mp4\`）按需探测用户系统已安装的 \`ffmpeg\`，本项目不捆绑也不再分发任何 FFmpeg 二进制文件。
`;

fs.writeFileSync('THIRD_PARTY_NOTICES.md', text);
fs.writeFileSync('public/THIRD_PARTY_NOTICES.md', text.replaceAll('(public/licenses/', '(licenses/'));
console.log(`Updated THIRD_PARTY_NOTICES.md (${rows.length} runtime packages)`);

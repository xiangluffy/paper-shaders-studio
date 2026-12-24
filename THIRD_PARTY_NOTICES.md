# Third-party notices

本工具是纯前端本地动态壁纸工作室。所有运行时包的锁定版本和实际授权声明如下，原始授权文件随网页放在 `public/licenses/` 并进入 `dist/licenses/`。

| 包 | 版本 | 实际声明 | 保留文件 |
|---|---|---|---|
| @babel/runtime | 7.29.20 | MIT | [babel-runtime-LICENSE](public/licenses/babel-runtime-LICENSE) |
| @paper-design/shaders | 0.0.84 | Apache-2.0 | [paper-design-shaders-LICENSE](public/licenses/paper-design-shaders-LICENSE), [paper-design-shaders-NOTICE](public/licenses/paper-design-shaders-NOTICE) |
| @paper-design/shaders-react | 0.0.84 | Apache-2.0 | [paper-design-shaders-react-LICENSE](public/licenses/paper-design-shaders-react-LICENSE), [paper-design-shaders-react-NOTICE](public/licenses/paper-design-shaders-react-NOTICE) |
| @react-three/fiber | 8.18.0 | MIT | [react-three-fiber-package.json](public/licenses/react-three-fiber-package.json), [react-three-fiber-upstream-LICENSE.txt](public/licenses/react-three-fiber-upstream-LICENSE.txt) |
| @shadergradient/react | 2.4.20 | MIT | [shadergradient-react-package.json](public/licenses/shadergradient-react-package.json) |
| @types/dom-webcodecs | 0.1.19 | MIT | [types-dom-webcodecs-LICENSE](public/licenses/types-dom-webcodecs-LICENSE) |
| @types/draco3d | 1.4.10 | MIT | [types-draco3d-LICENSE](public/licenses/types-draco3d-LICENSE) |
| @types/offscreencanvas | 2019.7.3 | MIT | [types-offscreencanvas-LICENSE](public/licenses/types-offscreencanvas-LICENSE) |
| @types/prop-types | 15.7.15 | MIT | [types-prop-types-LICENSE](public/licenses/types-prop-types-LICENSE) |
| @types/react | 18.3.33 | MIT | [types-react-LICENSE](public/licenses/types-react-LICENSE) |
| @types/react-reconciler | 0.26.7 | MIT | [types-react-reconciler-LICENSE](public/licenses/types-react-reconciler-LICENSE) |
| @types/webxr | 0.5.24 | MIT | [types-webxr-LICENSE](public/licenses/types-webxr-LICENSE) |
| @types/wicg-file-system-access | 2020.9.8 | MIT | [types-wicg-file-system-access-LICENSE](public/licenses/types-wicg-file-system-access-LICENSE) |
| base64-js | 1.5.1 | MIT | [base64-js-LICENSE](public/licenses/base64-js-LICENSE) |
| buffer | 6.0.3 | MIT | [buffer-LICENSE](public/licenses/buffer-LICENSE) |
| camera-controls | 2.10.1 | MIT | [camera-controls-LICENSE](public/licenses/camera-controls-LICENSE) |
| csstype | 3.2.4 | MIT | [csstype-LICENSE](public/licenses/csstype-LICENSE) |
| draco3d | 1.5.9 | Apache-2.0 | [draco3d-package.json](public/licenses/draco3d-package.json) |
| ieee754 | 1.2.1 | BSD-3-Clause | [ieee754-LICENSE](public/licenses/ieee754-LICENSE) |
| its-fine | 1.2.5 | MIT | [its-fine-LICENSE](public/licenses/its-fine-LICENSE) |
| js-tokens | 4.0.0 | MIT | [js-tokens-LICENSE](public/licenses/js-tokens-LICENSE) |
| loose-envify | 1.4.0 | MIT | [loose-envify-LICENSE](public/licenses/loose-envify-LICENSE) |
| lucide-react | 0.475.0 | ISC | [lucide-react-LICENSE](public/licenses/lucide-react-LICENSE) |
| mp4-muxer | 5.2.2 | MIT | [mp4-muxer-LICENSE](public/licenses/mp4-muxer-LICENSE) |
| potpack | 1.0.2 | ISC | [potpack-LICENSE](public/licenses/potpack-LICENSE) |
| react | 18.3.1 | MIT | [react-LICENSE](public/licenses/react-LICENSE) |
| react-dom | 18.3.1 | MIT | [react-dom-LICENSE](public/licenses/react-dom-LICENSE) |
| react-reconciler | 0.27.0 | MIT | [react-reconciler-LICENSE](public/licenses/react-reconciler-LICENSE) |
| react-use-measure | 2.1.7 | MIT | [react-use-measure-LICENSE](public/licenses/react-use-measure-LICENSE) |
| scheduler | 0.21.0 | MIT | [scheduler-LICENSE](public/licenses/scheduler-LICENSE) |
| suspend-react | 0.1.3 | MIT | [suspend-react-LICENSE](public/licenses/suspend-react-LICENSE) |
| three | 0.169.0 | MIT | [three-LICENSE](public/licenses/three-LICENSE) |
| three-stdlib | 2.36.1 | MIT | [three-stdlib-LICENSE](public/licenses/three-stdlib-LICENSE) |
| zustand | 3.7.2 | MIT | [zustand-LICENSE](public/licenses/zustand-LICENSE) |

## 三引擎与封装库来源

- **Paper Shaders**: https://github.com/paper-design/shaders ，Apache-2.0，保留 core/react 的 LICENSE 与 NOTICE。
- **LUMEN Shaders**: https://github.com/Leonxlnx/lumenshaders ，MIT，静态副本存于 `public/lumen/`，保留原始 LICENSE。
- **ShaderGradient**: https://github.com/ruucm/shadergradient ，`@shadergradient/react@2.4.20` 声明 MIT；保留实际包元数据，R3F 额外保留 v8.18.0 上游 MIT 许可文本。
- **mp4-muxer**: https://github.com/Vanilagy/mp4-muxer ，`mp4-muxer@5.2.2`，MIT，用于浏览器端纯 JS 封装标准 H.264 MP4。

## 本地改动说明

- LUMEN 保留原始静态程序，`public/lumen/index.html` 仅移除外网统计/字体脚本并注入同源 `studio-bridge.js`；`engine.js` 采用单一可取消 RAF 链避免重复调度。
- ShaderGradient 使用真实组件，通过 Three r169 兼容 shader chunk 别名与本地 3D 光照实现 100% 离线渲染（免远程 HDR）。
- 可选本地转码兜底（`/api/encode-mp4`）按需探测用户系统已安装的 `ffmpeg`，本项目不捆绑也不再分发任何 FFmpeg 二进制文件。

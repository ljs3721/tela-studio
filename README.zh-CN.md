# TELA Studio

<p>
  <a href="README.md">English</a> | <strong>简体中文</strong>
</p>

专为 [`sfumato-ai/tela`](https://github.com/sfumato-ai/tela)（面向 **MiniMax-H3** 视频、音频与图像模型家族的纯 C++20/CUDA 裸机推理引擎）打造的独立、零 Python 依赖本地桌面级 WebUI 工作台。

TELA Studio 完整封装原生 `tela` 命令行与常驻推理服务，在保持零推理开销的同时提供 100% 原生功能覆盖；官方 `tela-windows-x86_64*` 引擎包独立存放，支持即插即用无损升级。

---

## 核心特性

- **引擎独立部署与无损升级**：官方 `tela-windows-x86_64*` 发行包与 `app/` 完全解耦。后续官方发布新版本时，直接替换对应目录并重启即可——TELA Studio 会自动定位 `bin/tela.exe`、读取最新版本号（`tela --version`）并加载内置预设。
- **100% 原生 `tela` 功能覆盖（已完整适配 `tela 0.5.19 / abi v5`）**：
  - **8 大生成模式**：`T2VA`（文生音视频）、`FL2VA`（首尾帧/图生音视频）、`Ref2VA`（多模态参考生成）、`H3-Image`（文生图/图生图）、`Inpaint / FaceFix`（局部重绘与人脸修复，支持 `.safetensors` 潜空间画布 `--canvas`、`--mask :invert/:grow/:feather`、`--denoise`、`--diff-diffusion`、`--facefix`）、`Viggle Remake`（角色替换，`--remake` / `--pins` / `--keyframe-until`）、`Storyboard`（可视化多镜头分镜编辑 + 原始 JSON `--shots`）以及 `Request`（`--request` 潜空间任务执行）。
  - **全部 5 个原生子命令**：`render`、`serve`（一键「模型常驻」模式，带绿色加载边框进度条、`--api-key` 鉴权与 `POST /free` 一键释放显存）、`refmod`（RefMod 潜空间参考模块构建）、`quantize`（INT4 / NVFP4 权重离线量化）以及 `doctor --json`。
  - **10 种原生采样器与自定义 Sigma 预设库**：完整支持 `lcm`、`euler`、`piflow`、`res_multistep`、`er_sde`、`res_2s`、`euler_ancestral`、`dpmpp_2m`、`dpmpp_2m_sde`、`dpmpp_3m_sde`，支持自定义 `--shift` 以及可命名保存、随时复用的 `--knots` 预设。
  - **像素级超分放大（Upscaler）**：内置 SeedVR2 3B / 7B 与 RelayVSR 2D 图像 / 3D 视频超分面板（`--upscaler` 及全部 12 项分块/缓存/VAE 缩放微调参数），支持生图生视频后自动接力超分，也支持直接输入本地成品独立超分。
  - **完整量化、显存加速与长视频分段控制**：覆盖全部 7 项 `--quant` 精细模块量化、`--swiglu-quant`、SPARK 稀疏注意力加速（默认开启）、步间缓存（Step Cache）、CUDA Graph、MultiDiffusion 长视频分段与重叠融合、`--crf` / `--pix-fmt` 封装质量、`--plato-key` 以及原生扩展参数透传。
- **动态模型扫描与多槽位 LoRA**：
  - 递归扫描本地 `models/` 目录（支持符号链接/目录联接）以及在「设置」中挂载的任意外部只读模型目录（例如直接复用已有 ComfyUI 的 `models/` 目录），自动归类 DiT 底模、LoRA、文本编码器、各类 VAE、RefMod、DWD 适配器及超分模型。
  - 4 个独立 LoRA 槽位，支持单槽权重调节与 `fold` / `branch` / `ref` 三种融合挂载模式（未挂载时自动传入 `--lora none`）。
- **参考素材管理、外部剪贴板粘贴与音视频波形自由裁剪**：
  - 支持从 `input/` 或任意本地文件夹按点击先后顺序批量添加素材、直接拖拽导入，也支持**一键粘贴 / `Ctrl+V`** 将外部截图、网页图片或资源管理器复制的多个图片/视频/音频文件自动导入。
  - 统一 `match` / `max (<=2048)` 参考图缩放策略切换，实时显示每张参考图与参考视频传给编码器的真实分辨率。
  - **音视频预览与波形裁剪弹窗**：点击任意参考视频/音频右侧设置按钮，即可弹出实时预览与高精波形编辑器，支持 1x–40x 波形缩放、拖拽起止 `IN/OUT` 手柄自由裁剪、`Shift+拖动` 平移选区、选区循环试听，以及**生效时段（`:w`）**和**参考视频编码像素量（`:mp`）**配置；确认后由 FFmpeg 帧精确导出片段，**仅将裁剪后的片段传递给 `tela.exe` 与视觉大模型**。
- **视觉大模型提示词扩写与双语一键互译**：
  - 内置多模态视觉 API 客户端，支持 **OpenAI (GPT)**、**Anthropic (Claude)**、**Google Gemini (AI Studio)**、**智谱 AI (GLM-V)**、**Kimi (Moonshot)**、**阿里通义千问 (Qwen-VL)**、**DeepSeek**、**OpenRouter** 以及任意 OpenAI 兼容 / 本地部署接口（Ollama / vLLM / LM Studio），支持在线自动拉取各供应商最新可用模型列表。
  - 自动扫描 `prompt/` 目录下的 `.txt` / `.md` 系统提示词文件，估算 Token 开销并持久化你的手动选择；点击「提示词扩写」自动将画幅、时长、用户思路与按顺序排列的参考图/视频关键帧一并发送给视觉大模型。
  - 三个提示词输入框均内置免费**百度翻译 API**（悬浮快捷栏一键 `中 ⇄ 英` 互译 + 一键撤回，自动保护 `<Picture N>` / `<Subject N>` 等 H3 标签）。
- **结构化归档与现代化桌面体验**：
  - 生成成品按模式自动归档至 `output/<Mode>/<Mode>-YYYYMMDD-0001.<ext>`，同时支持自定义输出文件夹与自定义命名前缀（自动顺延防覆盖）。
  - 支持**中 / 英双语（`中` / `EN`）**即时切换、深色 / 浅色主题、三栏宽度自由拖拽、实时 GPU/显存监控、采样过程实时预览、完整 CLI 命令预览与复制、本次会话成片画廊，以及右上角一键安全退出后台服务。

---

## 目录结构

```text
tela-studio/
├── tela-windows-x86_64-cu134/   # 官方 sfumato-ai/tela 发行包解压目录
├── models/
│   ├── diffusion_models/        # DiT 主模型 (.safetensors)
│   ├── loras/                   # LoRA 权重 (.safetensors)
│   ├── text_encoders/           # 文本编码器（如 Qwen3-VL）
│   ├── vae/                     # 视频 / 音频 / 图像 VAE
│   ├── refmods/                 # 预编码 RefMod 潜空间参考模块
│   ├── upscale_models/          # 可选 SeedVR2 / RelayVSR 超分权重
│   └── dwd_adapters/            # 可选 DWD 适配器
├── input/                       # 默认参考素材库（图片、视频、音频、遮罩）
├── output/                      # 按生成模式或自定义项目目录自动归档的成片
├── prompt/                      # 提示词扩写所用的系统提示词文件 (.txt / .md)
├── data/                        # 运行期本地配置、API 密钥缓存与音视频裁剪缓存（已忽略不入库）
├── app/
│   ├── launch.ps1               # Windows 后台启动器与自动重编译检测脚本
│   ├── package.json             # 前后端工作区脚本
│   ├── server/                  # Fastify + TypeScript 本地 API 与引擎进程管理
│   └── web/                     # React + Vite + Tailwind 桌面端前端界面
├── start-tela-studio.bat        # Windows 一键启动脚本
├── LICENSE
├── README.md                    # 英文说明文档
└── README.zh-CN.md              # 中文说明文档
```

---

## 快速开始（Windows）

### 环境要求

- **Windows 10 / 11**，配备 **NVIDIA 显卡** 及最新 CUDA 驱动
- **Node.js** v22 及以上（纯 Node.js 架构，**无需配置任何 Python 环境**）
- 系统 `PATH` 中已安装 **FFmpeg 与 FFprobe**（用于视频封面提取、波形解析、音视频精准裁剪与成片封装）
- 从 [`sfumato-ai/tela/releases`](https://github.com/sfumato-ai/tela/releases) 下载的官方 **`tela-windows-x86_64*.zip`** 发行包

### 安装步骤

1. 克隆仓库：
   ```bash
   git clone https://github.com/ljs3721/tela-studio.git
   cd tela-studio
   ```
2. 将官方 `tela-windows-x86_64*.zip` 解压至仓库根目录，确保存在 `tela-windows-x86_64*/bin/tela.exe`。
3. 将 MiniMax-H3 相关 `.safetensors` 权重放入 `models/` 对应子目录，或启动后在界面右上角 **设置** 中添加已有模型目录（只读扫描，无需重复拷贝）。
4. 安装依赖并构建前后端：
   ```bash
   cd app
   npm run install:all
   npm run build
   ```
5. 双击根目录下的 **`start-tela-studio.bat`** 即可自动启动并在浏览器打开 `http://127.0.0.1:3876`。使用完毕后点击界面右上角的 **退出** 按钮即可安全关闭后台服务。

---

## 常用配置说明

- **视觉大模型提示词扩写**：点击界面右上角 **API** 按钮，选择供应商并填入 API Key，点击「刷新模型列表」即可自动拉取该供应商最新可用模型；点击用户提示词栏的 **选择扩写规则** 即可选用 `prompt/` 目录中的任意系统提示词文件。
- **百度免费中英互译**：在 **API** 设置弹窗底部的「百度翻译 API」区域填入百度翻译开放平台申请的 `APP ID` 与 `密钥` 并保存，即可在三个提示词框右下角悬停使用一键 `中 ⇄ 英` 互译与撤回。
- **隐私安全**：所有 API Key、百度翻译凭证、外部模型路径及临时裁剪文件仅保存在本地 `data/` 目录中，并已写入 `.gitignore`，不会随代码提交到 Git 仓库。

---

## 开发与测试

```bash
cd app
npm run typecheck
npm test
npm run build
```

---

## 开源协议

TELA Studio 遵循与 [`sfumato-ai/tela`](https://github.com/sfumato-ai/tela) 相同的开源协议：**Business Source License 1.1 (`BUSL-1.1`)**，并将于 `2030-12-11` 自动转换为 **Apache License, Version 2.0 (`Apache-2.0`)**，完整条款请参见 [LICENSE](LICENSE)。

底层 `tela` 推理引擎与第三方模型权重均按其各自协议独立分发。

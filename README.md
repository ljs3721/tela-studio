# TELA Studio

<p>
  <strong>English</strong> | <a href="README.zh-CN.md">简体中文</a>
</p>

A standalone, zero-Python local WebUI workbench for [`sfumato-ai/tela`](https://github.com/sfumato-ai/tela) — the bare-metal C++20/CUDA inference engine for the **MiniMax-H3** video, audio, and image model family.

TELA Studio wraps the native `tela` CLI and server with full feature coverage and zero inference overhead, while keeping the official `tela-windows-x86_64*` release directory isolated for drop-in engine upgrades.

---

## Features

- **Drop-In Engine Upgrades**: Keep the official `tela-windows-x86_64*` directory untouched alongside `app/`. Replace it with any newer upstream release and reload — TELA Studio automatically locates `bin/tela.exe`, reads `tela --version`, and loads bundled presets.
- **Full Native `tela` Coverage (`tela 0.5.19 / abi v5` ready)**:
  - **8 Generation Modes**: `T2VA`, `FL2VA`, `Ref2VA`, `H3-Image`, `Inpaint / FaceFix` (`--canvas` supporting `.safetensors` latents, `--mask :invert/:grow/:feather`, `--denoise`, `--diff-diffusion`, `--facefix`), `Viggle Remake` (`--remake`, `--pins`, `--keyframe-until`), `Storyboard` (visual multi-shot editor + raw JSON `--shots`), and `Request` (`--request` latent execution).
  - **All 5 Subcommands**: `render`, `serve` (one-click resident model mode with border load progress, `--api-key` auth, and `POST /free` VRAM release), `refmod` (RefMod builder), `quantize` (INT4 / NVFP4 quantizer), and `doctor --json`.
  - **10 Samplers & Named Sigma Manager**: `lcm`, `euler`, `piflow`, `res_multistep`, `er_sde`, `res_2s`, `euler_ancestral`, `dpmpp_2m`, `dpmpp_2m_sde`, `dpmpp_3m_sde`, custom `--shift`, and persistent named `--knots` presets.
  - **Post-Generation & Standalone Pixel Upscaler**: Full SeedVR2 (3B/7B) & RelayVSR 2D image / 3D video upscaler panel (`--upscaler` + all 12 tiling, caching, and VAE scaling controls), usable either chained after generation or standalone on existing media (`-i`).
  - **Complete Quantization, VRAM & Windowing Controls**: All 7 `--quant` parts (`dit`, `attn`, `attn-dense`, `attn-sparse`, `vae-video-enc`, `vae-video-dec`, `text`), `--swiglu-quant`, SPARK sparse attention, Step Cache, CUDA Graph, MultiDiffusion long-video windowing, encoding quality (`--crf`, `--pix-fmt`), `--plato-key`, and a raw CLI pass-through slot (`--extra-args`).
- **Dynamic Model Discovery & Multi-Slot LoRAs**:
  - Recursively scans `models/` (symlink/junction aware) plus optional read-only external model directories configured in Settings (such as an existing ComfyUI `models/` folder), including `upscale_models/`.
  - 4+ independent LoRA slots with per-slot strength and `fold | branch | ref` execution mode (`--lora none` emitted automatically when unselected).
- **Ordered Media Picker, Clipboard Paste & Audio/Video Waveform Trimmer**:
  - Defaults to `input/` with image thumbnails, video posters, and native pixel dimensions; switch to any local folder, drag & drop, or **paste (`Paste` / `Ctrl+V`)** screenshots, web images, and Explorer-copied files directly into the reference queue in order.
  - Unified `match` / `max (<=2048)` reference image scaling toggle with live real encoder dimension readouts.
  - **Pop-up Audio/Video Preview & Waveform Trimmer**: Click the sliders icon on any video or audio reference to preview media, inspect zoomed (1x–40x) audio waveforms, drag `IN`/`OUT` trim handles, configure active windows (`:w`) and reference video pixel budget (`:mp`), and pass **only the FFmpeg-trimmed clip** downstream to both `tela.exe` and Vision LLMs.
- **Structured Output Archiving & Custom Naming**:
  - Automatically routes outputs into English mode subfolders under `output/` (`T2VA`, `FL2VA`, `Ref2VA`, `H3-Image`, `FaceFix`, `Viggle-Remake`, `Storyboard`, `Request`) as `<Mode>-YYYYMMDD-0001.<ext>`.
  - Supports custom folder and/or custom filename prefixes with automatic collision-free sequence incrementing.
- **Vision LLM Prompt Expansion & Bilingual Translation**:
  - Built-in multimodal API client supporting **OpenAI (GPT)**, **Anthropic (Claude)**, **Google Gemini (AI Studio)**, **Zhipu AI (GLM-V)**, **Kimi (Moonshot)**, **Alibaba Qwen-VL**, **DeepSeek**, **OpenRouter**, and any custom OpenAI-compatible or local endpoint (Ollama / vLLM / LM Studio), with live model list fetching from each provider.
  - Scans `.txt` and `.md` system prompt files placed in `prompt/` with token-size estimates and live preview; your manual selection is persisted and sent together with aspect ratio, duration, user prompt idea, and **ordered reference images / extracted video keyframes**.
  - Built-in free **Baidu Translate API** hover dock on all three prompt editors for one-click `ZH ⇄ EN` translation and instant undo (preserving `<Picture N>` / `<Subject N>` tags).
- **Desktop Workbench UX**:
  - Instant **Chinese / English (`中` / `EN`)** bilingual UI toggle, Dark & Light themes, freely resizable 3-column layout, live GPU/VRAM telemetry via `nvidia-smi`, real-time sampling preview, full CLI command preview & copy modal, session-scoped output gallery, and one-click safe server shutdown.

---

## Directory Structure

```text
tela-studio/
├── tela-windows-x86_64-cu134/   # Official sfumato-ai/tela release archive extracted here
├── models/
│   ├── diffusion_models/        # DiT checkpoints (.safetensors)
│   ├── loras/                   # LoRA adapters (.safetensors)
│   ├── text_encoders/           # Text encoders (e.g. Qwen3-VL)
│   ├── vae/                     # Video / Audio / Image VAEs
│   ├── refmods/                 # Pre-encoded RefMod modules
│   ├── upscale_models/          # Optional SeedVR2 / RelayVSR upscaler weights
│   └── dwd_adapters/            # Optional DWD adapters
├── input/                       # Default input media library (images, videos, audio, masks)
├── output/                      # Auto-organized renders by mode or custom project folder
├── prompt/                      # User-provided system prompt (.txt / .md) files for LLM expansion
├── data/                        # Runtime settings, local API keys & trim cache (gitignored)
├── app/
│   ├── launch.ps1               # Windows background launcher & auto-rebuilder
│   ├── package.json             # Workspace scripts
│   ├── server/                  # Fastify + TypeScript local API & process manager
│   └── web/                     # React + Vite + Tailwind desktop UI
├── start-tela-studio.bat        # One-click Windows launcher
├── LICENSE
├── README.md
└── README.zh-CN.md
```

---

## Quick Start (Windows)

### Prerequisites
- **Windows 10 / 11** with an **NVIDIA GPU** and up-to-date CUDA driver
- **Node.js** v22+
- **FFmpeg & FFprobe** available on `PATH`
- Official **`tela-windows-x86_64*.zip`** release from [`sfumato-ai/tela/releases`](https://github.com/sfumato-ai/tela/releases)

### Installation
1. Clone this repository:
   ```bash
   git clone https://github.com/ljs3721/tela-studio.git
   cd tela-studio
   ```
2. Extract the official `tela-windows-x86_64*.zip` release into the repository root so `tela-windows-x86_64*/bin/tela.exe` exists.
3. Place (or symlink) your MiniMax-H3 `.safetensors` weights into `models/`, or add an existing read-only model root in **Settings** inside the UI.
4. Install dependencies and build:
   ```bash
   cd app
   npm run install:all
   npm run build
   ```
5. Double-click **`start-tela-studio.bat`** to launch TELA Studio at `http://127.0.0.1:3876`. Use the top-right **Exit** button in the UI to stop the background server cleanly.

---

## Development & Testing

```bash
cd app
npm run typecheck
npm test
npm run build
```

---

## License

TELA Studio follows the same license model as [`sfumato-ai/tela`](https://github.com/sfumato-ai/tela): **Business Source License 1.1 (`BUSL-1.1`)**, converting to **Apache License, Version 2.0 (`Apache-2.0`)** on `2030-12-11` — see [LICENSE](LICENSE) for full terms.

The underlying `tela` inference engine and third-party model weights are distributed separately under their respective licenses.

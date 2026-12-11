import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR, InputError, PROMPT_DIR, TEMP_DIR } from './config.js';
import type { RenderMode } from './types.js';

const execFileAsync = promisify(execFile);

export type LlmProtocol = 'openai' | 'anthropic' | 'gemini';
export type PromptOutputLang = 'en' | 'zh' | 'auto';
export type PromptableMode = Exclude<RenderMode, 'Request'>;

export interface LlmProviderPreset {
  id: string;
  name: string;
  nameEn: string;
  protocol: LlmProtocol;
  baseUrl: string;
  visionCapable: boolean;
  noteZh: string;
  noteEn: string;
}

export interface RemoteLlmModel {
  id: string;
  label?: string;
}

export interface LlmProviderProfile {
  apiKey: string;
  baseUrl: string;
  model: string;
  protocol?: LlmProtocol;
}

export interface LocalPromptFile {
  relPath: string;
  fileName: string;
  sizeBytes: number;
  estTokens: number;
  mtimeMs: number;
}

export interface BaiduTranslateConfig {
  appId: string;
  secretKey: string;
}

export interface LlmSettings {
  activeProvider: string;
  outputLang: PromptOutputLang;
  sendVision: boolean;
  temperature: number;
  providers: Record<string, LlmProviderProfile>;
  /** Relative path to user-selected .txt / .md system prompt file inside prompt/ */
  selectedPromptPath: string;
  baiduTranslate: BaiduTranslateConfig;
}

export interface ExpandPromptMediaItem {
  absPath: string;
  fileName: string;
  kind: 'image' | 'video' | 'audio';
  role: string;
}

export interface ExpandPromptRequest {
  mode: PromptableMode;
  userPrompt: string;
  aspect: string;
  width: number;
  height: number;
  frames: number;
  durationSec: number;
  audioMode: string;
  media: ExpandPromptMediaItem[];
  overridePromptPath?: string;
}

export const LLM_PROVIDER_PRESETS: LlmProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI (GPT)',
    nameEn: 'OpenAI (GPT)',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    visionCapable: true,
    noteZh: '填写 API Key 后自动从官方接口拉取最新可用模型列表，原生支持多图视觉理解',
    noteEn: 'Fetches live available models directly from OpenAI with native multi-image vision',
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    nameEn: 'Anthropic (Claude)',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    visionCapable: true,
    noteZh: '填写 API Key 后自动拉取 Claude 最新可用模型列表，擅长影视分镜与长结构提示词',
    noteEn: 'Fetches live Claude models via Anthropic /v1/models; excels at cinematic structure',
  },
  {
    id: 'gemini',
    name: 'Google Gemini (AI Studio)',
    nameEn: 'Google Gemini (AI Studio)',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    visionCapable: true,
    noteZh: '直接填写 Google AI Studio 的 API Key（AIza 开头），自动拉取官方当前可用模型列表',
    noteEn: 'Uses your Google AI Studio API key (AIza...) and fetches live generateContent models automatically',
  },
  {
    id: 'zhipu',
    name: '智谱 AI (GLM-V)',
    nameEn: 'Zhipu AI (GLM-V)',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    visionCapable: true,
    noteZh: '智谱开放平台 OpenAI 兼容接口，填写 API Key 后自动拉取可用模型（推荐选择带视觉能力的 GLM-V 模型）',
    noteEn: 'Zhipu OpenAI-compatible API; fetches live models automatically (choose a vision-capable GLM-V model)',
  },
  {
    id: 'kimi',
    name: 'Kimi (Moonshot)',
    nameEn: 'Kimi (Moonshot)',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    visionCapable: true,
    noteZh: 'Moonshot 官方接口，填写 API Key 后自动拉取最新可用模型列表',
    noteEn: 'Moonshot official API; fetches live available models automatically',
  },
  {
    id: 'qwen',
    name: '通义千问 (Qwen-VL)',
    nameEn: 'Alibaba Qwen-VL',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    visionCapable: true,
    noteZh: '阿里云百炼 DashScope 兼容接口，自动拉取可用模型（推荐选择 Qwen-VL 视觉系列）',
    noteEn: 'Alibaba DashScope OpenAI-compatible endpoint; fetches live models automatically',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    nameEn: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    visionCapable: false,
    noteZh: 'DeepSeek 官方接口为纯文本；若需带视觉的多模型，可选 OpenRouter 或自定义兼容接口',
    noteEn: 'Official DeepSeek API is text-only; use OpenRouter or custom endpoint for vision models',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (聚合全部模型)',
    nameEn: 'OpenRouter (All-in-One)',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    visionCapable: true,
    noteZh: '一个 Key 聚合全球几乎所有视觉大模型，支持自动拉取与关键词搜索',
    noteEn: 'Single key routing to global vision models with live catalog fetch and search',
  },
  {
    id: 'custom',
    name: '自定义兼容接口 (OpenAI / 本地)',
    nameEn: 'Custom OpenAI-Compatible / Local',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    visionCapable: true,
    noteZh: '支持任意 OpenAI 兼容中转站、SiliconFlow、Ollama、vLLM、LM Studio，自动探测 /models',
    noteEn: 'Works with any OpenAI-compatible gateway, Ollama, vLLM, or LM Studio with live /models detection',
  },
];

const LLM_CONFIG_FILE = join(DATA_DIR, 'llm-config.json');
const PROMPT_EXTS = new Set(['.txt', '.md']);

function estimateTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk++;
    else other++;
  }
  return Math.max(1, Math.round(cjk * 0.75 + other / 4));
}

export async function listLocalPrompts(promptDir = PROMPT_DIR): Promise<LocalPromptFile[]> {
  const root = resolve(promptDir);
  await mkdir(root, { recursive: true });
  const results: LocalPromptFile[] = [];

  async function walk(dir: string, depth = 0): Promise<void> {
    if (depth > 6) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const absPath = join(dir, entry.name);
      let info;
      try {
        info = await stat(absPath);
      } catch {
        continue;
      }
      if (info.isDirectory()) {
        await walk(absPath, depth + 1);
        continue;
      }
      if (!info.isFile()) continue;
      if (!PROMPT_EXTS.has(extname(entry.name).toLowerCase())) continue;

      let estTokens = Math.max(1, Math.round(info.size / 4));
      try {
        const content = await readFile(absPath, 'utf8');
        estTokens = estimateTokens(content);
      } catch {
        // fallback to byte-based estimate
      }

      const relPath = relative(root, absPath).split(sep).join('/');
      results.push({
        relPath,
        fileName: entry.name,
        sizeBytes: info.size,
        estTokens,
        mtimeMs: info.mtimeMs,
      });
    }
  }

  await walk(root);
  results.sort((a, b) => a.relPath.localeCompare(b.relPath, 'zh-CN'));
  return results;
}

export function resolveSafePromptPath(relPath: string, promptDir = PROMPT_DIR): string {
  const root = resolve(promptDir);
  const clean = relPath.trim().replace(/\\/g, '/');
  if (!clean || clean.includes('\0')) throw new InputError('无效的提示词文件路径');
  const segments = clean.split('/').filter(Boolean);
  if (segments.some(s => s === '.' || s === '..')) {
    throw new InputError('非法路径');
  }
  const target = resolve(root, ...segments);
  if (!target.toLowerCase().startsWith((root + sep).toLowerCase())) {
    throw new InputError('提示词路径越界');
  }
  if (!PROMPT_EXTS.has(extname(target).toLowerCase())) {
    throw new InputError('仅支持读取 .txt 或 .md 提示词文件');
  }
  return target;
}

export async function readLocalPromptContent(relPath: string, promptDir = PROMPT_DIR): Promise<{ relPath: string; content: string; estTokens: number }> {
  const absPath = resolveSafePromptPath(relPath, promptDir);
  if (!existsSync(absPath)) {
    throw new InputError(`未找到所选系统提示词文件：${relPath}，请前往 prompt/ 重新选择`);
  }
  const content = await readFile(absPath, 'utf8');
  return {
    relPath: relPath.replace(/\\/g, '/'),
    content,
    estTokens: estimateTokens(content),
  };
}

function buildDefaultProviders(): Record<string, LlmProviderProfile> {
  const map: Record<string, LlmProviderProfile> = {};
  for (const p of LLM_PROVIDER_PRESETS) {
    map[p.id] = {
      apiKey: '',
      baseUrl: p.baseUrl,
      model: '',
      protocol: p.protocol,
    };
  }
  return map;
}

export function getDefaultLlmSettings(): LlmSettings {
  return {
    activeProvider: 'openai',
    outputLang: 'en',
    sendVision: true,
    temperature: 0.7,
    providers: buildDefaultProviders(),
    selectedPromptPath: '',
    baiduTranslate: { appId: '', secretKey: '' },
  };
}

export async function loadLlmSettings(): Promise<LlmSettings> {
  const defaults = getDefaultLlmSettings();
  if (!existsSync(LLM_CONFIG_FILE)) return defaults;
  try {
    const raw = await readFile(LLM_CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LlmSettings>;
    const mergedProviders = buildDefaultProviders();
    if (parsed.providers && typeof parsed.providers === 'object') {
      for (const [id, prof] of Object.entries(parsed.providers)) {
        if (!prof || typeof prof !== 'object') continue;
        const base = mergedProviders[id] ?? { apiKey: '', baseUrl: '', model: '', protocol: 'openai' as LlmProtocol };
        mergedProviders[id] = {
          apiKey: typeof prof.apiKey === 'string' ? prof.apiKey : base.apiKey,
          baseUrl: typeof prof.baseUrl === 'string' && prof.baseUrl.trim() ? prof.baseUrl.trim() : base.baseUrl,
          model: typeof prof.model === 'string' && prof.model.trim() ? prof.model.trim() : base.model,
          protocol: prof.protocol === 'anthropic' || prof.protocol === 'gemini' || prof.protocol === 'openai'
            ? prof.protocol
            : base.protocol,
        };
      }
    }
    return {
      activeProvider: typeof parsed.activeProvider === 'string' && mergedProviders[parsed.activeProvider]
        ? parsed.activeProvider
        : defaults.activeProvider,
      outputLang: parsed.outputLang === 'zh' || parsed.outputLang === 'en' || parsed.outputLang === 'auto'
        ? parsed.outputLang
        : defaults.outputLang,
      sendVision: typeof parsed.sendVision === 'boolean' ? parsed.sendVision : defaults.sendVision,
      temperature: typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
        ? Math.min(2, Math.max(0, parsed.temperature))
        : defaults.temperature,
      providers: mergedProviders,
      selectedPromptPath: typeof parsed.selectedPromptPath === 'string' ? parsed.selectedPromptPath.trim() : '',
      baiduTranslate: {
        appId: typeof parsed.baiduTranslate?.appId === 'string' ? parsed.baiduTranslate.appId.trim() : '',
        secretKey: typeof parsed.baiduTranslate?.secretKey === 'string' ? parsed.baiduTranslate.secretKey.trim() : '',
      },
    };
  } catch {
    return defaults;
  }
}

export async function saveLlmSettings(next: Partial<LlmSettings>): Promise<LlmSettings> {
  const current = await loadLlmSettings();
  const mergedProviders = { ...current.providers };
  if (next.providers && typeof next.providers === 'object') {
    for (const [id, prof] of Object.entries(next.providers)) {
      if (!prof || typeof prof !== 'object') continue;
      const prev = mergedProviders[id] ?? { apiKey: '', baseUrl: '', model: '', protocol: 'openai' as LlmProtocol };
      mergedProviders[id] = {
        apiKey: typeof prof.apiKey === 'string' ? prof.apiKey.trim() : prev.apiKey,
        baseUrl: typeof prof.baseUrl === 'string' ? prof.baseUrl.trim() : prev.baseUrl,
        model: typeof prof.model === 'string' ? prof.model.trim() : prev.model,
        protocol: prof.protocol === 'anthropic' || prof.protocol === 'gemini' || prof.protocol === 'openai'
          ? prof.protocol
          : prev.protocol,
      };
    }
  }
  const merged: LlmSettings = {
    activeProvider: typeof next.activeProvider === 'string' && mergedProviders[next.activeProvider]
      ? next.activeProvider
      : current.activeProvider,
    outputLang: next.outputLang === 'zh' || next.outputLang === 'en' || next.outputLang === 'auto'
      ? next.outputLang
      : current.outputLang,
    sendVision: typeof next.sendVision === 'boolean' ? next.sendVision : current.sendVision,
    temperature: typeof next.temperature === 'number' && Number.isFinite(next.temperature)
      ? Math.min(2, Math.max(0, next.temperature))
      : current.temperature,
    providers: mergedProviders,
    selectedPromptPath: typeof next.selectedPromptPath === 'string'
      ? next.selectedPromptPath.trim().replace(/\\/g, '/')
      : current.selectedPromptPath,
    baiduTranslate: {
      appId: typeof next.baiduTranslate?.appId === 'string'
        ? next.baiduTranslate.appId.trim()
        : current.baiduTranslate.appId,
      secretKey: typeof next.baiduTranslate?.secretKey === 'string'
        ? next.baiduTranslate.secretKey.trim()
        : current.baiduTranslate.secretKey,
    },
  };
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(LLM_CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

interface EncodedVisualPart {
  label: string;
  mimeType: string;
  base64: string;
}

async function encodeImageForVision(absPath: string, workDir: string, index: number): Promise<{ mimeType: string; base64: string }> {
  const outPath = join(workDir, `img_${index}.jpg`);
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-i', absPath,
        '-frames:v', '1',
        '-vf', "scale='min(1024,iw)':'min(1024,ih)':force_original_aspect_ratio=decrease",
        '-q:v', '4',
        outPath,
      ],
      { windowsHide: true, timeout: 15_000 },
    );
    const buf = await readFile(outPath);
    if (buf.length > 0) {
      return { mimeType: 'image/jpeg', base64: buf.toString('base64') };
    }
  } catch {
    // Fallback to raw image read if ffmpeg cannot transcode
  }
  const raw = await readFile(absPath);
  const lower = absPath.toLowerCase();
  const mimeType = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';
  return { mimeType, base64: raw.toString('base64') };
}

async function extractVideoKeyframes(absPath: string, workDir: string, index: number): Promise<Array<{ mimeType: string; base64: string }>> {
  let durationSec = 4;
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', absPath],
      { windowsHide: true, timeout: 10_000 },
    );
    const parsed = Number(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0.2) durationSec = parsed;
  } catch {
    // keep default duration estimate
  }

  const timestamps = durationSec < 1.2
    ? [0.1]
    : [0.1, Number((durationSec * 0.5).toFixed(2)), Math.max(0.2, Number((durationSec - 0.15).toFixed(2)))];

  const frames: Array<{ mimeType: string; base64: string }> = [];
  for (let i = 0; i < timestamps.length; i++) {
    const outPath = join(workDir, `vid_${index}_${i}.jpg`);
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-hide_banner', '-loglevel', 'error', '-y',
          '-ss', String(timestamps[i]),
          '-i', absPath,
          '-frames:v', '1',
          '-vf', "scale='min(896,iw)':'min(896,ih)':force_original_aspect_ratio=decrease",
          '-q:v', '5',
          outPath,
        ],
        { windowsHide: true, timeout: 15_000 },
      );
      const buf = await readFile(outPath);
      if (buf.length > 0) {
        frames.push({ mimeType: 'image/jpeg', base64: buf.toString('base64') });
      }
    } catch {
      // skip unreadable frame
    }
  }
  return frames;
}

function resolveProtocol(providerId: string, profile: LlmProviderProfile): LlmProtocol {
  if (profile.protocol) return profile.protocol;
  const preset = LLM_PROVIDER_PRESETS.find(p => p.id === providerId);
  return preset?.protocol ?? 'openai';
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userText: string,
  visuals: EncodedVisualPart[],
  temperature: number,
): Promise<string> {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: userText }];
  for (const v of visuals) {
    userContent.push({ type: 'text', text: `[Visual Reference: ${v.label}]` });
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:${v.mimeType};base64,${v.base64}` },
    });
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: visuals.length > 0 ? userContent : userText },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new InputError(`API 请求失败 (${res.status}): ${text.slice(0, 360)}`);
  }
  const data = JSON.parse(text) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  };
  const msg = data.choices?.[0]?.message?.content;
  if (typeof msg === 'string') return msg.trim();
  if (Array.isArray(msg)) {
    return msg.map(part => part.text ?? '').join('').trim();
  }
  throw new InputError('模型返回为空，请检查模型名称与接口配置');
}

async function callAnthropic(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userText: string,
  visuals: EncodedVisualPart[],
  temperature: number,
): Promise<string> {
  if (!apiKey) throw new InputError('请先填写 Anthropic API Key');
  const root = baseUrl.replace(/\/+$/, '');
  const endpoint = root.endsWith('/v1') ? `${root}/messages` : `${root}/v1/messages`;

  const content: Array<Record<string, unknown>> = [];
  for (const v of visuals) {
    content.push({ type: 'text', text: `[Visual Reference: ${v.label}]` });
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: v.mimeType, data: v.base64 },
    });
  }
  content.push({ type: 'text', text: userText });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature,
      system: systemPrompt,
      messages: [{ role: 'user', content }],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new InputError(`Anthropic API 请求失败 (${res.status}): ${text.slice(0, 360)}`);
  }
  const data = JSON.parse(text) as { content?: Array<{ type?: string; text?: string }> };
  const out = (data.content ?? []).filter(c => c.type === 'text' && c.text).map(c => c.text).join('\n').trim();
  if (!out) throw new InputError('Anthropic 返回内容为空');
  return out;
}

async function callGemini(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userText: string,
  visuals: EncodedVisualPart[],
  temperature: number,
): Promise<string> {
  if (!apiKey) throw new InputError('请先填写 Google AI Studio API Key');
  const root = baseUrl.replace(/\/+$/, '');
  const cleanModel = model.replace(/^models\//, '');
  const endpoint = `${root}/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const parts: Array<Record<string, unknown>> = [];
  for (const v of visuals) {
    parts.push({ text: `[Visual Reference: ${v.label}]` });
    parts.push({ inline_data: { mime_type: v.mimeType, data: v.base64 } });
  }
  parts.push({ text: userText });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new InputError(`Gemini API 请求失败 (${res.status}): ${text.slice(0, 360)}`);
  }
  const data = JSON.parse(text) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const out = (data.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('').trim();
  if (!out) throw new InputError('Gemini 返回内容为空');
  return out;
}

async function dispatchLlm(
  protocol: LlmProtocol,
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userText: string,
  visuals: EncodedVisualPart[],
  temperature: number,
): Promise<string> {
  if (!baseUrl.trim()) throw new InputError('请先填写 API Base URL');
  if (!model.trim()) throw new InputError('请先填写或选择模型名称');
  if (protocol === 'anthropic') {
    return callAnthropic(baseUrl, apiKey, model, systemPrompt, userText, visuals, temperature);
  }
  if (protocol === 'gemini') {
    return callGemini(baseUrl, apiKey, model, systemPrompt, userText, visuals, temperature);
  }
  return callOpenAiCompatible(baseUrl, apiKey, model, systemPrompt, userText, visuals, temperature);
}

export async function fetchProviderModels(override?: {
  providerId?: string;
  baseUrl?: string;
  apiKey?: string;
  protocol?: LlmProtocol;
}): Promise<{ models: RemoteLlmModel[]; provider: string; protocol: LlmProtocol }> {
  const settings = await loadLlmSettings();
  const providerId = override?.providerId || settings.activeProvider;
  const saved = settings.providers[providerId] ?? { apiKey: '', baseUrl: '', model: '', protocol: 'openai' as LlmProtocol };
  const baseUrl = (override?.baseUrl ?? saved.baseUrl).trim();
  const apiKey = (override?.apiKey ?? saved.apiKey).trim();
  const protocol = override?.protocol ?? resolveProtocol(providerId, saved);

  if (!baseUrl) throw new InputError('请先填写 API Base URL');
  const root = baseUrl.replace(/\/+$/, '');

  if (protocol === 'gemini') {
    if (!apiKey) throw new InputError('请先填写 Google AI Studio API Key 后再拉取模型列表');
    const collected: RemoteLlmModel[] = [];
    let pageToken = '';
    for (let page = 0; page < 4; page++) {
      const qs = new URLSearchParams({ pageSize: '200' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${root}/models?${qs.toString()}`, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      if (!res.ok) {
        throw new InputError(`拉取 Gemini 模型列表失败 (${res.status}): ${text.slice(0, 320)}`);
      }
      const data = JSON.parse(text) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
        }>;
        nextPageToken?: string;
      };
      for (const m of data.models ?? []) {
        if (!m.name) continue;
        const methods = m.supportedGenerationMethods;
        if (Array.isArray(methods) && !methods.includes('generateContent')) continue;
        const id = m.name.replace(/^models\//, '');
        if (/embedding|aqa|tts|imagen|veo|lyria/i.test(id)) continue;
        collected.push({
          id,
          label: m.displayName && m.displayName !== id ? `${m.displayName} (${id})` : id,
        });
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    const dedup = new Map<string, RemoteLlmModel>();
    for (const m of collected) {
      if (!dedup.has(m.id)) dedup.set(m.id, m);
    }
    const models = [...dedup.values()].sort((a, b) => {
      const aGem = a.id.startsWith('gemini-') ? 0 : 1;
      const bGem = b.id.startsWith('gemini-') ? 0 : 1;
      if (aGem !== bGem) return aGem - bGem;
      return b.id.localeCompare(a.id, 'en', { numeric: true });
    });
    return { models, provider: providerId, protocol };
  }

  if (protocol === 'anthropic') {
    if (!apiKey) throw new InputError('请先填写 Anthropic API Key 后再拉取模型列表');
    const endpoint = `${root.endsWith('/v1') ? root : `${root}/v1`}/models?limit=100`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new InputError(`拉取 Anthropic 模型列表失败 (${res.status}): ${text.slice(0, 320)}`);
    }
    const data = JSON.parse(text) as {
      data?: Array<{ id?: string; display_name?: string }>;
    };
    const models: RemoteLlmModel[] = [];
    const seen = new Set<string>();
    for (const item of data.data ?? []) {
      if (!item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      models.push({
        id: item.id,
        label: item.display_name && item.display_name !== item.id ? `${item.display_name} (${item.id})` : item.id,
      });
    }
    return { models, provider: providerId, protocol };
  }

  // OpenAI-compatible (/models, with optional Ollama /api/tags fallback for custom endpoints)
  if (providerId !== 'custom' && !apiKey) {
    throw new InputError('请先填写 API Key 后再拉取模型列表');
  }
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(`${root}/models`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();

  if (!res.ok) {
    // Fallback for local Ollama servers when user passes http://127.0.0.1:11434 or /v1
    if (providerId === 'custom') {
      try {
        const ollamaRoot = root.replace(/\/v1$/i, '');
        const oRes = await fetch(`${ollamaRoot}/api/tags`, { signal: AbortSignal.timeout(8_000) });
        if (oRes.ok) {
          const oData = (await oRes.json()) as { models?: Array<{ name?: string }> };
          const models: RemoteLlmModel[] = (oData.models ?? [])
            .filter((m): m is { name: string } => typeof m.name === 'string' && m.name.length > 0)
            .map(m => ({ id: m.name, label: m.name }));
          return { models, provider: providerId, protocol };
        }
      } catch {
        // fall through to original error
      }
    }
    throw new InputError(`拉取模型列表失败 (${res.status}): ${text.slice(0, 320)}`);
  }

  const parsed = JSON.parse(text) as {
    data?: Array<{ id?: string; name?: string; created?: number }>;
    models?: Array<{ id?: string; name?: string }>;
  };
  const rawList = Array.isArray(parsed.data) ? parsed.data : (Array.isArray(parsed.models) ? parsed.models : []);
  const dedup = new Map<string, RemoteLlmModel & { created?: number }>();
  for (const item of rawList) {
    const id = (item.id || item.name || '').trim();
    if (!id || dedup.has(id)) continue;
    const displayName = item.name && item.name !== id ? `${item.name} (${id})` : id;
    dedup.set(id, {
      id,
      label: displayName,
      created: typeof (item as { created?: number }).created === 'number' ? (item as { created?: number }).created : undefined,
    });
  }

  const sorted = [...dedup.values()].sort((a, b) => {
    if (a.created !== undefined && b.created !== undefined && a.created !== b.created) {
      return b.created - a.created;
    }
    return a.id.localeCompare(b.id, 'en', { numeric: true });
  });

  return {
    models: sorted.map(({ id, label }) => ({ id, label })),
    provider: providerId,
    protocol,
  };
}

const BAIDU_ERROR_MESSAGES: Record<string, string> = {
  '52001': '请求超时，请稍后重试',
  '52002': '百度翻译系统错误，请稍后重试',
  '52003': '未授权用户：请检查 App ID 是否正确，或是否已在百度翻译开放平台开通「通用文本翻译」',
  '54000': '必填参数为空',
  '54001': '签名错误：请检查百度翻译 Secret Key（密钥）是否正确',
  '54003': '访问频率受限（免费版限 1 次/秒），请稍后再试',
  '54004': '账户余额不足',
  '54005': '长文本请求频繁，请稍后重试',
  '58000': '客户端 IP 非法：请在百度翻译控制台关闭 IP 白名单限制或添加当前 IP',
  '58001': '译文语言方向不支持',
  '58002': '服务当前已关闭，请在百度翻译开放平台开启通用文本翻译服务',
  '90107': '认证未通过或未生效',
};

function detectBaiduDirection(text: string): { from: 'zh' | 'en'; to: 'zh' | 'en' } {
  const clean = text.replace(/<(?:Picture|Video|Audio|Subject)\s+\d+>|\[Shot\s+\d+\]/gi, '');
  let cjk = 0;
  let latin = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk++;
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) latin++;
  }
  if (cjk > 0 && (cjk * 2 >= latin || (cjk >= 4 && cjk / Math.max(1, cjk + latin) > 0.15))) {
    return { from: 'zh', to: 'en' };
  }
  return { from: 'en', to: 'zh' };
}

function protectH3Tags(text: string): { masked: string; restore: (s: string) => string } {
  const tags: string[] = [];
  const masked = text.replace(/<(?:Picture|Video|Audio|Subject)\s+\d+>|\[Shot\s+\d+\]/gi, match => {
    const idx = tags.length;
    tags.push(match);
    return `TELATAG${idx}END`;
  });
  return {
    masked,
    restore: (translated: string) =>
      translated.replace(/TELATAG\s*(\d+)\s*END/gi, (_m, idxStr: string) => {
        const idx = Number(idxStr);
        return Number.isInteger(idx) && tags[idx] ? tags[idx]! : _m;
      }),
  };
}

function splitParagraphChunks(text: string, maxLen = 1800): string[] {
  const lines = text.split(/\r?\n/);
  const chunks: string[] = [];
  let cur = '';
  for (const line of lines) {
    if (line.length > maxLen) {
      if (cur) {
        chunks.push(cur);
        cur = '';
      }
      for (let i = 0; i < line.length; i += maxLen) {
        chunks.push(line.slice(i, i + maxLen));
      }
    } else if (cur && cur.length + line.length + 1 > maxLen) {
      chunks.push(cur);
      cur = line;
    } else {
      cur = cur ? `${cur}\n${line}` : line;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function translateBaiduChunk(
  chunk: string,
  appId: string,
  secretKey: string,
  from: string,
  to: string,
): Promise<string> {
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const salt = String(Math.floor(32768 + Math.random() * 65536));
    const sign = createHash('md5').update(`${appId}${chunk}${salt}${secretKey}`, 'utf8').digest('hex');
    const body = new URLSearchParams({
      q: chunk,
      from,
      to,
      appid: appId,
      salt,
      sign,
    });
    const res = await fetch('https://fanyi-api.baidu.com/api/trans/vip/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      if (attempt < maxAttempts - 1) {
        await new Promise(r => setTimeout(r, 1050));
        continue;
      }
      throw new InputError(`百度翻译 HTTP 请求失败 (${res.status})`);
    }
    const data = (await res.json()) as {
      error_code?: string;
      error_msg?: string;
      trans_result?: Array<{ src?: string; dst?: string }>;
    };
    if (data.error_code) {
      const code = String(data.error_code);
      if ((code === '54003' || code === '52001' || code === '52002') && attempt < maxAttempts - 1) {
        await new Promise(r => setTimeout(r, 1100));
        continue;
      }
      const friendly = BAIDU_ERROR_MESSAGES[code] ?? `${data.error_msg || '未知错误'} (错误码: ${code})`;
      throw new InputError(`百度翻译：${friendly}`);
    }
    if (Array.isArray(data.trans_result) && data.trans_result.length > 0) {
      return data.trans_result.map(item => item.dst ?? '').join('\n');
    }
    throw new InputError('百度翻译返回结果为空');
  }
  throw new InputError('百度翻译请求失败，请稍后重试');
}

export async function translateWithBaidu(params: {
  text: string;
  to?: 'zh' | 'en' | 'auto';
  appId?: string;
  secretKey?: string;
}): Promise<{ translated: string; from: 'zh' | 'en'; to: 'zh' | 'en' }> {
  const raw = params.text;
  if (!raw || !raw.trim()) {
    throw new InputError('待翻译文本不能为空');
  }
  const settings = await loadLlmSettings();
  const appId = (params.appId ?? settings.baiduTranslate.appId).trim();
  const secretKey = (params.secretKey ?? settings.baiduTranslate.secretKey).trim();
  if (!appId || !secretKey) {
    throw new InputError('请先在右上角「API → 百度翻译 API」中填写免费的 App ID 和 Secret Key');
  }

  const autoDir = detectBaiduDirection(raw);
  const to: 'zh' | 'en' = params.to === 'zh' || params.to === 'en' ? params.to : autoDir.to;
  const from: 'zh' | 'en' = to === 'en' ? 'zh' : 'en';

  const { masked, restore } = protectH3Tags(raw);
  const chunks = splitParagraphChunks(masked, 1800);
  const results: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    if (!chunk.trim()) {
      results.push(chunk);
      continue;
    }
    const dst = await translateBaiduChunk(chunk, appId, secretKey, 'auto', to);
    results.push(restore(dst));
    if (i < chunks.length - 1) {
      await new Promise(r => setTimeout(r, 1050));
    }
  }

  return {
    translated: results.join('\n'),
    from,
    to,
  };
}

export async function testLlmConnection(override?: {
  providerId?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  protocol?: LlmProtocol;
}): Promise<{ ok: boolean; latencyMs: number; reply: string; model: string }> {
  const settings = await loadLlmSettings();
  const providerId = override?.providerId || settings.activeProvider;
  const saved = settings.providers[providerId] ?? { apiKey: '', baseUrl: '', model: '', protocol: 'openai' as LlmProtocol };
  const baseUrl = (override?.baseUrl ?? saved.baseUrl).trim();
  const apiKey = (override?.apiKey ?? saved.apiKey).trim();
  const model = (override?.model ?? saved.model).trim();
  const protocol = override?.protocol ?? resolveProtocol(providerId, saved);

  const started = Date.now();
  const reply = await dispatchLlm(
    protocol,
    baseUrl,
    apiKey,
    model,
    'You are a connectivity test assistant. Reply with OK.',
    'Reply with OK only.',
    [],
    0,
  );
  return {
    ok: true,
    latencyMs: Date.now() - started,
    reply: reply.slice(0, 120),
    model,
  };
}

export async function expandPromptWithLlm(req: ExpandPromptRequest): Promise<{
  expandedPrompt: string;
  provider: string;
  model: string;
  promptUsed: string;
  visionCount: number;
}> {
  const settings = await loadLlmSettings();
  const providerId = settings.activeProvider;
  const profile = settings.providers[providerId];
  if (!profile) {
    throw new InputError(`未找到 API 供应商配置：${providerId}`);
  }
  const protocol = resolveProtocol(providerId, profile);
  const preset = LLM_PROVIDER_PRESETS.find(p => p.id === providerId);
  if (providerId !== 'custom' && !profile.apiKey.trim()) {
    throw new InputError(`请先在右上角「API」设置中填写 ${preset?.name ?? providerId} 的 API Key`);
  }

  const promptRelPath = (req.overridePromptPath || settings.selectedPromptPath || '').trim();
  if (!promptRelPath) {
    throw new InputError('请先点击用户提示词右上角的「选择扩写规则」，从 prompt/ 目录中选择一份系统提示词文件');
  }
  const loadedPrompt = await readLocalPromptContent(promptRelPath);
  const baseSystemPrompt = loadedPrompt.content.trim();
  if (!baseSystemPrompt) {
    throw new InputError(`所选提示词文件内容为空：${promptRelPath}`);
  }

  const langDirective =
    settings.outputLang === 'en'
      ? '\n\nOutput Rules: Write the final prompt in vivid, natural English (preserving any quoted on-screen Chinese titles or dialogue verbatim). Output ONLY the final ready-to-render prompt text with no markdown code fences or extra commentary.'
      : settings.outputLang === 'zh'
        ? '\n\nOutput Rules: Write the final prompt in vivid, natural Chinese (preserving exact reference tags like <Picture 1>, <Video 1>, and required field headers). Output ONLY the final ready-to-render prompt text with no markdown code fences or extra commentary.'
        : '\n\nOutput Rules: Match the primary language of the user input while preserving exact reference tags and required field headers. Output ONLY the final ready-to-render prompt text with no markdown code fences or extra commentary.';

  const systemPrompt = `${baseSystemPrompt}${langDirective}`;

  const visuals: EncodedVisualPart[] = [];
  const canSendVision = settings.sendVision && (preset?.visionCapable !== false);
  let workDir: string | undefined;

  try {
    if (canSendVision && req.media.length > 0) {
      await mkdir(TEMP_DIR, { recursive: true });
      workDir = await mkdtemp(join(TEMP_DIR, 'llm-vis-'));
      for (let i = 0; i < req.media.length; i++) {
        const item = req.media[i]!;
        if (!existsSync(item.absPath)) continue;
        if (item.kind === 'image') {
          const encoded = await encodeImageForVision(item.absPath, workDir, i);
          visuals.push({
            label: `${item.role} (${basename(item.fileName)})`,
            mimeType: encoded.mimeType,
            base64: encoded.base64,
          });
        } else if (item.kind === 'video') {
          const frames = await extractVideoKeyframes(item.absPath, workDir, i);
          frames.forEach((f, idx) => {
            visuals.push({
              label: `${item.role} (${basename(item.fileName)}, Keyframe ${idx + 1}/${frames.length})`,
              mimeType: f.mimeType,
              base64: f.base64,
            });
          });
        }
      }
    }

    const mediaSummary = req.media.length > 0
      ? req.media.map((m, idx) => `${idx + 1}. ${m.role} — ${m.fileName} (${m.kind})`).join('\n')
      : 'None';

    const timingLine = req.mode === 'H3-Image'
      ? 'Static single-frame image (1 frame)'
      : `${req.durationSec.toFixed(2)}s (${req.frames} frames @ 24 FPS)`;

    const userText = [
      '=== Render Parameters ===',
      `Aspect Ratio & Resolution: ${req.aspect} (${req.width}x${req.height})`,
      `Duration & Frames: ${timingLine}`,
      `Audio Mode: ${req.mode === 'H3-Image' ? 'none (still image)' : req.audioMode}`,
      `Ordered Reference Media:\n${mediaSummary}`,
      '',
      '=== User Prompt ===',
      req.userPrompt.trim() || '(No text provided; infer a compelling scene directly from the attached reference media.)',
      '',
      'Generate the final ready-to-render prompt now.',
    ].join('\n');

    const rawOutput = await dispatchLlm(
      protocol,
      profile.baseUrl,
      profile.apiKey,
      profile.model,
      systemPrompt,
      userText,
      visuals,
      settings.temperature,
    );

    const cleaned = rawOutput
      .replace(/^```(?:text|markdown|prompt)?\r?\n/i, '')
      .replace(/\r?\n```$/i, '')
      .trim();

    return {
      expandedPrompt: cleaned,
      provider: providerId,
      model: profile.model,
      promptUsed: loadedPrompt.relPath,
      visionCount: visuals.length,
    };
  } finally {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

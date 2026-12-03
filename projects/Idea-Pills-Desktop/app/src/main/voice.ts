import { execFileSync } from "node:child_process";
import WebSocket from "ws";
import { matchUserEnv, parseRegQueryOutput, type EnvMatch } from "../core/env";
import type { Settings } from "../core/types";
import type { VoiceStatus } from "../shared/ipc";

export function readUserEnvironment(): Record<string, string> {
  try {
    const output = execFileSync("reg", ["query", "HKCU\\Environment"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 4000
    });
    return parseRegQueryOutput(output);
  } catch {
    return {};
  }
}

export function currentKeyStatus(): EnvMatch {
  return matchUserEnv(readUserEnvironment());
}

export class VoiceService {
  private ws: WebSocket | null = null;
  private pending: Buffer[] = [];
  private transcripts: string[] = [];
  private active = false;
  private closed = false;
  private serverError: string | null = null;

  constructor(
    private readonly getSettings: () => Settings,
    private readonly onStatus: (status: VoiceStatus) => void,
    private readonly getKey: () => EnvMatch = currentKeyStatus
  ) {}

  get isActive(): boolean {
    return this.active;
  }

  private buildUrl(): string {
    const settings = this.getSettings();
    const separator = settings.dashscopeBaseUrl.includes("?") ? "&" : "?";
    return settings.dashscopeBaseUrl + separator + "model=" + encodeURIComponent(settings.dashscopeModel);
  }

  private send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  async start(): Promise<{ ok: boolean; message?: string }> {
    if (this.active) return { ok: false, message: "录音已在进行" };
    const key = this.getKey();
    if (!key.found || !key.value) {
      return {
        ok: false,
        message: "未找到 DashScope 密钥。请在用户环境变量里设置 DASHSCOPE_API_KEY，然后点“重新检测”。"
      };
    }
    this.active = true;
    this.closed = false;
    this.transcripts = [];
    this.pending = [];
    this.serverError = null;
    this.onStatus({ status: "recording", startedAt: Date.now() });
    try {
      this.ws = new WebSocket(this.buildUrl(), {
        headers: {
          Authorization: "Bearer " + key.value,
          "OpenAI-Beta": "realtime=v1"
        }
      });
    } catch (error) {
      this.active = false;
      return { ok: false, message: "无法连接语音服务：" + (error instanceof Error ? error.message : String(error)) };
    }
    this.ws.on("open", () => {
      this.send({
        type: "session.update",
        session: {
          modalities: ["text"],
          output_modalities: ["text"],
          input_audio_format: "pcm16",
          enable_input_audio_transcription: true,
          input_audio_transcription: {
            model: this.getSettings().dashscopeModel,
            language: "zh"
          },
          turn_detection: { type: "server_vad", silence_duration_ms: 400 }
        }
      });
      for (const chunk of this.pending) this.append(chunk);
      this.pending = [];
    });
    this.ws.on("message", (data) => this.handleMessage(data.toString()));
    this.ws.on("error", () => {
      this.serverError = "语音服务连接失败";
    });
    this.ws.on("close", () => {
      this.closed = true;
    });
    return { ok: true };
  }

  private handleMessage(raw: string): void {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = String(message.type ?? "");
    if (type === "error") {
      const error = message.error as { message?: string } | undefined;
      this.serverError = error?.message ?? "语音服务返回错误";
      return;
    }
    const transcript =
      (typeof message.transcript === "string" && message.transcript) ||
      (typeof message.text === "string" && message.text) ||
      "";
    if (!transcript) return;
    if (
      type.includes("input_audio_transcription") ||
      type.includes("audio_transcript") ||
      type.includes("text.done") ||
      type.includes("response.done")
    ) {
      const clean = transcript.trim();
      if (clean && this.transcripts[this.transcripts.length - 1] !== clean) this.transcripts.push(clean);
    }
  }

  append(bytes: Uint8Array): void {
    if (!this.active) return;
    const buffer = Buffer.from(bytes);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: "input_audio_buffer.append", audio: buffer.toString("base64") });
    } else if (this.pending.length < 600) {
      this.pending.push(buffer);
    }
  }

  private collect(): string | null {
    const text = this.transcripts.join(" ").trim();
    return text.length > 0 ? text : null;
  }

  async stop(): Promise<string | null> {
    if (!this.active) return null;
    this.onStatus({ status: "recognizing" });
    this.send({ type: "session.end_session" });
    const result = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => resolve(this.collect()), 1800);
      const check = setInterval(() => {
        if (this.closed) {
          clearInterval(check);
          clearTimeout(timer);
          resolve(this.collect());
        }
      }, 50);
      this.ws?.once("close", () => {
        clearInterval(check);
        clearTimeout(timer);
        resolve(this.collect());
      });
    });
    this.dispose();
    return result;
  }

  cancel(): void {
    this.dispose();
  }

  private dispose(): void {
    this.active = false;
    this.pending = [];
    try {
      this.ws?.close();
    } catch {
      // already closed
    }
    this.ws = null;
    this.onStatus({ status: "idle" });
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const key = this.getKey();
    if (!key.found || !key.value) return { ok: false, message: "未找到 DASHSCOPE_API_KEY" };
    return new Promise((resolve) => {
      let settled = false;
      let socket: WebSocket | null = null;
      let timer: NodeJS.Timeout | null = null;
      const finish = (result: { ok: boolean; message: string }) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        try {
          socket?.close();
        } catch {
          // ignore
        }
        resolve(result);
      };
      try {
        socket = new WebSocket(this.buildUrl(), {
          headers: { Authorization: "Bearer " + key.value, "OpenAI-Beta": "realtime=v1" }
        });
      } catch (error) {
        finish({ ok: false, message: "连接失败：" + (error instanceof Error ? error.message : String(error)) });
        return;
      }
      timer = setTimeout(() => finish({ ok: false, message: "连接超时" }), 5000);
      socket.on("open", () => finish({ ok: true, message: "连接成功" }));
      socket.on("error", (error) => finish({ ok: false, message: "连接失败：" + error.message }));
    });
  }
}

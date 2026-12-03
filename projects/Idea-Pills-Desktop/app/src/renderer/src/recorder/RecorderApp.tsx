import { useEffect, useRef, useState } from "react";
import { useMainEvent, useSnapshot } from "../useSnapshot";

const WORKLET = `
class Pcm16 extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(1600);
    this.index = 0;
    this.acc = 0;
    this.count = 0;
    this.ratio = Math.max(1, sampleRate / 16000);
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    for (let i = 0; i < channel.length; i += 1) {
      this.acc += channel[i];
      this.count += 1;
      if (this.count >= this.ratio) {
        const value = Math.max(-1, Math.min(1, this.acc / this.count));
        this.buffer[this.index] = value < 0 ? value * 0x8000 : value * 0x7fff;
        this.index += 1;
        this.acc = 0;
        this.count = 0;
        if (this.index >= this.buffer.length) {
          this.port.postMessage(this.buffer.buffer, [this.buffer.buffer]);
          this.buffer = new Int16Array(1600);
          this.index = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('pcm16-16k', Pcm16);
`;

export function RecorderApp() {
  const snapshot = useSnapshot();
  const [bars, setBars] = useState<number[]>(Array(14).fill(3));
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const startedRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  const status = snapshot?.voice.status ?? "idle";
  const message = snapshot?.voice.message ?? "";

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (snapshot?.voice.startedAt) setElapsed(Date.now() - snapshot.voice.startedAt);
      else setElapsed((value) => value);
    }, 250);
    return () => window.clearInterval(timer);
  }, [snapshot?.voice.startedAt]);

  useEffect(() => {
    if (status !== "recording" || startedRef.current) return;
    startedRef.current = true;
    let cancelled = false;

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const context = new AudioContext();
        await context.resume();
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const blob = new Blob([WORKLET], { type: "application/javascript" });
        const url = URL.createObjectURL(blob);
        await context.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        const worklet = new AudioWorkletNode(context, "pcm16-16k");
        const mute = context.createGain();
        mute.gain.value = 0;
        source.connect(worklet);
        worklet.connect(mute);
        mute.connect(context.destination);
        worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
          window.ideaPills.voiceChunk(new Uint8Array(event.data));
        };
        const data = new Uint8Array(analyser.fftSize);
        const analyserTimer = window.setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let index = 0; index < data.length; index += 1) {
            const value = (data[index] - 128) / 128;
            sum += value * value;
          }
          const rms = Math.sqrt(sum / data.length);
          const height = Math.max(3, Math.min(22, Math.round(rms * 140)));
          setBars((previous) => [...previous.slice(1), height]);
        }, 70);
        cleanupRef.current = () => {
          window.clearInterval(analyserTimer);
          worklet.port.onmessage = null;
          stream.getTracks().forEach((track) => track.stop());
          void context.close();
        };
      } catch (cause) {
        setError("无法访问麦克风。请检查 Windows 隐私设置中的麦克风权限。");
        void window.ideaPills.voiceCancel();
      }
    };
    void start();

    return () => {
      cancelled = true;
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [status]);

  useMainEvent((event) => {
    if (event.type === "voice" && event.status.status === "error" && event.status.message) {
      setError(event.status.message);
    }
  });

  const label =
    status === "recognizing"
      ? "正在识别…"
      : status === "error"
        ? message || error || "未能识别"
        : error
          ? error
          : "正在听…";

  return (
    <div className="recorder">
      <span className="recorder-indicator" style={{ background: status === "error" ? "#ed4e42" : "#ed4e42" }} />
      {status === "recording" && !error ? (
        <div className="wave" aria-hidden="true">
          {bars.map((height, index) => (
            <span key={index} style={{ height }} />
          ))}
        </div>
      ) : null}
      <span className="recorder-text">{label}</span>
      {status === "recording" && !error ? (
        <span className="recorder-text" style={{ flex: "none", opacity: 0.7 }}>
          {String(Math.floor(elapsed / 60000)).padStart(2, "0")}:{String(Math.floor((elapsed % 60000) / 1000)).padStart(2, "0")}
        </span>
      ) : null}
    </div>
  );
}

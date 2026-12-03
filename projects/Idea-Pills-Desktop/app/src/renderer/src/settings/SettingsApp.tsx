import { useEffect, useState } from "react";
import type { Settings, ShareTarget } from "../../../core/types";
import { useSnapshot } from "../useSnapshot";

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': /, "");
}

const REGIONS: Array<{ id: string; label: string; baseUrl: string }> = [
  { id: "cn-beijing", label: "华北 2（北京）", baseUrl: "wss://dashscope.aliyuncs.com/api-ws/v1/realtime" },
  { id: "ap-southeast-1", label: "新加坡", baseUrl: "wss://dashscope-intl.aliyuncs.com/api-ws/v1/realtime" }
];

export function SettingsApp() {
  const snapshot = useSnapshot();
  const [toast, setToast] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [recordingHotkey, setRecordingHotkey] = useState(false);
  const [hotkeyError, setHotkeyError] = useState("");
  const [targetName, setTargetName] = useState("");
  const [targetPath, setTargetPath] = useState("");
  const [editingTargetId, setEditingTargetId] = useState<string | null>(null);
  const [targetError, setTargetError] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [connection, setConnection] = useState<{ ok: boolean; message: string } | null>(null);
  const [keyStatus, setKeyStatus] = useState<{ found: boolean; last4?: string } | null>(null);

  useEffect(() => {
    if (!snapshot) return;
    setBaseUrl(snapshot.settings.dashscopeBaseUrl);
    setModel(snapshot.settings.dashscopeModel);
    setKeyStatus(snapshot.voiceKey);
  }, [snapshot?.settings.dashscopeBaseUrl, snapshot?.settings.dashscopeModel, snapshot?.voiceKey.found, snapshot?.voiceKey.last4]);

  useEffect(() => {
    if (!recordingHotkey) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
      if (event.key === "Escape") {
        setRecordingHotkey(false);
        setHotkeyError("");
        return;
      }
      const modifiers: string[] = [];
      if (event.ctrlKey) modifiers.push("Ctrl");
      if (event.altKey) modifiers.push("Alt");
      if (event.shiftKey) modifiers.push("Shift");
      if (event.metaKey) modifiers.push("Win");
      const key = event.key === " " ? "Space" : event.key.length === 1 ? event.key.toUpperCase() : event.key;
      const combo = [...modifiers, key].join("+");
      setRecordingHotkey(false);
      void finishHotkey(combo);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [recordingHotkey]);

  if (!snapshot) {
    return <div className="settings" />;
  }

  const settings = snapshot.settings;

  const showToast = (text: string, tone: "info" | "error" = "info") => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), 1800);
  };

  async function update(patch: Partial<Settings>): Promise<boolean> {
    try {
      await window.ideaPills.updateSettings(patch);
      showToast("已保存");
      return true;
    } catch (error) {
      showToast(errorText(error), "error");
      return false;
    }
  }

  async function finishHotkey(combo: string) {
    setHotkeyError("");
    const validation = await window.ideaPills.validateHotkey(combo);
    if (!validation.ok) {
      setHotkeyError(validation.error ?? "热键不可用");
      return;
    }
    await update({ hotkey: combo });
  }

  async function saveTarget() {
    if (!targetName.trim() || !targetPath.trim()) {
      setTargetError("名称和程序路径都要填写");
      return;
    }
    setTargetError("");
    const target: ShareTarget = {
      id: editingTargetId ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: targetName.trim(),
      exePath: targetPath.trim()
    };
    const next = editingTargetId
      ? settings.shareTargets.map((item) => (item.id === editingTargetId ? target : item))
      : [...settings.shareTargets, target];
    const ok = await update({ shareTargets: next });
    if (ok) {
      setTargetName("");
      setTargetPath("");
      setEditingTargetId(null);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast("已复制");
    } catch {
      showToast("复制失败，请手动选择文本", "error");
    }
  }

  const envCommand = "[Environment]::SetEnvironmentVariable('DASHSCOPE_API_KEY','sk-xxxx','User')";

  return (
    <div className="settings">
      <header className="settings-header">
        <h1>设置</h1>
        <span className="version">v{snapshot.version}</span>
      </header>
      <div className="settings-body">
        <section className="section">
          <h2>热键</h2>
          <div className="row">
            <label className="toggle">
              <input
                type="checkbox"
                checked={settings.hotkeyEnabled}
                onChange={(event) => void update({ hotkeyEnabled: event.target.checked })}
              />
              启用全局热键
            </label>
          </div>
          <div className="row">
            <span className="label">当前热键</span>
            <code className="code" style={{ flex: 1 }}>
              <span>{settings.hotkey}</span>
            </code>
            <button className="btn" onClick={() => setRecordingHotkey(true)}>
              {recordingHotkey ? "请按下组合键…" : "录制"}
            </button>
          </div>
          {hotkeyError ? <div className="error">{hotkeyError}</div> : null}
          {settings.hotkeyEnabled && !snapshot.hotkeyActive ? (
            <div className="error">当前热键不可用：可能被其它程序占用。请录制其它组合键。</div>
          ) : null}
          <div className="hint">单击热键打开或收起主界面；按住 300 ms 开始录音，松手结束。</div>
          <div className="hint" style={{ marginTop: 10 }}>
            <strong>华硕 M 键接入</strong>
          </div>
          <ol className="hint" style={{ margin: "4px 0 8px", paddingLeft: 18 }}>
            <li>打开 G-Helper，进入“更多设置 → 按键绑定”。</li>
            <li>把 M3 或 M4 的下拉框设为“自定义设置”。</li>
            <li>在 action 框粘贴下面的命令，关闭对话框即生效。</li>
          </ol>
          <div className="code">
            <span>{snapshot.launchCommand}</span>
            <button className="btn" onClick={() => void copy(snapshot.launchCommand)}>
              复制
            </button>
          </div>
          <div className="hint" style={{ marginTop: 6 }}>
            默认不绑定 M 键。M1、M2 改绑后会失去音量键功能。
          </div>
        </section>

        <section className="section">
          <h2>菜单条高度</h2>
          <div className="radio-group">
            {[40, 48, 56].map((tier) => (
              <button
                key={tier}
                className={"radio-pill" + (settings.tier === tier ? " selected" : "")}
                onClick={() => void update({ tier: tier as Settings["tier"] })}
              >
                {tier} px
              </button>
            ))}
          </div>
          <div className="hint" style={{ marginTop: 6 }}>改档位后，菜单条与胶囊尺寸立即重新计算。</div>
        </section>

        <section className="section">
          <h2>背景叠层</h2>
          <div className="radio-group">
            {[
              { id: "feather", label: "羽化" },
              { id: "hard", label: "硬边" },
              { id: "blur", label: "模糊" }
            ].map((style) => (
              <button
                key={style.id}
                className={"radio-pill" + (settings.scrimStyle === style.id ? " selected" : "")}
                onClick={() => void update({ scrimStyle: style.id as Settings["scrimStyle"] })}
              >
                {style.label}
              </button>
            ))}
          </div>
          <div className="row">
            <span className="label">暗度</span>
            <input
              type="range"
              min={0.15}
              max={0.85}
              step={0.05}
              value={settings.scrimOpacity}
              onChange={(event) => void update({ scrimOpacity: Number(event.target.value) })}
              style={{ flex: 1, accentColor: "#ffaf43" }}
            />
            <span className="hint">{Math.round(settings.scrimOpacity * 100)}%</span>
          </div>
          {settings.scrimStyle === "blur" ? (
            <div className="row">
              <span className="label">模糊底色</span>
              <div className="radio-group">
                <button
                  className={"radio-pill" + (settings.scrimColor === "dark" ? " selected" : "")}
                  onClick={() => void update({ scrimColor: "dark" })}
                >
                  深灰
                </button>
                <button
                  className={"radio-pill" + (settings.scrimColor === "white" ? " selected" : "")}
                  onClick={() => void update({ scrimColor: "white" })}
                >
                  白
                </button>
              </div>
            </div>
          ) : null}
          <div className="hint">Windows 10 不支持实时模糊，模糊样式会降级为纯色。</div>
        </section>

        <section className="section">
          <h2>分享目标</h2>
          {settings.shareTargets.length === 0 ? <div className="hint">尚未添加分享目标。添加后，分享菜单会显示这些应用。</div> : null}
          {settings.shareTargets.map((target) => (
            <div className="share-target-row" key={target.id}>
              <span className="share-target-name">{target.name}</span>
              <span className="share-target-path" title={target.exePath}>{target.exePath}</span>
              <button
                className="btn"
                onClick={() => {
                  setEditingTargetId(target.id);
                  setTargetName(target.name);
                  setTargetPath(target.exePath);
                }}
              >
                编辑
              </button>
              <button
                className="btn danger"
                onClick={() => void update({ shareTargets: settings.shareTargets.filter((item) => item.id !== target.id) })}
              >
                删除
              </button>
            </div>
          ))}
          <div className="row" style={{ marginTop: 10 }}>
            <input
              type="text"
              placeholder="名称"
              value={targetName}
              style={{ width: 110 }}
              onChange={(event) => setTargetName(event.target.value)}
            />
            <input
              type="text"
              placeholder="程序路径"
              value={targetPath}
              className="grow"
              onChange={(event) => setTargetPath(event.target.value)}
            />
            <button
              className="btn"
              onClick={async () => {
                const picked = await window.ideaPills.pickExe();
                if (picked) setTargetPath(picked);
              }}
            >
              选择程序
            </button>
          </div>
          {targetError ? <div className="error">{targetError}</div> : null}
          <div className="row">
            <button className="btn primary" onClick={() => void saveTarget()}>
              {editingTargetId ? "保存分享目标" : "添加分享目标"}
            </button>
            {editingTargetId ? (
              <button
                className="btn"
                onClick={() => {
                  setEditingTargetId(null);
                  setTargetName("");
                  setTargetPath("");
                  setTargetError("");
                }}
              >
                取消编辑
              </button>
            ) : null}
          </div>
        </section>

        <section className="section">
          <h2>胶囊目录</h2>
          <div className="code">
            <span>{settings.capsuleDir}</span>
            <button className="btn" onClick={() => void window.ideaPills.openPath(settings.capsuleDir)}>
              打开
            </button>
          </div>
          <div className="row">
            <button
              className="btn"
              onClick={async () => {
                const picked = await window.ideaPills.pickCapsuleDir();
                if (picked) await update({ capsuleDir: picked });
              }}
            >
              更改目录
            </button>
            <span className="hint">更改后使用新目录中的 data.db。原目录数据不迁移。</span>
          </div>
        </section>

        <section className="section">
          <h2>DashScope 语音识别</h2>
          <div className="row">
            <span className="label">密钥状态</span>
            <span className={keyStatus?.found ? "ok" : "error"}>
              {keyStatus?.found ? "已找到，末 4 位 ****" + keyStatus.last4 : "未找到 DASHSCOPE_API_KEY"}
            </span>
            <button
              className="btn"
              onClick={async () => {
                const result = await window.ideaPills.detectKey();
                setKeyStatus(result);
              }}
            >
              重新检测
            </button>
          </div>
          <div className="hint">只读取用户级环境变量，变量名不区分大小写。密钥不写入应用目录。</div>
          <div className="code" style={{ marginTop: 6 }}>
            <span>{envCommand}</span>
            <button className="btn" onClick={() => void copy(envCommand)}>
              复制
            </button>
          </div>
          <div className="row">
            <span className="label">地域</span>
            <select
              value={settings.dashscopeRegion}
              onChange={(event) => {
                const region = REGIONS.find((item) => item.id === event.target.value) ?? REGIONS[0];
                setBaseUrl(region.baseUrl);
                void update({ dashscopeRegion: region.id, dashscopeBaseUrl: region.baseUrl });
              }}
            >
              {REGIONS.map((region) => (
                <option key={region.id} value={region.id}>
                  {region.label}
                </option>
              ))}
            </select>
          </div>
          <div className="row">
            <span className="label">Base URL</span>
            <input
              type="text"
              className="grow"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              onBlur={() => {
                if (baseUrl !== settings.dashscopeBaseUrl) void update({ dashscopeBaseUrl: baseUrl });
              }}
            />
          </div>
          <div className="row">
            <span className="label">模型</span>
            <input
              type="text"
              className="grow"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              onBlur={() => {
                if (model !== settings.dashscopeModel) void update({ dashscopeModel: model });
              }}
            />
          </div>
          <div className="row">
            <button
              className="btn"
              onClick={async () => {
                setConnection({ ok: true, message: "正在连接…" });
                const result = await window.ideaPills.testConnection();
                setConnection(result);
              }}
            >
              测试连接
            </button>
            {connection ? <span className={connection.ok ? "ok" : "error"}>{connection.message}</span> : null}
          </div>
        </section>

        <section className="section">
          <h2>开机自启</h2>
          <label className="toggle">
            <input
              type="checkbox"
              checked={settings.autoStart}
              onChange={(event) => void update({ autoStart: event.target.checked })}
            />
            登录 Windows 后自动启动
          </label>
          <div className="hint">打包版本写入登录项；开发环境不写系统登录项。</div>
        </section>

        <section className="section">
          <h2>关于</h2>
          <div className="hint">Idea-Pills-Desktop v{snapshot.version}</div>
          <div className="hint">复刻自坚果 Pro 3 的闪念胶囊 7.0.0（com.smartisanos.ideapills）。</div>
          <div className="hint">仅用于个人学习与本地记录。</div>
        </section>
      </div>
      {toast ? <div className={"settings-toast" + (toast.tone === "error" ? " error" : "")}>{toast.text}</div> : null}
    </div>
  );
}

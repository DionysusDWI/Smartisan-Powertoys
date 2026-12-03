import { useEffect, useRef, useState } from "react";
import type { Capsule, CapsuleColor } from "../../../core/types";
import type { Geometry } from "../../../core/geometry";
import { CAPSULE_COLORS } from "../../../core/types";
import { Icon } from "../icons";

export const COLOR_HEX: Record<CapsuleColor, string> = {
  blue: "#648ff3",
  red: "#ed4e42",
  orange: "#ffaf43",
  green: "#5dd04a",
  purple: "#a564de",
  share: "#648ff3"
};

export const COLOR_LABELS: Record<CapsuleColor, string> = {
  blue: "记事",
  red: "重要事项",
  orange: "待办事项",
  green: "待发送信息",
  purple: "灵感",
  share: "共享"
};

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function toLocalInput(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

export interface CapsuleCardProps {
  capsule: Capsule;
  geometry: Geometry;
  expanded: boolean;
  editing: boolean;
  selected: boolean;
  bulk: boolean;
  dragging: boolean;
  progress: number;
  draftText: string;
  draftColor: CapsuleColor;
  reminderOpen: boolean;
  onToggleDone: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onAddAttachment: () => void;
  onRemoveAttachment: (id: string) => void;
  onOpenAttachment: (id: string) => void;
  onShareAttachment: (id: string) => void;
  onShare: () => void;
  onReminder: () => void;
  onBeginEdit: () => void;
  onDraftText: (value: string) => void;
  onDraftColor: (color: CapsuleColor) => void;
  onCommit: () => void;
  onCancel: () => void;
  onSaveReminder: (timestamp: number) => void;
  onExportIcs: () => void;
  onCloseReminder: () => void;
}

function CapsuleContextMenu(props: {
  x: number;
  y: number;
  onEdit: () => void;
  onShare: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="context-menu"
      style={{ position: "fixed", left: props.x, top: props.y }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button onClick={props.onEdit}>编辑</button>
      <button onClick={props.onShare}>分享</button>
      <button onClick={props.onDelete}>删除</button>
    </div>
  );
}

export function CapsuleCard(props: CapsuleCardProps) {
  const { capsule, geometry } = props;
  const [selectedAttachment, setSelectedAttachment] = useState<string | null>(null);
  const [context, setContext] = useState<{ id: string; x: number; y: number } | null>(null);
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number } | null>(null);
  const [reminderValue, setReminderValue] = useState("");
  const [reminderError, setReminderError] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!props.reminderOpen) return;
    setReminderError("");
    setReminderValue(toLocalInput(capsule.reminderAt ?? Date.now() + 60 * 60 * 1000));
  }, [props.reminderOpen, capsule.reminderAt]);

  useEffect(() => {
    if (!selectedAttachment) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Delete") {
        event.preventDefault();
        props.onRemoveAttachment(selectedAttachment);
        setSelectedAttachment(null);
      } else if (event.key === "Escape") {
        setSelectedAttachment(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedAttachment, props]);

  useEffect(() => {
    if (!context) return;
    const close = () => setContext(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [context]);

  useEffect(() => {
    if (!cardMenu) return;
    const close = () => setCardMenu(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [cardMenu]);

  const progress = Math.max(0, Math.min(1, props.progress));

  if (props.editing) {
    return (
      <div className="edit-shell" data-capsule-id={capsule.id}>
        <div className="color-badges">
          {CAPSULE_COLORS.map((color) => (
            <button
              key={color}
              className={"color-badge" + (props.draftColor === color ? " selected" : "")}
              style={{ background: COLOR_HEX[color] }}
              title={COLOR_LABELS[color]}
              onClick={() => props.onDraftColor(color)}
            />
          ))}
        </div>
        <div className="edit-card">
          <textarea
            autoFocus
            value={props.draftText}
            placeholder="写点什么…"
            onChange={(event) => props.onDraftText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                props.onCancel();
              } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                props.onCommit();
              }
            }}
          />
          <div className="edit-actions">
            <button onClick={props.onAddAttachment} title="添加附件">
              <Icon name="paperclip" size={18} /> 添加附件
            </button>
            <button className="menu-text" disabled={props.draftText.trim().length === 0} onClick={props.onCommit}>
              <Icon name="check" size={18} /> 完成
            </button>
          </div>
        </div>
      </div>
    );
  }

  const color = COLOR_HEX[capsule.color];
  const classes = [
    "capsule",
    props.expanded ? "expanded" : "collapsed",
    capsule.done ? "done" : "",
    props.selected ? "selected" : "",
    props.dragging ? "dragging" : "",
    capsule.todo && !props.bulk && !props.expanded ? "with-check" : ""
  ]
    .filter(Boolean)
    .join(" ");

  const ring =
    progress > 0 && !props.dragging ? (
      <div className="longpress-ring" aria-hidden="true">
        <svg width={12} height={12} viewBox="0 0 12 12">
          <circle cx="6" cy="6" r="5" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="2" />
          <circle
            cx="6"
            cy="6"
            r="5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray={31.4}
            strokeDashoffset={31.4 * (1 - progress)}
            transform="rotate(-90 6 6)"
          />
        </svg>
      </div>
    ) : null;

  if (!props.expanded) {
    return (
      <div
        ref={cardRef}
        className={classes}
        data-capsule-id={capsule.id}
        style={{ background: color }}
        title={capsule.text || "空胶囊"}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!props.bulk) setCardMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        {ring}
        {props.bulk ? (
          props.selected ? (
            <span className="badge-check" style={{ marginRight: 6 }}>
              <Icon name="check" size={12} />
            </span>
          ) : null
        ) : capsule.todo ? (
          <button
            className={"checkbox" + (capsule.done ? " checked" : "")}
            aria-label={capsule.done ? "标记为未完成" : "标记为已完成"}
            onClick={(event) => {
              event.stopPropagation();
              props.onToggleDone();
            }}
          />
        ) : null}
        <span className="capsule-text">{capsule.text || " "}</span>
        <span className="capsule-meta">
          {capsule.reminderAt ? (
            <span className="bell" title="已设置提醒">
              <Icon name="bell" size={13} />
            </span>
          ) : null}
          {capsule.attachments.length > 0 ? (
            <span className="bell" title={capsule.attachments.map((item) => item.fileName).join("\n")}>
              <Icon name="paperclip" size={13} />
            </span>
          ) : null}
        </span>
        {cardMenu ? (
          <CapsuleContextMenu
            x={cardMenu.x}
            y={cardMenu.y}
            onEdit={() => {
              props.onBeginEdit();
              setCardMenu(null);
            }}
            onShare={() => {
              props.onShare();
              setCardMenu(null);
            }}
            onDelete={() => {
              props.onDelete();
              setCardMenu(null);
            }}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      className={classes}
      data-capsule-id={capsule.id}
      style={{ background: color }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!props.bulk) setCardMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {ring}
      <div className="capsule-date">
        <span>{formatDate(capsule.createdAt)}</span>
        <span className="reminder-label">
          {capsule.reminderAt ? (
            <>
              <Icon name="bell" size={12} /> {formatDate(capsule.reminderAt)}
            </>
          ) : null}
          {capsule.todo ? (
            <button
              className={"checkbox" + (capsule.done ? " checked" : "")}
              style={{ marginLeft: 6, marginRight: 0 }}
              aria-label={capsule.done ? "标记为未完成" : "标记为已完成"}
              onClick={(event) => {
                event.stopPropagation();
                props.onToggleDone();
              }}
            />
          ) : null}
        </span>
      </div>
      <div className="capsule-body" data-edit="true">
        {capsule.text}
      </div>
      {capsule.attachments.length > 0 ? (
        <div className="chips">
          {capsule.attachments.map((attachment) => (
            <button
              key={attachment.id}
              className={"chip" + (selectedAttachment === attachment.id ? " selected" : "")}
              title={attachment.fileName}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedAttachment(attachment.id);
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                props.onOpenAttachment(attachment.id);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setSelectedAttachment(attachment.id);
                setContext({ id: attachment.id, x: event.clientX, y: event.clientY });
              }}
            >
              <Icon name="paperclip" size={12} />
              <span className="chip-name">{attachment.fileName}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="action-bar">
        <button className="action-btn" title="删除" aria-label="删除胶囊" onClick={props.onDelete}>
          <Icon name="trash" size={20} />
        </button>
        <button className="action-btn" title="复制" aria-label="复制胶囊内容" onClick={props.onCopy}>
          <Icon name="copy" size={20} />
        </button>
        <button className="action-btn" title="添加附件" aria-label="添加附件" onClick={props.onAddAttachment}>
          <Icon name="paperclip" size={20} />
        </button>
        <button className="action-btn" title="提醒" aria-label="设置提醒" onClick={props.onReminder}>
          <Icon name="calendar" size={20} />
        </button>
        <button className="action-btn" title="分享" aria-label="分享胶囊" onClick={props.onShare}>
          <Icon name="share" size={20} />
        </button>
      </div>
      {props.reminderOpen ? (
        <div className="reminder-panel" onPointerDown={(event) => event.stopPropagation()}>
          <div className="reminder-actions">
            <input type="datetime-local" value={reminderValue} onChange={(event) => setReminderValue(event.target.value)} />
            <button
              className="small-btn"
              onClick={() => {
                const timestamp = new Date(reminderValue).getTime();
                if (!Number.isFinite(timestamp)) {
                  setReminderError("请选择有效的日期和时间");
                  return;
                }
                if (timestamp <= Date.now()) {
                  setReminderError("提醒时间必须晚于现在");
                  return;
                }
                props.onSaveReminder(timestamp);
              }}
            >
              保存
            </button>
            <button className="small-btn" onClick={props.onCloseReminder}>
              取消
            </button>
          </div>
          <div className="reminder-actions">
            <button className="small-btn" onClick={props.onExportIcs}>
              添加到 Windows 日历
            </button>
          </div>
          {reminderError ? <div className="error-text">{reminderError}</div> : null}
        </div>
      ) : null}
      {cardMenu ? (
        <CapsuleContextMenu
          x={cardMenu.x}
          y={cardMenu.y}
          onEdit={() => {
            props.onBeginEdit();
            setCardMenu(null);
          }}
          onShare={() => {
            props.onShare();
            setCardMenu(null);
          }}
          onDelete={() => {
            props.onDelete();
            setCardMenu(null);
          }}
        />
      ) : null}
      {context ? (
        <div
          className="context-menu"
          style={{ position: "fixed", left: context.x, top: context.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            onClick={() => {
              props.onRemoveAttachment(context.id);
              setContext(null);
            }}
          >
            移除
          </button>
          <button
            onClick={() => {
              props.onShareAttachment(context.id);
              setContext(null);
            }}
          >
            单独分享
          </button>
        </div>
      ) : null}
    </div>
  );
}

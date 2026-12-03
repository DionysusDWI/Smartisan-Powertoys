import { useEffect, useRef } from "react";
import type { ShareTarget } from "../../../core/types";
import { Icon } from "../icons";

export function SharePopover(props: {
  targets: ShareTarget[];
  icons: Record<string, string>;
  scale: number;
  onPick: (targetId: string) => void;
  onClose: () => void;
}) {
  const timer = useRef<number | null>(null);

  const clear = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const arm = () => {
    clear();
    timer.current = window.setTimeout(() => props.onClose(), 5000);
  };

  useEffect(() => {
    arm();
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="share-popover"
      onMouseEnter={clear}
      onMouseLeave={props.onClose}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="share-title">分享到</div>
      {props.targets.length === 0 ? (
        <div className="share-empty">尚未添加分享目标。打开设置，在“分享目标”里添加应用。</div>
      ) : (
        <div className="share-grid">
          {props.targets.map((target) => (
            <button
              key={target.id}
              className="share-target"
              title={target.exePath}
              onClick={() => {
                clear();
                props.onPick(target.id);
              }}
            >
              {props.icons[target.id] ? (
                <img src={props.icons[target.id]} alt="" />
              ) : (
                <span className="share-initial">{target.name.trim().slice(0, 1) || "?"}</span>
              )}
              <span className="share-name">{target.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function CloseShareButton(props: { onClose: () => void }) {
  return (
    <button className="small-btn" onClick={props.onClose} aria-label="关闭分享菜单">
      <Icon name="close" size={12} /> 关闭
    </button>
  );
}

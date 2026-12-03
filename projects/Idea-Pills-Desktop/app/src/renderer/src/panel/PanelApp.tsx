import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Capsule, CapsuleColor } from "../../../core/types";
import { CAPSULE_COLORS } from "../../../core/types";
import { filterCapsules } from "../../../core/search";
import { LongPressTracker } from "../../../core/longpress";
import type { MainEvent, Snapshot } from "../../../shared/ipc";
import { useMainEvent, useSnapshot } from "../useSnapshot";
import { Icon } from "../icons";
import { CapsuleCard } from "./CapsuleCard";
import { SharePopover } from "./SharePopover";

type MenuMode = "normal" | "bulk" | "filter" | "search";

interface PressState {
  id: string;
  startX: number;
  startY: number;
  index: number;
  tracker: LongPressTracker;
  armed: boolean;
  sorting: boolean;
  raf: number;
}

interface SortState {
  id: string;
  target: number;
  top: number;
  left: number;
  width: number;
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+': /, "");
}

export function PanelApp() {
  const snapshot = useSnapshot();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<MenuMode>("normal");
  const [filterColor, setFilterColor] = useState<CapsuleColor | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftColor, setDraftColor] = useState<CapsuleColor>("orange");
  const [share, setShare] = useState<{ ids: string[] } | null>(null);
  const [reminderId, setReminderId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [press, setPress] = useState<{ id: string; progress: number } | null>(null);
  const [sort, setSort] = useState<SortState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<PressState | null>(null);
  const sortRef = useRef<SortState | null>(null);
  const toastTimer = useRef<number | null>(null);
  const restoredRef = useRef(false);
  const newIdsRef = useRef<Set<string>>(new Set());
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollTimer = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: "info" | "error" = "info", duration = 1200) => {
    setToast({ text, tone });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), duration);
  }, []);

  useEffect(() => {
    if (!snapshot) return;
    setOpen(snapshot.panelOpen);
    if (!restoredRef.current) {
      restoredRef.current = true;
      setExpanded(new Set(snapshot.viewState.expandedIds));
      const top = snapshot.viewState.scrollTop;
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = top;
      });
    }
  }, [snapshot]);

  useEffect(() => {
    if (!snapshot?.bubble) setDraggingId(null);
  }, [snapshot?.bubble]);

  useEffect(() => {
    if (!open) {
      setShare(null);
      setReminderId(null);
      setPress(null);
      setSort(null);
      sortRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!snapshot) return;
    const timer = window.setTimeout(() => {
      window.ideaPills.setViewState({ expandedIds: [...expanded], scrollTop: listRef.current?.scrollTop ?? 0 });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [expanded, snapshot?.capsules.length]);

  const saveScroll = () => {
    if (scrollTimer.current !== null) window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => {
      window.ideaPills.setViewState({ expandedIds: [...expanded], scrollTop: listRef.current?.scrollTop ?? 0 });
    }, 250);
  };

  useMainEvent((event) => {
    if (event.type === "panel") {
      setOpen(event.open);
      if (event.open) {
        setDraggingId(null);
      } else {
        setShare(null);
        setReminderId(null);
      }
      return;
    }
    if (event.type === "copied") {
      showToast("已复制");
      return;
    }
    if (event.type === "toast") {
      showToast(event.text, event.tone, event.tone === "error" ? 2000 : 1400);
      return;
    }
    if (event.type === "focusCapsule") {
      setExpanded((previous) => {
        const next = new Set(previous);
        next.add(event.id);
        return next;
      });
      setMode("normal");
      requestAnimationFrame(() => {
        const element = document.querySelector<HTMLElement>('[data-capsule-id="' + event.id + '"]');
        element?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      return;
    }
    if (event.type === "returnCapsule") {
      setDraggingId(null);
    }
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        void createCapsule();
        return;
      }
      if (event.key !== "Escape") return;
      if (editingId) {
        cancelEdit();
      } else if (share) {
        setShare(null);
      } else if (reminderId) {
        setReminderId(null);
      } else if (mode !== "normal") {
        exitMode();
      } else if (query) {
        setQuery("");
      } else {
        window.ideaPills.closePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const visible = useMemo(() => {
    if (!snapshot) return [] as Capsule[];
    const filtered = filterCapsules(snapshot.capsules, {
      query,
      color: filterColor,
      showCompleted: snapshot.settings.showCompleted
    });
    if (editingId && !filtered.some((item) => item.id === editingId)) {
      const editing = snapshot.capsules.find((item) => item.id === editingId);
      if (editing) return [editing, ...filtered];
    }
    return filtered;
  }, [snapshot, query, filterColor, editingId]);

  useEffect(() => {
    if (mode === "search") searchRef.current?.focus();
  }, [mode]);

  const findCapsule = (id: string): Capsule | undefined => snapshot?.capsules.find((item) => item.id === id);

  function exitMode() {
    setMode("normal");
    setSelected([]);
    setFilterColor(null);
    setQuery("");
  }

  async function createCapsule() {
    try {
      const result = await window.ideaPills.createCapsule({ color: "orange", todo: true });
      newIdsRef.current.add(result.id);
      setEditingId(result.id);
      setDraftText("");
      setDraftColor("orange");
      setExpanded((previous) => new Set(previous).add(result.id));
      setReminderId(null);
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  function beginEdit(capsule: Capsule) {
    setEditingId(capsule.id);
    setDraftText(capsule.text);
    setDraftColor(capsule.color);
    setExpanded((previous) => new Set(previous).add(capsule.id));
    setReminderId(null);
  }

  function cancelEdit() {
    if (!editingId) return;
    const wasNew = newIdsRef.current.has(editingId);
    newIdsRef.current.delete(editingId);
    setEditingId(null);
    if (wasNew) {
      // A new capsule is created before editing so the list has a stable id.
      // Cancelling must remove it even if the user typed text, because that text
      // was never saved.
      void window.ideaPills.deleteCapsules([editingId]);
    }
  }

  async function commitEdit() {
    if (!editingId) return;
    if (draftText.trim().length === 0) {
      showToast("正文不能为空", "error");
      return;
    }
    try {
      await window.ideaPills.updateCapsule({ id: editingId, text: draftText.trim(), color: draftColor });
      newIdsRef.current.delete(editingId);
      setEditingId(null);
      setExpanded((previous) => new Set(previous).add(editingId));
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function toggleDone(capsule: Capsule) {
    try {
      await window.ideaPills.updateCapsule({ id: capsule.id, done: !capsule.done });
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function deleteCapsules(ids: string[]) {
    if (ids.length === 0) return;
    try {
      await window.ideaPills.deleteCapsules(ids);
      setExpanded((previous) => {
        const next = new Set(previous);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      if (editingId && ids.includes(editingId)) setEditingId(null);
      setSelected((previous) => previous.filter((id) => !ids.includes(id)));
      if (reminderId && ids.includes(reminderId)) setReminderId(null);
      showToast("已移入回收站");
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function copyCapsules(ids: string[]) {
    try {
      await window.ideaPills.copyCapsules(ids);
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function addAttachment(id: string) {
    try {
      await window.ideaPills.addAttachment(id);
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function saveReminder(id: string, timestamp: number) {
    try {
      await window.ideaPills.updateCapsule({ id, reminderAt: timestamp });
      setReminderId(null);
      showToast("提醒已保存");
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function exportIcs(id: string) {
    try {
      const result = await window.ideaPills.exportIcs(id);
      if (!result.ok) showToast(result.error ?? "导出失败", "error");
      else showToast("已导出 .ics");
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function pickShareTarget(targetId: string) {
    if (!share) return;
    try {
      await window.ideaPills.openShareTarget({ ids: share.ids, targetId });
      setShare(null);
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  async function updateShowCompleted(value: boolean) {
    try {
      await window.ideaPills.updateSettings({ showCompleted: value });
    } catch (error) {
      showToast(errorText(error), "error");
    }
  }

  function toggleExpanded(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelected(id: string) {
    setSelected((previous) => (previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]));
  }

  function toggleAllVisible() {
    if (selected.length === visible.length && visible.length > 0) setSelected([]);
    else setSelected(visible.map((item) => item.id));
  }

  function toggleAllExpanded() {
    if (visible.length > 0 && visible.every((item) => expanded.has(item.id))) setExpanded(new Set());
    else setExpanded(new Set(visible.map((item) => item.id)));
  }

  // Pointer handling: five-second long press, drag-to-sort and plain click.
  useEffect(() => {
    if (!snapshot) return;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement;
      if (target.closest("button, input, textarea, .chip, .context-menu, .share-popover, .reminder-panel")) return;
      const card = target.closest<HTMLElement>("[data-capsule-id]");
      if (!card) return;
      const id = card.dataset.capsuleId;
      if (!id || editingId) return;
      const index = visible.findIndex((item) => item.id === id);
      if (index < 0) return;
      const tracker = new LongPressTracker();
      tracker.pointerDown(event.clientX, event.clientY, performance.now());
      const state: PressState = {
        id,
        startX: event.clientX,
        startY: event.clientY,
        index,
        tracker,
        armed: false,
        sorting: false,
        raf: 0
      };
      pressRef.current = state;
      const rect = card.getBoundingClientRect();
      const tick = () => {
        if (pressRef.current !== state) return;
        const now = performance.now();
        if (tracker.isArmed(now) && !state.armed) {
          state.armed = true;
          state.raf = 0;
          setPress(null);
          setDraggingId(id);
          window.ideaPills.armDrag({
            id,
            width: rect.width,
            height: rect.height,
            targetX: snapshot.geometry.panelLeft + rect.left,
            targetY: snapshot.screen.workArea.y + rect.top
          });
          return;
        }
        setPress({ id, progress: tracker.progress(now) });
        state.raf = requestAnimationFrame(tick);
      };
      state.raf = requestAnimationFrame(tick);
    };

    const onPointerMove = (event: PointerEvent) => {
      const state = pressRef.current;
      if (!state) return;
      if (state.armed) {
        if (event.clientX < 0) return;
        const list = listRef.current;
        if (!list) return;
        const cards = Array.from(list.querySelectorAll<HTMLElement>("[data-capsule-id]"));
        let target = cards.length;
        let top = event.clientY;
        for (let index = 0; index < cards.length; index += 1) {
          const bounds = cards[index].getBoundingClientRect();
          if (event.clientY < bounds.top + bounds.height / 2) {
            target = index;
            top = bounds.top;
            break;
          }
          top = bounds.bottom;
        }
        const listBounds = list.getBoundingClientRect();
        const next: SortState = { id: state.id, target, top, left: listBounds.left, width: listBounds.width };
        sortRef.current = next;
        setSort(next);
        return;
      }
      if (!state.sorting) {
        if (Math.hypot(event.clientX - state.startX, event.clientY - state.startY) > 8) {
          if (expanded.has(state.id)) {
            if (state.raf) cancelAnimationFrame(state.raf);
            pressRef.current = null;
            setPress(null);
            return;
          }
          state.sorting = true;
          setPress(null);
        }
      }
      if (!state.sorting) return;
      const list = listRef.current;
      if (!list) return;
      const cards = Array.from(list.querySelectorAll<HTMLElement>("[data-capsule-id]"));
      let target = cards.length;
      let top = event.clientY;
      for (let index = 0; index < cards.length; index += 1) {
        const bounds = cards[index].getBoundingClientRect();
        if (event.clientY < bounds.top + bounds.height / 2) {
          target = index;
          top = bounds.top;
          break;
        }
        top = bounds.bottom;
      }
      const listBounds = list.getBoundingClientRect();
      const next: SortState = { id: state.id, target, top, left: listBounds.left, width: listBounds.width };
      sortRef.current = next;
      setSort(next);
    };

    const finishPress = (event: PointerEvent) => {
      const state = pressRef.current;
      if (!state) return;
      pressRef.current = null;
      if (state.raf) cancelAnimationFrame(state.raf);
      setPress(null);
      if (state.armed) {
        const inside = event.clientX >= 0 && event.clientX <= window.innerWidth;
        if (inside) {
          const orderedIds = sortRef.current ? computeOrder(state.id, sortRef.current.target) : undefined;
          window.ideaPills.releaseDrag({ id: state.id, inside: true, orderedIds });
        }
        sortRef.current = null;
        setSort(null);
        setDraggingId(null);
        return;
      }
      if (state.sorting) {
        const target = sortRef.current?.target ?? state.index;
        saveSort(state.id, target);
        sortRef.current = null;
        setSort(null);
        return;
      }
      const target = event.target as HTMLElement;
      if (mode === "bulk") {
        toggleSelected(state.id);
        return;
      }
      const capsule = visible.find((item) => item.id === state.id);
      if (!capsule) return;
      if (expanded.has(state.id) && target.closest("[data-edit]")) beginEdit(capsule);
      else toggleExpanded(state.id);
    };

    const onPointerUp = (event: PointerEvent) => finishPress(event);
    const onPointerCancel = () => {
      const state = pressRef.current;
      if (state?.raf) cancelAnimationFrame(state.raf);
      pressRef.current = null;
      setPress(null);
      setSort(null);
      sortRef.current = null;
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };
  });

  function computeOrder(id: string, target: number): string[] | undefined {
    const ids = visible.map((item) => item.id);
    const from = ids.indexOf(id);
    if (from < 0) return undefined;
    ids.splice(from, 1);
    const adjusted = from < target ? target - 1 : target;
    ids.splice(Math.max(0, Math.min(ids.length, adjusted)), 0, id);
    return ids;
  }

  function saveSort(id: string, target: number) {
    const ids = computeOrder(id, target);
    if (!ids) return;
    if (ids.join("|") === visible.map((item) => item.id).join("|")) return;
    void window.ideaPills.reorderCapsules(ids);
  }

  if (!snapshot) {
    return <div className="panel-shell" />;
  }

  const geometry = snapshot.geometry;
  const style = {
    "--scale": geometry.scale,
    "--bar-top": geometry.barTop + "px",
    "--bar-height": geometry.barHeight + "px",
    "--bar-inset": geometry.inset + "px",
    "--bar-length": geometry.barLength + "px",
    "--bar-mid": Math.round(12 * geometry.scale) + "px",
    "--capsule-height": Math.round(35 * geometry.scale) + "px",
    "--capsule-right-margin": geometry.capsuleRightMargin + "px",
    "--capsule-max-width": geometry.capsuleMaxWidth + "px"
  } as CSSProperties;

  const selectableCount = selected.length;

  return (
    <div ref={shellRef} className={"panel-shell" + (open ? " open" : "")} style={style}>
      <div className="menu-bar">
        <div className="menu-bar__inset" />
        {mode === "normal" ? (
          <div className="menu-bar__buttons">
            <button className="menu-btn" title="批量管理" aria-label="批量管理" onClick={() => setMode("bulk")}>
              <Icon name="bulk" size={Math.round(20 * geometry.scale)} />
            </button>
            <button className="menu-btn" title="过滤" aria-label="按色号过滤" onClick={() => setMode("filter")}>
              <Icon name="filter" size={Math.round(20 * geometry.scale)} />
            </button>
            <button className="menu-btn" title="全部展开或收起" aria-label="全部展开或收起" onClick={toggleAllExpanded}>
              <Icon name={visible.length > 0 && visible.every((item) => expanded.has(item.id)) ? "collapse" : "expand"} size={Math.round(20 * geometry.scale)} />
            </button>
            <button className="menu-btn" title="新建胶囊" aria-label="新建胶囊" onClick={() => void createCapsule()}>
              <Icon name="add" size={Math.round(22 * geometry.scale)} />
            </button>
            <button
              className={"menu-btn" + (snapshot.settings.showCompleted ? " active" : "")}
              title={snapshot.settings.showCompleted ? "隐藏已完成" : "显示已完成"}
              aria-label={snapshot.settings.showCompleted ? "隐藏已完成" : "显示已完成"}
              onClick={() => void updateShowCompleted(!snapshot.settings.showCompleted)}
            >
              <Icon name={snapshot.settings.showCompleted ? "eye" : "eyeOff"} size={Math.round(20 * geometry.scale)} />
            </button>
            <button className="menu-btn" title="搜索" aria-label="搜索" onClick={() => setMode("search")}>
              <Icon name="search" size={Math.round(20 * geometry.scale)} />
            </button>
            <button className="menu-btn" title="设置" aria-label="打开设置" onClick={() => window.ideaPills.openSettings()}>
              <Icon name="settings" size={Math.round(20 * geometry.scale)} />
            </button>
          </div>
        ) : null}
        {mode === "bulk" ? (
          <div className="menu-mode">
            <button className="menu-text" onClick={exitMode}>
              完成
            </button>
            <span className="spacer" />
            <button className="menu-text" disabled={selectableCount === 0} onClick={() => setShare({ ids: selected })}>
              分享
            </button>
            <button className="menu-text danger" disabled={selectableCount === 0} onClick={() => void deleteCapsules(selected)}>
              删除
            </button>
            <button className="menu-text" onClick={toggleAllVisible}>
              {selected.length === visible.length && visible.length > 0 ? "取消全选" : "全选"}
            </button>
          </div>
        ) : null}
        {mode === "filter" ? (
          <div className="menu-mode">
            <button className="menu-text" onClick={exitMode}>
              完成
            </button>
            <span className="spacer" />
            <div className="filter-dots">
              <button
                className={"color-dot color-dot--all" + (filterColor === null ? " selected" : "")}
                title="全部色号"
                aria-label="全部色号"
                onClick={() => setFilterColor(null)}
              />
              {CAPSULE_COLORS.map((color) => (
                <button
                  key={color}
                  className={"color-dot" + (filterColor === color ? " selected" : "")}
                  style={{ background: "var(--capsule-" + color + ")" }}
                  title={color}
                  aria-label={"筛选色号 " + color}
                  onClick={() => setFilterColor((current) => (current === color ? null : color))}
                />
              ))}
            </div>
          </div>
        ) : null}
        {mode === "search" ? (
          <div className="menu-mode">
            <div className="search-wrap">
              <Icon name="search" size={Math.round(14 * geometry.scale)} />
              <input
                ref={searchRef}
                className="search-input"
                value={query}
                placeholder="搜索正文与附件文件名"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.stopPropagation();
                    setQuery("");
                    setMode("normal");
                  }
                }}
              />
            </div>
            <button
              className="menu-text"
              onClick={() => {
                setQuery("");
                setMode("normal");
              }}
            >
              取消
            </button>
          </div>
        ) : null}
      </div>

      <div
        ref={listRef}
        className="capsule-list"
        style={{ top: geometry.listTop, bottom: snapshot.screen.workArea.height - geometry.listBottom }}
        onScroll={saveScroll}
      >
        {visible.length === 0 ? (
          <div className="empty-state">
            {query
              ? "没有匹配的胶囊。清空搜索词或取消搜索后，完整列表会回来。"
              : "还没有胶囊。点菜单条上的 + 新建一条。"}
          </div>
        ) : (
          visible.map((capsule) => (
            <CapsuleCard
              key={capsule.id}
              capsule={capsule}
              geometry={geometry}
              expanded={!bulkMode(mode) && expanded.has(capsule.id)}
              editing={editingId === capsule.id}
              selected={selected.includes(capsule.id)}
              bulk={mode === "bulk"}
              dragging={draggingId === capsule.id}
              progress={press?.id === capsule.id ? press.progress : 0}
              draftText={draftText}
              draftColor={draftColor}
              reminderOpen={reminderId === capsule.id}
              onToggleDone={() => void toggleDone(capsule)}
              onDelete={() => void deleteCapsules([capsule.id])}
              onCopy={() => void copyCapsules([capsule.id])}
              onAddAttachment={() => void addAttachment(capsule.id)}
              onRemoveAttachment={(id) => void window.ideaPills.removeAttachment(id)}
              onOpenAttachment={(id) => void window.ideaPills.openAttachment(id)}
              onShareAttachment={(id) => void window.ideaPills.shareAttachment(id)}
              onShare={() => setShare({ ids: [capsule.id] })}
              onReminder={() => setReminderId((current) => (current === capsule.id ? null : capsule.id))}
              onBeginEdit={() => beginEdit(capsule)}
              onDraftText={setDraftText}
              onDraftColor={setDraftColor}
              onCommit={() => void commitEdit()}
              onCancel={cancelEdit}
              onSaveReminder={(timestamp) => void saveReminder(capsule.id, timestamp)}
              onExportIcs={() => void exportIcs(capsule.id)}
              onCloseReminder={() => setReminderId(null)}
            />
          ))
        )}
      </div>

      {sort ? (
        <div
          className="sort-line"
          style={{ position: "fixed", top: sort.top, left: sort.left, width: sort.width }}
        />
      ) : null}

      {toast ? <div className={"toast" + (toast.tone === "error" ? " error" : "")}>{toast.text}</div> : null}

      {share ? (
        <SharePopover
          targets={snapshot.settings.shareTargets}
          icons={snapshot.shareIcons}
          scale={geometry.scale}
          onPick={(targetId) => void pickShareTarget(targetId)}
          onClose={() => setShare(null)}
        />
      ) : null}
    </div>
  );
}

function bulkMode(mode: MenuMode): boolean {
  return mode === "bulk";
}

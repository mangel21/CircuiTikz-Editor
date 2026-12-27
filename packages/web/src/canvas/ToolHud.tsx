import { useT } from "../i18n";
import { Segmented } from "../components/controls";
import { useStore } from "../store/createStore";
import { editor, setTool, type BoxPreset } from "../store/editor";
import { cycleBend, refresh } from "./controller";
import { live } from "./live";

/** Thin strip at the top of the canvas. Only present while a tool needs explaining or has a choice to offer. */
export function ToolHud() {
  const t = useT();
  const tool = useStore(editor, (s) => s.tool);
  const bend = useStore(editor, (s) => s.bend);
  const preset = useStore(editor, (s) => s.boxPreset);
  const curved = useStore(editor, (s) => s.curvedArrows);
  const routing = useStore(live, (s) => !!s.wire);

  if (tool === "wire" || routing) {
    return (
      <div className="tool-hud" data-ui>
        <button type="button" className="hud-choice" onClick={cycleBend}>
          {t("hud.route")} <b>{t(`bend.${bend}`)}</b>
        </button>
        {routing ? (
          <>
            <Hint k="Space">{t("hud.flip")}</Hint>
            <Hint k={t("hud.click")}>{t("hud.waypoint")}</Hint>
            <Hint k="Esc">{t("hud.cancel")}</Hint>
          </>
        ) : (
          <span className="hud-text">{t("hud.wireStart")}</span>
        )}
      </div>
    );
  }
  if (tool === "place") {
    return (
      <div className="tool-hud" data-ui>
        <Hint k="R">{t("hud.rotate")}</Hint>
        <Hint k="X">{t("hud.mirrorH")}</Hint>
        <Hint k="Y">{t("hud.mirrorV")}</Hint>
        <Hint k="Esc">{t("hud.finish")}</Hint>
      </div>
    );
  }
  if (tool === "curve") {
    return (
      <div className="tool-hud" data-ui>
        <Segmented
          size="sm"
          label={t("arrow.mode")}
          value={curved ? "curved" : "straight"}
          onChange={(v) => {
            editor.set({ curvedArrows: v === "curved" });
            refresh();
          }}
          options={[
            { value: "curved", label: t("arrow.curved") },
            { value: "straight", label: t("arrow.straight") },
          ]}
        />
        <Hint k="Alt">{t("hud.free")}</Hint>
      </div>
    );
  }
  if (tool === "rect") {
    return (
      <div className="tool-hud" data-ui>
        <Segmented
          size="sm"
          label={t("shape.preset")}
          value={preset}
          onChange={(v: BoxPreset) => editor.set({ boxPreset: v })}
          options={[
            { value: "solid", label: t("shape.box") },
            { value: "rounded", label: t("shape.rounded") },
            { value: "dashed", label: t("shape.group") },
          ]}
        />
        <Hint k="Shift">{t("hud.square")}</Hint>
      </div>
    );
  }
  if (tool === "circle" || tool === "ellipse") {
    return (
      <div className="tool-hud" data-ui>
        <Segmented
          size="sm"
          label={t("shape.type")}
          value={tool}
          onChange={(v) => setTool(v)}
          options={[
            { value: "circle", label: t("shape.circle") },
            { value: "ellipse", label: t("shape.ellipse") },
          ]}
        />
      </div>
    );
  }
  return null;
}

function Hint({ k, children }: { k: string; children: string }) {
  return (
    <span className="hud-hint">
      <kbd>{k}</kbd> {children}
    </span>
  );
}

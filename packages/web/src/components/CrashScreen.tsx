import { Component, type ReactNode } from "react";
import { tr } from "../i18n";
import { downloadJson } from "../lib/files";
import { editor } from "../store/editor";
import { newDocument } from "../store/actions";

/** Last resort: the drawing can still be saved, and the editor restarted, after a render error. */
export class CrashScreen extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>{tr("crash.title")}</h1>
        <p>{tr("crash.body")}</p>
        <div>
          <button type="button" className="btn primary" onClick={() => downloadJson(editor.get().doc)}>
            {tr("crash.save")}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              newDocument();
              this.setState({ failed: false });
            }}
          >
            {tr("crash.restart")}
          </button>
        </div>
      </div>
    );
  }
}

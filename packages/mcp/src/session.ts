import fs from "node:fs";
import path from "node:path";
import {
  createEmptyDocument,
  normalizeSchematicDocument,
  type SchematicDocument,
} from "@circuitikz-editor/core";

export interface SessionOptions {
  bridgeUrl?: string;
  filePath?: string;
}

/**
 * Manages the active schematic document for the MCP server.
 * Serializes concurrent read-modify-write mutations via an async queue so
 * parallel MCP calls never overwrite each other.
 */
export class SchematicSession {
  private doc: SchematicDocument;
  private readonly bridgeUrl: string;
  private readonly filePath?: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: SessionOptions = {}) {
    this.bridgeUrl = (
      options.bridgeUrl ??
      process.env.CIRCUITIKZ_BRIDGE_URL ??
      "http://127.0.0.1:4178"
    ).replace(/\/+$/, "");
    this.filePath = options.filePath ?? process.env.CIRCUITIKZ_FILE;

    if (this.filePath && fs.existsSync(this.filePath)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      } catch {
        throw new Error(`Corrupt JSON schematic file: ${this.filePath}`);
      }
      const normalized = normalizeSchematicDocument(parsed);
      if (!normalized.ok) {
        throw new Error(`Invalid schematic file ${this.filePath}: ${normalized.error}`);
      }
      this.doc = normalized.document;
    } else {
      this.doc = createEmptyDocument();
    }
  }

  async getDocument(): Promise<{ document: SchematicDocument; syncedWithBridge: boolean }> {
    return this.enqueue(() => this.readInternal());
  }

  async setDocument(
    next: SchematicDocument,
  ): Promise<{ document: SchematicDocument; syncedWithBridge: boolean }> {
    return this.enqueue(() => this.writeInternal(next));
  }

  /**
   * Atomically executes a read-modify-write mutation under the session lock.
   */
  async mutate<T>(
    fn: (doc: SchematicDocument) => { document: SchematicDocument; result: T } | Promise<{ document: SchematicDocument; result: T }>,
  ): Promise<{ result: T; document: SchematicDocument; syncedWithBridge: boolean }> {
    return this.enqueue(async () => {
      const { document } = await this.readInternal();
      const { document: nextDoc, result } = await fn(document);
      const written = await this.writeInternal(nextDoc);
      return { result, document: written.document, syncedWithBridge: written.syncedWithBridge };
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async readInternal(): Promise<{ document: SchematicDocument; syncedWithBridge: boolean }> {
    const remote = await this.pullFromBridge();
    if (remote) {
      this.doc = remote;
      return { document: this.doc, syncedWithBridge: true };
    }
    return { document: this.doc, syncedWithBridge: false };
  }

  private async writeInternal(
    next: SchematicDocument,
  ): Promise<{ document: SchematicDocument; syncedWithBridge: boolean }> {
    this.doc = next;

    if (this.filePath) {
      fs.mkdirSync(path.dirname(path.resolve(this.filePath)), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(next, null, 2), "utf8");
    }

    const pushed = await this.pushToBridge(next);
    return { document: this.doc, syncedWithBridge: pushed };
  }

  private async pullFromBridge(): Promise<SchematicDocument | null> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 350);
      const res = await fetch(`${this.bridgeUrl}/api/doc`, {
        method: "GET",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const body = (await res.json()) as { document?: unknown };
      const normalized = normalizeSchematicDocument(body.document);
      return normalized.ok ? normalized.document : null;
    } catch {
      return null;
    }
  }

  private async pushToBridge(doc: SchematicDocument): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 450);
      const res = await fetch(`${this.bridgeUrl}/api/doc`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ document: doc }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      return res.ok;
    } catch {
      return false;
    }
  }
}

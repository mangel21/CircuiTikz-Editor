import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import WebSocket from "ws";
import { createCircuitikzMcpServer, startBridgeServer, type RunningBridge } from "../src/index.js";

function parseJsonToolResult(res: { content: Array<{ type: string; text?: string }> }) {
  const txt = res.content.find((c) => c.type === "text")?.text ?? "{}";
  return JSON.parse(txt);
}

describe("MCP Server & Live Bridge", () => {
  const bridges: RunningBridge[] = [];

  afterEach(async () => {
    while (bridges.length > 0) {
      await bridges.pop()!.close();
    }
  });

  it("discovers symbols, builds an inverting Op-Amp schematic via tools, exports valid LaTeX, and renders PNG preview", async () => {
    const { server } = createCircuitikzMcpServer({ bridgeUrl: "http://127.0.0.1:1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-agent", version: "1.0.0" });

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const tools = await client.listTools();
    const toolNames = tools.tools.map((t) => t.name);
    expect(toolNames).toContain("list_symbols");
    expect(toolNames).toContain("get_symbol_info");
    expect(toolNames).toContain("add_component");
    expect(toolNames).toContain("connect_pins");
    expect(toolNames).toContain("add_curved_arrow");
    expect(toolNames).toContain("render_preview");

    // 1. Discover Op-Amp symbol and its exact pins
    const searchRes = parseJsonToolResult(
      (await client.callTool({ name: "list_symbols", arguments: { query: "op amp" } })) as never,
    );
    expect(searchRes.symbols.some((s: { id: string }) => s.id === "op_amp")).toBe(true);

    const infoRes = parseJsonToolResult(
      (await client.callTool({ name: "get_symbol_info", arguments: { symbolId: "op_amp" } })) as never,
    );
    expect(infoRes.pins.map((p: { id: string }) => p.id)).toContain("-");
    expect(infoRes.pins.map((p: { id: string }) => p.id)).toContain("out");

    // 2. Build an inverting op-amp cleanly
    await client.callTool({
      name: "new_schematic",
      arguments: { name: "MCP Op-Amp Test", standard: "american" },
    });

    const u1Res = parseJsonToolResult(
      (await client.callTool({
        name: "add_component",
        arguments: { symbolId: "op_amp", x: 0, y: 0, designator: "U1", label: "U_1" },
      })) as never,
    );
    expect(u1Res.pins.length).toBeGreaterThanOrEqual(3);

    await client.callTool({
      name: "add_component",
      arguments: { symbolId: "resistor", x: -3.5, y: 0.5, designator: "R1", label: "R_1", value: "10\\,\\mathrm{k\\Omega}" },
    });
    await client.callTool({
      name: "add_component",
      arguments: { symbolId: "resistor", x: 0, y: 2.5, designator: "Rf", label: "R_f", value: "100\\,\\mathrm{k\\Omega}" },
    });
    await client.callTool({
      name: "add_component",
      arguments: { symbolId: "ground", x: -2, y: -1.5, designator: "GND1" },
    });

    // Connect pins semantically
    await client.callTool({
      name: "connect_pins",
      arguments: {
        from: { componentId: "R1", pin: "b" },
        to: { componentId: "U1", pin: "-" },
      },
    });
    await client.callTool({
      name: "connect_pins",
      arguments: {
        from: { componentId: "R1", pin: "b" },
        to: { componentId: "Rf", pin: "a" },
      },
    });
    await client.callTool({
      name: "connect_pins",
      arguments: {
        from: { componentId: "Rf", pin: "b" },
        to: { componentId: "U1", pin: "out" },
      },
    });
    await client.callTool({
      name: "connect_pins",
      arguments: {
        from: { componentId: "U1", pin: "+" },
        to: { componentId: "GND1", pin: "in" },
      },
    });

    // Add curved feedback arrow + stage frame + formula text
    await client.callTool({
      name: "add_curved_arrow",
      arguments: {
        start: { x: 1.5, y: 2.0 },
        end: { x: -1.5, y: 2.0 },
        bend: 0.7,
        style: "dashed",
        endArrow: "stealth",
        label: "Feedback",
      },
    });
    await client.callTool({
      name: "add_shape",
      arguments: {
        shape: "rect",
        x: 0,
        y: 0.8,
        width: 5.5,
        height: 4.5,
        cornerRadius: 0.2,
        stroke: "dashed",
        label: "Inverting Stage",
      },
    });
    await client.callTool({
      name: "add_text",
      arguments: { x: 0, y: -2.2, text: "$A_v = -R_f / R_1 = -10$" },
    });

    // 3. Validate & export LaTeX
    const valRes = parseJsonToolResult(
      (await client.callTool({ name: "validate_schematic", arguments: {} })) as never,
    );
    expect(valRes.valid).toBe(true);

    const texRes = (await client.callTool({
      name: "export_latex",
      arguments: { standalone: true },
    })) as { content: Array<{ type: string; text?: string }> };
    const tex = texRes.content[0]?.text ?? "";
    expect(tex).toContain("\\begin{circuitikz}");
    expect(tex).toContain("op amp");
    expect(tex).toContain("controls");

    // 4. Render SVG -> PNG preview image directly returned to agent
    const previewRes = (await client.callTool({
      name: "render_preview",
      arguments: { mode: "svg", theme: "light", widthPx: 800 },
    })) as { content: Array<{ type: string; data?: string; mimeType?: string }> };
    const img = previewRes.content.find((c) => c.type === "image");
    expect(img?.mimeType).toBe("image/png");
    expect(img?.data && Buffer.from(img.data, "base64").subarray(0, 4).toString("hex")).toBe("89504e47");

    await client.close();
  });

  it("syncs MCP mutations live to connected WebSocket browser clients via bridge", async () => {
    const bridge = await startBridgeServer({ port: 0 });
    bridges.push(bridge);

    // Simulate browser tab connecting over WebSocket
    const received: Array<{ type: string; document: { name: string; elements: unknown[] } }> = [];
    const ws = new WebSocket(bridge.wsUrl);
    await new Promise<void>((resolve) => ws.once("open", () => resolve()));
    ws.on("message", (raw) => {
      received.push(JSON.parse(raw.toString("utf8")));
    });

    // Connect MCP server to the same bridge
    const { server } = createCircuitikzMcpServer({ bridgeUrl: bridge.url });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "bridge-agent", version: "1.0.0" });
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const res = parseJsonToolResult(
      (await client.callTool({
        name: "new_schematic",
        arguments: { name: "Live Sync Circuit", standard: "european" },
      })) as never,
    );
    expect(res.syncedWithBridge).toBe(true);

    await client.callTool({
      name: "add_component",
      arguments: { symbolId: "resistor", x: 0, y: 0, designator: "R1" },
    });

    // Give WS frame a moment to arrive
    await new Promise((r) => setTimeout(r, 100));
    const latest = received[received.length - 1];
    expect(latest?.type).toBe("doc:sync");
    expect(latest?.document.name).toBe("Live Sync Circuit");
    expect(latest?.document.elements.length).toBe(1);

    ws.close();
    await client.close();
  });

  it("enforces bridge security, blocks unsafe TeX, serializes parallel MCP calls, and protects against bad inputs", async () => {
    const bridge = await startBridgeServer({ port: 0 });
    bridges.push(bridge);

    // 1. Bridge rejects cross-origin HTTP POST & text/plain & non-loopback Origin WS
    const badOrigin = await fetch(`${bridge.url}/api/doc`, {
      method: "GET",
      headers: { Origin: "https://evil.example" },
    });
    expect(badOrigin.status).toBe(403);

    const badCt = await fetch(`${bridge.url}/api/doc`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ document: { version: 2, elements: [] } }),
    });
    expect(badCt.status).toBe(415);

    const badTheme = await fetch(`${bridge.url}/api/svg?theme=nonexistent`);
    expect(badTheme.status).toBe(200);

    const wsReject = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(bridge.wsUrl, { headers: { Origin: "https://evil.example" } });
      ws.once("open", () => { ws.close(); resolve(false); });
      ws.once("error", () => resolve(true));
      ws.once("unexpected-response", () => resolve(true));
    });
    expect(wsReject).toBe(true);

    // 2. Parallel MCP mutations never lose edits + remove_elements detaches pinRefs + unsafe save_file/import_latex rejected
    const { server } = createCircuitikzMcpServer({ bridgeUrl: bridge.url });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "sec-agent", version: "1.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);

    await client.callTool({ name: "new_schematic", arguments: { name: "Concurrency" } });
    await Promise.all([
      client.callTool({ name: "add_component", arguments: { symbolId: "resistor", x: 0, y: 0, designator: "R1" } }),
      client.callTool({ name: "add_component", arguments: { symbolId: "resistor", x: 3, y: 0, designator: "R2" } }),
      client.callTool({ name: "add_component", arguments: { symbolId: "resistor", x: 6, y: 0, designator: "R3" } }),
      client.callTool({ name: "add_component", arguments: { symbolId: "resistor", x: 9, y: 0, designator: "R4" } }),
    ]);

    const afterConcurrent = parseJsonToolResult(
      (await client.callTool({ name: "get_schematic", arguments: { includePins: false } })) as never,
    );
    expect(afterConcurrent.document.elements.length).toBe(4);

    // Refuses wiping active drawing on unparseable LaTeX
    const badImport = parseJsonToolResult(
      (await client.callTool({ name: "import_latex", arguments: { latex: "not valid circuitikz at all", replace: true } })) as never,
    );
    expect(badImport.error).toBeTruthy();

    // Refuses saving to arbitrary non-schematic extension
    const badSave = parseJsonToolResult(
      (await client.callTool({ name: "save_file", arguments: { filePath: "important.conf" } })) as never,
    );
    expect(badSave.error).toBeTruthy();

    // Blocks TeX file-read injection in latex preview
    await client.callTool({ name: "add_text", arguments: { x: 0, y: 2, text: "\\openin1=/etc/passwd" } });
    const texAttack = parseJsonToolResult(
      (await client.callTool({ name: "render_preview", arguments: { mode: "latex" } })) as never,
    );
    expect(texAttack.ok).toBe(false);
    expect(texAttack.errors[0]).toContain("Blocked unsafe LaTeX");

    // Removing a wired component detaches pinRefs instead of leaving BROKEN_PIN_REF
    await client.callTool({
      name: "connect_pins",
      arguments: { from: { componentId: "R1", pin: "b" }, to: { componentId: "R2", pin: "a" } },
    });
    await client.callTool({ name: "remove_elements", arguments: { ids: ["R1"] } });
    const val = parseJsonToolResult(
      (await client.callTool({ name: "validate_schematic", arguments: {} })) as never,
    );
    expect(val.diagnostics.some((d: { code: string }) => d.code === "BROKEN_PIN_REF")).toBe(false);

    // placePin aligns VCC precisely to op-amp up pin, autoConnect wires cleanly, and coincident connect_pins avoids ZERO_LENGTH_WIRE
    await client.callTool({ name: "new_schematic", arguments: { name: "PinAlign" } });
    await client.callTool({ name: "add_component", arguments: { symbolId: "op_amp", x: 5, y: 3, designator: "U1" } });
    const vccRes = parseJsonToolResult(
      (await client.callTool({
        name: "add_component",
        arguments: {
          symbolId: "vcc",
          designator: "VCC",
          placePin: { pin: "in", at: { componentId: "U1", pin: "up" }, dx: 0, dy: 0.6, autoConnect: true },
        },
      })) as never,
    );
    expect(vccRes.autoWire).toBeTruthy();
    expect(vccRes.autoWire.points).toHaveLength(2);
    expect(vccRes.autoWire.points[0].x).toBeCloseTo(vccRes.autoWire.points[1].x, 4);

    // Coincident pins skip zero-length wire creation
    await client.callTool({
      name: "add_component",
      arguments: { symbolId: "resistor", designator: "R1", x: 0, y: 0, span: 2 },
    });
    await client.callTool({
      name: "add_component",
      arguments: { symbolId: "resistor", designator: "R2", placePin: { pin: "a", at: { componentId: "R1", pin: "b" } }, span: 2 },
    });
    const coinRes = parseJsonToolResult(
      (await client.callTool({
        name: "connect_pins",
        arguments: { from: { componentId: "R1", pin: "b" }, to: { componentId: "R2", pin: "a" } },
      })) as never,
    );
    expect(coinRes.alreadyConnected).toBe(true);

    // frame_elements auto-wraps R1 & R2 with zero border-clipping warnings, and add_callout exits perpendicularly
    const frameRes = parseJsonToolResult(
      (await client.callTool({
        name: "frame_elements",
        arguments: { elementIds: ["R1", "R2"], label: "Divider Stage", labelPos: "top-left" },
      })) as never,
    );
    expect(frameRes.shape.width).toBeGreaterThan(4);

    const calloutRes = parseJsonToolResult(
      (await client.callTool({
        name: "add_callout",
        arguments: {
          text: "Series branch",
          at: { x: -2.2, y: 0 },
          target: { componentId: "R1" },
          exitEdge: "right",
          entryEdge: "left",
          framed: true,
        },
      })) as never,
    );
    expect(calloutRes.text.anchor).toBe("right");
    // Framed callout arrow attaches FLUSH (0 gap) to the exact box border and exits strictly perpendicular
    expect(calloutRes.curve.start.x).toBeCloseTo(-2.2, 4);
    expect(calloutRes.curve.start.y).toBeCloseTo(0, 4);
    expect(calloutRes.curve.c1.y).toBeCloseTo(calloutRes.curve.start.y, 4);
    expect(calloutRes.curve.c1.x).toBeGreaterThan(calloutRes.curve.start.x);

    const cleanDiag = parseJsonToolResult(
      (await client.callTool({ name: "validate_schematic", arguments: {} })) as never,
    );
    expect(cleanDiag.counts.warnings).toBe(0);

    // Linter catches a manual frame border coinciding with a parallel wire AND a wire grazing an op-amp body
    await client.callTool({ name: "new_schematic", arguments: { name: "LinterCheck" } });
    await client.callTool({ name: "add_component", arguments: { symbolId: "op_amp", x: 5, y: 3, designator: "U1" } });
    await client.callTool({
      name: "add_wire",
      arguments: { points: [{ x: 3, y: 4.02 }, { x: 7, y: 4.02 }] },
    });
    await client.callTool({
      name: "add_shape",
      arguments: { shape: "rect", x: 5, y: 3, width: 4, height: 2.04, stroke: "dashed" },
    });
    const lintDiag = parseJsonToolResult(
      (await client.callTool({ name: "validate_schematic", arguments: {} })) as never,
    );
    const codes = lintDiag.diagnostics.map((d: { code: string }) => d.code);
    expect(codes).toContain("FRAME_COINCIDES_WIRE");
    expect(codes).toContain("WIRE_GRAZES_COMPONENT");

    await client.close();
  });
});

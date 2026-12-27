#!/usr/bin/env node
/**
 * Clean-room MIT symbol extractor for CircuiTikZ Editor.
 * Compiles official LaTeX CircuiTikZ symbols via local pdflatex + dvisvgm,
 * extracts exact PGF anchor coordinates and normalized vector SVG bodies in TikZ cm,
 * and writes packages/core/src/symbols/generated.ts.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUTPUT_FILE = path.join(REPO_ROOT, "packages/core/src/symbols/generated.ts");

const PT_PER_CM = 72.27 / 2.54; // 28.4527559055 TeX pt per cm

function findTexBin(exe) {
  const candidates = [
    path.join(os.homedir(), "AppData/Local/Programs/MiKTeX/miktex/bin/x64", exe),
    path.join("C:/Program Files/MiKTeX/miktex/bin/x64", exe),
    exe,
  ];
  for (const candidate of candidates) {
    if (candidate === exe || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return exe;
}

const PDFLATEX = findTexBin(process.platform === "win32" ? "pdflatex.exe" : "pdflatex");
const DVISVGM = findTexBin(process.platform === "win32" ? "dvisvgm.exe" : "dvisvgm");

/**
 * Symbol specification catalog.
 * placement: "bipole" -> drawn with \draw[color=lime] (-1,0) to[<token>, color=black, n=comp] (1,0);
 * placement: "node"   -> drawn with \node[<token>] (comp) at (0,0) {};
 */
const SYMBOL_SPECS = [
  // ================= GROUNDS & TERMINALS =================
  {
    id: "ground", name: "Ground", nameEs: "Masa", category: "grounds", placement: "node", prefix: "GND",
    tikzAmerican: "ground", keywords: ["ground", "gnd", "masa", "tierra", "reference"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "rground", name: "Reference Ground", nameEs: "Masa de referencia", category: "grounds", placement: "node", prefix: "GND",
    tikzAmerican: "rground", keywords: ["rground", "reference", "ground", "masa"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "sground", name: "Signal Ground", nameEs: "Masa de señal", category: "grounds", placement: "node", prefix: "GND",
    tikzAmerican: "sground", keywords: ["sground", "signal", "ground", "analog", "masa"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "cground", name: "Chassis Ground", nameEs: "Masa de chasis", category: "grounds", placement: "node", prefix: "GND",
    tikzAmerican: "cground", keywords: ["cground", "chassis", "frame", "chasis"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "eground", name: "Earth Ground", nameEs: "Tierra (IEC)", category: "grounds", placement: "node", prefix: "GND",
    tikzAmerican: "eground", keywords: ["eground", "earth", "iec", "tierra"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "tlground", name: "Tailless Ground", nameEs: "Masa sin patilla", category: "grounds", placement: "node", prefix: "GND",
    tikzAmerican: "tlground", keywords: ["tlground", "tailless", "ground", "compact"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "nground", name: "Noiseless Ground", nameEs: "Masa limpia", category: "grounds", placement: "node", prefix: "GND",
    tikzAmerican: "nground", keywords: ["nground", "noiseless", "clean", "ground"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "vcc", name: "VCC Supply", nameEs: "Alimentación VCC", category: "grounds", placement: "node", prefix: "VCC",
    tikzAmerican: "vcc", keywords: ["vcc", "vdd", "supply", "rail", "power", "alimentacion"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: -1 }],
  },
  {
    id: "vee", name: "VEE Supply", nameEs: "Alimentación VEE", category: "grounds", placement: "node", prefix: "VEE",
    tikzAmerican: "vee", keywords: ["vee", "vss", "negative", "supply", "rail"],
    anchors: [{ id: "in", tikz: "", label: "Terminal", dx: 0, dy: 1 }],
  },
  {
    id: "antenna", name: "Antenna", nameEs: "Antena", category: "grounds", placement: "node", prefix: "ANT",
    tikzAmerican: "antenna", keywords: ["antenna", "rf", "wireless", "antena"],
    anchors: [{ id: "in", tikz: "", label: "Feed", dx: 0, dy: -1 }],
  },
  {
    id: "txantenna", name: "TX Antenna", nameEs: "Antena emisora", category: "grounds", placement: "node", prefix: "ANT",
    tikzAmerican: "txantenna", keywords: ["txantenna", "transmit", "antenna", "rf"],
    anchors: [{ id: "in", tikz: "", label: "Feed", dx: 0, dy: -1 }],
  },
  {
    id: "rxantenna", name: "RX Antenna", nameEs: "Antena receptora", category: "grounds", placement: "node", prefix: "ANT",
    tikzAmerican: "rxantenna", keywords: ["rxantenna", "receive", "antenna", "rf"],
    anchors: [{ id: "in", tikz: "", label: "Feed", dx: 0, dy: -1 }],
  },
  {
    id: "bareantenna", name: "Bare Antenna", nameEs: "Antena simple", category: "grounds", placement: "node", prefix: "ANT",
    tikzAmerican: "bareantenna", keywords: ["bareantenna", "dipole", "antenna"],
    anchors: [{ id: "in", tikz: "", label: "Feed", dx: 0, dy: -1 }],
  },
  {
    id: "dinantenna", name: "DIN Antenna", nameEs: "Antena DIN", category: "grounds", placement: "node", prefix: "ANT",
    tikzAmerican: "dinantenna", keywords: ["dinantenna", "din", "antenna"],
    anchors: [{ id: "in", tikz: "", label: "Feed", dx: 0, dy: -1 }],
  },
  {
    id: "ocirc", name: "Open Terminal", nameEs: "Terminal abierto", category: "grounds", placement: "node", prefix: "P",
    tikzAmerican: "ocirc", keywords: ["ocirc", "port", "terminal", "open", "borna"],
    anchors: [{ id: "in", tikz: "", label: "Port", dx: 1, dy: 0 }],
  },
  {
    id: "circ", name: "Closed Terminal", nameEs: "Nodo cerrado", category: "grounds", placement: "node", prefix: "N",
    tikzAmerican: "circ", keywords: ["circ", "dot", "node", "junction", "nodo"],
    anchors: [{ id: "in", tikz: "", label: "Node", dx: 1, dy: 0 }],
  },
  {
    id: "inputarrow", name: "Input Arrow", nameEs: "Flecha de entrada", category: "grounds", placement: "node", prefix: "IN",
    tikzAmerican: "inputarrow", keywords: ["input", "arrow", "port", "entrada"],
    anchors: [{ id: "in", tikz: "", label: "Tip", dx: 1, dy: 0 }],
  },

  // ================= RESISTORS =================
  {
    id: "resistor", name: "Resistor", nameEs: "Resistencia", category: "resistors", placement: "bipole", prefix: "R",
    tikzAmerican: "R", tikzEuropean: "R", dualStyle: true,
    keywords: ["resistor", "r", "ohm", "resistencia", "impedance"],
  },
  {
    id: "var_resistor", name: "Variable Resistor", nameEs: "Resistencia variable", category: "resistors", placement: "bipole", prefix: "R",
    tikzAmerican: "vR", tikzEuropean: "vR", dualStyle: true,
    keywords: ["variable", "resistor", "vr", "rheostat", "reostato"],
  },
  {
    id: "potentiometer", name: "Potentiometer", nameEs: "Potenciómetro", category: "resistors", placement: "bipole", prefix: "RV",
    tikzAmerican: "pR", tikzEuropean: "pR", dualStyle: true,
    extraAnchors: [{ id: "wiper", tikz: "wiper", label: "Wiper", dx: 0, dy: 1 }],
    keywords: ["potentiometer", "pot", "pr", "trimmer", "potenciometro"],
  },
  {
    id: "photoresistor", name: "Photoresistor (LDR)", nameEs: "Fotorresistencia (LDR)", category: "resistors", placement: "bipole", prefix: "LDR",
    tikzAmerican: "phR", tikzEuropean: "phR", dualStyle: true,
    keywords: ["photoresistor", "ldr", "light", "sensor", "fotorresistencia"],
  },
  {
    id: "thermistor", name: "Thermistor", nameEs: "Termistor", category: "resistors", placement: "bipole", prefix: "TH",
    tikzAmerican: "thR", tikzEuropean: "thR", dualStyle: true,
    keywords: ["thermistor", "temperature", "sensor", "termistor"],
  },
  {
    id: "thermistor_ntc", name: "NTC Thermistor", nameEs: "Termistor NTC", category: "resistors", placement: "bipole", prefix: "NTC",
    tikzAmerican: "thRn", tikzEuropean: "thRn", dualStyle: true,
    keywords: ["ntc", "thermistor", "temperature"],
  },
  {
    id: "thermistor_ptc", name: "PTC Thermistor", nameEs: "Termistor PTC", category: "resistors", placement: "bipole", prefix: "PTC",
    tikzAmerican: "thRp", tikzEuropean: "thRp", dualStyle: true,
    keywords: ["ptc", "thermistor", "temperature"],
  },
  {
    id: "varistor", name: "Varistor (MOV)", nameEs: "Varistor", category: "resistors", placement: "bipole", prefix: "RV",
    tikzAmerican: "varistor",
    keywords: ["varistor", "mov", "vdr", "protection"],
  },
  {
    id: "memristor", name: "Memristor", nameEs: "Memristor", category: "resistors", placement: "bipole", prefix: "M",
    tikzAmerican: "Mr",
    keywords: ["memristor", "mr", "nonlinear"],
  },
  {
    id: "generic", name: "Generic Impedance", nameEs: "Impedancia genérica", category: "resistors", placement: "bipole", prefix: "Z",
    tikzAmerican: "generic",
    keywords: ["generic", "impedance", "load", "z", "bloque", "carga"],
  },

  // ================= CAPACITORS =================
  {
    id: "capacitor", name: "Capacitor", nameEs: "Condensador", category: "capacitors", placement: "bipole", prefix: "C",
    tikzAmerican: "C",
    keywords: ["capacitor", "cap", "c", "condensador", "farad"],
  },
  {
    id: "polar_capacitor", name: "Electrolytic Capacitor", nameEs: "Condensador electrolítico", category: "capacitors", placement: "bipole", prefix: "C",
    tikzAmerican: "eC",
    keywords: ["electrolytic", "polarized", "capacitor", "ec", "electrolitico"],
  },
  {
    id: "curved_capacitor", name: "Curved Capacitor", nameEs: "Condensador curvo", category: "capacitors", placement: "bipole", prefix: "C",
    tikzAmerican: "cC",
    keywords: ["curved", "polarized", "capacitor", "cc"],
  },
  {
    id: "var_capacitor", name: "Variable Capacitor", nameEs: "Condensador variable", category: "capacitors", placement: "bipole", prefix: "C",
    tikzAmerican: "vC",
    keywords: ["variable", "trimmer", "capacitor", "vc"],
  },
  {
    id: "piezoelectric", name: "Crystal / Piezoelectric", nameEs: "Cristal / Piezoeléctrico", category: "capacitors", placement: "bipole", prefix: "Y",
    tikzAmerican: "PZ",
    keywords: ["crystal", "xtal", "piezo", "quartz", "oscillator", "cristal"],
  },
  {
    id: "ferro_capacitor", name: "Ferroelectric Capacitor", nameEs: "Condensador ferroeléctrico", category: "capacitors", placement: "bipole", prefix: "C",
    tikzAmerican: "feC",
    keywords: ["ferroelectric", "fec", "capacitor"],
  },
  {
    id: "cap_sensor", name: "Capacitive Sensor", nameEs: "Sensor capacitivo", category: "capacitors", placement: "bipole", prefix: "CS",
    tikzAmerican: "sC",
    keywords: ["sensor", "capacitive", "sc"],
  },
  {
    id: "cpe", name: "Constant Phase Element", nameEs: "Elemento de fase constante", category: "capacitors", placement: "bipole", prefix: "CPE",
    tikzAmerican: "cpe",
    keywords: ["cpe", "electrochemistry", "impedance"],
  },

  // ================= INDUCTORS =================
  {
    id: "inductor", name: "Inductor", nameEs: "Bobina / Inductor", category: "inductors", placement: "bipole", prefix: "L",
    tikzAmerican: "L", tikzEuropean: "L", dualStyle: true,
    keywords: ["inductor", "coil", "l", "henry", "bobina"],
  },
  {
    id: "cute_inductor", name: "Cute Inductor", nameEs: "Bobina helicoidal", category: "inductors", placement: "bipole", prefix: "L",
    tikzAmerican: "cute inductor",
    keywords: ["cute", "inductor", "coil", "loop", "bobina"],
  },
  {
    id: "var_inductor", name: "Variable Inductor", nameEs: "Inductor variable", category: "inductors", placement: "bipole", prefix: "L",
    tikzAmerican: "vL", tikzEuropean: "vL", dualStyle: true,
    keywords: ["variable", "inductor", "vl"],
  },
  {
    id: "choke", name: "Choke (Iron Core)", nameEs: "Inductor con núcleo", category: "inductors", placement: "bipole", prefix: "L",
    tikzAmerican: "cute choke",
    keywords: ["choke", "core", "iron", "inductor", "nucleo"],
  },
  {
    id: "multiwire", name: "Bus / Multiwire", nameEs: "Bus / Multicircuito", category: "inductors", placement: "bipole", prefix: "BUS",
    tikzAmerican: "multiwire",
    keywords: ["bus", "multiwire", "bundle", "wire", "cables"],
  },

  // ================= DIODES =================
  {
    id: "diode", name: "Diode", nameEs: "Diodo", category: "diodes", placement: "bipole", prefix: "D",
    tikzAmerican: "D",
    keywords: ["diode", "d", "rectifier", "diodo"],
  },
  {
    id: "full_diode", name: "Filled Diode", nameEs: "Diodo relleno", category: "diodes", placement: "bipole", prefix: "D",
    tikzAmerican: "D*",
    keywords: ["diode", "filled", "solid", "diodo"],
  },
  {
    id: "zener", name: "Zener Diode", nameEs: "Diodo Zener", category: "diodes", placement: "bipole", prefix: "DZ",
    tikzAmerican: "zD",
    keywords: ["zener", "diode", "regulator", "zd"],
  },
  {
    id: "schottky", name: "Schottky Diode", nameEs: "Diodo Schottky", category: "diodes", placement: "bipole", prefix: "DS",
    tikzAmerican: "sD",
    keywords: ["schottky", "fast", "diode", "sd"],
  },
  {
    id: "led", name: "LED", nameEs: "LED", category: "diodes", placement: "bipole", prefix: "LED",
    tikzAmerican: "leD",
    keywords: ["led", "light", "emitting", "diode"],
  },
  {
    id: "photodiode", name: "Photodiode", nameEs: "Fotodiodo", category: "diodes", placement: "bipole", prefix: "PD",
    tikzAmerican: "pD",
    keywords: ["photodiode", "optical", "sensor", "fotodiodo"],
  },
  {
    id: "laser_diode", name: "Laser Diode", nameEs: "Diodo láser", category: "diodes", placement: "bipole", prefix: "LD",
    tikzAmerican: "lasD",
    keywords: ["laser", "diode", "optical", "fiber"],
  },
  {
    id: "tunnel_diode", name: "Tunnel Diode", nameEs: "Diodo túnel", category: "diodes", placement: "bipole", prefix: "DT",
    tikzAmerican: "tD",
    keywords: ["tunnel", "esaki", "diode", "td"],
  },
  {
    id: "varactor", name: "Varactor / Varicap", nameEs: "Varactor / Varicap", category: "diodes", placement: "bipole", prefix: "DV",
    tikzAmerican: "VCo",
    keywords: ["varactor", "varicap", "tuning", "diode"],
  },
  {
    id: "tvs_diode", name: "Bidirectional TVS", nameEs: "Diodo TVS bidireccional", category: "diodes", placement: "bipole", prefix: "TVS",
    tikzAmerican: "biD",
    keywords: ["tvs", "esd", "bidirectional", "diode", "protection"],
  },
  {
    id: "thyristor", name: "Thyristor (SCR)", nameEs: "Tiristor (SCR)", category: "diodes", placement: "bipole", prefix: "SCR",
    tikzAmerican: "Ty",
    extraAnchors: [{ id: "G", tikz: "G", label: "Gate", dx: 0.5, dy: -1 }],
    keywords: ["thyristor", "scr", "power", "tiristor"],
  },
  {
    id: "triac", name: "TRIAC", nameEs: "TRIAC", category: "diodes", placement: "bipole", prefix: "TR",
    tikzAmerican: "Tr",
    extraAnchors: [{ id: "G", tikz: "G", label: "Gate", dx: 0.5, dy: -1 }],
    keywords: ["triac", "ac", "power", "dimmer"],
  },
  {
    id: "full_schottky", name: "Filled Schottky Diode", nameEs: "Diodo Schottky relleno", category: "diodes", placement: "bipole", prefix: "DS",
    tikzAmerican: "sD*",
    keywords: ["schottky", "filled", "diode", "fast"],
  },

  // ================= SOURCES =================
  {
    id: "vsource", name: "DC Voltage Source", nameEs: "Fuente de tensión DC", category: "sources", placement: "bipole", prefix: "V",
    tikzAmerican: "vsource", tikzEuropean: "vsource", dualStyle: true,
    keywords: ["voltage", "source", "dc", "vsource", "fuente", "tension"],
  },
  {
    id: "isource", name: "DC Current Source", nameEs: "Fuente de corriente DC", category: "sources", placement: "bipole", prefix: "I",
    tikzAmerican: "isource", tikzEuropean: "isource", dualStyle: true,
    keywords: ["current", "source", "dc", "isource", "corriente"],
  },
  {
    id: "svsource", name: "AC Sinusoidal Voltage", nameEs: "Fuente senoidal AC", category: "sources", placement: "bipole", prefix: "V",
    tikzAmerican: "sV", tikzEuropean: "sV", dualStyle: true,
    keywords: ["ac", "sine", "sinusoidal", "voltage", "sv", "alterna"],
  },
  {
    id: "sisource", name: "AC Sinusoidal Current", nameEs: "Corriente senoidal AC", category: "sources", placement: "bipole", prefix: "I",
    tikzAmerican: "sI", tikzEuropean: "sI", dualStyle: true,
    keywords: ["ac", "sine", "current", "si"],
  },
  {
    id: "cvsource", name: "Controlled Voltage Source", nameEs: "Fuente controlada de tensión", category: "sources", placement: "bipole", prefix: "E",
    tikzAmerican: "cV", tikzEuropean: "cV", dualStyle: true,
    keywords: ["controlled", "dependent", "vcvs", "ccvs", "voltage", "cv"],
  },
  {
    id: "cisource", name: "Controlled Current Source", nameEs: "Fuente controlada de corriente", category: "sources", placement: "bipole", prefix: "G",
    tikzAmerican: "cI", tikzEuropean: "cI", dualStyle: true,
    keywords: ["controlled", "dependent", "vccs", "cccs", "current", "ci"],
  },
  {
    id: "battery", name: "Battery (Multi-Cell)", nameEs: "Batería", category: "sources", placement: "bipole", prefix: "BT",
    tikzAmerican: "battery",
    keywords: ["battery", "cell", "dc", "bateria", "pila"],
  },
  {
    id: "battery1", name: "Single Cell Battery", nameEs: "Pila (1 celda)", category: "sources", placement: "bipole", prefix: "BT",
    tikzAmerican: "battery1",
    keywords: ["battery", "cell", "single", "pila"],
  },
  {
    id: "sqvsource", name: "Pulse / Square Source", nameEs: "Fuente cuadrada / pulsos", category: "sources", placement: "bipole", prefix: "V",
    tikzAmerican: "sqV",
    keywords: ["square", "pulse", "clock", "pwm", "sqv", "cuadrada"],
  },
  {
    id: "tvsource", name: "Triangle Wave Source", nameEs: "Fuente triangular", category: "sources", placement: "bipole", prefix: "V",
    tikzAmerican: "tV",
    keywords: ["triangle", "ramp", "wave", "tv"],
  },
  {
    id: "nvsource", name: "Noise Source", nameEs: "Fuente de ruido", category: "sources", placement: "bipole", prefix: "Vn",
    tikzAmerican: "nV",
    keywords: ["noise", "thermal", "nv", "ruido"],
  },
  {
    id: "pvsource", name: "Solar / PV Cell", nameEs: "Célula fotovoltaica", category: "sources", placement: "bipole", prefix: "PV",
    tikzAmerican: "pvsource",
    keywords: ["solar", "photovoltaic", "pv", "panel"],
  },

  // ================= TRANSISTORS =================
  {
    id: "nmos", name: "NMOS Transistor", nameEs: "Transistor NMOS", category: "transistors", placement: "node", prefix: "M",
    tikzAmerican: "nmos",
    keywords: ["nmos", "mosfet", "fet", "transistor", "cmos", "ic"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: 1 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: -1 },
      { id: "bulk", tikz: "bulk", label: "Bulk", dx: 1, dy: 0 },
    ],
    options: [
      { key: "bulk", label: "Bulk", type: "boolean", defaultValue: false, tikzOption: "bulk" },
      { key: "solderdot", label: "Solder dot", type: "boolean", defaultValue: false, tikzOption: "solderdot" },
      { key: "emptycircle", label: "Empty gate circle", type: "boolean", defaultValue: false, tikzOption: "emptycircle" },
    ],
  },
  {
    id: "pmos", name: "PMOS Transistor", nameEs: "Transistor PMOS", category: "transistors", placement: "node", prefix: "M",
    tikzAmerican: "pmos",
    keywords: ["pmos", "mosfet", "fet", "transistor", "cmos", "ic"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: 1 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: -1 },
      { id: "bulk", tikz: "bulk", label: "Bulk", dx: 1, dy: 0 },
    ],
    options: [
      { key: "bulk", label: "Bulk", type: "boolean", defaultValue: false, tikzOption: "bulk" },
      { key: "solderdot", label: "Solder dot", type: "boolean", defaultValue: false, tikzOption: "solderdot" },
      { key: "nocircle", label: "No gate circle", type: "boolean", defaultValue: false, tikzOption: "nocircle" },
    ],
  },
  {
    id: "nfet", name: "N-Channel MOSFET", nameEs: "MOSFET canal N", category: "transistors", placement: "node", prefix: "M",
    tikzAmerican: "nfet",
    keywords: ["nfet", "mosfet", "power", "n-channel", "transistor"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: 1 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: -1 },
      { id: "bulk", tikz: "bulk", label: "Bulk", dx: 1, dy: 0 },
    ],
    options: [
      { key: "bodydiode", label: "Body diode", type: "boolean", defaultValue: false, tikzOption: "bodydiode" },
      { key: "solderdot", label: "Solder dot", type: "boolean", defaultValue: false, tikzOption: "solderdot" },
    ],
  },
  {
    id: "pfet", name: "P-Channel MOSFET", nameEs: "MOSFET canal P", category: "transistors", placement: "node", prefix: "M",
    tikzAmerican: "pfet",
    keywords: ["pfet", "mosfet", "power", "p-channel", "transistor"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: 1 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: -1 },
      { id: "bulk", tikz: "bulk", label: "Bulk", dx: 1, dy: 0 },
    ],
    options: [
      { key: "bodydiode", label: "Body diode", type: "boolean", defaultValue: false, tikzOption: "bodydiode" },
      { key: "solderdot", label: "Solder dot", type: "boolean", defaultValue: false, tikzOption: "solderdot" },
    ],
  },
  {
    id: "nfetd", name: "Depletion N-MOSFET", nameEs: "MOSFET N empobrecimiento", category: "transistors", placement: "node", prefix: "M",
    tikzAmerican: "nfetd",
    keywords: ["nfetd", "depletion", "mosfet"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: 1 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: -1 },
      { id: "bulk", tikz: "bulk", label: "Bulk", dx: 1, dy: 0 },
    ],
  },
  {
    id: "pfetd", name: "Depletion P-MOSFET", nameEs: "MOSFET P empobrecimiento", category: "transistors", placement: "node", prefix: "M",
    tikzAmerican: "pfetd",
    keywords: ["pfetd", "depletion", "mosfet"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: 1 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: -1 },
      { id: "bulk", tikz: "bulk", label: "Bulk", dx: 1, dy: 0 },
    ],
  },
  {
    id: "npn", name: "NPN BJT", nameEs: "Transistor NPN", category: "transistors", placement: "node", prefix: "Q",
    tikzAmerican: "npn",
    keywords: ["npn", "bjt", "bipolar", "transistor"],
    anchors: [
      { id: "B", tikz: "B", label: "Base", dx: -1, dy: 0 },
      { id: "C", tikz: "C", label: "Collector", dx: 0, dy: 1 },
      { id: "E", tikz: "E", label: "Emitter", dx: 0, dy: -1 },
    ],
    options: [
      { key: "solderdot", label: "Solder dot", type: "boolean", defaultValue: false, tikzOption: "solderdot" },
      { key: "photo", label: "Phototransistor", type: "boolean", defaultValue: false, tikzOption: "photo" },
    ],
  },
  {
    id: "pnp", name: "PNP BJT", nameEs: "Transistor PNP", category: "transistors", placement: "node", prefix: "Q",
    tikzAmerican: "pnp",
    keywords: ["pnp", "bjt", "bipolar", "transistor"],
    anchors: [
      { id: "B", tikz: "B", label: "Base", dx: -1, dy: 0 },
      { id: "E", tikz: "E", label: "Emitter", dx: 0, dy: 1 },
      { id: "C", tikz: "C", label: "Collector", dx: 0, dy: -1 },
    ],
    options: [
      { key: "solderdot", label: "Solder dot", type: "boolean", defaultValue: false, tikzOption: "solderdot" },
    ],
  },
  {
    id: "njfet", name: "N-JFET", nameEs: "JFET canal N", category: "transistors", placement: "node", prefix: "J",
    tikzAmerican: "njfet",
    keywords: ["njfet", "jfet", "fet", "transistor"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: 1 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: -1 },
    ],
  },
  {
    id: "pjfet", name: "P-JFET", nameEs: "JFET canal P", category: "transistors", placement: "node", prefix: "J",
    tikzAmerican: "pjfet",
    keywords: ["pjfet", "jfet", "fet", "transistor"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: 1 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: -1 },
    ],
  },
  {
    id: "nigbt", name: "N-IGBT", nameEs: "IGBT canal N", category: "transistors", placement: "node", prefix: "Q",
    tikzAmerican: "nigbt",
    keywords: ["nigbt", "igbt", "power", "inverter"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "C", tikz: "C", label: "Collector", dx: 0, dy: 1 },
      { id: "E", tikz: "E", label: "Emitter", dx: 0, dy: -1 },
    ],
    options: [
      { key: "bodydiode", label: "Body diode", type: "boolean", defaultValue: false, tikzOption: "bodydiode" },
    ],
  },
  {
    id: "pigbt", name: "P-IGBT", nameEs: "IGBT canal P", category: "transistors", placement: "node", prefix: "Q",
    tikzAmerican: "pigbt",
    keywords: ["pigbt", "igbt", "power"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "E", tikz: "E", label: "Emitter", dx: 0, dy: 1 },
      { id: "C", tikz: "C", label: "Collector", dx: 0, dy: -1 },
    ],
  },
  {
    id: "hemt", name: "HEMT (GaN / GaAs)", nameEs: "HEMT (GaN / RF)", category: "transistors", placement: "node", prefix: "M",
    tikzAmerican: "hemt",
    keywords: ["hemt", "gan", "gaas", "rf", "microwave", "transistor"],
    anchors: [
      { id: "G", tikz: "G", label: "Gate", dx: -1, dy: 0 },
      { id: "D", tikz: "D", label: "Drain", dx: 0, dy: 1 },
      { id: "S", tikz: "S", label: "Source", dx: 0, dy: -1 },
    ],
  },

  // ================= AMPLIFIERS & ANALOG =================
  {
    id: "op_amp", name: "Op-Amp (- up)", nameEs: "Amplificador operacional (- arriba)", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "op amp",
    keywords: ["opamp", "op amp", "operational", "amplifier", "opan", "operacional"],
    anchors: [
      { id: "-", tikz: "-", label: "Inverting (-)", dx: -1, dy: 0 },
      { id: "+", tikz: "+", label: "Non-inverting (+)", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Output", dx: 1, dy: 0 },
      { id: "up", tikz: "up", label: "V+", dx: 0, dy: 1 },
      { id: "down", tikz: "down", label: "V-", dx: 0, dy: -1 },
    ],
  },
  {
    id: "op_amp_pos_up", name: "Op-Amp (+ up)", nameEs: "Amplificador operacional (+ arriba)", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "op amp, noinv input up",
    keywords: ["opamp", "op amp", "noninverting", "positive", "up", "operacional"],
    anchors: [
      { id: "+", tikz: "+", label: "Non-inverting (+)", dx: -1, dy: 0 },
      { id: "-", tikz: "-", label: "Inverting (-)", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Output", dx: 1, dy: 0 },
      { id: "up", tikz: "up", label: "V+", dx: 0, dy: 1 },
      { id: "down", tikz: "down", label: "V-", dx: 0, dy: -1 },
    ],
  },
  {
    id: "fd_op_amp", name: "Fully Differential Op-Amp", nameEs: "Op-Amp totalmente diferencial", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "fd op amp",
    keywords: ["differential", "fd", "opamp", "ic", "analog"],
    anchors: [
      { id: "-", tikz: "-", label: "In-", dx: -1, dy: 0 },
      { id: "+", tikz: "+", label: "In+", dx: -1, dy: 0 },
      { id: "out +", tikz: "out +", label: "Out+", dx: 1, dy: 0 },
      { id: "out -", tikz: "out -", label: "Out-", dx: 1, dy: 0 },
      { id: "up", tikz: "up", label: "V+", dx: 0, dy: 1 },
      { id: "down", tikz: "down", label: "V-", dx: 0, dy: -1 },
    ],
  },
  {
    id: "inst_amp", name: "Instrumentation Amp", nameEs: "Amplificador de instrumentación", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "inst amp",
    keywords: ["instrumentation", "inamp", "ina", "amplifier", "sensor"],
    anchors: [
      { id: "-", tikz: "-", label: "In-", dx: -1, dy: 0 },
      { id: "+", tikz: "+", label: "In+", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
      { id: "up", tikz: "up", label: "V+", dx: 0, dy: 1 },
      { id: "down", tikz: "down", label: "V-", dx: 0, dy: -1 },
    ],
  },
  {
    id: "gm_amp", name: "OTA (gm Amplifier)", nameEs: "OTA (transconductancia)", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "gm amp",
    keywords: ["ota", "gm", "transconductance", "analog", "ic"],
    anchors: [
      { id: "-", tikz: "-", label: "In-", dx: -1, dy: 0 },
      { id: "+", tikz: "+", label: "In+", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "plain_amp", name: "Plain Amplifier", nameEs: "Amplificador simple", category: "amplifiers", placement: "node", prefix: "A",
    tikzAmerican: "plain amp",
    keywords: ["amp", "plain", "triangle", "gain", "amplificador"],
    anchors: [
      { id: "-", tikz: "-", label: "In-", dx: -1, dy: 0 },
      { id: "+", tikz: "+", label: "In+", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "buffer_amp", name: "Buffer / Follower", nameEs: "Buffer / Seguidor", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "buffer",
    keywords: ["buffer", "follower", "driver", "amp"],
    anchors: [
      { id: "in", tikz: "in", label: "In", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "schmitt", name: "Schmitt Trigger", nameEs: "Disparador Schmitt", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "schmitt",
    keywords: ["schmitt", "hysteresis", "comparator", "trigger"],
    anchors: [
      { id: "in", tikz: "in", label: "In", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "inv_schmitt", name: "Inverting Schmitt", nameEs: "Schmitt inversor", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "invschmitt",
    keywords: ["schmitt", "inverting", "hysteresis"],
    anchors: [
      { id: "in", tikz: "in", label: "In", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "adder", name: "Summing Junction", nameEs: "Sumador", category: "amplifiers", placement: "node", prefix: "SUM",
    tikzAmerican: "adder",
    keywords: ["adder", "sum", "control", "feedback", "sumador"],
    anchors: [
      { id: "west", tikz: "west", label: "Left", dx: -1, dy: 0 },
      { id: "east", tikz: "east", label: "Right", dx: 1, dy: 0 },
      { id: "north", tikz: "north", label: "Top", dx: 0, dy: 1 },
      { id: "south", tikz: "south", label: "Bottom", dx: 0, dy: -1 },
    ],
  },
  {
    id: "mixer", name: "Mixer", nameEs: "Mezclador", category: "amplifiers", placement: "node", prefix: "MX",
    tikzAmerican: "mixer",
    keywords: ["mixer", "rf", "multiply", "heterodyne", "mezclador"],
    anchors: [
      { id: "west", tikz: "west", label: "RF", dx: -1, dy: 0 },
      { id: "east", tikz: "east", label: "IF", dx: 1, dy: 0 },
      { id: "north", tikz: "north", label: "LO+", dx: 0, dy: 1 },
      { id: "south", tikz: "south", label: "LO-", dx: 0, dy: -1 },
    ],
  },
  {
    id: "en_amp", name: "Enable Op-Amp", nameEs: "Op-Amp con Enable", category: "amplifiers", placement: "node", prefix: "U",
    tikzAmerican: "en amp",
    keywords: ["enable", "opamp", "amp", "shutdown", "analog"],
    anchors: [
      { id: "-", tikz: "-", label: "In-", dx: -1, dy: 0 },
      { id: "+", tikz: "+", label: "In+", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
      { id: "up", tikz: "up", label: "EN+", dx: 0, dy: 1 },
      { id: "down", tikz: "down", label: "EN-", dx: 0, dy: -1 },
    ],
  },

  // ================= LOGIC GATES & DIGITAL =================
  {
    id: "and_port", name: "AND Gate", nameEs: "Puerta AND", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "and port", tikzEuropean: "and port", dualStyle: true,
    keywords: ["and", "gate", "logic", "digital", "puerta"],
    anchors: [
      { id: "in 1", tikz: "in 1", label: "In 1", dx: -1, dy: 0 },
      { id: "in 2", tikz: "in 2", label: "In 2", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "nand_port", name: "NAND Gate", nameEs: "Puerta NAND", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "nand port", tikzEuropean: "nand port", dualStyle: true,
    keywords: ["nand", "gate", "logic", "digital"],
    anchors: [
      { id: "in 1", tikz: "in 1", label: "In 1", dx: -1, dy: 0 },
      { id: "in 2", tikz: "in 2", label: "In 2", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "or_port", name: "OR Gate", nameEs: "Puerta OR", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "or port", tikzEuropean: "or port", dualStyle: true,
    keywords: ["or", "gate", "logic", "digital"],
    anchors: [
      { id: "in 1", tikz: "in 1", label: "In 1", dx: -1, dy: 0 },
      { id: "in 2", tikz: "in 2", label: "In 2", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "nor_port", name: "NOR Gate", nameEs: "Puerta NOR", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "nor port", tikzEuropean: "nor port", dualStyle: true,
    keywords: ["nor", "gate", "logic", "digital"],
    anchors: [
      { id: "in 1", tikz: "in 1", label: "In 1", dx: -1, dy: 0 },
      { id: "in 2", tikz: "in 2", label: "In 2", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "xor_port", name: "XOR Gate", nameEs: "Puerta XOR", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "xor port", tikzEuropean: "xor port", dualStyle: true,
    keywords: ["xor", "exclusive", "gate", "logic"],
    anchors: [
      { id: "in 1", tikz: "in 1", label: "In 1", dx: -1, dy: 0 },
      { id: "in 2", tikz: "in 2", label: "In 2", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "xnor_port", name: "XNOR Gate", nameEs: "Puerta XNOR", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "xnor port", tikzEuropean: "xnor port", dualStyle: true,
    keywords: ["xnor", "gate", "logic"],
    anchors: [
      { id: "in 1", tikz: "in 1", label: "In 1", dx: -1, dy: 0 },
      { id: "in 2", tikz: "in 2", label: "In 2", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "not_port", name: "NOT / Inverter", nameEs: "Inversor (NOT)", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "not port", tikzEuropean: "not port", dualStyle: true,
    keywords: ["not", "inverter", "gate", "logic", "inversor"],
    anchors: [
      { id: "in", tikz: "in", label: "In", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "buffer_port", name: "Digital Buffer", nameEs: "Buffer digital", category: "logic", placement: "node", prefix: "G",
    tikzAmerican: "buffer port", tikzEuropean: "buffer port", dualStyle: true,
    keywords: ["buffer", "digital", "gate", "logic"],
    anchors: [
      { id: "in", tikz: "in", label: "In", dx: -1, dy: 0 },
      { id: "out", tikz: "out", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "ff_d", name: "D Flip-Flop", nameEs: "Biestable D", category: "logic", placement: "node", prefix: "FF",
    tikzAmerican: "flipflop D",
    keywords: ["flipflop", "dff", "register", "latch", "biestable", "digital"],
    anchors: [
      { id: "pin 1", tikz: "pin 1", label: "D", dx: -1, dy: 0 },
      { id: "pin 3", tikz: "pin 3", label: "CLK", dx: -1, dy: 0 },
      { id: "pin 6", tikz: "pin 6", label: "Q", dx: 1, dy: 0 },
      { id: "pin 4", tikz: "pin 4", label: "Qbar", dx: 1, dy: 0 },
      { id: "up", tikz: "up", label: "SET", dx: 0, dy: 1 },
      { id: "down", tikz: "down", label: "RST", dx: 0, dy: -1 },
    ],
  },
  {
    id: "ff_sr", name: "SR Flip-Flop", nameEs: "Biestable SR", category: "logic", placement: "node", prefix: "FF",
    tikzAmerican: "flipflop SR",
    keywords: ["flipflop", "sr", "latch", "biestable"],
    anchors: [
      { id: "pin 1", tikz: "pin 1", label: "S", dx: -1, dy: 0 },
      { id: "pin 3", tikz: "pin 3", label: "R", dx: -1, dy: 0 },
      { id: "pin 6", tikz: "pin 6", label: "Q", dx: 1, dy: 0 },
      { id: "pin 4", tikz: "pin 4", label: "Qbar", dx: 1, dy: 0 },
    ],
  },
  {
    id: "ff_jk", name: "JK Flip-Flop", nameEs: "Biestable JK", category: "logic", placement: "node", prefix: "FF",
    tikzAmerican: "flipflop JK",
    keywords: ["flipflop", "jk", "counter", "biestable"],
    anchors: [
      { id: "pin 1", tikz: "pin 1", label: "J", dx: -1, dy: 0 },
      { id: "pin 2", tikz: "pin 2", label: "CLK", dx: -1, dy: 0 },
      { id: "pin 3", tikz: "pin 3", label: "K", dx: -1, dy: 0 },
      { id: "pin 6", tikz: "pin 6", label: "Q", dx: 1, dy: 0 },
      { id: "pin 4", tikz: "pin 4", label: "Qbar", dx: 1, dy: 0 },
    ],
  },
  {
    id: "mux2", name: "2:1 Multiplexer", nameEs: "Multiplexor 2:1", category: "logic", placement: "node", prefix: "MUX",
    tikzAmerican: "muxdemux, muxdemux def={Lh=3, NL=2, Rh=1.5, NR=1, NB=1, NT=0, w=1.6}",
    keywords: ["mux", "multiplexer", "selector", "digital"],
    anchors: [
      { id: "lpin 1", tikz: "lpin 1", label: "In 0", dx: -1, dy: 0 },
      { id: "lpin 2", tikz: "lpin 2", label: "In 1", dx: -1, dy: 0 },
      { id: "rpin 1", tikz: "rpin 1", label: "Out", dx: 1, dy: 0 },
      { id: "bpin 1", tikz: "bpin 1", label: "Sel", dx: 0, dy: -1 },
    ],
  },

  // ================= SWITCHES & PROTECTION =================
  {
    id: "spst_open", name: "SPST Switch (Open)", nameEs: "Interruptor abierto", category: "switches", placement: "bipole", prefix: "S",
    tikzAmerican: "nos",
    keywords: ["switch", "spst", "open", "nos", "interruptor"],
  },
  {
    id: "spst_closed", name: "SPST Switch (Closed)", nameEs: "Interruptor cerrado", category: "switches", placement: "bipole", prefix: "S",
    tikzAmerican: "ncs",
    keywords: ["switch", "spst", "closed", "ncs", "interruptor"],
  },
  {
    id: "closing_switch", name: "Closing Switch", nameEs: "Interruptor al cierre", category: "switches", placement: "bipole", prefix: "S",
    tikzAmerican: "closing switch",
    keywords: ["closing", "switch", "transient", "t=0"],
  },
  {
    id: "opening_switch", name: "Opening Switch", nameEs: "Interruptor a apertura", category: "switches", placement: "bipole", prefix: "S",
    tikzAmerican: "opening switch",
    keywords: ["opening", "switch", "transient"],
  },
  {
    id: "push_button", name: "Push Button", nameEs: "Pulsador", category: "switches", placement: "bipole", prefix: "PB",
    tikzAmerican: "push button",
    keywords: ["button", "push", "momentary", "pulsador"],
  },
  {
    id: "spdt", name: "SPDT Switch", nameEs: "Conmutador SPDT", category: "switches", placement: "node", prefix: "SW",
    tikzAmerican: "spdt",
    keywords: ["spdt", "switch", "toggle", "conmutador"],
    anchors: [
      { id: "in", tikz: "in", label: "Common", dx: -1, dy: 0 },
      { id: "out 1", tikz: "out 1", label: "Throw 1", dx: 1, dy: 0 },
      { id: "out 2", tikz: "out 2", label: "Throw 2", dx: 1, dy: 0 },
    ],
  },
  {
    id: "fuse", name: "Fuse", nameEs: "Fusible", category: "switches", placement: "bipole", prefix: "F",
    tikzAmerican: "fuse",
    keywords: ["fuse", "protection", "fusible"],
  },
  {
    id: "afuse", name: "Asymmetric Fuse", nameEs: "Fusible asimétrico", category: "switches", placement: "bipole", prefix: "F",
    tikzAmerican: "afuse",
    keywords: ["afuse", "fuse", "protection"],
  },
  {
    id: "ojumper", name: "Open Jumper", nameEs: "Puente abierto", category: "switches", placement: "bipole", prefix: "JP",
    tikzAmerican: "open jumper",
    keywords: ["jumper", "open", "bridge", "link", "puente"],
  },
  {
    id: "cjumper", name: "Closed Jumper", nameEs: "Puente cerrado", category: "switches", placement: "bipole", prefix: "JP",
    tikzAmerican: "closed jumper",
    keywords: ["jumper", "closed", "bridge", "link", "puente"],
  },
  {
    id: "osjumper", name: "Open Solder Jumper", nameEs: "Puente soldadura abierto", category: "switches", placement: "bipole", prefix: "SJ",
    tikzAmerican: "open solder jumper",
    keywords: ["solder", "jumper", "pcb", "open"],
  },
  {
    id: "csjumper", name: "Closed Solder Jumper", nameEs: "Puente soldadura cerrado", category: "switches", placement: "bipole", prefix: "SJ",
    tikzAmerican: "closed solder jumper",
    keywords: ["solder", "jumper", "pcb", "closed"],
  },

  // ================= METERS & TRANSDUCERS =================
  {
    id: "ammeter", name: "Ammeter", nameEs: "Amperímetro", category: "meters", placement: "bipole", prefix: "A",
    tikzAmerican: "ammeter",
    keywords: ["ammeter", "current", "meter", "amperimetro"],
  },
  {
    id: "voltmeter", name: "Voltmeter", nameEs: "Voltímetro", category: "meters", placement: "bipole", prefix: "V",
    tikzAmerican: "voltmeter",
    keywords: ["voltmeter", "voltage", "meter", "voltimetro"],
  },
  {
    id: "ohmmeter", name: "Ohmmeter", nameEs: "Óhmetro", category: "meters", placement: "bipole", prefix: "OHM",
    tikzAmerican: "ohmmeter",
    keywords: ["ohmmeter", "resistance", "meter", "ohmetro"],
  },
  {
    id: "oscope", name: "Oscilloscope", nameEs: "Osciloscopio", category: "meters", placement: "bipole", prefix: "OSC",
    tikzAmerican: "oscope",
    keywords: ["oscilloscope", "scope", "waveform", "osciloscopio"],
  },
  {
    id: "lamp", name: "Lamp", nameEs: "Lámpara", category: "meters", placement: "bipole", prefix: "LP",
    tikzAmerican: "lamp",
    keywords: ["lamp", "light", "indicator", "lampara"],
  },
  {
    id: "bulb", name: "Light Bulb", nameEs: "Bombilla", category: "meters", placement: "bipole", prefix: "LP",
    tikzAmerican: "bulb",
    keywords: ["bulb", "light", "bombilla"],
  },
  {
    id: "mic", name: "Microphone", nameEs: "Micrófono", category: "meters", placement: "bipole", prefix: "MK",
    tikzAmerican: "mic",
    keywords: ["microphone", "mic", "audio", "microfono"],
  },
  {
    id: "loudspeaker", name: "Loudspeaker", nameEs: "Altavoz", category: "meters", placement: "bipole", prefix: "SPK",
    tikzAmerican: "loudspeaker",
    keywords: ["speaker", "loudspeaker", "audio", "altavoz"],
  },
  {
    id: "motor", name: "DC Motor", nameEs: "Motor DC", category: "meters", placement: "node", prefix: "MOT",
    tikzAmerican: "elmech", nodeText: "M",
    keywords: ["motor", "dc", "actuator", "machine"],
    anchors: [
      { id: "left", tikz: "left", label: "Left", dx: -1, dy: 0 },
      { id: "right", tikz: "right", label: "Right", dx: 1, dy: 0 },
      { id: "top", tikz: "top", label: "Top", dx: 0, dy: 1 },
      { id: "bottom", tikz: "bottom", label: "Bottom", dx: 0, dy: -1 },
    ],
  },
  {
    id: "generator", name: "Generator", nameEs: "Generador", category: "meters", placement: "node", prefix: "GEN",
    tikzAmerican: "elmech", nodeText: "G",
    keywords: ["generator", "machine", "generador"],
    anchors: [
      { id: "left", tikz: "left", label: "Left", dx: -1, dy: 0 },
      { id: "right", tikz: "right", label: "Right", dx: 1, dy: 0 },
      { id: "top", tikz: "top", label: "Top", dx: 0, dy: 1 },
      { id: "bottom", tikz: "bottom", label: "Bottom", dx: 0, dy: -1 },
    ],
  },
  {
    id: "thermocouple", name: "Thermocouple", nameEs: "Termopar", category: "meters", placement: "bipole", prefix: "TC",
    tikzAmerican: "thermocouple",
    keywords: ["thermocouple", "temperature", "sensor", "termopar"],
  },

  // ================= TRANSFORMERS & COUPLED =================
  {
    id: "transformer", name: "Transformer", nameEs: "Transformador", category: "transformers", placement: "node", prefix: "T",
    tikzAmerican: "transformer",
    keywords: ["transformer", "coupled", "inductor", "transformador"],
    anchors: [
      { id: "A1", tikz: "A1", label: "Primary +", dx: -1, dy: 0 },
      { id: "A2", tikz: "A2", label: "Primary -", dx: -1, dy: 0 },
      { id: "B1", tikz: "B1", label: "Secondary +", dx: 1, dy: 0 },
      { id: "B2", tikz: "B2", label: "Secondary -", dx: 1, dy: 0 },
    ],
  },
  {
    id: "transformer_core", name: "Iron-Core Transformer", nameEs: "Transformador con núcleo", category: "transformers", placement: "node", prefix: "T",
    tikzAmerican: "transformer core",
    keywords: ["transformer", "core", "iron", "power", "transformador"],
    anchors: [
      { id: "A1", tikz: "A1", label: "Primary +", dx: -1, dy: 0 },
      { id: "A2", tikz: "A2", label: "Primary -", dx: -1, dy: 0 },
      { id: "B1", tikz: "B1", label: "Secondary +", dx: 1, dy: 0 },
      { id: "B2", tikz: "B2", label: "Secondary -", dx: 1, dy: 0 },
    ],
  },
  {
    id: "gyrator", name: "Gyrator", nameEs: "Girador", category: "transformers", placement: "node", prefix: "GY",
    tikzAmerican: "gyrator",
    keywords: ["gyrator", "two-port", "network", "girador"],
    anchors: [
      { id: "A1", tikz: "A1", label: "Port 1+", dx: -1, dy: 0 },
      { id: "A2", tikz: "A2", label: "Port 1-", dx: -1, dy: 0 },
      { id: "B1", tikz: "B1", label: "Port 2+", dx: 1, dy: 0 },
      { id: "B2", tikz: "B2", label: "Port 2-", dx: 1, dy: 0 },
    ],
  },
  {
    id: "tline", name: "Transmission Line", nameEs: "Línea de transmisión", category: "transformers", placement: "bipole", prefix: "TL",
    tikzAmerican: "tline",
    keywords: ["transmission", "line", "rf", "coax", "tline", "microstrip"],
  },

  // ================= RF, FILTERS & SIGNAL BLOCKS =================
  {
    id: "lowpass", name: "Low-Pass Filter", nameEs: "Filtro paso bajo", category: "rf", placement: "bipole", prefix: "LPF",
    tikzAmerican: "lowpass",
    keywords: ["lowpass", "lpf", "filter", "rf", "filtro", "bajo"],
  },
  {
    id: "highpass", name: "High-Pass Filter", nameEs: "Filtro paso alto", category: "rf", placement: "bipole", prefix: "HPF",
    tikzAmerican: "highpass",
    keywords: ["highpass", "hpf", "filter", "rf", "alto"],
  },
  {
    id: "bandpass", name: "Band-Pass Filter", nameEs: "Filtro paso banda", category: "rf", placement: "bipole", prefix: "BPF",
    tikzAmerican: "bandpass",
    keywords: ["bandpass", "bpf", "filter", "rf", "banda"],
  },
  {
    id: "bandstop", name: "Band-Stop Filter", nameEs: "Filtro rechaza banda", category: "rf", placement: "bipole", prefix: "BSF",
    tikzAmerican: "bandstop",
    keywords: ["bandstop", "notch", "filter", "rf"],
  },
  {
    id: "allpass", name: "All-Pass Filter", nameEs: "Filtro paso todo", category: "rf", placement: "bipole", prefix: "APF",
    tikzAmerican: "allpass",
    keywords: ["allpass", "phase", "filter", "rf"],
  },
  {
    id: "amp_block", name: "RF Amplifier Block", nameEs: "Bloque amplificador RF", category: "rf", placement: "bipole", prefix: "AMP",
    tikzAmerican: "amp",
    keywords: ["amp", "lna", "pa", "rf", "block", "amplificador"],
  },
  {
    id: "adc", name: "ADC Block", nameEs: "Conversor ADC", category: "rf", placement: "bipole", prefix: "ADC",
    tikzAmerican: "adc",
    keywords: ["adc", "converter", "analog", "digital", "dsp"],
  },
  {
    id: "dac", name: "DAC Block", nameEs: "Conversor DAC", category: "rf", placement: "bipole", prefix: "DAC",
    tikzAmerican: "dac",
    keywords: ["dac", "converter", "digital", "analog", "dsp"],
  },
  {
    id: "vco", name: "VCO Block", nameEs: "Oscilador VCO", category: "rf", placement: "bipole", prefix: "VCO",
    tikzAmerican: "vco",
    keywords: ["vco", "pll", "oscillator", "rf"],
  },
  {
    id: "oscillator", name: "Oscillator Block", nameEs: "Bloque oscilador", category: "rf", placement: "node", prefix: "OSC",
    tikzAmerican: "oscillator",
    keywords: ["oscillator", "clock", "rf", "oscilador"],
    anchors: [
      { id: "west", tikz: "west", label: "In", dx: -1, dy: 0 },
      { id: "east", tikz: "east", label: "Out", dx: 1, dy: 0 },
    ],
  },
  {
    id: "phaseshifter", name: "Phase Shifter", nameEs: "Desfasador", category: "rf", placement: "bipole", prefix: "PS",
    tikzAmerican: "phaseshifter",
    keywords: ["phase", "shifter", "rf", "microwave", "desfasador"],
  },
  {
    id: "piattenuator", name: "Pi Attenuator", nameEs: "Atenuador Pi", category: "rf", placement: "bipole", prefix: "ATT",
    tikzAmerican: "piattenuator",
    keywords: ["attenuator", "pi", "pad", "rf", "atenuador"],
  },
  {
    id: "tattenuator", name: "T Attenuator", nameEs: "Atenuador T", category: "rf", placement: "bipole", prefix: "ATT",
    tikzAmerican: "tattenuator",
    keywords: ["attenuator", "t", "pad", "rf", "atenuador"],
  },
  {
    id: "twoport", name: "Two-Port Block", nameEs: "Bloque cuadripolo", category: "rf", placement: "bipole", prefix: "H",
    tikzAmerican: "twoport",
    keywords: ["twoport", "block", "network", "system", "cuadripolo"],
  },
  {
    id: "circulator", name: "RF Circulator", nameEs: "Circulador RF", category: "rf", placement: "node", prefix: "CIRC",
    tikzAmerican: "circulator",
    keywords: ["circulator", "isolator", "rf", "microwave"],
    anchors: [
      { id: "left", tikz: "left", label: "Port 1", dx: -1, dy: 0 },
      { id: "right", tikz: "right", label: "Port 2", dx: 1, dy: 0 },
      { id: "up", tikz: "up", label: "Port 3", dx: 0, dy: 1 },
      { id: "down", tikz: "down", label: "Port 4", dx: 0, dy: -1 },
    ],
  },
  {
    id: "coupler", name: "Directional Coupler", nameEs: "Acoplador direccional", category: "rf", placement: "node", prefix: "CPL",
    tikzAmerican: "coupler",
    keywords: ["coupler", "directional", "rf", "microwave", "acoplador"],
    anchors: [
      { id: "left up", tikz: "left up", label: "In", dx: -1, dy: 0 },
      { id: "right up", tikz: "right up", label: "Through", dx: 1, dy: 0 },
      { id: "right down", tikz: "right down", label: "Isolated", dx: 1, dy: 0 },
      { id: "left down", tikz: "left down", label: "Coupled", dx: -1, dy: 0 },
    ],
  },
  {
    id: "splitter", name: "RF Power Splitter", nameEs: "Divisor RF", category: "rf", placement: "node", prefix: "SPL",
    tikzAmerican: "splitter",
    keywords: ["splitter", "wilkinson", "divider", "rf", "divisor"],
    anchors: [
      { id: "in", tikz: "in", label: "In", dx: -1, dy: 0 },
      { id: "out1", tikz: "out1", label: "Out 1", dx: 1, dy: 0 },
      { id: "out2", tikz: "out2", label: "Out 2", dx: 1, dy: 0 },
    ],
  },
];

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Apply a 2D affine matrix M = [a c e; b d f] (already composed with
 * origin subtraction and cm scaling) to every point of an SVG path.
 * Converts H/h/V/v into L/l so arbitrary rotations/reflections work cleanly.
 */
function transformPathMatrix(d, m) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return d;

  let i = 0;
  let cmd = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const out = [];
  const nextNum = () => parseFloat(tokens[i++]);
  const pt = (x, y) => [
    round4(m.a * x + m.c * y + m.e),
    round4(m.b * x + m.d * y + m.f),
  ];
  const vec = (dx, dy) => [
    round4(m.a * dx + m.c * dy),
    round4(m.b * dx + m.d * dy),
  ];

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    switch (cmd) {
      case "M": {
        cx = nextNum(); cy = nextNum(); sx = cx; sy = cy;
        out.push("M", ...pt(cx, cy));
        cmd = "L";
        break;
      }
      case "m": {
        const dx = nextNum(), dy = nextNum();
        cx += dx; cy += dy; sx = cx; sy = cy;
        out.push("M", ...pt(cx, cy));
        cmd = "l";
        break;
      }
      case "L":
      case "T": {
        cx = nextNum(); cy = nextNum();
        out.push(cmd, ...pt(cx, cy));
        break;
      }
      case "l":
      case "t": {
        const dx = nextNum(), dy = nextNum();
        cx += dx; cy += dy;
        out.push(cmd, ...vec(dx, dy));
        break;
      }
      case "H": {
        cx = nextNum();
        out.push("L", ...pt(cx, cy));
        break;
      }
      case "h": {
        const dx = nextNum();
        cx += dx;
        out.push("l", ...vec(dx, 0));
        break;
      }
      case "V": {
        cy = nextNum();
        out.push("L", ...pt(cx, cy));
        break;
      }
      case "v": {
        const dy = nextNum();
        cy += dy;
        out.push("l", ...vec(0, dy));
        break;
      }
      case "C": {
        const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x = nextNum(), y = nextNum();
        cx = x; cy = y;
        out.push("C", ...pt(x1, y1), ...pt(x2, y2), ...pt(x, y));
        break;
      }
      case "c": {
        const dx1 = nextNum(), dy1 = nextNum(), dx2 = nextNum(), dy2 = nextNum(), dx = nextNum(), dy = nextNum();
        cx += dx; cy += dy;
        out.push("c", ...vec(dx1, dy1), ...vec(dx2, dy2), ...vec(dx, dy));
        break;
      }
      case "S":
      case "Q": {
        const x1 = nextNum(), y1 = nextNum(), x = nextNum(), y = nextNum();
        cx = x; cy = y;
        out.push(cmd, ...pt(x1, y1), ...pt(x, y));
        break;
      }
      case "s":
      case "q": {
        const dx1 = nextNum(), dy1 = nextNum(), dx = nextNum(), dy = nextNum();
        cx += dx; cy += dy;
        out.push(cmd, ...vec(dx1, dy1), ...vec(dx, dy));
        break;
      }
      case "A": {
        const rx = nextNum(), ry = nextNum(), rot = nextNum(), large = nextNum(), sweep = nextNum(), x = nextNum(), y = nextNum();
        cx = x; cy = y;
        const sc = Math.hypot(m.a, m.b);
        out.push("A", round4(rx * sc), round4(ry * sc), rot, large, sweep, ...pt(x, y));
        break;
      }
      case "a": {
        const rx = nextNum(), ry = nextNum(), rot = nextNum(), large = nextNum(), sweep = nextNum(), dx = nextNum(), dy = nextNum();
        cx += dx; cy += dy;
        const sc = Math.hypot(m.a, m.b);
        out.push("a", round4(rx * sc), round4(ry * sc), rot, large, sweep, ...vec(dx, dy));
        break;
      }
      case "Z":
      case "z": {
        cx = sx; cy = sy;
        out.push("Z");
        break;
      }
      default:
        throw new Error(`Unsupported SVG path command: ${cmd}`);
    }
  }
  return out
    .map((t, idx) => {
      if (typeof t === "string") return t;
      const prev = out[idx - 1];
      return typeof prev === "string" ? String(t) : ` ${t}`;
    })
    .join("");
}

/**
 * Compute approximate bounding box of a normalized path string (in cm, y-down).
 */
function pathBBox(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return null;
  let i = 0;
  let cmd = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  const nextNum = () => parseFloat(tokens[i++]);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    switch (cmd) {
      case "M":
        cx = nextNum(); cy = nextNum(); sx = cx; sy = cy; include(cx, cy); cmd = "L"; break;
      case "m":
        cx += nextNum(); cy += nextNum(); sx = cx; sy = cy; include(cx, cy); cmd = "l"; break;
      case "L":
      case "T":
        cx = nextNum(); cy = nextNum(); include(cx, cy); break;
      case "l":
      case "t":
        cx += nextNum(); cy += nextNum(); include(cx, cy); break;
      case "H":
        cx = nextNum(); include(cx, cy); break;
      case "h":
        cx += nextNum(); include(cx, cy); break;
      case "V":
        cy = nextNum(); include(cx, cy); break;
      case "v":
        cy += nextNum(); include(cx, cy); break;
      case "C": {
        const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x = nextNum(), y = nextNum();
        include(x1, y1); include(x2, y2); include(x, y); cx = x; cy = y; break;
      }
      case "c": {
        const x1 = cx + nextNum(), y1 = cy + nextNum(), x2 = cx + nextNum(), y2 = cy + nextNum(), x = cx + nextNum(), y = cy + nextNum();
        include(x1, y1); include(x2, y2); include(x, y); cx = x; cy = y; break;
      }
      case "S":
      case "Q": {
        const x1 = nextNum(), y1 = nextNum(), x = nextNum(), y = nextNum();
        include(x1, y1); include(x, y); cx = x; cy = y; break;
      }
      case "s":
      case "q": {
        const x1 = cx + nextNum(), y1 = cy + nextNum(), x = cx + nextNum(), y = cy + nextNum();
        include(x1, y1); include(x, y); cx = x; cy = y; break;
      }
      case "A": {
        const rx = nextNum(), ry = nextNum();
        nextNum(); nextNum(); nextNum();
        const x = nextNum(), y = nextNum();
        include(x, y); include(cx - rx, cy - ry); include(cx + rx, cy + ry);
        cx = x; cy = y; break;
      }
      case "a": {
        const rx = nextNum(), ry = nextNum();
        nextNum(); nextNum(); nextNum();
        const x = cx + nextNum(), y = cy + nextNum();
        include(x, y); include(cx - rx, cy - ry); include(cx + rx, cy + ry);
        cx = x; cy = y; break;
      }
      case "Z":
      case "z":
        cx = sx; cy = sy; break;
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

function parseAttr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}=['"]([^'"]*)['"]`));
  return m ? m[1] : null;
}

function normalizeColor(col) {
  if (!col || col === "none") return "none";
  const lower = col.toLowerCase();
  if (lower === "#000" || lower === "#000000" || lower === "black") return "currentColor";
  if (lower === "#fff" || lower === "#ffffff" || lower === "white") return "var(--canvas-bg, #0b0b0c)";
  return col;
}

/**
 * Parse a single dvisvgm SVG page into normalized cm SVG elements + bodyHalfWidth.
 */
function parseDvisvgmPage(svgXml, isBipole) {
  // 1. Collect all <defs> definitions (<path>, <rect>, <circle>, and <use> aliases!)
  const defs = new Map();
  const defsBlock = svgXml.match(/<defs>([\s\S]*?)<\/defs>/)?.[1] ?? "";
  const defTagRegex = /<(path|rect|circle|use)\b[^>]*>/g;
  let dm;
  const defAliases = [];
  while ((dm = defTagRegex.exec(defsBlock)) !== null) {
    const tagName = dm[1];
    const tagStr = dm[0];
    const id = parseAttr(tagStr, "id");
    if (!id) continue;
    if (tagName === "path") {
      const d = parseAttr(tagStr, "d");
      if (d) defs.set(id, d);
    } else if (tagName === "rect") {
      const rx = parseFloat(parseAttr(tagStr, "x") || "0");
      const ry = parseFloat(parseAttr(tagStr, "y") || "0");
      const rw = parseFloat(parseAttr(tagStr, "width") || "0");
      const rh = parseFloat(parseAttr(tagStr, "height") || "0");
      defs.set(id, `M${rx} ${ry}H${rx + rw}V${ry + rh}H${rx}Z`);
    } else if (tagName === "use") {
      const target = (parseAttr(tagStr, "xlink:href") || parseAttr(tagStr, "href") || "").replace(/^#/, "");
      if (target) defAliases.push([id, target]);
    }
  }
  for (const [id, target] of defAliases) {
    if (defs.has(target)) defs.set(id, defs.get(target));
  }

  // 2. Locate <g id='pageN'> body
  const pageMatch = svgXml.match(/<g id=['"]page\d+['"]>([\s\S]*?)<\/g>\s*<\/svg>/);
  if (!pageMatch) {
    throw new Error("Could not find <g id='pageN'> in SVG output");
  }
  const pageBody = pageMatch[1];

  // 3. Find magenta fiducial path (-4,-4) -- (4,4)
  const fiducialMatch = pageBody.match(/<path[^>]*stroke=['"]#f0f['"][^>]*>/);
  if (!fiducialMatch) {
    throw new Error("Fiducial path (#f0f) missing from SVG page");
  }
  const fidD = parseAttr(fiducialMatch[0], "d");
  const fidNums = fidD.match(/[-+]?(?:\d+\.?\d*|\.\d+)/g).map(Number);
  // (-4,-4) -> (x1, y1), (4,4) -> (x2, y2). In SVG y-down, y1 > y2, x2 > x1.
  const [fx1, fy1, fx2, fy2] = fidNums;
  const originX = (fx1 + fx2) / 2;
  const originY = (fy1 + fy2) / 2;
  const unitsPerCm = (fx2 - fx1) / 8;
  const invScale = 1 / unitsPerCm;

  // 4. Parse lime lead path (if bipole) to get exact bodyHalfWidth
  let bodyHalfWidth;
  if (isBipole) {
    const leadMatch = pageBody.match(/<path[^>]*stroke=['"]#bfff00['"][^>]*>/);
    if (leadMatch) {
      const leadD = parseAttr(leadMatch[0], "d");
      // Usually: M xLeft y H xBodyLeft M xBodyRight y H xRight
      const xs = [];
      const tokens = leadD.match(/[MH]|[-+]?(?:\d+\.?\d*|\.\d+)/g) || [];
      for (let idx = 0; idx < tokens.length; idx++) {
        if (tokens[idx] === "M") {
          xs.push(parseFloat(tokens[idx + 1]));
          idx += 2;
        } else if (tokens[idx] === "H") {
          xs.push(parseFloat(tokens[idx + 1]));
          idx += 1;
        }
      }
      if (xs.length >= 4) {
        const bodyLeft = (xs[1] - originX) * invScale;
        const bodyRight = (xs[2] - originX) * invScale;
        bodyHalfWidth = round4(Math.max(Math.abs(bodyLeft), Math.abs(bodyRight)));
      }
    }
  }

  // 5. Walk top-level graphics inside pageBody (supporting simple <g transform='matrix(a b c d e f)'> wrappers for glyphs)
  const elements = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expandBBox = (bb) => {
    if (!bb) return;
    if (bb.minX < minX) minX = bb.minX;
    if (bb.minY < minY) minY = bb.minY;
    if (bb.maxX > maxX) maxX = bb.maxX;
    if (bb.maxY > maxY) maxY = bb.maxY;
  };

  // Strip fiducial & lime lead paths first
  const cleaned = pageBody
    .replace(/<path[^>]*stroke=['"]#f0f['"][^>]*\/>/g, "")
    .replace(/<path[^>]*stroke=['"]#bfff00['"][^>]*\/>/g, "");

  // Extract direct paths and <g transform='...'><use .../></g> or direct <use .../>
  // Parse sequentially with a stack for <g transform>
  const tagRegex = /<\/?g\b[^>]*>|<path\b[^>]*\/>|<use\b[^>]*\/>|<rect\b[^>]*\/>|<circle\b[^>]*\/>/g;
  const transformStack = [{ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }];
  let m;
  while ((m = tagRegex.exec(cleaned)) !== null) {
    const tag = m[0];
    if (tag.startsWith("</g")) {
      if (transformStack.length > 1) transformStack.pop();
      continue;
    }
    if (tag.startsWith("<g")) {
      const top = transformStack[transformStack.length - 1];
      const tr = parseAttr(tag, "transform");
      if (tr) {
        const mm = tr.match(/matrix\(([^)]+)\)/);
        if (mm) {
          const [a, b, c, d, e, f] = mm[1].trim().split(/[\s,]+/).map(Number);
          // Compose top * M
          transformStack.push({
            a: top.a * a + top.c * b,
            b: top.b * a + top.d * b,
            c: top.a * c + top.c * d,
            d: top.b * c + top.d * d,
            e: top.a * e + top.c * f + top.e,
            f: top.b * e + top.d * f + top.f,
          });
          continue;
        }
      }
      transformStack.push(top);
      continue;
    }

    const cur = transformStack[transformStack.length - 1];
    // Full matrix from raw element local coords -> normalized TikZ cm (SVG y-down, origin at 0,0)
    const toNormMatrix = (ox = 0, oy = 0) => ({
      a: cur.a * invScale,
      b: cur.b * invScale,
      c: cur.c * invScale,
      d: cur.d * invScale,
      e: (cur.a * ox + cur.c * oy + cur.e - originX) * invScale,
      f: (cur.b * ox + cur.d * oy + cur.f - originY) * invScale,
    });

    if (tag.startsWith("<path")) {
      const rawD = parseAttr(tag, "d");
      if (!rawD) continue;
      const stroke = normalizeColor(parseAttr(tag, "stroke") ?? "none");
      // SVG default fill is black when omitted!
      const fill = normalizeColor(parseAttr(tag, "fill") ?? "#000");
      const rawSw = parseAttr(tag, "stroke-width");
      const linecap = parseAttr(tag, "stroke-linecap");
      const linejoin = parseAttr(tag, "stroke-linejoin");
      const dasharray = parseAttr(tag, "stroke-dasharray");

      const normD = transformPathMatrix(rawD, toNormMatrix(0, 0));
      expandBBox(pathBBox(normD));

      const attrs = [`d="${normD}"`, `fill="${fill}"`];
      if (stroke !== "none") {
        attrs.push(`stroke="${stroke}"`);
        if (rawSw) {
          const sw = round4(parseFloat(rawSw) * Math.hypot(cur.a, cur.b) * invScale);
          attrs.push(`stroke-width="${sw}"`);
        }
        if (linecap) attrs.push(`stroke-linecap="${linecap}"`);
        if (linejoin) attrs.push(`stroke-linejoin="${linejoin}"`);
        if (dasharray) {
          const da = dasharray.split(/[\s,]+/).map((n) => round4(parseFloat(n) * invScale)).join(" ");
          attrs.push(`stroke-dasharray="${da}"`);
        }
      }
      elements.push(`<path ${attrs.join(" ")}/>`);
    } else if (tag.startsWith("<rect")) {
      const rx = parseFloat(parseAttr(tag, "x") || "0");
      const ry = parseFloat(parseAttr(tag, "y") || "0");
      const rw = parseFloat(parseAttr(tag, "width") || "0");
      const rh = parseFloat(parseAttr(tag, "height") || "0");
      const stroke = normalizeColor(parseAttr(tag, "stroke") ?? "none");
      const fill = normalizeColor(parseAttr(tag, "fill") ?? "#000");
      const rawD = `M${rx} ${ry}H${rx + rw}V${ry + rh}H${rx}Z`;
      const normD = transformPathMatrix(rawD, toNormMatrix(0, 0));
      expandBBox(pathBBox(normD));
      const attrs = [`d="${normD}"`, `fill="${fill}"`];
      if (stroke !== "none") {
        attrs.push(`stroke="${stroke}"`);
        const rawSw = parseAttr(tag, "stroke-width");
        if (rawSw) attrs.push(`stroke-width="${round4(parseFloat(rawSw) * invScale)}"`);
      }
      elements.push(`<path ${attrs.join(" ")}/>`);
    } else if (tag.startsWith("<use")) {
      const href = parseAttr(tag, "xlink:href") || parseAttr(tag, "href");
      const x = parseFloat(parseAttr(tag, "x") || "0");
      const y = parseFloat(parseAttr(tag, "y") || "0");
      if (!href) continue;
      const glyphD = defs.get(href.replace(/^#/, ""));
      if (!glyphD) {
        console.warn(`Warning: unresolved <use href="${href}"> defs=${defsBlock.slice(0, 300)}`);
        continue;
      }
      const fill = normalizeColor(parseAttr(tag, "fill") ?? "#000");
      const normD = transformPathMatrix(glyphD, toNormMatrix(x, y));
      expandBBox(pathBBox(normD));
      elements.push(`<path d="${normD}" fill="${fill}"/>`);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -0.6; minY = -0.5; maxX = 0.6; maxY = 0.5;
  }
  const pad = 0.08;
  const viewBox = [
    round4(minX - pad),
    round4(minY - pad),
    round4(maxX - minX + pad * 2),
    round4(maxY - minY + pad * 2),
  ];

  return {
    svg: elements.join(""),
    viewBox,
    bodyHalfWidth,
  };
}

function buildLatexDocument(jobs) {
  const header = `\\documentclass{article}
\\usepackage{xcolor}
\\usepackage[siunitx]{circuitikz}
\\pagestyle{empty}
\\makeatletter
\\newcommand{\\loganchor}[3]{%
  \\pgfpointanchor{#2}{#3}%
  \\typeout{ANCHOR:#1:#3:\\the\\pgf@x:\\the\\pgf@y}%
}
\\newcommand{\\lognodeorigin}[2]{%
  \\pgfpointanchor{#2}{center}%
  \\typeout{ANCHOR:#1:__origin:\\the\\pgf@x:\\the\\pgf@y}%
}
\\makeatother
\\begin{document}
`;

  const pages = jobs.map((job, idx) => {
    const styleOpt = job.standard === "european" ? "[european]" : "[american]";
    const lines = [
      `\\begin{tikzpicture}${styleOpt}`,
      `\\draw[color=magenta] (-4,-4) -- (4,4);`,
    ];
    if (job.placement === "bipole") {
      lines.push(`\\draw[color=lime] (-1,0) to[${job.token}, color=black, n=comp] (1,0);`);
      if (job.extraAnchors) {
        for (const a of job.extraAnchors) {
          lines.push(`\\loganchor{${job.key}}{comp}{${a.tikz}}`);
        }
      }
    } else {
      lines.push(`\\node[${job.token}] (comp) at (0,0) {${job.spec.nodeText || ""}};`);
      for (const a of job.anchors) {
        if (a.tikz) {
          lines.push(`\\loganchor{${job.key}}{comp}{${a.tikz}}`);
        }
      }
    }
    lines.push(`\\end{tikzpicture}`);
    if (idx < jobs.length - 1) lines.push(`\\newpage`);
    return lines.join("\n");
  });

  return header + pages.join("\n") + "\n\\end{document}\n";
}

function main() {
  // Build extraction job list (one page per symbol+style)
  const jobs = [];
  for (const spec of SYMBOL_SPECS) {
    jobs.push({
      key: `${spec.id}__american`,
      spec,
      standard: "american",
      placement: spec.placement,
      token: spec.tikzAmerican,
      anchors: spec.anchors || [],
      extraAnchors: spec.extraAnchors || [],
    });
    if (spec.dualStyle) {
      jobs.push({
        key: `${spec.id}__european`,
        spec,
        standard: "european",
        placement: spec.placement,
        token: spec.tikzEuropean || spec.tikzAmerican,
        anchors: spec.anchors || [],
        extraAnchors: spec.extraAnchors || [],
      });
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctikz-extract-"));
  const texPath = path.join(tmpDir, "symbols.tex");
  fs.writeFileSync(texPath, buildLatexDocument(jobs), "utf8");

  console.log(`Compiling ${jobs.length} authentic CircuiTikZ symbol variants via MiKTeX...`);
  const t0 = Date.now();
  let texOut = "";
  try {
    texOut = execFileSync(
      PDFLATEX,
      ["-interaction=nonstopmode", "-output-format=dvi", "symbols.tex"],
      { cwd: tmpDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
  } catch (err) {
    texOut = (err.stdout || "") + "\n" + (err.stderr || "");
    const errLines = texOut.split(/\r?\n/).filter((l) => l.startsWith("!") || l.includes("Error"));
    console.error("pdflatex reported errors:\n" + errLines.slice(0, 30).join("\n"));
    console.error(`Inspect ${texPath} and ${path.join(tmpDir, "symbols.log")}`);
    process.exit(1);
  }

  // Parse ANCHOR:key:tikzAnchor:xpt:ypt lines
  const extractedAnchors = new Map();
  for (const line of texOut.split(/\r?\n/)) {
    const m = line.match(/^ANCHOR:([^:]+):([^:]+):(-?[\d.]+)pt:(-?[\d.]+)pt$/);
    if (!m) continue;
    const [, key, anchorName, xpt, ypt] = m;
    if (!extractedAnchors.has(key)) extractedAnchors.set(key, new Map());
    extractedAnchors.get(key).set(anchorName, {
      x: round4(parseFloat(xpt) / PT_PER_CM),
      y: round4(parseFloat(ypt) / PT_PER_CM),
    });
  }

  console.log(`pdflatex done in ${Date.now() - t0} ms. Running dvisvgm...`);
  const t1 = Date.now();
  const dviOut = execFileSync(
    DVISVGM,
    ["--no-fonts", "--exact-bbox", `--page=1-${jobs.length}`, "--stdout", "symbols.dvi"],
    { cwd: tmpDir, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
  );
  console.log(`dvisvgm done in ${Date.now() - t1} ms.`);

  // Split concatenated XML docs
  const svgs = dviOut.split(/(?=<\?xml\s)/).filter((s) => s.includes("<svg"));
  if (svgs.length !== jobs.length) {
    throw new Error(`Expected ${jobs.length} SVG pages, got ${svgs.length}`);
  }

  const graphicsByKey = new Map();
  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    const parsed = parseDvisvgmPage(svgs[i], job.placement === "bipole");
    const anchorMap = extractedAnchors.get(job.key) || new Map();

    let pins = [];
    if (job.placement === "bipole") {
      pins = [
        { id: "a", tikzAnchor: "left", label: "Terminal A", x: -1, y: 0, dx: -1, dy: 0 },
        { id: "b", tikzAnchor: "right", label: "Terminal B", x: 1, y: 0, dx: 1, dy: 0 },
      ];
      for (const ea of job.extraAnchors) {
        const pt = anchorMap.get(ea.tikz);
        if (pt) {
          pins.push({ id: ea.id, tikzAnchor: ea.tikz, label: ea.label, x: pt.x, y: pt.y, dx: ea.dx, dy: ea.dy });
        }
      }
    } else {
      for (const a of job.anchors) {
        if (!a.tikz) {
          pins.push({ id: a.id, tikzAnchor: "", label: a.label, x: 0, y: 0, dx: a.dx, dy: a.dy });
        } else {
          const pt = anchorMap.get(a.tikz);
          if (!pt) {
            throw new Error(`Missing extracted anchor "${a.tikz}" for ${job.key}`);
          }
          pins.push({ id: a.id, tikzAnchor: a.tikz, label: a.label, x: pt.x, y: pt.y, dx: a.dx, dy: a.dy });
        }
      }
    }

    // Expand viewBox to comfortably include all pins too
    let [vx, vy, vw, vh] = parsed.viewBox;
    let vx2 = vx + vw;
    let vy2 = vy + vh;
    for (const p of pins) {
      const px = p.x;
      const py = -p.y; // SVG y-down
      if (px - 0.12 < vx) vx = round4(px - 0.12);
      if (px + 0.12 > vx2) vx2 = round4(px + 0.12);
      if (py - 0.12 < vy) vy = round4(py - 0.12);
      if (py + 0.12 > vy2) vy2 = round4(py + 0.12);
    }

    graphicsByKey.set(job.key, {
      svg: parsed.svg,
      viewBox: [vx, vy, round4(vx2 - vx), round4(vy2 - vy)],
      ...(parsed.bodyHalfWidth !== undefined ? { bodyHalfWidth: parsed.bodyHalfWidth } : {}),
      pins,
    });
  }

  // Assemble final SymbolDefinition[]
  const catalog = SYMBOL_SPECS.map((spec) => {
    const graphicAmerican = graphicsByKey.get(`${spec.id}__american`);
    const graphicEuropean = spec.dualStyle ? graphicsByKey.get(`${spec.id}__european`) : undefined;
    const def = {
      id: spec.id,
      name: spec.name,
      nameEs: spec.nameEs,
      category: spec.category,
      placement: spec.placement,
      prefix: spec.prefix,
      tikzAmerican: spec.tikzAmerican,
      ...(spec.tikzEuropean ? { tikzEuropean: spec.tikzEuropean } : {}),
      ...(spec.nodeText ? { nodeText: spec.nodeText } : {}),
      ...(spec.placement === "bipole" ? { defaultSpan: 2 } : {}),
      keywords: spec.keywords,
      ...(spec.options ? { options: spec.options } : {}),
      graphicAmerican,
      ...(graphicEuropean ? { graphicEuropean } : {}),
    };
    return def;
  });

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const headerComment = `// AUTO-GENERATED by tools/extract-symbols.mjs from LaTeX CircuiTikZ 1.8.2 (LPPL-1.3c).
// Do not edit by hand; run \`npm run extract:symbols\` to regenerate.
import type { SymbolDefinition } from "../types.js";

export const GENERATED_SYMBOLS: readonly SymbolDefinition[] = ${JSON.stringify(catalog, null, 2)} as const;
`;

  fs.writeFileSync(OUTPUT_FILE, headerComment, "utf8");
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`Wrote ${catalog.length} authentic symbols (${jobs.length} rendered variants) to ${OUTPUT_FILE}`);
}

main();

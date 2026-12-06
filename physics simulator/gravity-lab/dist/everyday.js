"use strict";

const { experiments, createExperiment } = EverydayPhysics;
const el = (id) => document.getElementById(id);
const stage = el("motion-stage");
const canvas = el("motion-canvas");
const context = canvas.getContext("2d");
const guide = el("motion-guide");
const timeline = el("motion-timeline");
const settings = Object.fromEntries(Object.entries(experiments).map(([key, problem]) => [key, [...problem.defaults]]));
const forceStyles = {
  weight: { color: "#c2a6ff", label: "Gravity" },
  normal: { color: "#69dbf1", label: "Normal" },
  friction: { color: "#ffbf76", label: "Friction" },
  push: { color: "#a6e681", label: "Push" },
  drag: { color: "#ffad83", label: "Air resistance" },
  net: { color: "#8af1cc", label: "Net" },
  parallel: { color: "#ffe2a5", label: "Along ramp" },
  perpendicular: { color: "#ffe2a5", label: "Into ramp" }
};

const playback = { key: "incline", time: 0, rate: 1, playing: false, model: null, frame: 0, lastFrame: 0 };
const view = { width: 0, height: 0, dpr: 1, scale: 1, origin: 0, floor: 0, forceScale: 1, boxSize: 28 };
let forceRows = new Map();

function number(value, places = 1) {
  return value.toLocaleString("en-US", { maximumFractionDigits: places, minimumFractionDigits: places });
}

function fieldValue(value, field, places = field.digits) {
  return number(value, places) + (field.unit === "°" ? "°" : field.unit ? " " + field.unit : "");
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function paintRange(input) {
  const progress = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.style.setProperty("--progress", progress * 100 + "%");
}

function syncField(input, caption, field) {
  const text = fieldValue(input.valueAsNumber, field);
  setText(caption, text);
  input.setAttribute("aria-valuetext", text);
  paintRange(input);
}

function setupFields() {
  const values = settings[playback.key];
  const problem = experiments[playback.key];
  const rows = problem.fields.map((field, index) => {
    const row = document.createElement("div");
    row.className = "field";
    const id = "motion-parameter-" + index;
    row.innerHTML = '<div class="field-header"><label></label><output></output></div>' +
      '<input type="range"><div class="range-limits" aria-hidden="true"><span></span><span></span></div>';
    const input = row.querySelector("input");
    const caption = row.querySelector("output");
    const label = row.querySelector("label");
    const limits = row.querySelectorAll(".range-limits span");
    label.htmlFor = input.id = id;
    caption.htmlFor.value = id;
    label.textContent = field.name;
    input.min = field.min;
    input.max = field.max;
    input.step = field.step;
    input.value = values[index];
    for (const [i, limit] of [field.min, field.max].entries()) {
      limits[i].textContent = fieldValue(limit, field, Number.isInteger(limit) ? 0 : field.digits);
    }
    syncField(input, caption, field);
    input.addEventListener("input", () => {
      values[index] = input.valueAsNumber;
      syncField(input, caption, field);
      restartModel();
    });
    return row;
  });
  el("motion-fields").replaceChildren(...rows);
}

function refreshProblem() {
  const problem = experiments[playback.key];
  for (const item of document.querySelectorAll("[data-problem]")) {
    const current = item.dataset.problem === playback.key;
    item.classList.toggle("active", current);
    item.setAttribute("aria-pressed", current);
  }
  setText(el("motion-title"), problem.name);
  setText(el("forces-title"), "Forces on the " + problem.object);
  setText(el("setup-note"), problem.description);
  el("components-label").hidden = playback.key !== "incline";
  canvas.setAttribute("aria-label", problem.name + ". The adjacent force list gives each force’s size and direction.");
  const tryThis = document.createElement("strong");
  tryThis.textContent = "Try this. ";
  el("motion-challenge").replaceChildren(tryThis, problem.challenge);
  setupFields();
  forceRows = new Map();
  el("force-list").replaceChildren();
  restartModel();
}

function restartModel() {
  setPlaying(false);
  playback.model = createExperiment(playback.key, settings[playback.key]);
  fitScene();
  seek(0);
}

function renderForces(forces) {
  const list = el("force-list");
  for (const force of forces) {
    if (!forceRows.has(force.key)) {
      const row = document.createElement("div");
      row.className = "force-row";
      row.dataset.force = force.key;
      row.innerHTML = '<dt><span class="force-swatch"></span><span class="force-name"></span></dt>' +
        '<dd class="force-size"></dd><dd class="force-direction"></dd>';
      row.querySelector(".force-name").textContent = force.name;
      list.append(row);
      forceRows.set(force.key, {
        amount: row.querySelector(".force-size"),
        direction: row.querySelector(".force-direction")
      });
    }
    const row = forceRows.get(force.key);
    setText(row.amount, number(force.magnitude, 1) + " N");
    setText(row.direction, force.direction);
  }
}

function reasonForMotion(frame) {
  const model = playback.model;
  const net = number(frame.net.magnitude);
  if (playback.key === "incline") {
    const pull = number(model.drive);
    if (model.drive <= 1e-9) return "On a flat ramp, the surface supports the box and gravity has no downhill pull.";
    if (frame.net.magnitude === 0) {
      return "Gravity pulls along the ramp with " + pull + " N. Static friction matches that pull, so the box stays still.";
    }
    return "Gravity pulls along the ramp with " + pull + " N. Sliding friction pushes back with " +
      number(model.resistance) + " N, leaving " + net + " N downhill.";
  }
  if (playback.key === "push") {
    if (model.drive === 0) return "The floor supports the box. With no horizontal push, it stays still.";
    if (frame.net.magnitude === 0) return "Static friction matches the " + number(model.drive) + " N push, so the box stays still.";
    return "Your " + number(model.drive) + " N push overcomes " + number(model.resistance) +
      " N of sliding friction, leaving " + net + " N to the right.";
  }
  if (playback.key === "toss") {
    return "Once the ball leaves your hand, gravity is the only force in this model. It slows the rise and speeds up the fall. Sideways speed stays constant.";
  }
  if (model.terminal === Infinity) return "With air resistance turned off, the object accelerates downward at 9.81 m/s² throughout the fall.";
  return "Air resistance grows as the object speeds up. Near " + number(model.terminal, 2) +
    " m/s, it almost balances gravity, so the object’s speed stops changing noticeably.";
}

function renderMeasurements(frame) {
  const inAir = playback.key === "toss" || playback.key === "drop";
  const balanced = frame.net.magnitude < 1e-8;
  const status = el("motion-status");
  setText(status, frame.status);
  status.classList.toggle("balanced", balanced);
  renderForces([...frame.forces, frame.net]);
  setText(el("motion-speed"), number(frame.speed, 2));
  setText(el("motion-acceleration"), number(frame.acceleration, 2));
  setText(el("motion-acceleration-note"), balanced ? "Forces balance" : frame.net.direction);
  setText(el("motion-distance-title"), inAir ? "Height" : "Distance traveled");
  setText(el("motion-distance"), number(inAir ? frame.y : frame.distance, 2));
  setText(el("motion-distance-note"), inAir ? "Above ground" : playback.key === "incline" ? "Along the ramp" : "Along the floor");
  setText(el("motion-explanation"), reasonForMotion(frame));
  const componentNote = el("component-note");
  componentNote.hidden = !showComponents();
  if (!componentNote.hidden) {
    const [along, into] = frame.components;
    setText(componentNote, "The dashed arrows show " + number(along.magnitude) + " N along the ramp and " +
      number(into.magnitude) + " N into it. Both are parts of gravity.");
  }
}

function seek(time) {
  playback.time = Math.max(0, Math.min(time, playback.model.duration));
  const frame = playback.model.sample(playback.time);
  timeline.value = Math.round(playback.time / playback.model.duration * 1000);
  const timeText = number(playback.time, 2) + " s";
  setText(el("motion-time"), timeText);
  timeline.setAttribute("aria-valuetext", timeText + " of " + number(playback.model.duration, 2) + " seconds");
  paintRange(timeline);
  renderMeasurements(frame);
  drawScene(frame);
}

function setPlaying(playing) {
  playback.playing = playing;
  cancelAnimationFrame(playback.frame);
  playback.lastFrame = 0;
  const label = playing ? "Pause" : "Play";
  setText(el("motion-play-text"), label);
  el("motion-play").setAttribute("aria-label", label);
  el("motion-play").title = label + " (Space)";
  el("motion-play-icon").setAttribute("href", playing ? "#e-pause" : "#e-play");
  if (playing) playback.frame = requestAnimationFrame(animate);
}

function animate(timestamp) {
  if (!playback.playing) return;
  const elapsed = playback.lastFrame ? Math.min(70, timestamp - playback.lastFrame) / 1000 : 0;
  playback.lastFrame = timestamp;
  seek(playback.time + playback.rate * elapsed);
  if (playback.time >= playback.model.duration) setPlaying(false);
  else playback.frame = requestAnimationFrame(animate);
}

function togglePlayback() {
  if (!playback.playing && playback.time >= playback.model.duration) seek(0);
  setPlaying(!playback.playing);
}

function showComponents() {
  return playback.key === "incline" && el("show-arrows").checked && el("show-components").checked;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function niceScale(value) {
  const power = 10 ** Math.floor(Math.log10(value));
  const norm = value / power;
  return (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * power;
}

function fitScene() {
  if (!view.width || !playback.model) return;
  const model = playback.model;
  const compact = view.width < 420;
  view.floor = view.height * 0.78;
  const width = Math.max(model.width, 0.01);
  const reserve = compact ? 100 : 152;
  const verticalMargin = compact ? 116 : 141;
  view.scale = Math.min((view.width - reserve) / width, (view.floor - verticalMargin) / Math.max(model.height, 0.7),
    compact ? 85 : 101);
  view.origin = (view.width - model.width * view.scale) / 2;
  view.boxSize = clamp(view.scale * 0.76, 20, compact ? 35 : 43);
  const lift = model.key === "toss" || model.key === "drop" ? 12 : view.boxSize / 2 * Math.cos(model.theta);
  const belowObject = view.height - view.floor + lift - 17;
  view.forceScale = Math.min(view.width * 0.245, view.height * 0.24, belowObject, 103) / model.forceMax;
  const distance = niceScale(64 / view.scale);
  el("motion-scale-line").style.width = view.scale * distance + "px";
  setText(el("motion-scale-label"), distance.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " m");
}

function screen(x, y) {
  return { x: view.origin + x * view.scale, y: view.floor - y * view.scale };
}

function strokeLine(x1, y1, x2, y2, color, width = 1) {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}

function drawBackdrop() {
  const { width, height, floor } = view;
  const backdrop = context.createRadialGradient(width * 0.55, height * 0.54, 0, width * 0.55, height * 0.54, width * 0.65);
  backdrop.addColorStop(0, "#152930");
  backdrop.addColorStop(1, "#0b151e");
  context.fillStyle = backdrop;
  context.fillRect(0, 0, width, height);

  const spacing = clamp(view.scale * niceScale(33 / view.scale), 16, 57);
  context.beginPath();
  for (let x = view.origin % spacing; x < width; x += spacing) {
    context.moveTo(x, 0);
    context.lineTo(x, floor);
  }
  for (let y = floor % spacing; y < floor; y += spacing) {
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.strokeStyle = "#789aa522";
  context.lineWidth = 1;
  context.stroke();
  context.fillStyle = "#101d25";
  context.fillRect(0, floor, width, height - floor);
  strokeLine(0, floor, width, floor, "#527580", 1.3);
  strokeLine(0, floor + 5, width, floor + 5, "#27424b");
  context.beginPath();
  for (let x = view.origin % spacing; x < width; x += spacing) {
    context.moveTo(x, floor);
    context.lineTo(x - 9, floor + 11);
  }
  context.strokeStyle = "#7293a044";
  context.stroke();
}

function textLabel(text, x, y, color, align = "left") {
  context.save();
  context.font = '600 12px -apple-system, "Segoe UI", sans-serif';
  context.textAlign = align;
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.lineWidth = 4;
  context.strokeStyle = "#102028";
  context.strokeText(text, x, y);
  context.fillStyle = color;
  context.fillText(text, x, y);
  context.restore();
}

function rampTriangle(base, end) {
  context.beginPath();
  context.moveTo(base.x, base.y);
  context.lineTo(end.x, end.y);
  context.lineTo(end.x, base.y);
  context.closePath();
}

function drawRamp(model) {
  const base = screen(0, 0);
  const end = screen(model.width, model.height);
  const fill = context.createLinearGradient(0, end.y, 0, base.y || 1);
  fill.addColorStop(0, "#376969");
  fill.addColorStop(1, "#1c353f");
  rampTriangle(base, end);
  context.fillStyle = fill;
  context.fill();
  context.save();
  rampTriangle(base, end);
  context.clip();
  context.beginPath();
  for (let x = base.x - 12; x < end.x + model.height * view.scale; x += 16) {
    context.moveTo(x, end.y);
    context.lineTo(x - (base.y - end.y) * 0.72, base.y);
  }
  context.strokeStyle = "#83bab21a";
  context.stroke();
  context.restore();

  strokeLine(end.x, end.y, end.x, base.y, "#426969", 1.5);
  strokeLine(base.x, base.y, end.x, end.y, "#294c55", 7);
  strokeLine(base.x, base.y - 1, end.x, end.y - 1, "#86bdb0", 2.5);
  if (model.theta > 0.015) {
    const radius = Math.min(48, (end.x - base.x) * 0.48);
    context.beginPath();
    context.arc(base.x, base.y, radius, -model.theta, 0);
    context.strokeStyle = "#f5cc92a0";
    context.lineWidth = 1.3;
    context.stroke();
    textLabel(Math.round(model.theta * 180 / Math.PI) + "°", base.x + radius + 5,
      base.y - Math.max(13, radius * Math.sin(model.theta / 2)), "#ffe1ae");
  } else {
    textLabel("0°", base.x + 12, base.y + 20, "#ffe1ae");
  }
}

function drawRoute(model) {
  if (model.key === "incline") return;
  const begin = model.sample(0);
  const end = model.sample(model.duration);
  const offset = model.key === "toss" ? 12 : model.key === "drop" ? 13 : view.boxSize / 2;
  context.beginPath();
  const start = screen(begin.x, begin.y);
  context.moveTo(start.x, start.y - offset);
  for (let i = 1; i <= 65; i++) {
    const point = model.sample(model.duration * i / 65);
    const pos = screen(point.x, point.y);
    context.lineTo(pos.x, pos.y - offset);
  }
  context.setLineDash([5, 6]);
  context.strokeStyle = "#79b8b384";
  context.lineWidth = 1.35;
  context.stroke();
  context.setLineDash([]);
  const marker = screen(model.key === "push" ? model.width : end.x, 0);
  strokeLine(marker.x, marker.y - 6, marker.x, marker.y + 7, "#a3d9ca", 1.5);
}

function drawObject(frame) {
  const model = playback.model;
  const { x, y } = screen(frame.x, frame.y);
  const tilt = model.key === "incline" ? model.theta : 0;
  const size = model.key === "drop" ? 26 : model.key === "toss" ? 24 : view.boxSize;
  const origin = { x: x - Math.sin(tilt) * size / 2, y: y - Math.cos(tilt) * size / 2 };
  context.save();
  context.translate(origin.x, origin.y);
  context.rotate(-tilt);
  context.shadowColor = "#000b";
  context.shadowBlur = 9;
  const fill = context.createLinearGradient(0, -size / 2, 0, size / 2);
  fill.addColorStop(0, "#f9dec0");
  fill.addColorStop(1, "#b0815f");
  context.fillStyle = fill;
  context.strokeStyle = "#ffe1a9";
  context.lineWidth = 1.5;
  context.beginPath();
  if (model.key === "toss") context.arc(0, 0, size / 2, 0, 2 * Math.PI);
  else context.roundRect(-size / 2, -size / 2, size, size, Math.min(5, size / 8));
  context.fill();
  context.stroke();
  context.shadowBlur = 0;

  if (model.key === "toss") {
    context.beginPath();
    context.arc(-3, -1, size / 2.6, -Math.PI * 0.63, Math.PI * 0.57);
    context.strokeStyle = "#71523d";
    context.lineWidth = 1.3;
    context.stroke();
  } else {
    const shortest = model.mass.toLocaleString("en-US", { maximumFractionDigits: 2 });
    context.fillStyle = "#302318";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = '700 ' + (size < 29 ? 8 : 10) + 'px -apple-system, "Segoe UI", sans-serif';
    context.fillText(shortest + " kg", 0, 0, size - 3);
  }
  context.restore();
  return origin;
}

function drawForce(origin, force) {
  const size = force.magnitude * view.forceScale;
  if (size < 2.5) return null;
  const style = forceStyles[force.key];
  const x = force.x / force.magnitude;
  const y = -force.y / force.magnitude;
  const derived = force.key === "net" || force.key === "parallel" || force.key === "perpendicular";
  const offset = force.key === "net" ? 15 : 0;
  const start = { x: origin.x - y * offset, y: origin.y + x * offset };
  const tip = { x: start.x + size * x, y: start.y + size * y };
  const head = clamp(size * 0.38, 4, 9);
  context.save();
  context.lineCap = "round";
  context.setLineDash(derived ? [4, 4] : []);
  const shaftX = tip.x - x * head * 0.44;
  const shaftY = tip.y - y * head * 0.44;
  strokeLine(start.x, start.y, shaftX, shaftY, "#10191ca8", derived ? 3 : 3.6);
  strokeLine(start.x, start.y, shaftX, shaftY, style.color, derived ? 1.5 : 2.1);
  context.setLineDash([]);
  context.beginPath();
  context.moveTo(tip.x, tip.y);
  context.lineTo(tip.x - x * head - y * head * 0.52, tip.y - y * head + x * head * 0.52);
  context.lineTo(tip.x - x * head + y * head * 0.52, tip.y - y * head - x * head * 0.52);
  context.closePath();
  context.fillStyle = style.color;
  context.fill();
  context.strokeStyle = "#10191caa";
  context.lineWidth = 0.8;
  context.stroke();
  context.restore();
  return { x: tip.x + x * 8, y: tip.y + y * 10, label: style.label, color: style.color,
    placement: x < -0.24 ? "left" : x > 0.24 ? "right" : "center" };
}

function drawForceLabels(labels) {
  const used = [];
  context.font = '600 12px -apple-system, "Segoe UI", sans-serif';
  for (const label of labels.filter(Boolean)) {
    const width = context.measureText(label.label).width;
    const left = label.placement === "left" ? label.x - width : label.placement === "center" ? label.x - width / 2 : label.x;
    const x = clamp(left, 6, view.width - width - 6);
    let y = clamp(label.y, 58, view.height - 18);
    for (const prev of used) {
      if (x + width + 7 < prev.x || x > prev.x + prev.width + 7 || Math.abs(prev.y - y) > 14) continue;
      y = y + 15 > view.height - 18 ? y - 15 : y + 15;
    }
    used.push({ x, y, width });
    textLabel(label.label, x, y, label.color);
  }
}

function drawScene(frame) {
  if (!view.width) return;
  context.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  drawBackdrop();
  if (playback.key === "incline") drawRamp(playback.model);
  else drawRoute(playback.model);
  const origin = drawObject(frame);
  if (!el("show-arrows").checked) return;

  const labels = [];
  if (showComponents()) {
    for (const component of frame.components) labels.push(drawForce(origin, component));
  }
  for (const force of frame.forces) labels.push(drawForce(origin, force));
  labels.push(drawForce(origin, frame.net));
  context.fillStyle = "#fff4e4";
  context.beginPath();
  context.arc(origin.x, origin.y, 2.3, 0, Math.PI * 2);
  context.fill();
  drawForceLabels(labels);
}

function resizeCanvas() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  view.width = width;
  view.height = height;
  view.dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * view.dpr);
  canvas.height = Math.round(height * view.dpr);
  fitScene();
  drawScene(playback.model.sample(playback.time));
}

for (const button of document.querySelectorAll("[data-problem]")) {
  button.addEventListener("click", () => {
    if (playback.key === button.dataset.problem) return;
    playback.key = button.dataset.problem;
    refreshProblem();
  });
}

el("reset-problem").addEventListener("click", () => {
  const values = settings[playback.key];
  const problem = experiments[playback.key];
  for (const [index, value] of problem.defaults.entries()) {
    values[index] = value;
    const input = el("motion-parameter-" + index);
    input.value = value;
    syncField(input, input.closest(".field").querySelector("output"), problem.fields[index]);
  }
  restartModel();
});

el("motion-play").addEventListener("click", togglePlayback);
el("motion-restart").addEventListener("click", () => {
  setPlaying(false);
  seek(0);
});
el("motion-step").addEventListener("click", () => {
  setPlaying(false);
  seek(playback.time + Math.min(0.05, playback.model.duration / 40));
});
el("motion-rate").addEventListener("change", (event) => {
  playback.rate = Number(event.currentTarget.value);
});
timeline.addEventListener("input", () => {
  setPlaying(false);
  seek(playback.model.duration * timeline.valueAsNumber / 1000);
});

function updateDiagram() {
  el("show-components").disabled = !el("show-arrows").checked;
  seek(playback.time);
}

el("show-arrows").addEventListener("change", updateDiagram);
el("show-components").addEventListener("change", updateDiagram);
el("open-motion-guide").addEventListener("click", () => guide.showModal());
guide.addEventListener("click", (event) => {
  if (event.target !== guide) return;
  const rect = guide.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) guide.close();
});

document.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat || guide.open || event.target.closest("button, input, select, a, textarea")) return;
  event.preventDefault();
  togglePlayback();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && playback.playing) setPlaying(false);
});
refreshProblem();
resizeCanvas();
new ResizeObserver(resizeCanvas).observe(stage);

"use strict";

const { experiments, simulate, sample } = GravityPhysics;
const byId = (id) => document.getElementById(id);
const plot = byId("plot");
const canvas = byId("orbit-canvas");
const ctx = canvas.getContext("2d");
const staticLayer = document.createElement("canvas");
const staticContext = staticLayer.getContext("2d");
const timeline = byId("timeline");
const guide = byId("guide");
const colours = { newton: "#65d7ee", einstein: "#b198ff" };
const paths = ["newton", "einstein"];
const blackHole = new Image();
blackHole.addEventListener("load", () => redrawPlot());
blackHole.src = "black-hole.png";

const state = {
  experiment: "orbit",
  mode: "compare",
  parameters: Object.fromEntries(Object.entries(experiments).map(([key, entry]) => [key, [...entry.defaults]])),
  time: 0,
  rate: 1,
  playing: false,
  grid: true,
  zoom: 1,
  simulation: null
};

const camera = { width: 0, height: 0, pxRatio: 1, scale: 1, x: 0, y: 0, tilt: 0.65, rotation: -0.19 };
let lastFrame = 0;
let frame = 0;
let pendingCalculation = 0;

function formatNumber(value, digits = 0) {
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fieldText(value, field) {
  return formatNumber(value, field.digits) + (field.unit === "°" ? "°" : " " + field.unit);
}

function formatDistance(distance) {
  if (distance >= 1e6) return [formatNumber(distance / 1e6, 2), "M km"];
  return [formatNumber(distance, distance < 100 ? 1 : 0), "km"];
}

function formatTime(seconds) {
  if (state.experiment === "mercury") return formatNumber(seconds / 86400, 1) + " days";
  return formatNumber(seconds * 1000, 2) + " ms";
}

function updateRange(input) {
  const progress = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.style.setProperty("--progress", 100 * progress + "%");
}

function setupFields() {
  const values = state.parameters[state.experiment];
  const fieldNodes = experiments[state.experiment].fields.map((field, index) => {
    const row = document.createElement("div");
    row.className = "field";
    const id = "parameter-" + index;
    row.innerHTML =
      '<div class="field-header"><label for="' + id + '"></label><output for="' + id + '"></output></div>' +
      '<input type="range" id="' + id + '"><div class="range-limits" aria-hidden="true"><span></span><span></span></div>';
    const input = row.querySelector("input");
    const output = row.querySelector("output");
    const limits = row.querySelectorAll(".range-limits span");
    row.querySelector("label").textContent = field.label;
    input.min = field.min;
    input.max = field.max;
    input.step = field.step;
    input.value = values[index];
    limits[0].textContent = compactLimit(field.min, field);
    limits[1].textContent = compactLimit(field.max, field);
    const update = () => {
      const valueText = fieldText(input.valueAsNumber, field);
      output.textContent = valueText;
      input.setAttribute("aria-valuetext", valueText);
      updateRange(input);
    };
    update();
    input.addEventListener("input", () => {
      values[index] = input.valueAsNumber;
      update();
      setPlaying(false);
      cancelAnimationFrame(pendingCalculation);
      pendingCalculation = requestAnimationFrame(() => {
        pendingCalculation = 0;
        recalculate(0);
      });
    });
    return row;
  });
  byId("parameters-fields").replaceChildren(...fieldNodes);
}

function compactLimit(value, field) {
  if (value >= 1e6) return formatNumber(value / 1e6) + "M km";
  const digits = field.unit === "c" ? 2 : Number.isInteger(value) ? 0 : 1;
  return fieldText(value, { ...field, digits });
}

function visible(track) {
  return state.mode === "compare" || state.mode === track;
}

function refreshExperiment() {
  const experiment = experiments[state.experiment];
  const light = state.experiment === "light";
  for (const button of document.querySelectorAll("[data-experiment]")) {
    const selected = button.dataset.experiment === state.experiment;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", selected);
  }
  byId("view-title").textContent = light ? "Light path visualization" : "Orbit visualization";
  byId("view-subtitle").textContent = light ? "An angled view of the light paths" : "An angled view of the orbital plane";
  byId("newton-label").textContent = light ? "Newtonian approximation" : "Newtonian";
  byId("notice-copy").textContent = experiment.insight;
  byId("metric-effect-title").textContent = light ? "Heading change" : "Orbit shift";
  byId("metric-clock-title").textContent = light ? "Ray outcome" : "Probe clock rate";
  byId("metric-clock-icon").setAttribute("href", light ? "#i-light" : "#i-clock");
  setupFields();
}

function recalculate(fraction) {
  cancelAnimationFrame(pendingCalculation);
  pendingCalculation = 0;
  state.simulation = simulate(state.experiment, state.parameters[state.experiment]);
  state.time = state.simulation.duration * fraction;
  redrawPlot();
  updateMeasurements();
  updateTime();
}

function displayValue(element, [value, unit]) {
  if (element.dataset.content === value + "|" + unit) return;
  element.dataset.content = value + "|" + unit;
  const annotation = document.createElement("span");
  annotation.className = "unit";
  annotation.textContent = unit;
  element.replaceChildren(value, unit ? " " : "", annotation);
}

function updateMeasurements() {
  const sim = state.simulation;
  const active = state.mode === "newton" ? "newton" : "einstein";
  const track = sim[active];
  const other = sim.newton;
  const mainName = active === "newton" ? "Newtonian" : "General relativity";
  const distance = formatDistance(track.nearest * sim.radius);
  displayValue(byId("metric-distance"), distance);
  byId("metric-distance-note").textContent = state.mode === "compare"
    ? "Newtonian " + formatDistance(other.nearest * sim.radius).join(" ")
    : mainName + " path";

  if (state.experiment === "light") {
    const angle = track.deflection === null ? "—" : formatNumber(track.deflection * 180 / Math.PI, 1) + "°";
    displayValue(byId("metric-effect"), [angle, ""]);
    byId("metric-effect-note").textContent = state.mode === "compare" && other.deflection !== null
      ? "Newtonian " + formatNumber(other.deflection * 180 / Math.PI, 1) + "°"
      : (track.deflection === null ? "The ray did not leave the scene" : "From launch to scene exit");
    const description = rayOutcome(track);
    displayValue(byId("metric-clock"), [description, ""]);
    byId("metric-clock-note").textContent = state.mode === "compare" ? "Newtonian " + rayOutcome(other).toLowerCase() : mainName;
    return;
  }

  const shift = track.precession;
  if (shift === null) {
    displayValue(byId("metric-effect"), ["—", ""]);
    byId("metric-effect-note").textContent = track.reason || "Needs two closest passes";
  } else {
    const mercury = state.experiment === "mercury";
    const amount = active === "newton" ? 0 : shift * (mercury ? 648000 : 180) / Math.PI;
    const rounded = formatNumber(amount, mercury ? 3 : 1);
    displayValue(byId("metric-effect"), [rounded + (mercury ? "″" : "°"), ""]);
    byId("metric-effect-note").textContent = state.mode === "compare" ? "Per orbit · Newtonian 0" + (mercury ? "″" : "°") : "Per orbit";
  }
  updateClock();
}

function rayOutcome(track) {
  if (track.reason === "Leaving the scene") return "Escaped";
  if (track.reason === "Near the horizon") return "Near horizon";
  if (track.reason === "Reached the center") return "Reached center";
  return "In view";
}

function updateClock() {
  if (state.experiment === "light") return;
  const sim = state.simulation;
  const location = sample(sim.einstein, state.time);
  const rate = state.mode === "newton" ? 1 : (1 - 2 * sim.compactness / location.r) / sim.einstein.model.energy;
  const digits = state.experiment === "mercury" && state.mode !== "newton" ? 6 : 1;
  displayValue(byId("metric-clock"), [formatNumber(rate * 100, digits) + "%", ""]);
  byId("metric-clock-note").textContent = "Of a distant clock’s rate";
}

function updateTime() {
  const duration = state.simulation.duration;
  timeline.value = Math.round(1000 * state.time / duration);
  const timeText = formatTime(state.time * state.simulation.timeUnit);
  byId("time-display").textContent = timeText;
  timeline.setAttribute("aria-valuetext", timeText + " of " + formatTime(duration * state.simulation.timeUnit));
  updateRange(timeline);
  updateClock();
}

function setPlaying(playing) {
  state.playing = playing;
  const text = playing ? "Pause" : "Play";
  byId("play-text").textContent = text;
  byId("play-button").setAttribute("aria-label", text);
  byId("play-button").title = text + " (Space)";
  byId("play-icon").setAttribute("href", playing ? "#i-pause" : "#i-play");
  cancelAnimationFrame(frame);
  lastFrame = 0;
  if (playing) frame = requestAnimationFrame(animate);
}

function togglePlaying() {
  if (!state.playing && state.time >= state.simulation.duration) seek(0);
  setPlaying(!state.playing);
}

function seek(time) {
  state.time = Math.max(0, Math.min(time, state.simulation.duration));
  updateTime();
  drawFrame();
}

function animate(timestamp) {
  if (!state.playing) return;
  const elapsed = lastFrame ? Math.min(timestamp - lastFrame, 50) : 0;
  lastFrame = timestamp;
  const playbackDuration = state.experiment === "light" ? 10000 : 24000;
  seek(state.time + state.simulation.duration * state.rate * elapsed / playbackDuration);
  if (state.time >= state.simulation.duration) setPlaying(false);
  else frame = requestAnimationFrame(animate);
}

function transform(x, y) {
  const vertical = y * camera.tilt;
  return [
    x * Math.cos(camera.rotation) - vertical * Math.sin(camera.rotation),
    x * Math.sin(camera.rotation) + vertical * Math.cos(camera.rotation)
  ];
}

function project(x, y) {
  const [horizontal, vertical] = transform(x, y);
  return [camera.x + horizontal * camera.scale, camera.y - vertical * camera.scale];
}

function fitCamera() {
  camera.x = camera.width * 0.51;
  camera.y = camera.height * (camera.width < 480 ? 0.55 : 0.515);
  camera.tilt = camera.width < 480 ? 0.75 : 0.62;
  let maxX = 0.98;
  let maxY = 0.56;
  for (const key of paths) {
    const track = state.simulation[key];
    for (let index = 0; index < track.points.length; index += 4) {
      const point = track.points[index];
      const [x, y] = transform(point.x, point.y);
      maxX = Math.max(maxX, Math.abs(x));
      maxY = Math.max(maxY, Math.abs(y));
    }
  }
  const scaleX = camera.width * (camera.width < 480 ? 0.435 : 0.39) / maxX;
  const scaleY = camera.height * 0.421 / maxY;
  camera.scale = state.zoom * Math.min(scaleX, scaleY);
  updateScale();
}

function updateScale() {
  const guess = state.simulation.radius * 69 / camera.scale;
  const power = 10 ** Math.floor(Math.log10(guess));
  const normalized = guess / power;
  const km = (normalized >= 7 ? 10 : normalized >= 3.5 ? 5 : normalized >= 1.6 ? 2 : 1) * power;
  byId("scale-line").style.width = (km * camera.scale / state.simulation.radius) + "px";
  byId("scale-label").textContent = (km >= 1e6 ? formatNumber(km / 1e6) + "M" : formatNumber(km)) + " km";
}

function makeStars() {
  let seed = 5231;
  const random = () => {
    seed = (48271 * seed) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: 185 }, () => [random(), random(), random(), random()]);
}

const stars = makeStars();

function drawBackdrop(context) {
  const { width, height, x, y } = camera;
  context.fillStyle = "#090d17";
  context.fillRect(0, 0, width, height);
  const glow = context.createRadialGradient(x, y, 5, x, y, Math.max(width * 0.58, height * 0.7));
  glow.addColorStop(0, "#17182b");
  glow.addColorStop(0.58, "#101525");
  glow.addColorStop(1, "#090d17");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  for (const [sx, sy, intensity, size] of stars) {
    context.fillStyle = intensity > 0.94 ? "#c8d6f4" : "#7795bb";
    context.globalAlpha = 0.14 + intensity * (intensity > 0.94 ? 0.5 : 0.26);
    context.beginPath();
    context.arc(sx * width, sy * height, 0.3 + (size ** 3) * 0.68, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
  if (!state.grid) return;

  const gap = width < 480 ? 32 : 39;
  context.beginPath();
  for (let gx = x % gap; gx < width; gx += gap) {
    context.moveTo(gx, 0);
    context.lineTo(gx, height);
  }
  for (let gy = y % gap; gy < height; gy += gap) {
    context.moveTo(0, gy);
    context.lineTo(width, gy);
  }
  context.lineWidth = 1;
  context.strokeStyle = "#7d96c216";
  context.stroke();
  context.save();
  context.translate(x, y);
  context.rotate(-camera.rotation);
  context.setLineDash([3, 6]);
  context.strokeStyle = "#7f96ce33";
  for (const radius of [0.25, 0.5, 0.75, 1, 1.25, 1.5]) {
    const ellipseRadius = radius * camera.scale;
    context.beginPath();
    context.ellipse(0, 0, ellipseRadius, ellipseRadius * camera.tilt, 0, 0, Math.PI * 2);
    context.stroke();
  }
  context.restore();
}

function drawCentralBody(context) {
  const { x, y, scale, width } = camera;
  const mercury = state.experiment === "mercury";
  if (mercury) {
    const radius = Math.max(12, Math.min(38, scale * 0.095));
    const halo = context.createRadialGradient(x, y, radius * 0.4, x, y, radius * 3.8);
    halo.addColorStop(0, "#ffda9d");
    halo.addColorStop(0.3, "#ed731f49");
    halo.addColorStop(1, "#d8500000");
    context.fillStyle = halo;
    context.beginPath();
    context.arc(x, y, radius * 3.8, 0, Math.PI * 2);
    context.fill();
    const surface = context.createRadialGradient(x - radius * 0.3, y - radius * 0.4, 0, x, y, radius);
    surface.addColorStop(0, "#fff5c9");
    surface.addColorStop(0.6, "#ffcb6b");
    surface.addColorStop(1, "#f7842a");
    context.fillStyle = surface;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    centerLabel(context, radius + 16);
    return;
  }

  const horizon = scale * 2 * state.simulation.compactness;
  const diskSize = Math.min(width * 0.65, Math.max(95, horizon * 7.65), 369);
  if (blackHole.complete && blackHole.naturalWidth) {
    const shadow = Math.max(3, diskSize * 0.101);
    context.fillStyle = "#08090e";
    context.beginPath();
    context.arc(x, y, shadow, 0, Math.PI * 2);
    context.fill();
    context.save();
    context.globalCompositeOperation = "screen";
    context.drawImage(blackHole, x - diskSize / 2, y - diskSize / 2, diskSize, diskSize);
    context.restore();
  } else {
    drawAccretionDisk(context, Math.max(8, diskSize * 0.12));
  }
  centerLabel(context, Math.min(diskSize * 0.22 + 15, 86));
}

function drawAccretionDisk(context, radius) {
  const { x, y } = camera;
  const bloom = context.createRadialGradient(x, y, radius * 0.42, x, y, radius * 3.8);
  bloom.addColorStop(0, "#06070c");
  bloom.addColorStop(0.33, "#eb74214a");
  bloom.addColorStop(1, "#f45c0000");
  context.fillStyle = bloom;
  context.beginPath();
  context.arc(x, y, radius * 3.8, 0, Math.PI * 2);
  context.fill();
  context.save();
  context.translate(x, y);
  context.rotate(-0.19);
  for (let index = 0; index < 33; index++) {
    const spread = index / 32;
    context.strokeStyle = index % 4 === 0 ? "#ffd38b" : "#fc8b3d";
    context.globalAlpha = (1 - spread) * 0.39;
    context.beginPath();
    context.ellipse(0, 0, radius * (1.18 + spread * 2.2), radius * (0.47 + spread * 0.29), 0, 0, Math.PI * 2);
    context.stroke();
  }
  context.globalAlpha = 1;
  context.fillStyle = "#06070c";
  context.shadowColor = "#ff922c";
  context.shadowBlur = 11;
  context.strokeStyle = "#ffc681";
  context.lineWidth = 1.5;
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.shadowBlur = 0;
  context.strokeStyle = "#ffa955";
  context.globalAlpha = 0.65;
  context.beginPath();
  context.ellipse(0, 0, radius * 2.7, radius * 0.65, 0, 0, Math.PI);
  context.stroke();
  context.restore();
}

function centerLabel(context, offset) {
  const { x, y } = camera;
  context.save();
  context.textAlign = "center";
  context.font = '500 12px -apple-system, "Segoe UI", sans-serif';
  context.fillStyle = "#d6cee1";
  context.shadowColor = "#080a13";
  context.shadowBlur = 7;
  context.fillText(experiments[state.experiment].target, x, y + offset);
  context.restore();
}

function strokeTrack(context, key, trail) {
  const track = state.simulation[key];
  const points = track.points;
  const step = Math.max(1, Math.ceil(points.length / 1000));
  const start = trail ? Math.max(0, state.time - state.simulation.duration * 0.145) : 0;
  const end = trail ? Math.min(state.time, track.last.time) : track.last.time;
  if (end <= start) return;
  context.beginPath();
  const first = sample(track, start);
  context.moveTo(...project(first.x, first.y));
  for (let index = 1; index < points.length - 1; index += step) {
    const point = points[index];
    if (point.time <= start) continue;
    if (point.time >= end) break;
    context.lineTo(...project(point.x, point.y));
  }
  const last = sample(track, end);
  context.lineTo(...project(last.x, last.y));
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = colours[key];
  context.globalAlpha = trail ? 0.91 : key === "newton" ? 0.78 : 0.7;
  context.lineWidth = trail ? 2.4 : 1.5;
  const overlapping = state.experiment === "mercury" && state.mode === "compare";
  if (overlapping && key === "newton") context.lineWidth += 0.5;
  if (overlapping && key === "einstein") context.setLineDash([5, 4]);
  if (trail) {
    context.shadowColor = colours[key];
    context.shadowBlur = 8;
  }
  context.stroke();
  context.setLineDash([]);
  context.globalAlpha = 1;
  context.shadowBlur = 0;
}

function drawMarker(key) {
  const track = state.simulation[key];
  const point = sample(track, state.time);
  const [x, y] = project(point.x, point.y);
  const stopped = track.reason && point.time >= track.last.time;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, key === "einstein" ? 5.2 : 4.8, 0, Math.PI * 2);
  ctx.fillStyle = stopped ? "#0c101b" : colours[key];
  ctx.strokeStyle = stopped ? colours[key] : "#f2eeff";
  ctx.lineWidth = 1.15;
  ctx.shadowColor = colours[key];
  ctx.shadowBlur = 14;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function redrawPlot() {
  if (!state.simulation || !camera.width) return;
  fitCamera();
  const dpr = camera.pxRatio;
  staticContext.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackdrop(staticContext);
  drawCentralBody(staticContext);
  for (const key of paths) if (visible(key)) strokeTrack(staticContext, key, false);
  drawFrame();
}

function drawFrame() {
  if (!camera.width || !state.simulation) return;
  const dpr = camera.pxRatio;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(staticLayer, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const key of paths) if (visible(key)) strokeTrack(ctx, key, true);
  for (const key of paths) if (visible(key)) drawMarker(key);
}

function resizeCanvas() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  camera.width = width;
  camera.height = height;
  camera.pxRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = staticLayer.width = Math.round(width * camera.pxRatio);
  canvas.height = staticLayer.height = Math.round(height * camera.pxRatio);
  redrawPlot();
}

function zoomTo(value) {
  state.zoom = Math.max(0.58, Math.min(2.45, value));
  byId("zoom-in").disabled = state.zoom >= 2.45;
  byId("zoom-out").disabled = state.zoom <= 0.58;
  redrawPlot();
}

for (const button of document.querySelectorAll("[data-experiment]")) {
  button.addEventListener("click", () => {
    if (state.experiment === button.dataset.experiment) return;
    state.experiment = button.dataset.experiment;
    setPlaying(false);
    state.zoom = 1;
    byId("zoom-in").disabled = false;
    byId("zoom-out").disabled = false;
    refreshExperiment();
    recalculate(state.experiment === "light" ? 0.37 : 0.22);
  });
}

for (const button of document.querySelectorAll("[data-mode]")) {
  button.addEventListener("click", () => {
    state.mode = button.dataset.mode;
    for (const item of document.querySelectorAll("[data-mode]")) {
      const selected = item === button;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-pressed", selected);
    }
    for (const key of paths) byId("legend-" + key).hidden = !visible(key);
    canvas.setAttribute("aria-label", state.mode === "compare" ? "Projected trajectories for both gravity models. Path measurements appear below." :
      "Projected " + byId("legend-" + state.mode).textContent.trim() + " trajectory. Path measurements appear below.");
    redrawPlot();
    updateMeasurements();
  });
}

byId("reset-parameters").addEventListener("click", () => {
  state.parameters[state.experiment] = [...experiments[state.experiment].defaults];
  setPlaying(false);
  setupFields();
  recalculate(0);
});
byId("play-button").addEventListener("click", togglePlaying);
byId("restart-button").addEventListener("click", () => {
  setPlaying(false);
  seek(0);
});
byId("step-button").addEventListener("click", () => {
  setPlaying(false);
  seek(state.time + state.simulation.duration / 120);
});
timeline.addEventListener("input", () => {
  setPlaying(false);
  seek(timeline.valueAsNumber * state.simulation.duration / 1000);
});
byId("playback-rate").addEventListener("change", (event) => {
  state.rate = Number(event.target.value);
});
byId("grid-button").addEventListener("click", (event) => {
  state.grid = !state.grid;
  event.currentTarget.setAttribute("aria-pressed", state.grid);
  redrawPlot();
});
byId("zoom-in").addEventListener("click", () => zoomTo(state.zoom * 1.25));
byId("zoom-out").addEventListener("click", () => zoomTo(state.zoom / 1.25));
byId("reset-view").addEventListener("click", () => zoomTo(1));
byId("open-guide").addEventListener("click", () => guide.showModal());
guide.addEventListener("click", (event) => {
  if (event.target !== guide) return;
  const rect = guide.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) guide.close();
});
document.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat || guide.open || event.target.closest("button, input, select, a, textarea")) return;
  event.preventDefault();
  togglePlaying();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && state.playing) setPlaying(false);
});
new ResizeObserver(resizeCanvas).observe(plot);

refreshExperiment();
recalculate(0.22);
resizeCanvas();

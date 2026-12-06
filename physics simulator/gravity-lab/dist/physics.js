(function (global) {
  "use strict";

  const C = 299792.458; // km/s
  const SOLAR_RADIUS = 695700; // km
  const SOLAR_GRAVITY_RADIUS = 1.47662504; // GM_sun / c², in km
  const TAU = 2 * Math.PI;

  const experiments = {
    orbit: {
      title: "Black hole orbit",
      target: "Black hole",
      defaults: [10, 230, 0.249],
      fields: [
        { label: "Central mass", min: 4, max: 18, step: 0.5, unit: "M☉", digits: 1 },
        { label: "Starting distance", min: 115, max: 400, step: 1, unit: "km", digits: 0 },
        { label: "Starting speed", min: 0.17, max: 0.39, step: 0.001, unit: "c", digits: 3 }
      ],
      insight: "Watch the closest point of Einstein’s orbit shift each time the probe goes around. This rotation is called precession. Try lowering the starting distance to see how stronger gravity changes the path."
    },
    mercury: {
      title: "Mercury’s orbit",
      target: "Sun",
      defaults: [1, 69816900, 38.86],
      fields: [
        { label: "Central mass", min: 0.6, max: 1.4, step: 0.01, unit: "M☉", digits: 2 },
        { label: "Starting distance", min: 42000000, max: 95000000, step: 100, unit: "km", digits: 0 },
        { label: "Starting speed", min: 25, max: 65, step: 0.01, unit: "km/s", digits: 2 }
      ],
      insight: "The two paths almost overlap. Around the real Sun, relativity adds about 43 arcseconds of shift per century, less than a fiftieth of a degree. The readout shows the shift even when it is too small to see."
    },
    light: {
      title: "Light bending",
      target: "Black hole",
      defaults: [10, 420, 17],
      fields: [
        { label: "Central mass", min: 4, max: 18, step: 0.5, unit: "M☉", digits: 1 },
        { label: "Starting distance", min: 250, max: 850, step: 1, unit: "km", digits: 0 },
        { label: "Launch angle", min: 4, max: 42, step: 0.5, unit: "°", digits: 1 }
      ],
      insight: "Einstein’s light ray follows curved spacetime. The Newtonian comparison uses a particle launched at light speed. Aim closer to the black hole by decreasing the launch angle and see whether the light still escapes."
    }
  };

  function makeModel(key, values, relativistic) {
    const [mass, radius, launch] = values;
    const light = key === "light";
    const compactness = SOLAR_GRAVITY_RADIUS * mass / radius;
    const speed = light ? 1 : key === "mercury" ? launch / C : launch;
    const angle = light ? launch * TAU / 360 : Math.PI / 2;
    const initialLapse = 1 - 2 * compactness;
    const gamma = light ? 1 : 1 / Math.sqrt(1 - speed * speed);
    const energy = light ? 1 : Math.sqrt(initialLapse) * gamma;
    const angularMomentum = speed * Math.sin(angle) / Math.sqrt(compactness)
      * (light && relativistic ? 1 / Math.sqrt(initialLapse) : relativistic ? gamma : 1);
    const radialVelocity = light ? -Math.cos(angle) / Math.sqrt(compactness) : 0;
    const floor = key === "mercury" ? SOLAR_RADIUS / radius
      : relativistic ? 2.025 * compactness : 0.012;
    const ceiling = light ? 1.45 : 1.84;

    // Radius is measured in launch radii and time in sqrt(R³/GM).
    // For Schwarzschild, u is the radial velocity in proper or affine time.
    // Multiplication by (1 - 2GM/rc²)/E converts derivatives to distant time.
    function rates(state) {
      const [r, u] = state;
      const inverse = 1 / Math.max(r, floor * 0.8);
      const angularMotion = angularMomentum * inverse ** 2;
      const timeRate = relativistic ? Math.max(0, 1 - 2 * compactness * inverse) / energy : 1;
      const gravity = relativistic && light ? 0 : -(inverse ** 2);
      const curvature = relativistic ? 3 * compactness * inverse : 0;
      const acceleration = gravity + angularMotion ** 2 / inverse * (1 - curvature);
      return [u * timeRate, acceleration * timeRate, angularMotion * timeRate, timeRate];
    }

    function heading(point) {
      const lapse = Math.max(0.0001, 1 - 2 * compactness / point.r);
      const radial = relativistic ? point.u / Math.sqrt(lapse) : point.u;
      return point.angle + Math.atan2(angularMomentum / point.r, radial);
    }

    return { radius, compactness, floor, ceiling, light, energy, rates, heading,
      initial: [1, radialVelocity, key === "light" ? 2.94 : -0.69, 0] };
  }

  function rungeKutta(state, step, rates) {
    const first = rates(state);
    const second = rates(state.map((value, index) => value + step * first[index] / 2));
    const third = rates(state.map((value, index) => value + step * second[index] / 2));
    const fourth = rates(state.map((value, index) => value + step * third[index]));
    return state.map((value, index) =>
      value + step * (first[index] + 2 * second[index] + 2 * third[index] + fourth[index]) / 6);
  }

  function trace(key, values, relativistic, duration) {
    const model = makeModel(key, values, relativistic);
    let state = model.initial;
    let time = 0;
    let reason = "";
    const points = [];
    const periapses = [];
    let nearest = 1;
    let previous = null;

    while (true) {
      const [r, u, angle, proper] = state;
      const position = { time, r, u, angle, proper, x: r * Math.cos(angle), y: r * Math.sin(angle) };
      points.push(position);
      nearest = Math.min(nearest, r);

      if (previous && previous.u < -1e-8 && u >= 0 && r > model.floor) {
        const fraction = -previous.u / (u - previous.u);
        periapses.push(previous.angle + fraction * (angle - previous.angle));
      }

      if (r <= model.floor) {
        reason = key === "mercury" ? "Hit the Sun" : relativistic ? "Near the horizon" : "Reached the center";
        break;
      }
      if (r >= model.ceiling) {
        reason = model.light ? "Leaving the scene" : "Left the plotted region";
        break;
      }
      if (time >= duration) break;

      const radialSpeed = Math.abs(model.rates(state)[0]);
      const step = Math.min(duration - time, key === "mercury" ? 0.002 : 0.006, 0.025 * r / Math.max(1, radialSpeed),
        0.028 * Math.sqrt(r ** 3), model.light ? Math.sqrt(model.compactness) * 0.015 : Infinity);
      const next = rungeKutta(state, step, model.rates);
      if (next[0] < model.floor) {
        const fraction = (r - model.floor) / (r - next[0]);
        state = state.map((value, index) => value + fraction * (next[index] - value));
        state[0] = model.floor;
        time += step * fraction;
      } else {
        state = next;
        time += step;
      }
      previous = position;
    }

    const last = points.at(-1);
    const precession = periapses.length >= 2
      ? (periapses.at(-1) - periapses[0]) / (periapses.length - 1) - TAU : null;
    const deflection = model.light && reason === "Leaving the scene"
      ? Math.abs(model.heading(last) - model.heading(points[0])) : null;

    return { points, nearest, precession, deflection, reason, model, last };
  }

  function simulate(key, values) {
    const model = makeModel(key, values, false);
    const isLight = key === "light";
    const period = TAU * Math.max(0.5, Math.min(1.07, 1 / (2 - model.rates(model.initial)[2] ** 2))) ** 1.5;
    const requested = isLight ? 6.2 * Math.sqrt(model.compactness) : 3.55 * period;
    const newton = trace(key, values, false, requested);
    const einstein = trace(key, values, true, requested);
    const duration = Math.max(newton.last.time, einstein.last.time);
    return { newton, einstein, duration, radius: model.radius, compactness: model.compactness,
      timeUnit: model.radius / (C * Math.sqrt(model.compactness)) };
  }

  function sample(track, time) {
    if (time <= 0) return track.points[0];
    if (time >= track.last.time) return track.last;
    let first = 0;
    let last = track.points.length - 1;
    while (last - first > 1) {
      const middle = (first + last) >> 1;
      if (track.points[middle].time <= time) first = middle;
      else last = middle;
    }
    const a = track.points[first];
    const b = track.points[last];
    const fraction = (time - a.time) / (b.time - a.time);
    const angle = a.angle + (b.angle - a.angle) * fraction;
    const r = a.r + (b.r - a.r) * fraction;
    return { time, angle, r, x: r * Math.cos(angle), y: r * Math.sin(angle),
      proper: a.proper + (b.proper - a.proper) * fraction };
  }

  global.GravityPhysics = { experiments, simulate, sample };
})(globalThis);

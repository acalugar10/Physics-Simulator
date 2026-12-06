(function (global) {
  "use strict";

  const G = 9.81;
  const RAMP_LENGTH = 7.2;
  const RAMP_START = 6.5;
  const RAMP_FINISH = 0.44;
  const FLOOR_TRAVEL = 7.2;
  const SLIDING_RATIO = 0.8;

  const mass = (min, max, step, digits) => ({ name: "Mass", unit: "kg", min, max, step, digits });
  const angle = (name, min, max) => ({ name, unit: "°", min, max, step: 1, digits: 0 });
  const grip = { name: "Surface grip", unit: "", min: 0, max: 0.85, step: 0.01, digits: 2 };

  const experiments = {
    incline: {
      name: "Box on a ramp", object: "box",
      defaults: [5, 28, 0.32],
      fields: [mass(1, 20, 0.5, 1), angle("Ramp angle", 0, 65), grip],
      challenge: "Set the ramp to 15° and leave the default grip in place. Does the box move? Raise the angle slowly and watch when friction can no longer hold it.",
      description: "The box starts from rest. Surface grip sets the maximum static friction. Once the box slides, friction drops to 80% of that limit."
    },
    push: {
      name: "Push a box", object: "box",
      defaults: [8, 40, 0.35],
      fields: [mass(1, 20, 0.5, 1), { name: "Push force", unit: "N", min: 0, max: 120, step: 1, digits: 0 }, grip],
      challenge: "Start with a 20 N push and the default mass and grip. Raise the push until the box starts moving. Watch what happens to friction at that moment.",
      description: "The push is horizontal and stays constant while the box is on the floor. Sliding friction is 80% of the maximum static friction."
    },
    toss: {
      name: "Toss a ball", object: "ball",
      defaults: [0.4, 12, 50],
      fields: [mass(0.1, 2, 0.1, 1), { name: "Launch speed", unit: "m/s", min: 3, max: 24, step: 0.5, digits: 1 }, angle("Launch angle", 10, 80)],
      challenge: "Keep the launch speed fixed and try 30°, 45°, and 60°. Which angle sends the ball farthest across the ground?",
      description: "The ball launches from ground level. Gravity acts throughout the flight. This model omits air resistance and ends just before impact."
    },
    drop: {
      name: "Drop an object", object: "object",
      defaults: [0.2, 12, 0.16],
      fields: [mass(0.05, 2, 0.01, 2), { name: "Drop height", unit: "m", min: 2, max: 24, step: 0.5, digits: 1 }, { name: "Air resistance", unit: "kg/m", min: 0, max: 0.45, step: 0.01, digits: 2 }],
      challenge: "Play the drop once with air resistance, then set air resistance to zero. Compare the speed just before the object reaches the ground.",
      description: "The object falls from rest. Air resistance grows with the square of its speed. The simulation ends just before impact."
    }
  };

  function force(key, name, direction, x, y) {
    return { key, name, direction, x, y, magnitude: Math.hypot(x, y) };
  }

  function floorMotion(key, [massValue, setup, friction]) {
    const onRamp = key === "incline";
    const theta = onRamp ? setup * Math.PI / 180 : 0;
    const down = { x: onRamp ? -Math.cos(theta) : 1, y: -Math.sin(theta) };
    const normal = { x: -Math.sin(theta), y: Math.cos(theta) };
    const weight = massValue * G;
    const support = weight * normal.y;
    const drive = onRamp ? weight * Math.sin(theta) : setup;
    const maxGrip = friction * support;
    const moves = drive > maxGrip + 1e-9;
    const resistance = moves ? SLIDING_RATIO * maxGrip : drive;
    const acceleration = moves ? (drive - resistance) / massValue : 0;
    const travel = onRamp ? RAMP_START - RAMP_FINISH : FLOOR_TRAVEL;
    const duration = moves ? Math.sqrt(2 * travel / acceleration) : 5;
    const forces = [
      force("weight", "Gravity", "Straight down", 0, -weight),
      force("normal", "Normal force", onRamp ? "Away from the ramp" : "Up from the floor", normal.x * support, normal.y * support),
      force("friction", "Friction", resistance === 0 ? (friction === 0 ? "No surface grip" : "No opposing pull") :
        (moves ? (onRamp ? "Up the ramp · sliding" : "Left · sliding") : (onRamp ? "Up the ramp · static" : "Left · static")),
      -down.x * resistance, -down.y * resistance)
    ];
    if (!onRamp) forces.splice(2, 0, force("push", "Applied push", "To the right", drive, 0));
    const net = force("net", "Net force", moves ? (onRamp ? "Down the ramp" : "To the right") : "Forces balance",
      acceleration * massValue * down.x, acceleration * massValue * down.y);
    const components = onRamp ? [
      force("parallel", "Along ramp", "Down the ramp", down.x * drive, down.y * drive),
      force("perpendicular", "Into ramp", "Into the ramp", -normal.x * support, -normal.y * support)
    ] : [];
    const motionState = !moves ? "At rest" : onRamp ? "Sliding downhill" : "Sliding right";
    return {
      key, mass: massValue, duration, theta, weight, drive, maxGrip, resistance, motionState,
      forceMax: Math.max(weight, drive, net.magnitude),
      width: onRamp ? RAMP_LENGTH * Math.cos(theta) : FLOOR_TRAVEL,
      height: onRamp ? RAMP_LENGTH * Math.sin(theta) : 0,
      sample(time) {
        const t = Math.max(0, Math.min(time, duration));
        const distance = Math.min(travel, 0.5 * acceleration * t * t);
        const position = onRamp ? RAMP_START - distance : distance;
        const finished = moves && t >= duration;
        return {
          x: onRamp ? position * Math.cos(theta) : position,
          y: onRamp ? position * Math.sin(theta) : 0,
          speed: acceleration * t, acceleration, distance, forces, net, components,
          status: finished ? (onRamp ? "End of ramp" : "Reached the marker") : motionState
        };
      }
    };
  }

  function tossMotion([massValue, startSpeed, launchAngle]) {
    const theta = launchAngle * Math.PI / 180;
    const vx = startSpeed * Math.cos(theta);
    const vy = startSpeed * Math.sin(theta);
    const duration = 2 * vy / G;
    const weight = massValue * G;
    const forces = [force("weight", "Gravity", "Straight down", 0, -weight)];
    const net = force("net", "Net force", "Straight down", 0, -weight);
    return {
      key: "toss", mass: massValue, duration, weight, forceMax: weight,
      width: vx * duration, height: vy * vy / (2 * G),
      sample(time) {
        const t = Math.max(0, Math.min(time, duration));
        return {
          x: vx * t, y: Math.max(0, vy * t - 0.5 * G * t * t),
          speed: Math.hypot(vx, vy - G * t), acceleration: G,
          forces, net, components: [],
          status: t === 0 ? "Ready to launch" : t >= duration ? "At ground level" : t < duration / 2 ? "Rising" : "Falling"
        };
      }
    };
  }

  function dropMotion([massValue, height, drag]) {
    const weight = massValue * G;
    const terminal = drag ? Math.sqrt(weight / drag) : Infinity;
    const exponent = height * drag / massValue;
    // Inverse of the quadratic-drag distance formula, without a large exponential.
    const duration = drag ? terminal / G * (exponent + Math.log1p(Math.sqrt(-Math.expm1(-2 * exponent)))) : Math.sqrt(2 * height / G);
    return {
      key: "drop", mass: massValue, duration, weight, forceMax: weight, width: 0, height, terminal,
      sample(time) {
        const t = Math.max(0, Math.min(time, duration));
        const scaledTime = G * t / terminal;
        const speed = drag ? terminal * Math.tanh(scaledTime) : G * t;
        const logCosh = scaledTime + Math.log1p(Math.exp(-2 * scaledTime)) - Math.log(2);
        const fallen = drag ? terminal ** 2 / G * logCosh : 0.5 * G * t * t;
        const resistance = drag * speed ** 2;
        const remaining = Math.max(0, weight - resistance);
        return {
          x: 0, y: t >= duration ? 0 : Math.max(0, height - fallen),
          speed, acceleration: remaining / massValue, components: [],
          forces: [
            force("weight", "Gravity", "Straight down", 0, -weight),
            force("drag", "Air resistance", drag === 0 ? "Turned off" : t === 0 ? "Zero before release" : "Upward against the fall", 0, resistance)
          ],
          net: force("net", "Net force", remaining < 1e-8 ? "Forces balance" : "Straight down", 0, -remaining),
          status: t === 0 ? "Ready to drop" : t >= duration ? "Just before impact" : remaining < weight * 0.02 ? "Near terminal speed" : "Falling"
        };
      }
    };
  }

  function createExperiment(key, values) {
    if (key === "drop") return dropMotion(values);
    if (key === "toss") return tossMotion(values);
    return floorMotion(key, values);
  }

  global.EverydayPhysics = { G, experiments, createExperiment };
})(globalThis);

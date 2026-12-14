import {
  MASK_SIGHT
} from "../../chunk-5VSPNCYR.js";
import {
  clamp
} from "../../chunk-SDDOPDKJ.js";

// src/plugins/ai/NavGraph.ts
var NavGraph = class {
  nodes = [];
  gScore = new Float32Array(0);
  fScore = new Float32Array(0);
  cameFrom = new Int32Array(0);
  closedStamp = new Uint32Array(0);
  openStamp = new Uint32Array(0);
  heap = new Int32Array(0);
  heapPos = new Int32Array(0);
  stamp = 0;
  addNode(x, y, z) {
    const id = this.nodes.length;
    this.nodes.push({ id, x, y, z, neighbors: [], costs: [] });
    return id;
  }
  connect(a, b, bidirectional = true) {
    const na = this.nodes[a];
    const nb = this.nodes[b];
    if (!na || !nb) return;
    const cost = Math.hypot(nb.x - na.x, nb.y - na.y, nb.z - na.z);
    if (!na.neighbors.includes(b)) {
      na.neighbors.push(b);
      na.costs.push(cost);
    }
    if (bidirectional && !nb.neighbors.includes(a)) {
      nb.neighbors.push(a);
      nb.costs.push(cost);
    }
  }
  ensureScratch() {
    const n = this.nodes.length;
    if (this.gScore.length >= n) return;
    const cap = Math.max(64, n * 2);
    this.gScore = new Float32Array(cap);
    this.fScore = new Float32Array(cap);
    this.cameFrom = new Int32Array(cap);
    this.closedStamp = new Uint32Array(cap);
    this.openStamp = new Uint32Array(cap);
    this.heap = new Int32Array(cap);
    this.heapPos = new Int32Array(cap);
  }
  nearest(p, allow) {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (allow && !allow(n)) continue;
      const dy = n.y - p.y;
      const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2 + dy * dy * 4;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }
  route(from, to, allow, out = []) {
    out.length = 0;
    const start = this.nearest(from, allow);
    const goal = this.nearest(to, allow);
    if (start < 0 || goal < 0) return out;
    if (start === goal) {
      out.push(this.nodes[goal]);
      return out;
    }
    this.ensureScratch();
    const st = ++this.stamp;
    const nodes = this.nodes;
    const gScore = this.gScore;
    const fScore = this.fScore;
    const cameFrom = this.cameFrom;
    const closed = this.closedStamp;
    const open = this.openStamp;
    const heap = this.heap;
    const heapPos = this.heapPos;
    const gn = nodes[goal];
    let heapSize = 0;
    const swap = (i, j) => {
      const a = heap[i];
      const b = heap[j];
      heap[i] = b;
      heap[j] = a;
      heapPos[b] = i;
      heapPos[a] = j;
    };
    const siftUp = (i) => {
      while (i > 0) {
        const p = i - 1 >> 1;
        if (fScore[heap[i]] >= fScore[heap[p]]) break;
        swap(i, p);
        i = p;
      }
    };
    const siftDown = (i) => {
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < heapSize && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
        if (r < heapSize && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
        if (smallest === i) break;
        swap(i, smallest);
        i = smallest;
      }
    };
    const push = (id) => {
      heap[heapSize] = id;
      heapPos[id] = heapSize;
      siftUp(heapSize++);
    };
    const pop = () => {
      const top = heap[0];
      heapSize--;
      if (heapSize > 0) {
        heap[0] = heap[heapSize];
        heapPos[heap[0]] = 0;
        siftDown(0);
      }
      return top;
    };
    gScore[start] = 0;
    fScore[start] = Math.hypot(gn.x - nodes[start].x, gn.y - nodes[start].y, gn.z - nodes[start].z);
    cameFrom[start] = -1;
    open[start] = st;
    push(start);
    while (heapSize > 0) {
      const cur = pop();
      if (cur === goal) {
        let u = cur;
        while (u >= 0) {
          out.push(nodes[u]);
          u = cameFrom[u];
        }
        out.reverse();
        return out;
      }
      closed[cur] = st;
      const cn = nodes[cur];
      const nbrs = cn.neighbors;
      const costs = cn.costs;
      for (let i = 0; i < nbrs.length; i++) {
        const nb = nbrs[i];
        if (closed[nb] === st) continue;
        if (allow && !allow(nodes[nb])) continue;
        const tentative = gScore[cur] + costs[i];
        if (open[nb] !== st || tentative < gScore[nb]) {
          cameFrom[nb] = cur;
          gScore[nb] = tentative;
          const nn = nodes[nb];
          fScore[nb] = tentative + Math.hypot(gn.x - nn.x, gn.y - nn.y, gn.z - nn.z);
          if (open[nb] !== st) {
            open[nb] = st;
            push(nb);
          } else {
            siftUp(heapPos[nb]);
          }
        }
      }
    }
    return out;
  }
};

// src/plugins/ai/Senses.ts
var Senses = class {
  world;
  lastHeard = null;
  constructor(world) {
    this.world = world;
  }
  canSee(from, forwardYaw, target, opts) {
    const dx = target.x - from.x;
    const dy = target.y - from.y;
    const dz = target.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > opts.range || dist < 1e-4) return false;
    if (opts.fovCos !== void 0) {
      const fx = Math.sin(forwardYaw);
      const fz = Math.cos(forwardYaw);
      const dot = (dx * fx + dz * fz) / Math.max(1e-4, Math.hypot(dx, dz));
      if (dot < opts.fovCos) return false;
    }
    return this.world.lineOfSight(from, target, opts.mask ?? MASK_SIGHT);
  }
  hear(listener, source, openRange, wallRange, now, mask = MASK_SIGHT) {
    const dist = Math.hypot(source.x - listener.x, source.y - listener.y, source.z - listener.z);
    if (dist > openRange) return false;
    const clear = this.world.lineOfSight(listener, source, mask);
    if (!clear && dist > wallRange) return false;
    this.lastHeard = {
      x: source.x,
      y: source.y,
      z: source.z,
      loudness: 1 - dist / Math.max(0.01, clear ? openRange : wallRange),
      time: now
    };
    return true;
  }
};

// src/plugins/ai/StalkerAI.ts
var StalkerAI = class {
  graph;
  tune;
  state = "idle";
  pos = { x: 0, y: 0, z: 0 };
  yaw = 0;
  memory = { x: 0, y: 0, z: 0, valid: false };
  stateTime = 0;
  path = [];
  pathIndex = 0;
  constructor(graph, tune = {}) {
    this.graph = graph;
    this.tune = {
      patrolSpeed: tune.patrolSpeed ?? 1.6,
      searchSpeed: tune.searchSpeed ?? 2.1,
      chaseSpeed: tune.chaseSpeed ?? 3.6,
      loseSightSec: tune.loseSightSec ?? 3.5,
      searchSec: tune.searchSec ?? 12
    };
  }
  transition(next) {
    if (this.state === next) return;
    this.state = next;
    this.stateTime = 0;
  }
  setTarget(x, y, z, allow) {
    this.memory.x = x;
    this.memory.y = y;
    this.memory.z = z;
    this.memory.valid = true;
    this.graph.route(this.pos, this.memory, allow, this.path);
    this.pathIndex = 0;
  }
  stepAlongPath(dt, speed) {
    if (this.pathIndex >= this.path.length) return true;
    const goal = this.path[this.pathIndex];
    const dx = goal.x - this.pos.x;
    const dz = goal.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.15) {
      this.pos.y = goal.y;
      this.pathIndex++;
      return this.pathIndex >= this.path.length;
    }
    const step = Math.min(speed * dt, d);
    this.pos.x += dx / d * step;
    this.pos.z += dz / d * step;
    this.pos.y += (goal.y - this.pos.y) * clamp(dt * 8);
    const desired = Math.atan2(dx, dz);
    const diff = Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw));
    this.yaw += diff * clamp(dt * 6);
    return false;
  }
};
var Director = class {
  tension = 0;
  heat = 0;
  truce = 0;
  update(dt, pressure, coolRate = 0.08) {
    this.truce = Math.max(0, this.truce - dt);
    this.tension = clamp(this.tension + (pressure - coolRate) * dt);
    this.heat = clamp(this.heat - dt * 0.04);
  }
  addHeat(amount) {
    this.heat = clamp(this.heat + amount);
  }
  startTruce(seconds) {
    this.truce = Math.max(this.truce, seconds);
    this.tension *= 0.35;
  }
};
export {
  Director,
  NavGraph,
  Senses,
  StalkerAI
};

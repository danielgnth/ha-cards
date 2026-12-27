import type { Plan, PlanPoint, PlanRoom, WallKind } from "./house.generated";
import {
  distPlan,
  isIndoorRoom,
  isOutdoorsPlan,
  type Point,
  pointInPolygon,
  polygonArea,
  polygonLabelPoint,
  polygonOverlapArea,
  projectPointToSegment,
  roundMm,
  signedPolygonArea,
  WELD_TOL,
} from "./plan-geometry";

/** An enclosed indoor face extracted from the planar wall graph. */
export interface RoomFace {
  readonly id: string;
  readonly outline: readonly PlanPoint[];
  /** Island outlines strictly enclosed inside this face. */
  readonly holes: readonly (readonly PlanPoint[])[];
  /** Effective area in m² (excluding any enclosed islands). */
  readonly area: number;
  readonly labelPoint: Point;
}

const MIN_FACE_AREA = 0.12;
const COLLINEAR_TOL = 1e-4;

function isRoomWallKind(kind: WallKind): boolean {
  return kind === "outer" || kind === "inner" || kind === "half" || kind === "divider";
}

interface RawSegment {
  readonly a: PlanPoint;
  readonly b: PlanPoint;
}

interface GraphNode {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

interface HalfEdge {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly twin: number;
  readonly angle: number;
}

function segmentIntersectionParams(
  s1: RawSegment,
  s2: RawSegment,
): { readonly t: number; readonly u: number } | null {
  const dx1 = s1.b.x - s1.a.x;
  const dy1 = s1.b.y - s1.a.y;
  const dx2 = s2.b.x - s2.a.x;
  const dy2 = s2.b.y - s2.a.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-9) return null;
  const px = s2.a.x - s1.a.x;
  const py = s2.a.y - s1.a.y;
  const t = (px * dy2 - py * dx2) / denom;
  const u = (px * dy1 - py * dx1) / denom;
  if (t < -1e-4 || t > 1 + 1e-4 || u < -1e-4 || u > 1 + 1e-4) return null;
  return { t: Math.max(0, Math.min(1, t)), u: Math.max(0, Math.min(1, u)) };
}

function addEndpointSplit(target: RawSegment, splits: number[], pt: PlanPoint): void {
  const proj = projectPointToSegment(
    [pt.x, pt.y],
    [target.a.x, target.a.y],
    [target.b.x, target.b.y],
  );
  if (proj.distance <= WELD_TOL && proj.t > 1e-4 && proj.t < 1 - 1e-4) {
    splits.push(proj.t);
  }
}

function recordPairSplits(s1: RawSegment, sp1: number[], s2: RawSegment, sp2: number[]): void {
  const hit = segmentIntersectionParams(s1, s2);
  if (hit) {
    if (hit.t > 1e-4 && hit.t < 1 - 1e-4) sp1.push(hit.t);
    if (hit.u > 1e-4 && hit.u < 1 - 1e-4) sp2.push(hit.u);
  }
  addEndpointSplit(s1, sp1, s2.a);
  addEndpointSplit(s1, sp1, s2.b);
  addEndpointSplit(s2, sp2, s1.a);
  addEndpointSplit(s2, sp2, s1.b);
}

function sliceSegment(seg: RawSegment, params: number[]): RawSegment[] {
  params.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const t of params) {
    const prev = unique[unique.length - 1];
    if (prev === undefined || t - prev > 1e-4) unique.push(t);
  }
  const dx = seg.b.x - seg.a.x;
  const dy = seg.b.y - seg.a.y;
  const out: RawSegment[] = [];
  for (let k = 0; k < unique.length - 1; k++) {
    const t0 = unique[k];
    const t1 = unique[k + 1];
    if (t0 === undefined || t1 === undefined) continue;
    const a: PlanPoint = { x: seg.a.x + dx * t0, y: seg.a.y + dy * t0 };
    const b: PlanPoint = { x: seg.a.x + dx * t1, y: seg.a.y + dy * t1 };
    if (distPlan(a, b) > WELD_TOL * 0.5) out.push({ a, b });
  }
  return out;
}

/** Splits all wall segments at every crossing, T-junction, and collinear overlap. */
function splitSegments(raw: readonly RawSegment[]): RawSegment[] {
  const splits: number[][] = raw.map(() => [0, 1]);
  for (let i = 0; i < raw.length; i++) {
    const s1 = raw[i];
    const sp1 = splits[i];
    if (!s1 || !sp1) continue;
    for (let j = i + 1; j < raw.length; j++) {
      const s2 = raw[j];
      const sp2 = splits[j];
      if (s2 && sp2) recordPairSplits(s1, sp1, s2, sp2);
    }
  }
  const pieces: RawSegment[] = [];
  for (let i = 0; i < raw.length; i++) {
    const seg = raw[i];
    const params = splits[i];
    if (seg && params) pieces.push(...sliceSegment(seg, params));
  }
  return pieces;
}

function buildDisjointParents(rawPts: readonly PlanPoint[]): number[] {
  const n = rawPts.length;
  const parent = Array.from({ length: n }, (_, idx) => idx);
  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      const next = parent[curr] ?? curr;
      parent[curr] = parent[next] ?? next;
      curr = next;
    }
    return curr;
  };
  for (let i = 0; i < n; i++) {
    const pi = rawPts[i];
    if (!pi) continue;
    for (let j = i + 1; j < n; j++) {
      const pj = rawPts[j];
      if (!pj || distPlan(pi, pj) > WELD_TOL) continue;
      const ra = find(i);
      const rb = find(j);
      if (ra !== rb) parent[ra] = rb;
    }
  }
  return parent.map((_, idx) => find(idx));
}

function clusterPoints(rawPts: readonly PlanPoint[]): {
  readonly nodes: readonly GraphNode[];
  readonly pointToNode: readonly number[];
} {
  const roots = buildDisjointParents(rawPts);
  const rootToNode = new Map<number, number>();
  const sums: { x: number; y: number; count: number }[] = [];
  const pointToNode: number[] = [];

  for (let i = 0; i < rawPts.length; i++) {
    const pt = rawPts[i];
    const root = roots[i];
    if (!pt || root === undefined) {
      pointToNode.push(-1);
      continue;
    }
    let nodeId = rootToNode.get(root);
    if (nodeId === undefined) {
      nodeId = sums.length;
      rootToNode.set(root, nodeId);
      sums.push({ x: 0, y: 0, count: 0 });
    }
    const acc = sums[nodeId];
    if (acc) {
      acc.x += pt.x;
      acc.y += pt.y;
      acc.count += 1;
    }
    pointToNode.push(nodeId);
  }
  const nodes = sums.map((s, id) => ({
    id,
    x: roundMm(s.x / s.count),
    y: roundMm(s.y / s.count),
  }));
  return { nodes, pointToNode };
}

/** Clusters nearby points within `WELD_TOL` into canonical graph vertices and unique edges. */
function buildPlanarGraph(pieces: readonly RawSegment[]): {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly (readonly [number, number])[];
} {
  const rawPts = pieces.flatMap((piece) => [piece.a, piece.b]);
  const { nodes, pointToNode } = clusterPoints(rawPts);

  const seenEdges = new Set<string>();
  const edges: [number, number][] = [];
  for (let i = 0; i < pieces.length; i++) {
    const u = pointToNode[i * 2];
    const v = pointToNode[i * 2 + 1];
    if (u === undefined || v === undefined || u < 0 || v < 0 || u === v) continue;
    const key = u < v ? `${u}:${v}` : `${v}:${u}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    edges.push(u < v ? [u, v] : [v, u]);
  }
  return { nodes, edges };
}

/** Recursively removes dead-end spurs (degree <= 1 vertices) so rooms never get spikes. */
function pruneDanglingEdges(
  nodeCount: number,
  edges: readonly (readonly [number, number])[],
): readonly (readonly [number, number])[] {
  const adj = Array.from({ length: nodeCount }, () => new Set<number>());
  for (const [u, v] of edges) {
    adj[u]?.add(v);
    adj[v]?.add(u);
  }

  const queue: number[] = [];
  for (let i = 0; i < nodeCount; i++) {
    if (adj[i]?.size === 1) queue.push(i);
  }

  while (queue.length > 0) {
    const u = queue.pop();
    if (u === undefined) continue;
    const neighbors = adj[u];
    if (neighbors?.size !== 1) continue;
    const [v] = neighbors;
    if (v === undefined) continue;
    neighbors.delete(v);
    adj[v]?.delete(u);
    if (adj[v]?.size === 1) queue.push(v);
  }

  return edges.filter(([u, v]) => adj[u]?.has(v));
}

function isCollinearCorner(prev: PlanPoint, curr: PlanPoint, next: PlanPoint): boolean {
  const dx1 = curr.x - prev.x;
  const dy1 = curr.y - prev.y;
  const dx2 = next.x - curr.x;
  const dy2 = next.y - curr.y;
  const len1 = Math.hypot(dx1, dy1);
  const len2 = Math.hypot(dx2, dy2);
  if (len1 < 1e-6 || len2 < 1e-6) return true;
  const cross = Math.abs((dx1 * dy2 - dy1 * dx2) / (len1 * len2));
  const dot = (dx1 * dx2 + dy1 * dy2) / (len1 * len2);
  return cross < COLLINEAR_TOL && dot > 0;
}

/** Simplifies redundant collinear consecutive points, preserving duplicate bridge vertices. */
function simplifyFacePolygon(points: readonly PlanPoint[]): PlanPoint[] {
  if (points.length <= 3) return [...points];
  const counts = new Map<string, number>();
  for (const pt of points) {
    const k = `${pt.x}:${pt.y}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const out: PlanPoint[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    if (!prev || !curr || !next) continue;
    const isBridge = (counts.get(`${curr.x}:${curr.y}`) ?? 0) > 1;
    if (isBridge || !isCollinearCorner(prev, curr, next)) out.push(curr);
  }
  return out.length >= 3 ? out : [...points];
}

function buildHalfEdges(
  nodes: readonly GraphNode[],
  edges: readonly (readonly [number, number])[],
): { readonly halfEdges: readonly HalfEdge[]; readonly outgoing: readonly (readonly number[])[] } {
  const halfEdges: HalfEdge[] = [];
  const outgoing: number[][] = Array.from({ length: nodes.length }, () => []);

  for (const [u, v] of edges) {
    const nu = nodes[u];
    const nv = nodes[v];
    if (!nu || !nv) continue;
    const id1 = halfEdges.length;
    const id2 = id1 + 1;
    halfEdges.push(
      { id: id1, from: u, to: v, twin: id2, angle: Math.atan2(nv.y - nu.y, nv.x - nu.x) },
      { id: id2, from: v, to: u, twin: id1, angle: Math.atan2(nu.y - nv.y, nu.x - nv.x) },
    );
    outgoing[u]?.push(id1);
    outgoing[v]?.push(id2);
  }

  for (const list of outgoing) {
    list.sort((a, b) => (halfEdges[a]?.angle ?? 0) - (halfEdges[b]?.angle ?? 0));
  }
  return { halfEdges, outgoing };
}

function walkCycle(
  start: number,
  visited: Uint8Array,
  halfEdges: readonly HalfEdge[],
  nodes: readonly GraphNode[],
  nextOf: (edgeId: number) => number | undefined,
): PlanPoint[] | null {
  const cycle: PlanPoint[] = [];
  let curr: number | undefined = start;
  let steps = 0;
  const maxSteps = halfEdges.length + 2;

  while (curr !== undefined && !visited[curr] && steps++ < maxSteps) {
    visited[curr] = 1;
    const edge = halfEdges[curr];
    const node = edge ? nodes[edge.from] : undefined;
    if (node) cycle.push({ x: node.x, y: node.y });
    curr = nextOf(curr);
  }
  if (curr !== start || cycle.length < 3 || signedPolygonArea(cycle) <= MIN_FACE_AREA) {
    return null;
  }
  const simplified = simplifyFacePolygon(cycle);
  return polygonArea(simplified) > MIN_FACE_AREA ? simplified : null;
}

function traceMinimalCycles(
  nodes: readonly GraphNode[],
  edges: readonly (readonly [number, number])[],
): PlanPoint[][] {
  const { halfEdges, outgoing } = buildHalfEdges(nodes, edges);
  const indexOfInOutgoing = new Map<number, number>();
  for (const list of outgoing) {
    for (let idx = 0; idx < list.length; idx++) {
      const edgeId = list[idx];
      if (edgeId !== undefined) indexOfInOutgoing.set(edgeId, idx);
    }
  }

  const nextOf = (edgeId: number): number | undefined => {
    const edge = halfEdges[edgeId];
    if (!edge) return undefined;
    const list = outgoing[edge.to];
    const revIdx = indexOfInOutgoing.get(edge.twin);
    if (!list || revIdx === undefined || list.length === 0) return undefined;
    return list[(revIdx - 1 + list.length) % list.length];
  };

  const visited = new Uint8Array(halfEdges.length);
  const positiveCycles: PlanPoint[][] = [];
  for (let start = 0; start < halfEdges.length; start++) {
    if (visited[start]) continue;
    const found = walkCycle(start, visited, halfEdges, nodes, nextOf);
    if (found) positiveCycles.push(found);
  }
  return positiveCycles;
}

function faceKey(outline: readonly PlanPoint[]): string {
  let minIdx = 0;
  for (let i = 1; i < outline.length; i++) {
    const curr = outline[i];
    const best = outline[minIdx];
    if (curr && best && (curr.x < best.x || (curr.x === best.x && curr.y < best.y))) {
      minIdx = i;
    }
  }
  const parts: string[] = [];
  for (let i = 0; i < outline.length; i++) {
    const pt = outline[(minIdx + i) % outline.length];
    if (pt) parts.push(`${Math.round(pt.x * 100)},${Math.round(pt.y * 100)}`);
  }
  return `face_${parts.join("_")}`;
}

interface RawFaceInfo {
  readonly outline: PlanPoint[];
  readonly grossArea: number;
  readonly probe: Point;
}

function findImmediateParent(childIndex: number, all: readonly RawFaceInfo[]): number {
  const child = all[childIndex];
  if (!child) return -1;
  let bestParent = -1;
  let bestParentArea = Number.POSITIVE_INFINITY;
  for (let j = 0; j < all.length; j++) {
    if (j === childIndex) continue;
    const parent = all[j];
    if (!parent || parent.grossArea <= child.grossArea + 1e-4) continue;
    if (pointInPolygon(child.probe, parent.outline, false) && parent.grossArea < bestParentArea) {
      bestParent = j;
      bestParentArea = parent.grossArea;
    }
  }
  return bestParent;
}

function buildFacesWithHoles(withArea: readonly RawFaceInfo[]): RoomFace[] {
  const parentOf = withArea.map((_, i) => findImmediateParent(i, withArea));
  const faces: RoomFace[] = [];
  for (let i = 0; i < withArea.length; i++) {
    const entry = withArea[i];
    if (!entry) continue;
    const children = withArea.filter((_, j) => parentOf[j] === i);
    const holes = children.map((c) => c.outline);
    const holeArea = children.reduce((sum, c) => sum + c.grossArea, 0);
    const effectiveArea = Math.max(0, entry.grossArea - holeArea);
    if (effectiveArea < MIN_FACE_AREA) continue;
    faces.push({
      id: faceKey(entry.outline),
      outline: entry.outline,
      holes,
      area: roundMm(effectiveArea),
      labelPoint: polygonLabelPoint(entry.outline, holes),
    });
  }
  return faces;
}

/**
 * Extracts every enclosed indoor face from the planar wall graph of `plan`.
 * Handles T-junctions, crossing walls, dead-end spurs, islands inside rooms, and float tolerance.
 */
export function findRoomFaces(plan: Plan): readonly RoomFace[] {
  if (isOutdoorsPlan(plan)) return [];
  const rawSegments: RawSegment[] = (plan.walls ?? [])
    .filter((w) => isRoomWallKind(w.kind) && distPlan(w.begin, w.end) > WELD_TOL * 0.5)
    .map((w) => ({ a: w.begin, b: w.end }));
  if (rawSegments.length < 3) return [];

  const pieces = splitSegments(rawSegments);
  const { nodes, edges } = buildPlanarGraph(pieces);
  const pruned = pruneDanglingEdges(nodes.length, edges);
  if (pruned.length < 3) return [];

  const withArea: RawFaceInfo[] = traceMinimalCycles(nodes, pruned).map((outline) => ({
    outline,
    grossArea: polygonArea(outline),
    probe: polygonLabelPoint(outline),
  }));
  return buildFacesWithHoles(withArea);
}

function effectiveOverlap(outline: readonly PlanPoint[], face: RoomFace): number {
  let overlap = polygonOverlapArea(outline, face.outline);
  if (overlap <= 0) return 0;
  for (const hole of face.holes) {
    overlap -= polygonOverlapArea(outline, hole);
  }
  return Math.max(0, overlap);
}

const isAssignedRoom = (room: PlanRoom): boolean =>
  room.area !== null || Boolean(room.name?.trim());

interface FaceContender {
  readonly room: PlanRoom;
  readonly roomArea: number;
  readonly overlap: number;
}

function bestMatchingFace(
  room: PlanRoom,
  faces: readonly RoomFace[],
): { readonly faceIndex: number; readonly contender: FaceContender } | null {
  const roomArea = polygonArea(room.outline);
  if (roomArea < 1e-4) return null;
  let bestFaceIdx = -1;
  let bestOverlap = 0;
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    if (!face) continue;
    const ov = effectiveOverlap(room.outline, face);
    if (ov > bestOverlap) {
      bestOverlap = ov;
      bestFaceIdx = f;
    }
  }
  const matched = faces[bestFaceIdx];
  if (!matched) return null;
  const minNeeded = Math.min(0.05, Math.min(roomArea, matched.area) * 0.15);
  if (bestOverlap < minNeeded) return null;
  return { faceIndex: bestFaceIdx, contender: { room, roomArea, overlap: bestOverlap } };
}

function pickWinningRoom(contenders: FaceContender[]): PlanRoom | undefined {
  contenders.sort((a, b) =>
    Math.abs(b.roomArea - a.roomArea) > 1e-4 ? b.roomArea - a.roomArea : b.overlap - a.overlap,
  );
  return contenders[0]?.room;
}

/**
 * Recomputes indoor `PlanRoom.outline` polygons from the wall graph:
 * - Preserves non-indoor entries (balconies, grounds) untouched.
 * - Keeps only assigned indoor rooms (unassigned faces are never stored).
 * - Each stored room stays with the face that contains most of it.
 * - When two rooms merge into one face, the bigger room wins.
 */
export function syncRooms(plan: Plan): Plan {
  if (isOutdoorsPlan(plan)) return plan;

  const nonIndoor = (plan.rooms ?? []).filter((r) => !isIndoorRoom(r));
  const storedIndoor = (plan.rooms ?? []).filter((r) => isIndoorRoom(r) && isAssignedRoom(r));
  const faces = findRoomFaces(plan);

  if (faces.length === 0 || storedIndoor.length === 0) {
    return storedIndoor.length === 0 && nonIndoor.length === (plan.rooms ?? []).length
      ? plan
      : { ...plan, rooms: nonIndoor };
  }

  const faceContenders = new Map<number, FaceContender[]>();
  for (const room of storedIndoor) {
    const match = bestMatchingFace(room, faces);
    if (!match) continue;
    const list = faceContenders.get(match.faceIndex) ?? [];
    list.push(match.contender);
    faceContenders.set(match.faceIndex, list);
  }

  const syncedIndoor: PlanRoom[] = [];
  faces.forEach((face, idx) => {
    const contenders = faceContenders.get(idx);
    const winner = contenders ? pickWinningRoom(contenders) : undefined;
    if (winner) syncedIndoor.push({ ...winner, outline: face.outline });
  });

  return { ...plan, rooms: [...nonIndoor, ...syncedIndoor] };
}

/** Finds all enclosed faces on `plan` that currently have no assigned `PlanRoom`. */
export function unassignedRoomFaces(plan: Plan): readonly RoomFace[] {
  const faces = findRoomFaces(plan);
  const indoor = (plan.rooms ?? []).filter((r) => isIndoorRoom(r) && isAssignedRoom(r));
  return faces.filter(
    (face) => !indoor.some((room) => effectiveOverlap(room.outline, face) > face.area * 0.5),
  );
}

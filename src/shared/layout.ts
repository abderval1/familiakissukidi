import dagre from 'dagre';
import type { FamilyTree, TreeLayoutMode } from './types.ts';

const NODE_WIDTH = 244;
const NODE_HEIGHT = 104;

export function computeAutoLayout(
  tree: FamilyTree,
  mode: TreeLayoutMode
): Array<{ id: string; x: number; y: number }> {
  if (tree.persons.length === 0) return [];

  if (mode === 'vertical' || mode === 'horizontal') {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({
      rankdir: mode === 'vertical' ? 'TB' : 'LR',
      nodesep: mode === 'vertical' ? 70 : 56,
      ranksep: mode === 'vertical' ? 120 : 150,
      marginx: 40,
      marginy: 40,
    });

    for (const p of tree.persons) {
      g.setNode(p.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
    }

    // Add hierarchical edges first; keep spouses close via zero-weight or same-rank heuristic
    const hierarchicalEdges = tree.relations.filter(
      (r) => r.kind === 'parent_of' || r.kind === 'grandparent_of' || r.kind === 'uncle_aunt_of'
    );
    for (const rel of hierarchicalEdges) {
      if (g.hasNode(rel.sourceId) && g.hasNode(rel.targetId)) {
        g.setEdge(rel.sourceId, rel.targetId);
      }
    }

    dagre.layout(g);

    const posMap = new Map<string, { x: number; y: number }>();
    for (const p of tree.persons) {
      const node = g.node(p.id);
      if (node) {
        posMap.set(p.id, {
          x: Math.round(node.x - NODE_WIDTH / 2),
          y: Math.round(node.y - NODE_HEIGHT / 2),
        });
      }
    }

    // Align spouses adjacent to their partner on the same rank if they don't collide
    for (const rel of tree.relations) {
      if (rel.kind !== 'spouse_of') continue;
      const a = posMap.get(rel.sourceId);
      const b = posMap.get(rel.targetId);
      if (!a || !b) continue;
      if (mode === 'vertical') {
        const avgY = Math.round((a.y + b.y) / 2);
        a.y = avgY;
        b.y = avgY;
        if (Math.abs(a.x - b.x) < NODE_WIDTH + 30) {
          b.x = a.x + NODE_WIDTH + 48;
        }
      } else {
        const avgX = Math.round((a.x + b.x) / 2);
        a.x = avgX;
        b.x = avgX;
        if (Math.abs(a.y - b.y) < NODE_HEIGHT + 24) {
          b.y = a.y + NODE_HEIGHT + 36;
        }
      }
    }

    return tree.persons.map((p) => {
      const pos = posMap.get(p.id) ?? { x: p.x, y: p.y };
      return { id: p.id, x: pos.x, y: pos.y };
    });
  }

  // Build undirected adjacency for radial & organic layouts anchored at rootPersonId
  const rootId =
    tree.rootPersonId && tree.persons.some((p) => p.id === tree.rootPersonId)
      ? tree.rootPersonId
      : tree.persons[0].id;

  const adj = new Map<string, string[]>();
  for (const p of tree.persons) adj.set(p.id, []);
  for (const r of tree.relations) {
    adj.get(r.sourceId)?.push(r.targetId);
    adj.get(r.targetId)?.push(r.sourceId);
  }

  const levels = new Map<string, number>();
  const parentOf = new Map<string, string | null>();
  const queue: string[] = [rootId];
  levels.set(rootId, 0);
  parentOf.set(rootId, null);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const lvl = levels.get(cur) ?? 0;
    for (const nb of adj.get(cur) ?? []) {
      if (!levels.has(nb)) {
        levels.set(nb, lvl + 1);
        parentOf.set(nb, cur);
        queue.push(nb);
      }
    }
  }

  // Assign any disconnected components
  let nextDisconnectedIdx = 1;
  for (const p of tree.persons) {
    if (!levels.has(p.id)) {
      levels.set(p.id, nextDisconnectedIdx++);
      parentOf.set(p.id, rootId);
    }
  }

  if (mode === 'radial') {
    const byRing = new Map<number, string[]>();
    for (const [id, lvl] of levels.entries()) {
      const arr = byRing.get(lvl) ?? [];
      arr.push(id);
      byRing.set(lvl, arr);
    }

    const posMap = new Map<string, { x: number; y: number }>();
    const angleMap = new Map<string, number>();
    posMap.set(rootId, { x: 0, y: 0 });
    angleMap.set(rootId, 0);

    const maxLevel = Math.max(...Array.from(byRing.keys()));
    for (let lvl = 1; lvl <= maxLevel; lvl++) {
      const ringNodes = byRing.get(lvl) ?? [];
      // Sort by parent angle so children cluster near their parent sector
      ringNodes.sort((a, b) => {
        const pa = parentOf.get(a);
        const pb = parentOf.get(b);
        const angA = pa ? (angleMap.get(pa) ?? 0) : 0;
        const angB = pb ? (angleMap.get(pb) ?? 0) : 0;
        return angA - angB;
      });

      const radius = lvl * 280;
      const step = (Math.PI * 2) / Math.max(ringNodes.length, 1);
      ringNodes.forEach((id, idx) => {
        const angle = idx * step - Math.PI / 2;
        angleMap.set(id, angle);
        posMap.set(id, {
          x: Math.round(Math.cos(angle) * radius),
          y: Math.round(Math.sin(angle) * radius),
        });
      });
    }

    return tree.persons.map((p) => {
      const pos = posMap.get(p.id) ?? { x: p.x, y: p.y };
      return { id: p.id, x: pos.x, y: pos.y };
    });
  }

  // Organic mind-map layout (Mymap.ai style): root centered, branches split cleanly left and right
  const childrenMap = new Map<string, string[]>();
  for (const p of tree.persons) childrenMap.set(p.id, []);
  for (const [id, par] of parentOf.entries()) {
    if (par) childrenMap.get(par)?.push(id);
  }

  const posMap = new Map<string, { x: number; y: number }>();
  posMap.set(rootId, { x: 0, y: 0 });

  const rootBranches = childrenMap.get(rootId) ?? [];
  const leftBranches = rootBranches.filter((_, i) => i % 2 === 1);
  const rightBranches = rootBranches.filter((_, i) => i % 2 === 0);

  const countLeaves = (nodeId: string): number => {
    const ch = childrenMap.get(nodeId) ?? [];
    if (ch.length === 0) return 1;
    return ch.reduce((acc, c) => acc + countLeaves(c), 0);
  };

  const placeSubtree = (
    nodeId: string,
    dir: -1 | 1,
    depth: number,
    yStart: number,
    ySpan: number
  ) => {
    const yCenter = Math.round(yStart + ySpan / 2);
    const xPos = dir * depth * 310;
    posMap.set(nodeId, { x: xPos, y: yCenter });

    const children = childrenMap.get(nodeId) ?? [];
    if (children.length === 0) return;

    const totalLeaves = children.reduce((sum, c) => sum + countLeaves(c), 0);
    let cursor = yStart;
    for (const child of children) {
      const share = (countLeaves(child) / Math.max(totalLeaves, 1)) * ySpan;
      placeSubtree(child, dir, depth + 1, cursor, share);
      cursor += share;
    }
  };

  const placeSide = (branches: string[], dir: -1 | 1) => {
    if (branches.length === 0) return;
    const unitHeight = 150;
    const totalLeaves = branches.reduce((sum, b) => sum + countLeaves(b), 0);
    const totalHeight = Math.max(totalLeaves * unitHeight, branches.length * unitHeight);
    let cursor = -totalHeight / 2;
    for (const b of branches) {
      const span = (countLeaves(b) / Math.max(totalLeaves, 1)) * totalHeight;
      placeSubtree(b, dir, 1, cursor, span);
      cursor += span;
    }
  };

  placeSide(rightBranches, 1);
  placeSide(leftBranches, -1);

  return tree.persons.map((p) => {
    const pos = posMap.get(p.id) ?? { x: p.x, y: p.y };
    return { id: p.id, x: pos.x, y: pos.y };
  });
}

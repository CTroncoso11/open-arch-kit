import type { ArchZone, DiagramSpec } from 'oak-format/engine/types.js';
import { convertTexts } from '../../i18n/convert.js';

/** What a renderer would reject in an imported architecture or flow: repeated ids, edges or lanes naming missing nodes. */
export function structureProblems(spec: DiagramSpec): string[] {
  const problems: string[] = [];
  const nodeIds = new Set<string>();
  const seen = new Set<string>();
  const claim = (id: string): void => {
    if (seen.has(id)) problems.push(convertTexts().invariants.repeatedId(id));
    seen.add(id);
  };
  if (spec.type === 'architecture') {
    const walk = (zone: ArchZone): void => {
      claim(zone.id);
      for (const n of zone.nodes) {
        claim(n.id);
        nodeIds.add(n.id);
      }
      zone.zones.forEach(walk);
    };
    for (const n of spec.nodes) {
      claim(n.id);
      nodeIds.add(n.id);
    }
    spec.zones.forEach(walk);
  } else if (spec.type === 'flow') {
    for (const n of spec.nodes) {
      claim(n.id);
      nodeIds.add(n.id);
    }
    const inLane = new Set<string>();
    for (const lane of spec.lanes ?? []) {
      for (const id of lane.nodes) {
        if (!nodeIds.has(id)) problems.push(convertTexts().invariants.laneMissingNode(lane.id, id));
        if (inLane.has(id)) problems.push(convertTexts().invariants.nodeInTwoLanes(id));
        inLane.add(id);
      }
    }
  } else return problems;
  for (const e of spec.edges) {
    for (const end of [e.from, e.to]) if (!nodeIds.has(end)) problems.push(convertTexts().invariants.edgeEndNotNode(e.from, e.to, end));
  }
  return problems;
}

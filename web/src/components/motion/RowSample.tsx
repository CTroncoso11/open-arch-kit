import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { useInSight } from '../../hooks/useInSight';
import { finalMotion } from './motions';
import { MotionSample } from './MotionSample';

/** The sample of a row of the library, which plays while it is in sight. */
export function RowSample({ motion, colors }: { motion: MotionDefinition; colors: Definitions['colors'] }) {
  const { ref, playing } = useInSight<HTMLSpanElement>();
  return (
    <span ref={ref} className="flex flex-none">
      <MotionSample motion={finalMotion(motion, colors)} playing={playing} />
    </span>
  );
}

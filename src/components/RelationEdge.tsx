import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import type { RelationKind, TreeLayoutMode } from '../shared/types.ts';

export interface RelationEdgeData extends Record<string, unknown> {
  kind: RelationKind;
  label: string;
  layoutMode: TreeLayoutMode;
  highlighted: boolean;
  dimmed: boolean;
  canEdit: boolean;
  onDeleteEdge?: (edgeId: string) => void;
}

export type RelationFlowEdge = Edge<RelationEdgeData, 'relation'>;

export function RelationEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<RelationFlowEdge>) {
  const layoutMode = data?.layoutMode ?? 'vertical';
  const isCurved = layoutMode === 'organic' || layoutMode === 'radial';

  const [edgePath, labelX, labelY] = isCurved
    ? getBezierPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
      })
    : getSmoothStepPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
        borderRadius: 16,
      });

  const kind = data?.kind ?? 'parent_of';
  const highlighted = data?.highlighted ?? false;
  const dimmed = data?.dimmed ?? false;

  let stroke = '#94a3b8';
  let strokeDasharray: string | undefined;
  let strokeWidth = 1.75;

  if (kind === 'spouse_of') {
    stroke = '#b45309';
    strokeDasharray = '5 4';
  } else if (kind === 'sibling_of') {
    stroke = '#64748b';
    strokeDasharray = '3 3';
  }

  if (highlighted) {
    stroke = '#0f766e';
    strokeWidth = 3;
    strokeDasharray = undefined;
  } else if (selected) {
    stroke = '#0f172a';
    strokeWidth = 2.5;
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity: dimmed ? 0.22 : 1,
        }}
      />
      {(selected || highlighted) && data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            className="nodrag nopan flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm backdrop-blur-sm"
          >
            <span>{data.label}</span>
            {selected && data.canEdit && data.onDeleteEdge && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onDeleteEdge?.(id);
                }}
                className="ml-1 text-red-600 hover:text-red-700 font-semibold"
                title="Remover ligação"
              >
                ×
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

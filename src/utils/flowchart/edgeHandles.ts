import type {
  MermaidDirection,
  MermaidEdgeData,
  NodeShape,
} from '../../types/editor';

export type FlowchartHandleSide = 'top' | 'right' | 'bottom' | 'left';

export interface NodeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResolvedEdgeHandles {
  sourceHandle: FlowchartHandleSide;
  targetHandle: FlowchartHandleSide;
}

const PRIMARY_AXIS_BIAS = 2.2;

export function getFallbackNodeSize(shape: NodeShape): { width: number; height: number } {
  switch (shape) {
    case 'diamond':
      return { width: 120, height: 120 };
    case 'circle':
      return { width: 96, height: 96 };
    case 'double_circle':
      return { width: 104, height: 104 };
    case 'cylinder':
    case 'cyl_modern':
      return { width: 150, height: 68 };
    case 'doc':
      return { width: 150, height: 62 };
    default:
      return { width: 150, height: 52 };
  }
}

function getDirectionDefaultHandles(direction: MermaidDirection): ResolvedEdgeHandles {
  switch (direction) {
    case 'BT':
      return { sourceHandle: 'top', targetHandle: 'bottom' };
    case 'LR':
      return { sourceHandle: 'right', targetHandle: 'left' };
    case 'RL':
      return { sourceHandle: 'left', targetHandle: 'right' };
    case 'TD':
    default:
      return { sourceHandle: 'bottom', targetHandle: 'top' };
  }
}

function getSelfLoopHandles(direction: MermaidDirection): ResolvedEdgeHandles {
  if (direction === 'LR' || direction === 'RL') {
    return { sourceHandle: 'top', targetHandle: 'right' };
  }
  return { sourceHandle: 'right', targetHandle: 'bottom' };
}

function shouldOffsetReverseEdge(
  direction: MermaidDirection,
  dx: number,
  dy: number,
  sourceId: string,
  targetId: string
): boolean {
  switch (direction) {
    case 'BT':
      return dy !== 0 ? dy > 0 : sourceId > targetId;
    case 'LR':
      return dx !== 0 ? dx < 0 : sourceId > targetId;
    case 'RL':
      return dx !== 0 ? dx > 0 : sourceId > targetId;
    case 'TD':
    default:
      return dy !== 0 ? dy < 0 : sourceId > targetId;
  }
}

function resolveBaseHandles(
  source: NodeBounds,
  target: NodeBounds,
  direction: MermaidDirection
): { handles: ResolvedEdgeHandles; dx: number; dy: number } {
  const dx = target.x + target.width / 2 - (source.x + source.width / 2);
  const dy = target.y + target.height / 2 - (source.y + source.height / 2);

  if (dx === 0 && dy === 0) {
    return { handles: getDirectionDefaultHandles(direction), dx, dy };
  }

  const horizontalGap = Math.max(
    target.x - (source.x + source.width),
    source.x - (target.x + target.width)
  );
  const verticalGap = Math.max(
    target.y - (source.y + source.height),
    source.y - (target.y + target.height)
  );
  const isHorizontalLayout = direction === 'LR' || direction === 'RL';

  let useHorizontal: boolean;
  if (horizontalGap > 0 && verticalGap <= 0) {
    useHorizontal = true;
  } else if (verticalGap > 0 && horizontalGap <= 0) {
    useHorizontal = false;
  } else if (horizontalGap > 0 && verticalGap > 0) {
    useHorizontal = isHorizontalLayout
      ? Math.abs(dy) <= Math.abs(dx) * PRIMARY_AXIS_BIAS
      : Math.abs(dx) > Math.abs(dy) * PRIMARY_AXIS_BIAS;
  } else {
    useHorizontal =
      Math.abs(dx) === Math.abs(dy) ? isHorizontalLayout : Math.abs(dx) > Math.abs(dy);
  }

  const handles: ResolvedEdgeHandles = useHorizontal
    ? dx >= 0
      ? { sourceHandle: 'right', targetHandle: 'left' }
      : { sourceHandle: 'left', targetHandle: 'right' }
    : dy >= 0
      ? { sourceHandle: 'bottom', targetHandle: 'top' }
      : { sourceHandle: 'top', targetHandle: 'bottom' };

  return { handles, dx, dy };
}

export function resolveAutoEdgeHandles(
  edges: ReadonlyArray<Pick<MermaidEdgeData, 'id' | 'source' | 'target'>>,
  nodeBoundsMap: ReadonlyMap<string, NodeBounds>,
  direction: MermaidDirection
): Map<string, ResolvedEdgeHandles> {
  const edgePairSet = new Set<string>();
  for (const edge of edges) {
    edgePairSet.add(`${edge.source}\0${edge.target}`);
  }

  const result = new Map<string, ResolvedEdgeHandles>();

  for (const edge of edges) {
    if (edge.source === edge.target) {
      result.set(edge.id, getSelfLoopHandles(direction));
      continue;
    }

    const sourceBounds = nodeBoundsMap.get(edge.source);
    const targetBounds = nodeBoundsMap.get(edge.target);
    if (!sourceBounds || !targetBounds) {
      result.set(edge.id, getDirectionDefaultHandles(direction));
      continue;
    }

    const { handles, dx, dy } = resolveBaseHandles(sourceBounds, targetBounds, direction);
    const hasReverseEdge = edgePairSet.has(`${edge.target}\0${edge.source}`);

    if (
      hasReverseEdge &&
      shouldOffsetReverseEdge(direction, dx, dy, edge.source, edge.target)
    ) {
      const isVertical = handles.sourceHandle === 'bottom' || handles.sourceHandle === 'top';
      result.set(
        edge.id,
        isVertical
          ? { sourceHandle: 'right', targetHandle: 'right' }
          : { sourceHandle: 'bottom', targetHandle: 'bottom' }
      );
      continue;
    }

    result.set(edge.id, handles);
  }

  return result;
}

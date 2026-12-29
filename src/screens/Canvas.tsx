import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Background, Controls, ReactFlow, ReactFlowProvider, useReactFlow, type EdgeTypes, type NodeTypes } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import '../components/canvas/canvas.css';
import { useCanvas, useCanvasSaves } from '../api/canvas';
import { errorMessage } from '../api/errors';
import { CanvasActionsProvider, type CanvasActions } from '../components/canvas/CanvasActions';
import { LinkArrow } from '../components/canvas/LinkArrow';
import { QuickDump } from '../components/canvas/QuickDump';
import { SaveState } from '../components/canvas/SaveState';
import { SegmentBox } from '../components/canvas/SegmentBox';
import { ThoughtCard } from '../components/canvas/ThoughtCard';
import { isThought, nodeBox, type CanvasNode, type LinkEdge } from '../components/canvas/nodes';
import { useCanvasMap } from '../components/canvas/useCanvasMap';
import { Icon } from '../components/Icon';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { useToast } from '../components/Toast';
import { SECONDARY, plural } from '../components/ui';
import { centreOf, type Point } from '../shared/exec/canvas';
import { isEditableTarget } from '../lib/keys';

const NODE_TYPES: NodeTypes = { thought: ThoughtCard, segment: SegmentBox };
const EDGE_TYPES: EdgeTypes = { link: LinkArrow };
const DELETE_KEYS = ['Delete', 'Backspace'];
const FIT = { padding: 0.12, maxZoom: 1 };

/** What a deletion says, beside its Undo. */
function deletedText(nodes: readonly CanvasNode[], links: number): string {
  if (nodes.length === 0) return links === 1 ? 'Unlinked' : `Removed ${plural(links, 'link')}`;
  if (nodes.length > 1) return `Deleted ${nodes.length} things`;
  return isThought(nodes[0]) ? 'Deleted the thought' : 'Deleted the segment. Its thoughts are still here.';
}

/** Sends what is not saved yet when the page is put away, and warns before closing only when it cannot be sent. */
function useSaveOnLeaving(queue: ReturnType<typeof useCanvasSaves>['queue']) {
  useEffect(() => {
    const onHide = () => queue.sendNow();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') queue.sendNow();
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (queue.getStatus() === 'failing') event.preventDefault();
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('visibilitychange', onVisibility);
      queue.sendNow();
    };
  }, [queue]);
}

function CanvasScreen() {
  const saves = useCanvasSaves();
  const { queue } = saves;
  const loaded = useCanvas();
  const { data, refetch } = loaded;
  const map = useCanvasMap(queue);
  const { load, remove: takeAway, addThought, addSegment } = map;
  const flow = useReactFlow<CanvasNode, LinkEdge>();
  const toast = useToast();
  const [ready, setReady] = useState(false);
  const [editingId, edit] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  useSaveOnLeaving(queue);

  // A read that was overtaken by a change made here is already out of date; the next one will have it.
  useEffect(() => {
    if (!data || (ready && data.revision !== queue.getRevision())) return;
    load(data.canvas);
    setReady(true);
    // Only when a read lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Refused: say why, and show what is really there.
  useEffect(
    () =>
      saves.onRefused((error) => {
        toast.show(`Could not save that: ${errorMessage(error)}`);
        void refetch();
      }),
    [saves, toast, refetch]
  );

  /** Runs `add` with the middle of what is on the screen, and brings what it added into view if it had to go elsewhere. */
  const addInView = useCallback(
    (add: (middle: Point) => string): string => {
      const view = area.current?.getBoundingClientRect() ?? new DOMRect();
      const middle = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
      const id = add(flow.screenToFlowPosition(middle));
      requestAnimationFrame(() => {
        const node = flow.getNode(id);
        if (!node) return;
        const centre = centreOf(nodeBox(node));
        const at = flow.flowToScreenPosition(centre);
        const visible = at.x > view.left && at.x < view.right && at.y > view.top && at.y < view.bottom;
        if (!visible) void flow.setCenter(centre.x, centre.y, { zoom: flow.getZoom(), duration: 250 });
      });
      return id;
    },
    [flow]
  );

  const remove = useCallback(
    (nodeIds: readonly string[], edgeIds: readonly string[]) => {
      const gone = flow.getNodes().filter((node) => nodeIds.includes(node.id));
      if (gone.length === 0 && edgeIds.length === 0) return;
      const undo = takeAway(nodeIds, edgeIds);
      toast.show(deletedText(gone, edgeIds.length), { label: 'Undo', run: undo });
    },
    [flow, takeAway, toast]
  );

  const actions = useMemo<CanvasActions>(
    () => ({ setText: map.setText, setTitle: map.setTitle, setColor: map.setColor, setLabel: map.setLabel, overId: map.overId, editingId, edit, remove }),
    [map.setText, map.setTitle, map.setColor, map.setLabel, map.overId, editingId, remove]
  );

  /** Enter on the one selected item writes in it. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || isEditableTarget(event.target) || (event.target instanceof HTMLElement && event.target.closest('button'))) return;
    const selected = flow.getNodes().filter((node) => node.selected);
    if (selected.length !== 1) return;
    event.preventDefault();
    edit(selected[0].id);
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 md:px-6 dark:border-ink-muted">
        <h1 className="text-xl font-semibold tracking-tight max-md:sr-only">Canvas</h1>
        <QuickDump onAdd={(content) => addInView((middle) => addThought(content, middle))} />
        <div className="flex items-center gap-3 max-md:w-full max-md:justify-between">
          <button type="button" disabled={!ready} onClick={() => edit(addInView(addSegment))} className={SECONDARY}>
            <Icon name="plus" className="h-4 w-4" />
            New Segment
          </button>
          <SaveState queue={queue} />
        </div>
      </div>
      <div ref={area} aria-label="Thought canvas" role="region" onKeyDown={onKeyDown} className="relative min-h-0 flex-1">
        {!ready && <div className="p-6">{loaded.isError ? <LoadError what="the canvas" error={loaded.error} onRetry={() => void refetch()} /> : <Loading what="the canvas" />}</div>}
        {ready && (
          <CanvasActionsProvider value={actions}>
            <div className="absolute inset-0">
              <ReactFlow<CanvasNode, LinkEdge>
                className="canvas-flow"
                nodes={map.nodes}
                edges={map.edges}
                nodeTypes={NODE_TYPES}
                edgeTypes={EDGE_TYPES}
                onNodesChange={map.onNodesChange}
                onEdgesChange={map.onEdgesChange}
                onConnect={(link) => map.link(link.source, link.target)}
                isValidConnection={(link) => map.canLink(link.source, link.target)}
                onBeforeDelete={async ({ nodes, edges }) => {
                  // Deleted here, so the key and the button do the same and both can be undone.
                  const nodeIds = nodes.map((node) => node.id);
                  remove(nodeIds, nodeIds.length > 0 ? edges.filter((edge) => edge.selected).map((edge) => edge.id) : edges.map((edge) => edge.id));
                  return false;
                }}
                deleteKeyCode={DELETE_KEYS}
                zoomOnDoubleClick={false}
                connectOnClick={false}
                elevateNodesOnSelect={false}
                elevateEdgesOnSelect={false}
                nodeDragThreshold={3}
                minZoom={0.1}
                maxZoom={2}
                fitView
                fitViewOptions={FIT}
              >
                <Background gap={24} size={1.5} />
                <Controls showInteractive={false} fitViewOptions={FIT} />
              </ReactFlow>
            </div>
            {map.nodes.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center">
                <p className="font-medium">Nothing on your mind yet</p>
                <p className="text-sm text-ink-muted">Type a thought above and press Enter. It lands here, ready to move, group and link.</p>
              </div>
            )}
          </CanvasActionsProvider>
        )}
      </div>
    </section>
  );
}

/** Thoughts as cards on an endless canvas, grouped in coloured segments and joined by arrows. Everything saves itself. */
export default function Canvas() {
  return (
    <ReactFlowProvider>
      <CanvasScreen />
    </ReactFlowProvider>
  );
}

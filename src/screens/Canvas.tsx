import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Background, Controls, ReactFlow, ReactFlowProvider, useReactFlow, type EdgeTypes, type NodeTypes } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import '../components/canvas/canvas.css';
import { areaCanvas, projectCanvas, useAddNews, useCanvas, useCanvasSaves, type CanvasAddress, type LoadedCanvas } from '../api/canvas';
import { errorMessage } from '../api/errors';
import { CanvasActionsProvider, type CanvasActions } from '../components/canvas/CanvasActions';
import { LinkArrow } from '../components/canvas/LinkArrow';
import { QuickDump } from '../components/canvas/QuickDump';
import { SaveState } from '../components/canvas/SaveState';
import { SegmentBox } from '../components/canvas/SegmentBox';
import { ThoughtCard } from '../components/canvas/ThoughtCard';
import { isSegment, isThought, nodeBox, type CanvasNode, type LinkEdge } from '../components/canvas/nodes';
import { useCanvasMap } from '../components/canvas/useCanvasMap';
import { Icon } from '../components/Icon';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { RagBadge } from '../components/RagBadge';
import { useToast } from '../components/Toast';
import { LINK, SECONDARY, plural } from '../components/ui';
import type { OwnedCanvas } from '../shared/exec/canvasSchemas';
import { TITLE_BAR, centreOf, type Point } from '../shared/exec/canvas';
import { isEditableTarget } from '../lib/keys';

const NODE_TYPES: NodeTypes = { thought: ThoughtCard, segment: SegmentBox };
const EDGE_TYPES: EdgeTypes = { link: LinkArrow };
const DELETE_KEYS = ['Delete', 'Backspace'];
const FIT = { padding: 0.12, maxZoom: 1 };

/**
 * Where the canvas opens. A whole project, or any canvas on a phone, does not fit in
 * letters that can be read: it opens at full size where it begins. Fit View shows all of it.
 */
function startOf({ segments, thoughts }: LoadedCanvas['canvas'], big: boolean) {
  const phone = window.innerWidth < 768;
  const [segment] = segments;
  const card = thoughts.find((thought) => thought.segmentId === segment?.id) ?? thoughts[0];
  const at = phone ? (card ?? segment) : segment;
  return at && (big || phone) ? { ...FIT, minZoom: 1, nodes: [{ id: at.id }] } : FIT;
}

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

/** Which canvas this is, and the way to the others: up from a project to its area where that has a canvas, and from there to all of them. */
function Heading({ project, area }: Partial<Pick<OwnedCanvas, 'project' | 'area'>>) {
  if (!project && !area) {
    return (
      <div className="flex items-center gap-3 max-md:w-full max-md:justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Canvas</h1>
        <Link to="/canvas/projects" className={`${LINK} whitespace-nowrap text-sm`}>Project canvases</Link>
      </div>
    );
  }
  const up = project && area ? { to: `/canvas/areas/${area.area}`, label: area.name } : { to: '/canvas/projects', label: 'All canvases' };
  return (
    <div className="min-w-0 max-md:w-full md:max-w-[22rem]">
      <Link to={up.to} className="-ml-1 inline-flex items-center gap-0.5 rounded-md px-1 text-sm text-ink-muted hover:text-ink dark:hover:text-paper">
        <Icon name="back" className="h-4 w-4" />
        {up.label}
      </Link>
      <div className="flex items-center gap-3">
        <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight" title={project?.name ?? area?.name}>
          {project ? <Link to={`/projects/${project.id}`} className="underline-offset-2 hover:underline">{project.name}</Link> : area?.name}
        </h1>
        {project && <RagBadge rag={project.rag} />}
      </div>
    </div>
  );
}

/** Offers what has been gained since the canvas was drawn. */
function News({ address, count, onAdded }: { address: NonNullable<CanvasAddress>; count: number; onAdded: (loaded: LoadedCanvas) => void }) {
  const add = useAddNews(address);
  const toast = useToast();
  if (count === 0) return null;
  return (
    <button type="button" disabled={add.isPending} onClick={() => add.mutate(undefined, { onSuccess: onAdded, onError: (error) => toast.show(`Could not add them: ${errorMessage(error)}`) })} className={SECONDARY}>
      <Icon name="plus" className="h-4 w-4" />
      Add {plural(count, 'new card')}
    </button>
  );
}

function CanvasScreen({ address }: { address: CanvasAddress }) {
  const saves = useCanvasSaves();
  const { queue } = saves;
  const loaded = useCanvas(address);
  const { data, refetch } = loaded;
  const map = useCanvasMap(queue, address?.id);
  const { load, remove: takeAway, addThought, addSegment } = map;
  const flow = useReactFlow<CanvasNode, LinkEdge>();
  const toast = useToast();
  const [ready, setReady] = useState(false);
  const [editingId, edit] = useState<string | null>(null);
  const [arriving, setArriving] = useState<readonly string[]>([]);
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
        const seen = (point: Point) => point.x > view.left && point.x < view.right && point.y > view.top && point.y < view.bottom;
        if (isSegment(node)) {
          // Its title is about to be typed in, so that has to show too.
          const title = flow.flowToScreenPosition({ x: centre.x, y: node.position.y });
          if (!seen(at) || !seen({ ...title, y: title.y - TITLE_BAR })) void flow.fitView({ nodes: [{ id }], maxZoom: flow.getZoom(), duration: 250 });
        } else if (!seen(at)) void flow.setCenter(centre.x, centre.y, { zoom: flow.getZoom(), duration: 250 });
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

  /** Remembers which segments were just added, to move over to them once they are drawn. */
  const awaitNew = ({ canvas }: LoadedCanvas) => setArriving(canvas.segments.map((segment) => segment.id).filter((id) => !flow.getNode(id)));
  useEffect(() => {
    if (arriving.length === 0 || !arriving.every((id) => map.nodes.some((node) => node.id === id))) return;
    setArriving([]);
    requestAnimationFrame(() => void flow.fitView({ nodes: arriving.map((id) => ({ id })), padding: 0.2, maxZoom: 1, duration: 400 }));
  }, [arriving, map.nodes, flow]);

  if (address && loaded.error?.code === 'NOT_FOUND') return <div className="p-6"><EmptyState title="There is no such canvas."><Link to="/canvas/projects" className={LINK}>Project canvases</Link></EmptyState></div>;
  const start = data ? startOf(data.canvas, address !== null) : FIT;

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 md:px-6 dark:border-edge">
        <Heading project={data?.canvas.project} area={data?.canvas.area} />
        <QuickDump onAdd={(content) => addInView((middle) => addThought(content, middle))} />
        <div className="flex items-center gap-3 max-md:w-full max-md:justify-between">
          <button type="button" disabled={!ready} onClick={() => edit(addInView(addSegment))} className={SECONDARY}>
            <Icon name="plus" className="h-4 w-4" />
            New Segment
          </button>
          {address && ready && <News address={address} count={data?.canvas.news ?? 0} onAdded={awaitNew} />}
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
                fitViewOptions={start}
              >
                <Background gap={24} size={1.5} />
                <Controls showInteractive={false} fitViewOptions={FIT} />
              </ReactFlow>
            </div>
            {map.nodes.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center">
                <p className="font-medium">{address ? 'Nothing here yet' : 'Nothing on your mind yet'}</p>
                <p className="text-sm text-ink-muted">Type a thought above and press Enter. It lands here, ready to move, group and link.</p>
              </div>
            )}
          </CanvasActionsProvider>
        )}
      </div>
    </section>
  );
}

/** Thoughts as cards on an endless canvas, grouped in coloured segments and joined by arrows. Everything saves itself. At a project's or an area's address, that one's own. */
export default function Canvas() {
  const { id, area } = useParams();
  const address = useMemo(() => (id ? projectCanvas(id) : area ? areaCanvas(area) : null), [id, area]);
  return (
    <ReactFlowProvider key={address?.path}>
      <CanvasScreen address={address} />
    </ReactFlowProvider>
  );
}

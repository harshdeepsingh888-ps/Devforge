import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";

import { api } from "../api/api";
import { AddReviewDialog } from "../components/work-stream/AddReviewDialog";
import { Board } from "../components/work-stream/Board";
import { DropItemDialog } from "../components/work-stream/DropItemDialog";
import { DeleteItemDialog } from "../components/work-stream/DeleteItemDialog";
import { FillFromRepository } from "../components/work-stream/FillFromRepository";
import { IdeaList } from "../components/work-stream/IdeaList";
import { ItemList } from "../components/work-stream/ItemList";
import { MoveToProjectDialog } from "../components/work-stream/MoveToProjectDialog";
import { ProjectHeader } from "../components/work-stream/ProjectHeader";
import { WorkItemInspector } from "../components/work-stream/WorkItemInspector";
import {
  ALERT,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
} from "../components/ui/controls";
import { useNavigate } from "../context/NavigateContext";
import { usePeople } from "../context/PeopleContext";
import { useCreatedItems, useNewItemForm } from "../context/NewItemContext";
import { useReturns } from "../hooks/useReturns";
import { useTitle } from "../hooks/useTitle";
import { NO_FILTERS, canDrop, filterItems, isIdea, type ItemFilters } from "../services/board";
import { readLook, writeLook, type ProjectLook } from "../services/project-look";
import { buildPath } from "../services/routes";
import { assigneesOf, changedLabel, refusedLabel } from "../services/item-selection";
import { SEARCH_TEXT_MIN } from "../services/search";
import { resolveSelectedItem } from "../services/work-item-selection";
import type {
  ItemsChange,
  Project,
  WorkItem,
  WorkflowDetails,
  WorkflowState,
  Workspace,
} from "../types/api.types";

interface WorkStreamProps {
  workspace: Workspace;
  project: Project;
  /** All of the workspace. */
  projects: Project[];
  /**
   * The work item named by the address, or null. The address owns this: the
   * screen only reads it and asks for changes through the callbacks below.
   */
  selectedItemId: string | null;
  /** Open this item (or switch to it, if one is already open). */
  onSelectItem: (itemId: string) => void;
  /** Close the open item. */
  onCloseItem: () => void;
  /**
   * The address names an item this project does not have, or no longer has
   * (it was just deleted). Replace it with the project's own address.
   */
  onItemNotFound: () => void;
}

const inOrder = (details: WorkflowDetails): WorkflowDetails => ({
  ...details,
  states: [...details.states].sort((a, b) => a.position - b.position),
});

async function loadWorkflow(
  workspaceId: string,
  workflowId: string,
): Promise<WorkflowDetails> {
  const details = await api.getWorkflowDetails(workspaceId, workflowId);
  return inOrder(details);
}

/** The server takes this many in one request. */
const CHANGE_LIMIT = 50;

const messageOf = (err: unknown, fallback: string): string =>
  err instanceof Error ? err.message : fallback;

export const WorkStream: React.FC<WorkStreamProps> = ({
  workspace,
  project,
  projects,
  selectedItemId,
  onSelectItem,
  onCloseItem,
  onItemNotFound,
}) => {
  const [items, setItems] = useState<WorkItem[]>([]);
  // Which project `items` belongs to. This screen stays mounted when the
  // project changes, so the list can briefly be the previous project's.
  const [itemsLoadedFor, setItemsLoadedFor] = useState<string | null>(null);
  const [workflow, setWorkflow] = useState<WorkflowDetails | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  const navigate = useNavigate();
  const [look, setLook] = useState<ProjectLook>(() => readLook(window.location.search));
  const [lookIsOf, setLookIsOf] = useState(project.id);
  if (lookIsOf !== project.id) {
    setLookIsOf(project.id);
    // An address without a query, as in the sidebar, keeps the view and drops the filters.
    setLook(window.location.search ? readLook(window.location.search) : { ...look, filters: NO_FILTERS });
  }
  const { view, filters } = look;
  const setView = (next: ProjectLook["view"]): void =>
    setLook((current) => ({ ...current, view: next }));
  const setFilters = (next: ItemFilters): void =>
    setLook((current) => ({ ...current, filters: next }));
  // Opening and closing an item changes the address, so it is written there again.
  useEffect(() => {
    const search = writeLook(look);
    if (window.location.search === search) return;
    try {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${search}${window.location.hash}`,
      );
    } catch {
      // Browsers refuse too many changes in a row. The next one brings it up to date.
    }
  }, [look, project.id, selectedItemId]);
  const openForm = useNewItemForm();
  const [isItemWide, setIsItemWide] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<WorkItem | null>(null);

  const [itemToDrop, setItemToDrop] = useState<WorkItem | null>(null);
  const [itemToMove, setItemToMove] = useState<WorkItem | null>(null);
  const [isAddingReview, setIsAddingReview] = useState(false);
  /** Somebody followed a link to an item that is not here. */
  const [isItemGone, setIsItemGone] = useState(false);
  const deletedHereRef = useRef<string | null>(null);

  const role = workspace.membership?.role;
  const canEdit = role !== "VIEWER";
  const canManage = role === "OWNER" || role === "ADMIN";
  const isArchived = project.status === "ARCHIVED";
  const canAdd = canEdit && !isArchived;
  const otherProjects = projects.filter(
    ({ id, status }) => id !== project.id && status !== "ARCHIVED",
  );
  const isLoading = itemsLoadedFor !== project.id && !loadError;

  // The open item is not reset here: it comes from the address, and a new
  // project arrives with its own address.
  useEffect(() => {
    let isCurrent = true;
    setItemsLoadedFor(null);
    setLoadError(null);
    setMoveError(null);
    setIsItemGone(false);

    const load = async (): Promise<void> => {
      const [loadedItems, workflows] = await Promise.all([
        api.getWorkItems(workspace.id, project.id),
        api.getWorkflows(workspace.id),
      ]);
      const workflowId =
        loadedItems[0]?.workflowId ??
        (workflows.find(({ isDefault }) => isDefault) ?? workflows[0])?.id;
      const details = workflowId
        ? await loadWorkflow(workspace.id, workflowId)
        : null;

      if (isCurrent) {
        setItems(loadedItems);
        setWorkflow(details);
        setItemsLoadedFor(project.id);
      }
    };

    load().catch((err: unknown) => {
      console.error("Failed to load work stream data:", err);
      if (isCurrent) {
        setItems([]);
        setWorkflow(null);
        setLoadError(messageOf(err, "The work items could not be loaded."));
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [workspace.id, project.id, reloads]);

  const returns = useReturns() + usePeople().version;
  const lastReturns = useRef(returns);
  /** Goes up with every change made here, which a list asked for before does not have. */
  const changesRef = useRef(0);
  const shownProjectRef = useRef(project.id);
  shownProjectRef.current = project.id;
  useEffect(() => {
    if (lastReturns.current === returns) return;
    lastReturns.current = returns;
    // Nothing to bring up to date yet.
    if (itemsLoadedFor !== project.id) return;
    let isCurrent = true;
    const changes = changesRef.current;

    api.getWorkItems(workspace.id, project.id).then(
      (loaded) => {
        if (!isCurrent || changes !== changesRef.current) return;
        // The first item brings the columns along.
        if (!workflow && loaded.length > 0) setReloads((current) => current + 1);
        else setItems(loaded);
      },
      (err: unknown) => console.error("Failed to refresh the work items:", err),
    );

    return () => {
      isCurrent = false;
    };
  }, [returns, workspace.id, project.id, itemsLoadedFor, workflow]);

  // A state can be new: the first item nobody will do brings it along, and somebody else
  // can add a column. Without it the item would be nowhere on this screen.
  const workflowId = workflow?.workflow.id;
  const unknownStates = [
    ...new Set(
      items
        .filter(
          (item) =>
            item.workflowId === workflowId &&
            !workflow?.states.some(({ id }) => id === item.workflowStateId),
        )
        .map((item) => item.workflowStateId),
    ),
  ].join();
  useEffect(() => {
    if (!workflowId || !unknownStates) return;
    let isCurrent = true;
    loadWorkflow(workspace.id, workflowId).then(
      (details) => {
        if (isCurrent) setWorkflow(details);
      },
      (err: unknown) => console.error("Failed to refresh the columns:", err),
    );
    return () => {
      isCurrent = false;
    };
  }, [workspace.id, workflowId, unknownStates, returns]);

  const replaceItem = useCallback((updated: WorkItem): void => {
    changesRef.current += 1;
    // Somebody moved it to another project. Left out here, it is looked for there.
    const isElsewhere = Boolean(updated.projectId) && updated.projectId !== shownProjectRef.current;
    setItems((current) =>
      isElsewhere
        ? current.filter(({ id }) => id !== updated.id)
        : current.map((item) => (item.id === updated.id ? updated : item)),
    );
  }, []);

  /**
   * Shows the move at once, and puts the item back if the server refuses it.
   * Answers with what went wrong, or null.
   */
  const moveItem = async (
    item: WorkItem,
    target: WorkflowState,
  ): Promise<string | null> => {
    replaceItem({ ...item, workflowStateId: target.id, ideaSince: null, nextSince: null });
    try {
      replaceItem(await api.transitionWorkItem(workspace.id, item.id, target.id));
      return null;
    } catch (err) {
      replaceItem(item);
      return `"${item.title}" was not moved. ${messageOf(err, "")}`.trim();
    }
  };

  /** Something is not as this screen thought. */
  const readAgain = async (): Promise<void> => {
    const changes = changesRef.current;
    try {
      const loaded = await api.getWorkItems(workspace.id, project.id);
      if (changes === changesRef.current && shownProjectRef.current === project.id) setItems(loaded);
    } catch (err) {
      console.error("Failed to refresh the work items:", err);
    }
  };

  const changeItems = async (itemIds: string[], change: ItemsChange): Promise<string> => {
    setMoveError(null);
    let changed = 0;
    let unchanged = 0;
    const reasons: string[] = [];
    try {
      for (let at = 0; at < itemIds.length; at += CHANGE_LIMIT) {
        const some = itemIds.slice(at, at + CHANGE_LIMIT);
        const answer = await api.changeWorkItems(
          workspace.id,
          project.id,
          some,
          change,
          "assigneeUserId" in change ? assigneesOf(items, some) : undefined,
        );
        answer.changed.forEach(replaceItem);
        changed += answer.changed.length;
        unchanged += answer.unchangedCount;
        reasons.push(...answer.refused.map(({ reason }) => reason));
      }
      setMoveError(refusedLabel(reasons));
      if (reasons.length > 0) await readAgain();
      return changedLabel(changed, unchanged);
    } catch (err) {
      setMoveError(`Not every item was changed. ${messageOf(err, "")}`.trim());
      await readAgain();
      return "";
    }
  };

  const handleTextNotSaved = useCallback((item: WorkItem, reason: string): void => {
    setMoveError(`Your text for "${item.title}" was not saved. ${reason} Open the item to find it.`);
  }, []);

  const handleCreated = async (created: WorkItem): Promise<void> => {
    changesRef.current += 1;
    setItems((current) => [created, ...current]);
    // Ideas and work are not shown together.
    if (isIdea(created) !== (view === "IDEAS")) setView(isIdea(created) ? "IDEAS" : "BOARD");

    if (!workflow && created.workflowId) {
      try {
        setWorkflow(await loadWorkflow(workspace.id, created.workflowId));
      } catch {
        setReloads((current) => current + 1);
      }
    }
  };

  useCreatedItems((created) => {
    if (created.projectId !== project.id) return false;
    void handleCreated(created);
    return true;
  });

  const handleDropped = (dropped: WorkItem): void => {
    replaceItem(dropped);
    setItemToDrop(null);
  };

  const handleDeleted = (itemId: string): void => {
    deletedHereRef.current = itemId;
    changesRef.current += 1;
    setItems((current) => current.filter(({ id }) => id !== itemId));
    setItemToDelete(null);

    // The item no longer exists, so drop it from the address the same way an
    // unknown id is dropped. Not onCloseItem: that may go back in history,
    // which is asynchronous, while the removed item already reads as missing
    // here, so the two would both navigate and back would overshoot.
    if (selectedItemId === itemId) {
      onItemNotFound();
    }
  };

  const selection = resolveSelectedItem({
    selectedItemId,
    items,
    itemsLoadedFor,
    projectId: project.id,
  });
  const itemIsMissing = selection.state === "missing";
  useTitle(
    selection.state === "open"
      ? `${selection.item.key} ${selection.item.title}`
      : project.name,
  );

  /** Keeps the item open and shows it where it is now, in place of the address so far. */
  const showInItsProject = ({ id, projectId = project.id }: WorkItem): void =>
    navigate(
      { kind: "work-item", workspaceId: workspace.id, projectId, itemId: id },
      { replace: true },
    );

  // An address naming an item this project does not have: it may have moved to another
  // project. If not, ask for it to be dropped from the address instead of leaving an
  // empty panel behind.
  const lookElsewhereRef = useRef({ onItemNotFound, showInItsProject });
  lookElsewhereRef.current = { onItemNotFound, showInItsProject };
  useEffect(() => {
    if (!itemIsMissing || !selectedItemId) return;
    if (deletedHereRef.current === selectedItemId) {
      lookElsewhereRef.current.onItemNotFound();
      return;
    }
    let isCurrent = true;
    api.getWorkItem(workspace.id, selectedItemId).then(
      (item) => {
        if (!isCurrent) return;
        if (item.projectId && item.projectId !== project.id) lookElsewhereRef.current.showInItsProject(item);
        // Added since the list was read.
        else setItems((current) => [...current.filter(({ id }) => id !== item.id), item]);
      },
      () => {
        if (!isCurrent) return;
        setIsItemGone(true);
        lookElsewhereRef.current.onItemNotFound();
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [itemIsMissing, selectedItemId, workspace.id, project.id]);
  const hasOpenItem = selection.state === "open";
  useEffect(() => {
    if (hasOpenItem) setIsItemGone(false);
  }, [hasOpenItem]);

  const found = useMemo(() => filterItems(items, filters), [items, filters]);
  const isInView = (item: WorkItem): boolean => isIdea(item) === (view === "IDEAS");
  const inView = items.filter(isInView);
  const shown = found.filter(isInView);
  const elsewhere = found.length - shown.length;
  const openNewItem = (): void => openForm();

  const itemProps = {
    items: shown,
    allItems: items,
    selectedItemId,
    hrefOf: (item: WorkItem) =>
      buildPath({
        kind: "work-item",
        workspaceId: workspace.id,
        projectId: project.id,
        itemId: item.id,
      }),
    onOpen: (item: WorkItem) => onSelectItem(item.id),
  };

  const renderItems = (): React.ReactNode => {
    if (loadError) {
      return (
        <Notice title="The work items did not load">
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => setReloads((current) => current + 1)}
            className={`${BUTTON_SECONDARY} mt-4`}
          >
            Try again
          </button>
        </Notice>
      );
    }
    if (isLoading) {
      return <BoardSkeleton />;
    }
    if (view === "IDEAS") {
      return (
        <IdeaList
          {...itemProps}
          key={project.id}
          workspaceId={workspace.id}
          projectId={project.id}
          ideas={shown}
          canEdit={canAdd}
          isFilteredOut={inView.length > 0}
          states={workflow?.states ?? []}
          onAdded={(idea) => void handleCreated(idea)}
          onDecided={replaceItem}
        />
      );
    }
    if (inView.length === 0) {
      return (
        <Notice title="Nothing in the forge yet">
          <p>
            {isArchived
              ? "This project was archived before anything was added."
              : canEdit
                ? `The first item starts in ${workflow?.states[0]?.name ?? "the first state"} and moves across the board from there.`
                : "Items appear here once someone adds them."}
          </p>
          {canAdd && (
            <button type="button" onClick={openNewItem} className={`${BUTTON_PRIMARY} mt-4`}>
              <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
              New item
            </button>
          )}
          {canAdd && items.length === 0 && (
            <FillFromRepository workspaceId={workspace.id} projectName={project.name} />
          )}
        </Notice>
      );
    }
    if (shown.length === 0) {
      return (
        <Notice title="No item matches">
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setFilters(NO_FILTERS)}
              className={BUTTON_SECONDARY}
            >
              Clear search and filters
            </button>
            {filters.text.trim().length >= SEARCH_TEXT_MIN && (
              <button
                type="button"
                onClick={() =>
                  navigate(
                    { kind: "search", workspaceId: workspace.id },
                    { state: { text: filters.text.trim() } },
                  )
                }
                className={BUTTON_SECONDARY}
              >
                Search comments and commits too
              </button>
            )}
            {elsewhere > 0 && (
              <button
                type="button"
                onClick={() => setView("IDEAS")}
                className={BUTTON_SECONDARY}
              >
                {elsewhere === 1 ? "See the 1 idea that matches" : `See the ${elsewhere} ideas that match`}
              </button>
            )}
          </div>
        </Notice>
      );
    }
    if (!workflow) {
      return <Notice title="This project has no workflow" />;
    }
    return view === "BOARD" ? (
      <Board
        {...itemProps}
        workflow={workflow}
        canEdit={canEdit}
        onMove={(item, target) => void moveItem(item, target).then(setMoveError)}
        onDelete={setItemToDelete}
        onDrop={setItemToDrop}
        onShowList={() => setView("LIST")}
        onAddReview={canManage ? () => setIsAddingReview(true) : undefined}
      />
    ) : (
      <ItemList
        {...itemProps}
        key={project.id}
        states={workflow.states}
        canEdit={canEdit}
        onChangeItems={changeItems}
      />
    );
  };

  return (
    <div className="flex min-h-0 flex-1">
      <main
        className={`flex min-w-0 flex-1 flex-col ${
          isItemWide && selection.state === "open" ? "xl:hidden" : ""
        }`}
      >
        <ProjectHeader
          workspaceId={workspace.id}
          projectId={project.id}
          name={project.name}
          items={items}
          shownCount={shown.length}
          totalCount={inView.length}
          states={workflow?.states ?? []}
          view={view}
          onView={setView}
          filters={filters}
          onFilters={setFilters}
          canCreate={canAdd}
          onCreate={openNewItem}
        />

        {isArchived && (
          <p className="mx-4 mb-3 text-[13px] text-ink-muted md:mx-6">
            This project is archived, so nothing can be added.{" "}
            {canManage
              ? "Restore it from its menu in the sidebar."
              : "An owner or admin can restore it."}
          </p>
        )}
        {isItemGone && (
          <div
            role="status"
            className="mx-4 mb-3 flex items-center justify-between gap-3 rounded-md border border-line-strong px-3 py-2.5 text-sm md:mx-6"
          >
            The item you opened is not in this project. It may have been deleted.
            <button type="button" onClick={() => setIsItemGone(false)} aria-label="Dismiss">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {moveError && (
          <div
            role="alert"
            className={`${ALERT} mx-4 mb-3 flex items-center justify-between gap-3 md:mx-6`}
          >
            {moveError}
            <button type="button" onClick={() => setMoveError(null)} aria-label="Dismiss">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {renderItems()}
      </main>

      {selection.state === "open" && (
        <WorkItemInspector
          key={selection.item.id}
          item={selection.item}
          workspace={workspace}
          project={project}
          workflow={workflow}
          allItems={items}
          isWide={isItemWide}
          onToggleWide={() => setIsItemWide((current) => !current)}
          onClose={onCloseItem}
          onItemUpdated={replaceItem}
          onTextNotSaved={handleTextNotSaved}
          onMove={moveItem}
          onDeleteRequest={setItemToDelete}
          onDropRequest={setItemToDrop}
          onProjectRequest={otherProjects.length > 0 ? setItemToMove : undefined}
          onSelectItem={(target) => onSelectItem(target.id)}
          onAddChild={isArchived ? undefined : openForm}
        />
      )}

      {isAddingReview && workflow && (
        <AddReviewDialog
          workspaceId={workspace.id}
          workflowId={workflow.workflow.id}
          onClose={() => setIsAddingReview(false)}
          onAdded={(details) => {
            setWorkflow(inOrder(details));
            setIsAddingReview(false);
          }}
        />
      )}

      {itemToDrop && (
        <DropItemDialog
          workspaceId={workspace.id}
          item={itemToDrop}
          openInside={
            workflow
              ? items.filter(
                  (item) =>
                    item.parentId === itemToDrop.id &&
                    !isIdea(item) &&
                    canDrop(item, workflow.states),
                ).length
              : 0
          }
          onClose={() => setItemToDrop(null)}
          onDropped={handleDropped}
        />
      )}
      {itemToMove && (
        <MoveToProjectDialog
          workspaceId={workspace.id}
          item={itemToMove}
          targets={otherProjects}
          onClose={() => setItemToMove(null)}
          onMoved={(moved) => {
            setItemToMove(null);
            showInItsProject(moved);
          }}
        />
      )}
      {itemToDelete && (
        <DeleteItemDialog
          workspaceId={workspace.id}
          projectId={project.id}
          item={itemToDelete}
          onClose={() => setItemToDelete(null)}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  );
};

const Notice: React.FC<{ title: string; children?: React.ReactNode }> = ({
  title,
  children,
}) => (
  <div className="min-h-0 overflow-y-auto px-4 pb-8 pt-12 text-ink-secondary md:px-6 md:pt-16">
    <div className="max-w-md">
      <h2 className="mb-1.5 font-display text-xl text-ink">{title}</h2>
      {children}
    </div>
  </div>
);

/** The board's shape while it loads, so nothing jumps when the items arrive. */
const BoardSkeleton: React.FC = () => (
  <div role="status" className="flex min-h-0 flex-1 gap-3 overflow-hidden px-4 pb-4 md:px-6">
    <span className="sr-only">Loading work items</span>
    {[3, 4, 2].map((cards, lane) => (
      <div
        key={lane}
        className="w-[min(82vw,320px)] shrink-0 space-y-2 rounded-md border-t-2 border-t-line bg-surface px-2 pt-11 md:w-auto md:flex-1"
      >
        {Array.from({ length: cards }, (_, card) => (
          <div key={card} className="h-[92px] animate-pulse rounded bg-card" />
        ))}
      </div>
    ))}
  </div>
);

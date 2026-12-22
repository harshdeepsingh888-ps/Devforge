import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ArrowRight, Plus, Trash2, X } from "lucide-react";

import { api } from "../api/api";
import { Avatar } from "../components/ui/Avatar";
import { ItemKey, PriorityMark, TypeMark } from "../components/ui/WorkItemMarks";
import { typeLabel } from "../services/labels";
import { WorkItemInspector } from "../components/work-stream/WorkItemInspector";
import { resolveSelectedItem } from "../services/work-item-selection";

import type {
  Project,
  Team,
  WorkItem,
  WorkItemPriority,
  WorkItemType,
  WorkflowDetails,
  WorkflowState,
  Workspace,
  WorkspaceMember,
} from "../types/api.types";

interface WorkStreamProps {
  workspace: Workspace;
  project: Project;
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

const FIELD_LABEL = "mb-1.5 block text-sm font-medium text-ink-secondary";

/** Hover/press feedback shared by the small buttons on a card. */
const CARD_ACTION =
  "inline-flex h-9 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition duration-150 disabled:opacity-50 md:h-7 md:px-2";

const TYPE_OPTIONS: {
  value: WorkItemType;
  label: string;
  selectedClass: string;
  unselectedClass: string;
}[] = [
  {
    value: "TASK",
    label: "Task",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
  {
    value: "BUG",
    label: "Bug",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
  {
    value: "FEATURE",
    label: "Feature",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
  {
    value: "EPIC",
    label: "Epic",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
];

const PRIORITY_OPTIONS: {
  value: WorkItemPriority;
  label: string;
  selectedClass: string;
  unselectedClass: string;
}[] = [
  {
    value: "LOW",
    label: "Low",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
  {
    value: "MEDIUM",
    label: "Medium",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
  {
    value: "HIGH",
    label: "High",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
  {
    value: "URGENT",
    label: "Urgent",
    selectedClass:
      "border-focus bg-accent text-accent-fg font-bold shadow-xs",
    unselectedClass:
      "border-line bg-surface text-ink hover:bg-hover font-semibold",
  },
];

export const WorkStream: React.FC<WorkStreamProps> = ({
  workspace,
  project,
  selectedItemId,
  onSelectItem,
  onCloseItem,
  onItemNotFound,
}) => {
  // SHARED WORK ITEMS STATE
  const [items, setItems] = useState<WorkItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Which project `items` belongs to. This screen stays mounted when the
  // project changes, so the list can briefly be the previous project's.
  const [itemsLoadedFor, setItemsLoadedFor] = useState<string | null>(null);

  // WORKFLOW STATE & TRANSITIONS
  const [workflowDetails, setWorkflowDetails] =
    useState<WorkflowDetails | null>(null);

  // PROJECTION STATE
  const [projection, setProjection] = useState<"BOARD" | "LIST">(
    "BOARD",
  );

  // WORKSPACE MEMBERS & TEAMS STATE
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);

  const membersByUserId = useMemo(
    () => new Map(members.map((m) => [m.user.id, m])),
    [members],
  );

  // LOAD WORKSPACE-LEVEL MEMBERS & TEAMS ONCE PER WORKSPACE
  useEffect(() => {
    let isMounted = true;
    async function loadWorkspaceData() {
      try {
        const [membersData, teamsData] = await Promise.all([
          api.getWorkspaceMembers(workspace.id),
          api.getTeams(workspace.id),
        ]);
        if (isMounted) {
          setMembers(membersData);
          setTeams(teamsData);
        }
      } catch (err) {
        console.error("Failed to load workspace members/teams:", err);
      }
    }
    void loadWorkspaceData();
    return () => {
      isMounted = false;
    };
  }, [workspace.id]);

  // Creation Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<WorkItemType>("TASK");
  const [parentId, setParentId] = useState<string>("");
  const [priority, setPriority] =
    useState<WorkItemPriority>("MEDIUM");
  const [isCreating, setIsCreating] = useState(false);

  // Candidate parents for creation modal based on selected type
  const candidateModalParents = items.filter((i) => {
    const isSameProject = !i.projectId || i.projectId === project.id;
    if (!isSameProject) return false;
    const t = (i.type || "TASK").toUpperCase();
    if (type === "EPIC") return false;
    if (type === "FEATURE") return t === "EPIC";
    return t === "EPIC" || t === "FEATURE"; // TASK or BUG
  });

  const handleTypeChange = (newType: WorkItemType) => {
    setType(newType);
    if (newType === "EPIC") {
      setParentId("");
    } else if (newType === "FEATURE") {
      const epicCandidates = items.filter(
        (i) =>
          (!i.projectId || i.projectId === project.id) &&
          (i.type || "TASK").toUpperCase() === "EPIC",
      );
      if (!epicCandidates.some((e) => e.id === parentId)) {
        setParentId(epicCandidates[0]?.id || "");
      }
    } else {
      // TASK or BUG
      const validCandidates = items.filter((i) => {
        const isSameProject = !i.projectId || i.projectId === project.id;
        const t = (i.type || "TASK").toUpperCase();
        return isSameProject && (t === "EPIC" || t === "FEATURE");
      });
      if (parentId && !validCandidates.some((c) => c.id === parentId)) {
        setParentId("");
      }
    }
  };

  // Deletion Modal state
  const [itemToDelete, setItemToDelete] =
    useState<WorkItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Transition state
  const [movingItemId, setMovingItemId] = useState<string | null>(
    null,
  );
  const [transitioningId, setTransitioningId] = useState<string | null>(
    null,
  );
  const [transitionError, setTransitionError] = useState<
    string | null
  >(null);

  const [error, setError] = useState<string | null>(null);

  // LOAD WORK ITEMS & WORKFLOW DETAILS ON PROJECT CHANGE
  //
  // The open item is not reset here: it comes from the address, and a new
  // project arrives with its own address.
  const loadData = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);
    setItemsLoadedFor(null);

    try {
      // 1. Load project work items
      const workItemsData = await api.getWorkItems(
        workspace.id,
        project.id,
      );
      setItems(workItemsData);
      setItemsLoadedFor(project.id);

      // 2. Load workspace workflows
      const workflows = await api.getWorkflows(workspace.id);

      let targetWorkflowId: string | undefined = undefined;

      if (workItemsData.length > 0 && workItemsData[0]?.workflowId) {
        targetWorkflowId = workItemsData[0].workflowId;
      } else {
        const defaultWf =
          workflows.find((w) => w.isDefault) || workflows[0];
        if (defaultWf) {
          targetWorkflowId = defaultWf.id;
        }
      }

      // 3. Load workflow details if a workflow is resolved
      if (targetWorkflowId) {
        const details = await api.getWorkflowDetails(
          workspace.id,
          targetWorkflowId,
        );
        details.states.sort((a, b) => a.position - b.position);
        setWorkflowDetails(details);
      } else {
        setWorkflowDetails(null);
      }
    } catch (err) {
      console.error("Failed to load work stream data:", err);
      setItems([]);
      setWorkflowDetails(null);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load work stream data.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [workspace.id, project.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleOpenModal = () => {
    setTitle("");
    setType("TASK");
    setParentId("");
    setPriority("MEDIUM");
    setError(null);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (isCreating) return;
    setIsModalOpen(false);
    setTitle("");
    setType("TASK");
    setParentId("");
    setPriority("MEDIUM");
  };

  const handleCreateWorkItem = async (
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();

    const workItemTitle = title.trim();
    if (!workItemTitle || isCreating) return;

    if (type === "FEATURE" && !parentId) {
      setError("A Feature requires an Epic parent. Please select a parent Epic.");
      return;
    }

    setIsCreating(true);
    setError(null);

    try {
      const targetParentId =
        type === "EPIC"
          ? null
          : parentId
          ? parentId
          : null;

      const created = await api.createWorkItem(
        workspace.id,
        project.id,
        workItemTitle,
        priority,
        type,
        targetParentId,
      );

      setItems((current) => [created, ...current]);

      if (!workflowDetails && created.workflowId) {
        try {
          const details = await api.getWorkflowDetails(
            workspace.id,
            created.workflowId,
          );
          details.states.sort((a, b) => a.position - b.position);
          setWorkflowDetails(details);
        } catch {
          // ignore
        }
      }

      setIsModalOpen(false);
      setTitle("");
      setType("TASK");
      setParentId("");
      setPriority("MEDIUM");
    } catch (err) {
      console.error("Failed to create work item:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create work item.",
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!itemToDelete || isDeleting) return;

    const targetId = itemToDelete.id;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      await api.deleteWorkItem(workspace.id, project.id, targetId);

      setItems((current) =>
        current.filter((item) => item.id !== targetId),
      );

      // The item no longer exists, so drop it from the address the same way
      // an unknown id is dropped. Not onCloseItem: that may go back in
      // history, which is asynchronous, while the removed item already reads
      // as missing here, so the two would both navigate and back would
      // overshoot.
      if (selectedItemId === targetId) {
        onItemNotFound();
      }

      setItemToDelete(null);
    } catch (err) {
      console.error("Failed to delete work item:", err);
      setDeleteError(
        err instanceof Error
          ? err.message
          : "Failed to delete work item.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  // EXECUTE WORK ITEM TRANSITION (CONTROLLED MOVE)
  const handleTransitionState = async (
    item: WorkItem,
    targetStateId: string,
  ): Promise<void> => {
    if (transitioningId) return;

    setTransitioningId(item.id);
    setTransitionError(null);

    try {
      const updated = await api.transitionWorkItem(
        workspace.id,
        item.id,
        targetStateId,
      );

      setItems((current) =>
        current.map((i) => (i.id === updated.id ? updated : i)),
      );

      setMovingItemId(null);
    } catch (err) {
      console.error("Failed to transition work item state:", err);
      setTransitionError(
        err instanceof Error
          ? err.message
          : "Failed to move work item.",
      );
    } finally {
      setTransitioningId(null);
    }
  };

  const handleItemUpdated = (updatedItem: WorkItem) => {
    setItems((current) =>
      current.map((i) => (i.id === updatedItem.id ? updatedItem : i)),
    );
  };

  const getAllowedTargetStates = (
    item: WorkItem,
  ): WorkflowState[] => {
    if (!workflowDetails) return [];

    const currentStateId = item.workflowStateId;
    if (!currentStateId) return [];

    const validTransitions = workflowDetails.transitions.filter(
      (t) => t.fromStateId === currentStateId,
    );

    const validTargetIds = new Set(
      validTransitions.map((t) => t.toStateId),
    );

    return workflowDetails.states.filter((state) =>
      validTargetIds.has(state.id),
    );
  };

  const handleTeamCreated = (newTeam: Team) => {
    setTeams((current) => {
      if (current.some((t) => t.id === newTeam.id)) return current;
      return [...current, newTeam];
    });
  };

  const selection = resolveSelectedItem({
    selectedItemId,
    items,
    itemsLoadedFor,
    projectId: project.id,
  });

  const selectedItem =
    selection.state === "open" ? selection.item : undefined;

  // An address naming an item this project does not have: ask for it to be
  // dropped from the address instead of leaving an empty panel behind.
  const itemIsMissing = selection.state === "missing";

  useEffect(() => {
    if (itemIsMissing) {
      onItemNotFound();
    }
  }, [itemIsMissing, onItemNotFound]);

  return (
    <div className="flex h-full w-full min-w-0 overflow-hidden bg-surface ">
      {/* MAIN WORK STREAM AREA */}
      <main className="flex-1 min-w-0 overflow-y-auto px-5 py-6 sm:px-8 lg:px-8">
        {/* PROJECT HEADER & PROJECTION TABS */}
        <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-5">
          <div className="flex flex-wrap items-center gap-4 sm:gap-6 min-w-0">
            <h1 className="min-w-0 truncate font-display text-3xl text-ink sm:text-4xl leading-none">
              {project.name}
            </h1>

            {/* PROJECTION NAVIGATION TABS */}
            <div
              role="group"
              aria-label="View"
              className="inline-flex shrink-0 rounded-lg bg-subtle p-0.5"
            >
              {(["BOARD", "LIST"] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  onClick={() => setProjection(view)}
                  aria-pressed={projection === view}
                  className={`rounded-md px-3.5 py-1.5 font-sans text-sm transition duration-150 ${
                    projection === view
                      ? "bg-card font-semibold text-ink shadow-2xs"
                      : "font-medium text-ink-secondary hover:text-ink"
                  }`}
                >
                  {view === "BOARD" ? "Board" : "List"}
                </button>
              ))}
            </div>
          </div>

          <div className="shrink-0 flex items-center">
            <button
              type="button"
              onClick={handleOpenModal}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-accent pl-3 pr-4 font-sans text-sm font-semibold text-accent-fg transition duration-150 hover:bg-accent-hover active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
              New work item
            </button>
          </div>
        </header>

        {/* ERROR BANNERS */}
        {error && (
          <div
            role="alert"
            className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 font-sans text-xs text-rose-700 shadow-xs"
          >
            <p className="font-semibold">{error}</p>
            <button
              type="button"
              onClick={() => void loadData()}
              className="mt-1.5 text-xs font-medium underline underline-offset-4 hover:text-rose-900"
            >
              Reload data
            </button>
          </div>
        )}

        {transitionError && (
          <div
            role="alert"
            className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 font-sans text-xs text-amber-800 flex items-center justify-between shadow-xs"
          >
            <span>{transitionError}</span>
            <button
              type="button"
              onClick={() => setTransitionError(null)}
              className="text-xs font-semibold underline hover:text-amber-900"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* CREATE WORK ITEM MODAL */}
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 font-sans text-sm select-none backdrop-blur-xs">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="create-item-title"
              className="w-full max-w-lg rounded-2xl border border-line bg-card p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-line pb-3">
                <h2
                  id="create-item-title"
                  className="text-lg font-semibold tracking-tight text-ink font-sans"
                >
                  New work item
                </h2>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isCreating}
                  aria-label="Close"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition duration-150 hover:bg-hover hover:text-ink active:bg-subtle disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={handleCreateWorkItem} className="space-y-4">
                <div>
                  <label htmlFor="new-item-title" className={FIELD_LABEL}>
                    Title <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="new-item-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="What needs to be done?"
                    maxLength={255}
                    disabled={isCreating}
                    autoFocus
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted outline-none transition duration-150 focus:border-focus focus:bg-input focus:ring-1 focus:ring-focus/10 disabled:opacity-60 font-sans"
                  />
                </div>

                <div role="group" aria-labelledby="new-item-type">
                  <span id="new-item-type" className={FIELD_LABEL}>
                    Type
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {TYPE_OPTIONS.map((opt) => {
                      const isSelected = type === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={isCreating}
                          onClick={() => handleTypeChange(opt.value)}
                          aria-pressed={isSelected}
                          className={`rounded-lg px-3 py-2 text-center text-sm transition duration-150 border ${
                            isSelected
                              ? opt.selectedClass
                              : opt.unselectedClass
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="new-item-parent" className={FIELD_LABEL}>
                    {type === "FEATURE" ? "Parent epic *" : "Parent"}
                  </label>

                  {type === "EPIC" ? (
                    <div className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink-muted">
                      Epics cannot have a parent.
                    </div>
                  ) : type === "FEATURE" ? (
                    <div className="space-y-1">
                      <select
                        id="new-item-parent"
                        value={parentId}
                        disabled={isCreating || candidateModalParents.length === 0}
                        onChange={(e) => setParentId(e.target.value)}
                        className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink outline-none transition duration-150 focus:border-focus focus:bg-input focus:ring-1 focus:ring-focus/10 disabled:opacity-60 font-sans"
                      >
                        <option value="" disabled>
                          {candidateModalParents.length === 0
                            ? "No epics in this project"
                            : "Select a parent epic"}
                        </option>
                        {candidateModalParents.map((p) => (
                          <option key={p.id} value={p.id}>
                            {typeLabel(p.type || "EPIC")}: {p.title}
                          </option>
                        ))}
                      </select>
                      {candidateModalParents.length === 0 && (
                        <p className="text-xs text-amber-700 dark:text-amber-400 font-sans">
                          A feature needs a parent epic. Create an epic first.
                        </p>
                      )}
                    </div>
                  ) : (
                    <select
                      id="new-item-parent"
                      value={parentId}
                      disabled={isCreating}
                      onChange={(e) => setParentId(e.target.value)}
                      className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink outline-none transition duration-150 focus:border-focus focus:bg-input focus:ring-1 focus:ring-focus/10 disabled:opacity-60 font-sans"
                    >
                      <option value="">None (standalone)</option>
                      {candidateModalParents.map((p) => (
                        <option key={p.id} value={p.id}>
                          {typeLabel(p.type || "TASK")}: {p.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div role="group" aria-labelledby="new-item-priority">
                  <span id="new-item-priority" className={FIELD_LABEL}>
                    Priority
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {PRIORITY_OPTIONS.map((opt) => {
                      const isSelected = priority === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={isCreating}
                          onClick={() => setPriority(opt.value)}
                          aria-pressed={isSelected}
                          className={`rounded-lg px-3 py-2 text-center text-sm transition duration-150 border ${
                            isSelected
                              ? opt.selectedClass
                              : opt.unselectedClass
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-line">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    disabled={isCreating}
                    className="rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink transition duration-150 hover:bg-hover active:bg-subtle disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isCreating ||
                      !title.trim() ||
                      (type === "FEATURE" &&
                        (!parentId || candidateModalParents.length === 0))
                    }
                    className="rounded-lg bg-accent px-5 py-2 text-sm font-semibold text-accent-fg transition duration-150 hover:bg-accent-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isCreating ? "Creating…" : "Create item"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* DELETE CONFIRMATION MODAL */}
        {itemToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 font-sans text-sm select-none backdrop-blur-xs">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-item-title"
              className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-card p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-line pb-3">
                <h2
                  id="delete-item-title"
                  className="text-base font-semibold text-ink font-sans"
                >
                  Delete this work item?
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    if (!isDeleting) {
                      setItemToDelete(null);
                      setDeleteError(null);
                    }
                  }}
                  disabled={isDeleting}
                  aria-label="Close"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition duration-150 hover:bg-hover hover:text-ink active:bg-subtle disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-1.5 text-ink">
                <p className="break-words text-sm font-medium text-ink">
                  &ldquo;{itemToDelete.title}&rdquo; will be permanently deleted.
                </p>
                <p className="text-sm text-ink-secondary">
                  This cannot be undone.
                </p>
              </div>

              {deleteError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-300"
                >
                  {deleteError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => {
                    setItemToDelete(null);
                    setDeleteError(null);
                  }}
                  disabled={isDeleting}
                  className="rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink transition duration-150 hover:bg-hover active:bg-subtle disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="rounded-lg bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition duration-150 hover:bg-rose-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isDeleting ? "Deleting…" : "Delete item"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PROJECTION: BOARD vs LIST */}
        {isLoading ? (
          <div className="py-20 text-center text-sm text-ink-muted">
            Loading work stream…
          </div>
        ) : projection === "BOARD" ? (
          /* BOARD PROJECTION */
          <div>
            {items.length === 0 ? (
              /* SINGLE INTENTIONAL BOARD EMPTY STATE */
              <div className="mx-auto my-8 max-w-xl rounded-2xl border border-dashed border-line bg-card p-8 text-center font-sans shadow-xs sm:p-10">
                <h2 className="text-lg font-semibold text-ink">
                  No work items yet
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
                  Create the first item and it will start in{" "}
                  {workflowDetails && workflowDetails.states.length > 0
                    ? workflowDetails.states[0].name
                    : "your first workflow state"}
                  , then move across{" "}
                  {workflowDetails && workflowDetails.states.length > 1
                    ? `the ${workflowDetails.states.length} states of this project's workflow`
                    : "the workflow"}
                  .
                </p>
                <div className="mt-6 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={handleOpenModal}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent pl-3 pr-4 text-sm font-semibold text-accent-fg transition duration-150 hover:bg-accent-hover active:scale-[0.98]"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    New work item
                  </button>
                </div>
              </div>
            ) : workflowDetails && workflowDetails.states.length > 0 ? (
              /* On a phone the board scrolls sideways one column at a time (each column
                    is most of the screen wide and snaps into place, with the edge of the
                    next one showing); from sm up the columns share the width as before. */
              <div className="-mx-5 snap-x snap-mandatory overflow-x-auto scroll-px-5 px-5 pb-6 sm:mx-0 sm:snap-none sm:px-0">
                <div
                  className="grid gap-3 [--col-min:min(82vw,320px)] sm:min-w-[760px] sm:gap-5 sm:[--col-min:260px]"
                  style={{
                    gridTemplateColumns: `repeat(${workflowDetails.states.length}, minmax(var(--col-min), 1fr))`,
                  }}
                >
                  {workflowDetails.states.map((state) => {
                    const stateItems = items.filter(
                      (i) => i.workflowStateId === state.id,
                    );

                    const stateNameLower = state.name.toLowerCase();
                    const isDoneState =
                      stateNameLower.includes("done") ||
                      stateNameLower.includes("complete") ||
                      stateNameLower.includes("closed");
                    const isInProgressState =
                      stateNameLower.includes("progress") ||
                      stateNameLower.includes("active") ||
                      stateNameLower.includes("review") ||
                      stateNameLower.includes("started");

                    return (
                      <div
                        key={state.id}
                        className="flex min-h-[220px] snap-start flex-col rounded-xl border border-transparent bg-subtle/25 shadow-xs"
                      >
                        {/* COLUMN HEADER */}
                        <div className="flex items-center justify-between border-b border-line/40 px-3.5 py-2.5 bg-card/40 rounded-t-xl">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isDoneState
                                  ? "bg-emerald-500/80"
                                  : isInProgressState
                                  ? "bg-amber-500/80"
                                  : "bg-ink-muted"
                              }`}
                            />
                            <span className="text-sm font-semibold text-ink font-sans">
                              {state.name}
                            </span>
                          </div>
                          <span className="px-1 text-xs font-medium tabular-nums text-ink-muted">
                            {stateItems.length}
                          </span>
                        </div>

                        {/* COLUMN ITEMS LIST */}
                        <div className="flex-1 p-2.5 space-y-2.5 overflow-y-auto">
                          {stateItems.map((item) => {
                            const assignee = item.assigneeUserId
                              ? membersByUserId.get(item.assigneeUserId)
                              : undefined;

                            const allowedTargets =
                              getAllowedTargetStates(item);

                            const isMoveMenuOpen =
                              movingItemId === item.id;

                            const isItemTransitioning =
                              transitioningId === item.id;

                            const isSelected =
                              selectedItemId === item.id;

                            return (
                              <div
                                key={item.id}
                                role="button"
                                tabIndex={0}
                                aria-label={`Open ${item.key ? `${item.key} ` : ""}${item.title}`}
                                onClick={() => onSelectItem(item.id)}
                                onKeyDown={(e) => {
                                  if (
                                    e.target === e.currentTarget &&
                                    (e.key === "Enter" || e.key === " ")
                                  ) {
                                    e.preventDefault();
                                    onSelectItem(item.id);
                                  }
                                }}
                                className={[
                                  "group relative cursor-pointer rounded-xl border p-3.5 text-sm transition duration-150 bg-card active:bg-subtle/50",
                                  isSelected
                                    ? "border-focus ring-1 ring-focus shadow-xs "
                                    : "border-line hover:border-line-strong shadow-xs",
                                ].join(" ")}
                              >
                                {/* CARD TOP: WHAT KIND OF WORK, AND HOVER ACTIONS */}
                                <div className="mb-2 flex min-h-9 items-center justify-between gap-1.5 md:min-h-7">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <TypeMark type={item.type} />
                                    <ItemKey itemKey={item.key} />
                                  </div>

                                  {/* Hover shows these on a mouse; a touch screen has no hover, so there they are always shown. */}
                                  <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                                    {allowedTargets.length > 0 && (
                                      <button
                                        type="button"
                                        disabled={isItemTransitioning}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setMovingItemId((prev) =>
                                            prev === item.id
                                              ? null
                                              : item.id,
                                          );
                                        }}
                                        className={`${CARD_ACTION} text-ink-secondary hover:bg-hover hover:text-ink active:bg-subtle`}
                                        title="Move to another state"
                                        aria-expanded={isMoveMenuOpen}
                                      >
                                        {isItemTransitioning ? "Moving…" : "Move"}
                                        {!isItemTransitioning && (
                                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                        )}
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDeleteError(null);
                                        setItemToDelete(item);
                                      }}
                                      className={`${CARD_ACTION} w-9 justify-center px-0 text-ink-muted md:w-7 hover:bg-rose-50 hover:text-rose-600 active:bg-rose-100 dark:hover:bg-rose-950/30 dark:hover:text-rose-400`}
                                      title="Delete work item"
                                      aria-label={`Delete ${item.title}`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>

                                {/* MOVE STATE POPUP */}
                                {isMoveMenuOpen && (
                                  <div className="mb-3 z-10 space-y-1 rounded-xl border border-line bg-surface p-2 shadow-md animate-in fade-in zoom-in-95 duration-100">
                                    <div className="px-1 pb-0.5 text-xs font-medium text-ink-muted">
                                      Move to
                                    </div>
                                    {allowedTargets.map((target) => (
                                      <button
                                        key={target.id}
                                        type="button"
                                        disabled={isItemTransitioning}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleTransitionState(
                                            item,
                                            target.id,
                                          );
                                        }}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium text-ink transition duration-150 hover:bg-hover active:bg-subtle"
                                      >
                                        <ArrowRight className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                                        {target.name}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                {/* CARD TITLE & DESCRIPTION */}
                                <div className="font-sans">
                                  <p className="break-words text-sm font-semibold leading-snug text-ink">
                                    {item.title}
                                  </p>
                                  {item.description && (
                                    <p className="mt-1.5 line-clamp-2 break-words text-xs leading-relaxed text-ink-secondary">
                                      {item.description}
                                    </p>
                                  )}
                                </div>

                                {/* CARD FOOTER: PRIORITY, POINTS, WHO HAS IT */}
                                <div className="mt-3 flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-3">
                                    <PriorityMark priority={item.priority} />
                                    {item.storyPoints != null && (
                                      <span className="text-xs font-medium tabular-nums text-ink-muted">
                                        {item.storyPoints} pts
                                      </span>
                                    )}
                                  </div>

                                  {assignee && (
                                    <Avatar
                                      name={assignee.user.displayName}
                                      tone={assignee.user.id}
                                    />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="py-16 text-center text-sm text-ink-muted">
                No workflow defined for board layout.
              </div>
            )}
          </div>
        ) : (
          /* LIST PROJECTION */
          <div>
            {items.length === 0 ? (
              <div className="mx-auto my-8 max-w-xl rounded-2xl border border-dashed border-line bg-card p-8 text-center font-sans shadow-xs sm:p-10">
                <h2 className="text-lg font-semibold text-ink">
                  No work items yet
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
                  Create the first item to start planning and tracking work.
                </p>
                <div className="mt-6 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={handleOpenModal}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent pl-3 pr-4 text-sm font-semibold text-accent-fg transition duration-150 hover:bg-accent-hover active:scale-[0.98]"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    New work item
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-line bg-card overflow-hidden shadow-xs divide-y divide-line">
                {items.map((item) => {
                  const assignee = item.assigneeUserId
                    ? membersByUserId.get(item.assigneeUserId)
                    : undefined;

                  const stateObj = workflowDetails?.states.find(
                    (s) => s.id === item.workflowStateId,
                  );

                  const isSelected = selectedItemId === item.id;

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Open ${item.key ? `${item.key} ` : ""}${item.title}`}
                      onClick={() => onSelectItem(item.id)}
                      onKeyDown={(e) => {
                        if (
                          e.target === e.currentTarget &&
                          (e.key === "Enter" || e.key === " ")
                        ) {
                          e.preventDefault();
                          onSelectItem(item.id);
                        }
                      }}
                      className={[
                        "group flex cursor-pointer flex-col gap-2.5 py-3 px-4 xl:flex-row xl:items-center xl:justify-between transition duration-150 active:bg-subtle",
                        isSelected
                          ? "border-l-4 border-l-focus bg-subtle/60 "
                          : "hover:bg-hover ",
                      ].join(" ")}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold text-ink font-sans">
                            {item.title}
                          </p>

                          {item.description && (
                            <p className="mt-0.5 line-clamp-1 break-words text-xs text-ink-secondary font-sans">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 self-start xl:self-center">
                        <ItemKey itemKey={item.key} />

                        <TypeMark type={item.type} />

                        {stateObj && (
                          <span className="text-xs font-medium text-ink-secondary">
                            {stateObj.name}
                          </span>
                        )}

                        <PriorityMark priority={item.priority} />

                        <span className="inline-flex w-6 justify-center">
                          {assignee && (
                            <Avatar
                              name={assignee.user.displayName}
                              tone={assignee.user.id}
                            />
                          )}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteError(null);
                            setItemToDelete(item);
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted transition duration-150 hover:bg-rose-50 hover:text-rose-600 active:bg-rose-100 dark:hover:bg-rose-950/30 dark:hover:text-rose-400"
                          title="Delete work item"
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* WORK ITEM INSPECTOR PANEL */}
      {selectedItem && (
        <>
          {/* DESKTOP SIDE PANEL (lg screens) */}
          <div className="hidden lg:block w-[380px] shrink-0 h-full overflow-hidden">
            <WorkItemInspector
              item={selectedItem}
              workspace={workspace}
              project={project}
              workflowDetails={workflowDetails}
              allItems={items}
              members={members}
              teams={teams}
              onClose={onCloseItem}
              onItemUpdated={handleItemUpdated}
              onTransitionState={handleTransitionState}
              onDeleteRequest={(item) => {
                setDeleteError(null);
                setItemToDelete(item);
              }}
              onTeamCreated={handleTeamCreated}
              onSelectItem={(target) => onSelectItem(target.id)}
            />
          </div>

          {/* TABLET / MOBILE OVERLAY DRAWER (< lg screens) */}
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              aria-label="Close inspector"
              onClick={onCloseItem}
              className="fixed inset-0 bg-scrim backdrop-blur-xs"
            />
            <div className="relative ml-auto flex h-full w-full flex-col border-l border-line bg-card shadow-2xl sm:w-[380px] sm:max-w-[85%]">
              <WorkItemInspector
                item={selectedItem}
                workspace={workspace}
                project={project}
                workflowDetails={workflowDetails}
                allItems={items}
                members={members}
                teams={teams}
                onClose={onCloseItem}
                onItemUpdated={handleItemUpdated}
                onTransitionState={handleTransitionState}
                onDeleteRequest={(item) => {
                  setDeleteError(null);
                  setItemToDelete(item);
                }}
                onTeamCreated={handleTeamCreated}
                onSelectItem={(target) => onSelectItem(target.id)}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
};
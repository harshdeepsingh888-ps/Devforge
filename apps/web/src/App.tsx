import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { api, type DemoSession } from "./api/api";
import {
  clearStoredTokens,
  getStoredRefreshToken,
  getStoredToken,
  onAuthRevoked,
} from "./services/api-client";

import {
  openedFromProjectState,
  wasOpenedFromProject,
} from "./services/history-state";
import { readInvitationTokenFromSearch } from "./services/invitations";
import { resolveView } from "./services/route-resolution";
import { buildPath, parseRoute } from "./services/routes";
import { useRoute } from "./hooks/useRoute";

import { Gate, LoadingScreen } from "./components/Gate";
import { BUTTON_PRIMARY } from "./components/ui/controls";
import { NavigateProvider } from "./context/NavigateContext";
import { AppShell } from "./layout/AppShell";
import { Authorize } from "./pages/Authorize";
import { AuthGate } from "./pages/AuthGate";
import { Claude } from "./pages/Claude";
import { Decisions } from "./pages/Decisions";
import { Delivery } from "./pages/Delivery";
import { Github } from "./pages/Github";
import { Landing } from "./pages/Landing";
import { MyWork } from "./pages/MyWork";
import { Overview } from "./pages/Overview";
import { Search } from "./pages/Search";
import { ProjectGate } from "./pages/ProjectGate";
import { ProjectStanding } from "./pages/ProjectStanding";
import { RouteNotFound } from "./pages/RouteNotFound";
import { WorkStream } from "./pages/WorkStream";
import { WorkspaceGate } from "./pages/WorkspaceGate";

import type {
  Project,
  Workspace,
  WorkspaceRole,
} from "./types/api.types";

const isUnauthorized = (err: unknown): boolean =>
  Boolean(
    err &&
      typeof err === "object" &&
      "statusCode" in err &&
      err.statusCode === 401,
  );

export const App: React.FC = () => {
  /*
   * PENDING INVITATION
   *
   * An opened invite link carries ?invite=<token>. It is read once here,
   * stripped from the address bar so it does not linger in history, and
   * held until the user accepts or signs out. It lives in App rather than
   * in WorkspaceGate because that gate mounts, unmounts while workspaces
   * load, and mounts again.
   */
  const [pendingInvitationToken, setPendingInvitationToken] = useState<
    string | null
  >(() => readInvitationTokenFromSearch(window.location.search));

  /*
   * The initializer above must stay pure: React StrictMode runs it twice
   * in development, and stripping the URL inside it would make the second
   * run read nothing. Removing the token from the address bar is a side
   * effect, so it lives here (harmless if it runs twice).
   */
  useEffect(() => {
    if (pendingInvitationToken && window.location.search) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [pendingInvitationToken]);

  /*
   * ROUTE
   *
   * The address is the source of truth for which workspace and project are
   * open. Nothing below keeps an "active workspace" or "active project" of
   * its own: they are looked up from the address in the lists the server
   * returned for this user, so an address can never open something the
   * user does not have.
   */
  const { route, navigate } = useRoute();

  const routeWorkspaceId = "workspaceId" in route ? route.workspaceId : null;

  const routeProjectId =
    route.kind === "project" ||
    route.kind === "project-standing" ||
    route.kind === "work-item"
      ? route.projectId
      : null;

  const routeItemId =
    route.kind === "work-item" ? route.itemId : null;

  /*
   * Set while a close is in flight (see closeItem); cleared when the open
   * item changes, which is how a close shows up.
   */
  const closingItemRef = useRef<boolean>(false);

  useEffect(() => {
    closingItemRef.current = false;
  }, [routeItemId]);

  /*
   * AUTHENTICATION
   *
   * The access/refresh tokens are stored by api.login/api.register.
   * If there is no token or refresh session, AuthGate is the first screen.
   */
  const [isAuthenticated, setIsAuthenticated] =
    useState<boolean>(() =>
      Boolean(getStoredToken() || getStoredRefreshToken()),
    );

  /*
   * WORKSPACES
   *
   * Never assume that workspaces[0] is the active workspace. The user
   * opens one explicitly, from WorkspaceGate or an address.
   *
   * workspacesLoaded stays false until the first list arrives: before that
   * an empty list means "not loaded", and reading it as "no such workspace"
   * would flash a not-found screen at every deep link.
   */
  const [workspaces, setWorkspaces] = useState<
    Workspace[]
  >([]);

  const [workspacesLoaded, setWorkspacesLoaded] =
    useState<boolean>(false);

  /*
   * PROJECTS
   *
   * projectsLoadedFor says which workspace the list belongs to. Without it,
   * moving from one workspace to another would read the old workspace's
   * projects as the new one's until the new list arrived.
   */
  const [projects, setProjects] = useState<
    Project[]
  >([]);

  const [projectsLoadedFor, setProjectsLoadedFor] =
    useState<string | null>(null);

  /*
   * APP STATE
   */
  const [isLoading, setIsLoading] =
    useState<boolean>(() =>
      Boolean(getStoredToken() || getStoredRefreshToken()),
    );

  const [error, setError] = useState<
    string | null
  >(null);

  /*
   * Bumped by Retry so both loaders run again, even though nothing they
   * depend on has changed.
   */
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  /*
   * Only the newest projects request may write its result. Back and forward
   * make it easy to leave a workspace while its projects are still loading.
   */
  const projectsRequestRef = useRef<number>(0);

  /*
   * Forget everything that belongs to the signed-in user.
   */
  const resetSession = useCallback((): void => {
    projectsRequestRef.current += 1;

    setIsAuthenticated(false);
    setWorkspaces([]);
    setWorkspacesLoaded(false);
    setProjects([]);
    setProjectsLoadedFor(null);
  }, []);

  /*
   * LISTEN FOR AUTH REVOCATION
   *
   * The address is left alone here. A session that has simply expired
   * should bring the user back to the address they came for once they sign
   * in again; only an explicit logout goes home (see handleLogout).
   */
  useEffect(() => {
    const unsubscribe = onAuthRevoked(() => {
      setPendingInvitationToken(null);
      resetSession();
    });

    return unsubscribe;
  }, [resetSession]);

  /*
   * LOAD WORKSPACES
   *
   * This runs only after authentication.
   *
   * Important:
   * We do NOT convert API errors into [].
   *
   * A 401 (after refresh failure) means authentication failed.
   * An empty array means the authenticated user
   * genuinely has no workspaces.
   */
  const loadWorkspaces =
    useCallback(async (): Promise<void> => {
      try {
        setIsLoading(true);
        setError(null);

        const workspaceList =
          await api.getWorkspaces();

        setWorkspaces(workspaceList);
        setWorkspacesLoaded(true);
      } catch (err) {
        if (isUnauthorized(err)) {
          clearStoredTokens();
          resetSession();
          setError(null);

          return;
        }

        console.error(
          "Error loading workspaces:",
          err,
        );

        setError(
          err instanceof Error
            ? err.message
            : "Failed to load workspaces.",
        );
      } finally {
        setIsLoading(false);
      }
    }, [resetSession]);

  /*
   * LOAD PROJECTS
   *
   * Called only for a workspace the user actually has. An address naming
   * any other id never reaches the API.
   */
  const loadProjects = useCallback(
    async (
      workspaceId: string,
    ): Promise<void> => {
      const requestId = projectsRequestRef.current + 1;
      projectsRequestRef.current = requestId;

      try {
        setError(null);

        const projectList =
          await api.getProjects(workspaceId);

        if (requestId !== projectsRequestRef.current) {
          return;
        }

        setProjects(projectList);
        setProjectsLoadedFor(workspaceId);
      } catch (err) {
        if (requestId !== projectsRequestRef.current) {
          return;
        }

        if (isUnauthorized(err)) {
          clearStoredTokens();
          resetSession();
          setError(null);

          return;
        }

        console.error(
          "Error loading projects:",
          err,
        );

        setProjects([]);
        setProjectsLoadedFor(null);

        setError(
          err instanceof Error
            ? err.message
            : "Failed to load projects.",
        );
      }
    },
    [resetSession],
  );

  /*
   * INITIAL AUTHENTICATED LOAD
   */
  useEffect(() => {
    if (!isAuthenticated) {
      setIsLoading(false);
      return;
    }

    void loadWorkspaces();
  }, [
    isAuthenticated,
    loadWorkspaces,
    reloadNonce,
  ]);

  /*
   * LOAD PROJECTS FOR THE OPEN WORKSPACE
   *
   * Keyed on the workspace id, not the object: the object is also replaced
   * when only a cached field changes (for example the user's own role after
   * stepping down), and reloading projects then would swap the whole shell
   * for the loading screen and close whatever panel the user has open.
   */
  const openWorkspaceId =
    workspaces.find((workspace) => workspace.id === routeWorkspaceId)?.id ??
    null;

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    if (!openWorkspaceId) {
      projectsRequestRef.current += 1;
      setProjects([]);
      setProjectsLoadedFor(null);
      return;
    }

    void loadProjects(openWorkspaceId);
  }, [
    isAuthenticated,
    openWorkspaceId,
    loadProjects,
    reloadNonce,
  ]);

  /*
   * WHAT THE ADDRESS MEANS
   *
   * A workspace address with no project is replaced by its first active
   * project, so the address in the bar is always the one that was opened.
   */
  const decision = resolveView({
    route,
    workspaces,
    projects,
    projectsLoadedFor,
  });

  // Only for a signed-in user: the resolver knows nothing about sign-in, and
  // a visitor who is signed out must be able to stay on /sign-in and /register.
  const redirectPath =
    isAuthenticated && decision.view === "redirect"
      ? buildPath(decision.to)
      : null;

  useEffect(() => {
    if (redirectPath) {
      navigate(parseRoute(redirectPath), { replace: true });
    }
  }, [redirectPath, navigate]);

  /*
   * AUTH SUCCESS
   *
   * AuthGate calls this after api.login/register
   * has successfully stored the access token.
   */
  const handleAuthenticated = (): void => {
    setError(null);
    setIsAuthenticated(true);
  };

  /*
   * "Try the demo" has made and signed in a throwaway account. Open its
   * board directly, so the visitor sees a working app, not a workspace list.
   */
  const handleDemoStarted = (session: DemoSession): void => {
    handleAuthenticated();
    navigate({
      kind: "project",
      workspaceId: session.workspaceId,
      projectId: session.projectId,
    });
  };

  /*
   * WORKSPACE SELECTION
   */
  const handleSelectWorkspace = (
    workspace: Workspace,
  ): void => {
    setError(null);

    navigate({
      kind: "workspace",
      workspaceId: workspace.id,
    });
  };

  /*
   * WORKSPACE CREATED
   */
  const handleWorkspaceCreated = (
    workspace: Workspace,
  ): void => {
    setWorkspaces((current) => [
      ...current,
      workspace,
    ]);

    /*
     * Creation is an explicit user action,
     * so the newly created workspace is opened.
     */
    navigate({
      kind: "workspace",
      workspaceId: workspace.id,
    });
  };

  /*
   * WORKSPACE JOINED VIA INVITATION
   *
   * The accept response carries the workspace and the new membership.
   * Like creation, joining is explicit, so the workspace is opened.
   */
  const handleWorkspaceJoined = (
    workspace: Workspace,
  ): void => {
    setWorkspaces((current) =>
      current.some((item) => item.id === workspace.id)
        ? current.map((item) =>
            item.id === workspace.id ? workspace : item,
          )
        : [...current, workspace],
    );

    setPendingInvitationToken(null);
    setError(null);

    navigate({
      kind: "workspace",
      workspaceId: workspace.id,
    });
  };

  /*
   * PROJECT SELECTION
   */
  const selectProject = (
    workspaceId: string,
    project: Project,
  ): void => {
    navigate({
      kind: "project",
      workspaceId,
      projectId: project.id,
    });
  };

  /*
   * WORK ITEM SELECTION
   *
   * Opening an item from the project adds a history entry, marked so that
   * closing it can go back. Switching from one open item to another replaces
   * the entry instead: browsing related items should not pile up history,
   * and closing should still return to the project.
   */
  const selectItem = (
    workspaceId: string,
    projectId: string,
    itemId: string,
  ): void => {
    const to = {
      kind: "work-item",
      workspaceId,
      projectId,
      itemId,
    } as const;

    if (routeItemId) {
      navigate(to, { replace: true });
    } else {
      navigate(to, { state: openedFromProjectState() });
    }
  };

  /*
   * Closing goes back when the app pushed the item from the project, so the
   * back button does not return to the item that was just closed. An item
   * reached from a shared link has nothing of ours below it, and going back
   * would leave the app: there it replaces the entry with the project's.
   */
  const closeItem = (
    workspaceId: string,
    projectId: string,
  ): void => {
    // Going back is not safe to repeat, and a repeat is easy to trigger: a
    // held Escape key or a double click on the close button. Ignore every
    // close after the first until the address has actually changed.
    if (closingItemRef.current) {
      return;
    }

    closingItemRef.current = true;

    if (wasOpenedFromProject(window.history.state)) {
      window.history.back();
    } else {
      dropItem(workspaceId, projectId);
    }
  };

  /*
   * The address names an item that is not there (an unknown id, or one that
   * was just deleted). Replacing, never going back, so it is safe to call
   * more than once.
   */
  const dropItem = (
    workspaceId: string,
    projectId: string,
  ): void => {
    navigate(
      { kind: "project", workspaceId, projectId },
      { replace: true },
    );
  };

  /*
   * PROJECT CREATED
   */
  const handleProjectCreated = (
    workspaceId: string,
    project: Project,
  ): void => {
    setProjects((current) => [
      ...current,
      project,
    ]);

    selectProject(workspaceId, project);
  };

  /*
   * LEAVE THE OPEN PROJECT
   *
   * Used when the open project is archived or deleted: go to the first
   * project that is still active, or to the workspace when there is none
   * (which shows the project gate). Replaces the entry, so back does not
   * return to a project that is gone from the list.
   */
  const leaveProject = (
    workspaceId: string,
    remaining: Project[],
  ): void => {
    const nextProject = remaining.find(
      (project) => project.status !== "ARCHIVED",
    );

    navigate(
      nextProject
        ? {
            kind: "project",
            workspaceId,
            projectId: nextProject.id,
          }
        : { kind: "workspace", workspaceId },
      { replace: true },
    );
  };

  /*
   * PROJECT UPDATED (Status / Archive / Restore)
   */
  const handleProjectUpdated = (
    workspaceId: string,
    updatedProject: Project,
  ): void => {
    setProjects((current) =>
      current.map((p) => (p.id === updatedProject.id ? updatedProject : p)),
    );

    if (
      routeProjectId === updatedProject.id &&
      updatedProject.status === "ARCHIVED"
    ) {
      leaveProject(
        workspaceId,
        projects.filter((p) => p.id !== updatedProject.id),
      );
    }
  };

  /*
   * PROJECT DELETED
   */
  const handleProjectDeleted = (
    workspaceId: string,
    deletedProjectId: string,
  ): void => {
    setProjects((current) =>
      current.filter((p) => p.id !== deletedProjectId),
    );

    if (routeProjectId === deletedProjectId) {
      leaveProject(
        workspaceId,
        projects.filter((p) => p.id !== deletedProjectId),
      );
    }
  };

  /*
   * SWITCH WORKSPACE
   *
   * Shows the real workspace list. A new history entry, so back
   * returns to the workspace that was open.
   */
  const handleSwitchWorkspace = (): void => {
    setError(null);

    navigate({ kind: "workspaces" });
  };

  /*
   * LEAVE WORKSPACE
   *
   * The membership is already gone on the server, so the cached workspace
   * list is stale. Reloading it lands the user on the workspace gate with
   * only the workspaces they still belong to.
   *
   * The entry is replaced, not added: back would otherwise return to an
   * address for a workspace the user no longer belongs to.
   */
  const handleLeaveWorkspace = (): void => {
    setError(null);

    navigate({ kind: "workspaces" }, { replace: true });
    void loadWorkspaces();
  };

  /*
   * OWN ROLE CHANGED
   *
   * Keeps the open workspace's membership in step with the server so
   * role-gated UI reflects the new role without a reload.
   */
  const handleOwnRoleChanged = (role: WorkspaceRole): void => {
    const applyRole = (workspace: Workspace): Workspace =>
      workspace.membership
        ? { ...workspace, membership: { ...workspace.membership, role } }
        : workspace;

    setWorkspaces((current) =>
      current.map((workspace) =>
        workspace.id === routeWorkspaceId ? applyRole(workspace) : workspace,
      ),
    );
  };

  /*
   * LOGOUT
   *
   * api.logout revokes the server session, clears tokens and fires the
   * auth-revoked event; the listener above resets all app state.
   *
   * The address goes home first and replaces the entry: the next person to
   * sign in on this screen must not be dropped onto the previous user's
   * workspace address, and back must not return to it.
   */
  const handleLogout = async (): Promise<void> => {
    setError(null);
    navigate({ kind: "home" }, { replace: true });
    await api.logout();
  };

  /*
   * RETRY
   */
  const handleRetry = (): void => {
    setError(null);
    setReloadNonce((current) => current + 1);
  };

  /*
   * THE LANDING PAGE
   *
   * The bare address "/" shows it to everybody, so the address people pass on
   * always opens the same page. It needs nothing from the server. Only an
   * invite link goes past it: someone who followed one came to answer it.
   */
  if (route.kind === "home" && !pendingInvitationToken) {
    return (
      <Landing
        onOpenWorkspaces={
          isAuthenticated ? () => navigate({ kind: "workspaces" }) : undefined
        }
        onSignIn={() => navigate({ kind: "sign-in" })}
        onRegister={() => navigate({ kind: "register" })}
        onDemoStarted={handleDemoStarted}
      />
    );
  }

  /*
   * GATE 0 — AUTHENTICATION
   *
   * Signed out, every address is left alone and shows the account screen, so
   * after signing in the user lands on the address they came for. "/sign-in"
   * and "/register" are the account screen's own addresses; signing in from
   * either goes to the workspaces (see resolveView).
   */
  if (!isAuthenticated) {
    // Somebody invited, or asked by an assistant, would lose what they came for.
    const canLeave = !pendingInvitationToken && route.kind !== "authorize";

    return (
      <AuthGate
        initialMode={route.kind === "register" ? "register" : "login"}
        isForAssistant={route.kind === "authorize"}
        onBack={
          canLeave
            ? () => navigate({ kind: "home" })
            : undefined
        }
        onAuthenticated={
          handleAuthenticated
        }
        onDemoStarted={handleDemoStarted}
      />
    );
  }

  /*
   * REAL API ERROR
   *
   * Do not pretend an API failure means
   * there are zero workspaces/projects.
   */
  if (error) {
    return (
      <Gate title="DevForge could not load" intro={error}>
        <button type="button" onClick={handleRetry} className={BUTTON_PRIMARY}>
          Try again
        </button>
      </Gate>
    );
  }

  /*
   * LOADING
   */
  if (
    isLoading ||
    !workspacesLoaded ||
    decision.view === "loading" ||
    decision.view === "redirect"
  ) {
    return <LoadingScreen />;
  }

  /*
   * AN ASSISTANT ASKS TO BE LET IN
   */
  if (decision.view === "authorize") {
    return (
      <Authorize
        workspaces={workspaces}
        onHome={() => navigate({ kind: "workspaces" })}
        // Stays on this address, so the next person to sign in is asked again.
        onUseAnotherAccount={() => void api.logout()}
      />
    );
  }

  /*
   * NOT FOUND
   *
   * An address that matches nothing the user has. One message for every
   * reason a workspace or project might be unavailable.
   */
  if (decision.view === "not-found") {
    return (
      <RouteNotFound
        reason={decision.reason}
        onGoHome={() => navigate({ kind: "workspaces" })}
      />
    );
  }

  /*
   * GATE 1 — WORKSPACE
   *
   * Zero workspaces:
   *   WorkspaceGate shows Create Workspace.
   *
   * Existing workspaces:
   *   WorkspaceGate shows Select Workspace.
   */
  if (decision.view === "workspaces") {
    return (
      <WorkspaceGate
        workspaces={workspaces}
        initialInvitationToken={pendingInvitationToken}
        onHome={
          pendingInvitationToken
            ? undefined
            : () => navigate({ kind: "home" })
        }
        onSelectWorkspace={
          handleSelectWorkspace
        }
        onWorkspaceCreated={
          handleWorkspaceCreated
        }
        onWorkspaceJoined={
          handleWorkspaceJoined
        }
        onLogout={handleLogout}
      />
    );
  }

  /*
   * GATE 2 — PROJECT
   *
   * No active project:
   *   ProjectGate shows Create Project.
   *
   * A project is created/selected:
   *   its address opens the Work Stream.
   */
  if (decision.view === "project-gate") {
    const { workspace } = decision;

    return (
      <ProjectGate
        workspace={workspace}
        projects={projects}
        onSelectProject={(project) =>
          selectProject(workspace.id, project)
        }
        onProjectCreated={(project) =>
          handleProjectCreated(workspace.id, project)
        }
        onSwitchWorkspace={handleSwitchWorkspace}
      />
    );
  }

  /*
   * GATE 3 — THE WORKSPACE: a project's work stream, delivery, decisions or GitHub.
   */
  const { workspace } = decision;
  const project = decision.view === "app" ? decision.project : null;

  const section = project
    ? null
    : route.kind === "search" ||
        route.kind === "overview" ||
        route.kind === "my-work" ||
        route.kind === "delivery" ||
        route.kind === "github" ||
        route.kind === "claude"
      ? route.kind
      : "decisions";

  return (
    <NavigateProvider value={navigate}>
      <AppShell
        workspace={workspace}
        workspaces={workspaces}
        projects={projects}
        activeProject={project}
        onSelectWorkspace={handleSelectWorkspace}
        onSelectProject={(selected) =>
          selectProject(workspace.id, selected)
        }
        onProjectCreated={(created) =>
          handleProjectCreated(workspace.id, created)
        }
        onProjectUpdated={(updated) =>
          handleProjectUpdated(workspace.id, updated)
        }
        onProjectDeleted={(deletedId) =>
          handleProjectDeleted(workspace.id, deletedId)
        }
        openSection={section}
        onSwitchWorkspace={handleSwitchWorkspace}
        onLeaveWorkspace={handleLeaveWorkspace}
        onOwnRoleChanged={handleOwnRoleChanged}
        onLogout={handleLogout}
      >
        {project && route.kind === "project-standing" ? (
          <ProjectStanding
            key={project.id}
            workspace={workspace}
            project={project}
          />
        ) : project ? (
          <WorkStream
            workspace={workspace}
            project={project}
            projects={projects}
            selectedItemId={routeItemId}
            onSelectItem={(itemId) =>
              selectItem(workspace.id, project.id, itemId)
            }
            onCloseItem={() => closeItem(workspace.id, project.id)}
            onItemNotFound={() => dropItem(workspace.id, project.id)}
          />
        ) : route.kind === "decisions" ||
          route.kind === "new-decision" ||
          route.kind === "decision" ? (
          <Decisions
            key={workspace.id}
            route={route}
            workspace={workspace}
            projects={projects}
          />
        ) : route.kind === "search" ? (
          <Search key={workspace.id} workspaceId={workspace.id} />
        ) : route.kind === "overview" ? (
          <Overview key={workspace.id} workspaceId={workspace.id} />
        ) : route.kind === "my-work" ? (
          <MyWork key={workspace.id} workspaceId={workspace.id} />
        ) : route.kind === "github" ? (
          <Github key={workspace.id} workspace={workspace} />
        ) : route.kind === "claude" ? (
          <Claude key={workspace.id} workspace={workspace} />
        ) : (
          <Delivery key={workspace.id} workspaceId={workspace.id} />
        )}
      </AppShell>
    </NavigateProvider>
  );
};

export default App;

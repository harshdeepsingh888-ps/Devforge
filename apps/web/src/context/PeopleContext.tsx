import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { api } from "../api/api";
import type { Team, WorkspaceMember } from "../types/api.types";

interface People {
  members: WorkspaceMember[];
  membersById: ReadonlyMap<string, WorkspaceMember>;
  teams: Team[];
  addTeam: (team: Team) => void;
  /** After someone joined, left or changed role. */
  reload: () => void;
  /** Goes up with every reload. Whoever was removed no longer has open items either. */
  version: number;
}

const PeopleContext = createContext<People | null>(null);

/** Who is in the open workspace, loaded once for every screen that shows people. */
export const PeopleProvider: React.FC<{
  workspaceId: string;
  children: React.ReactNode;
}> = ({ workspaceId, children }) => {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let isCurrent = true;

    Promise.all([api.getWorkspaceMembers(workspaceId), api.getTeams(workspaceId)])
      .then(([loadedMembers, loadedTeams]) => {
        if (isCurrent) {
          setMembers(loadedMembers);
          setTeams(loadedTeams);
        }
      })
      .catch((error: unknown) => {
        console.error("Failed to load workspace members/teams:", error);
      });

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, version]);

  const addTeam = useCallback((team: Team): void => {
    setTeams((current) =>
      current.some(({ id }) => id === team.id) ? current : [...current, team],
    );
  }, []);
  const reload = useCallback((): void => setVersion((current) => current + 1), []);

  const people = useMemo<People>(
    () => ({
      members,
      membersById: new Map(members.map((member) => [member.userId, member])),
      teams,
      addTeam,
      reload,
      version,
    }),
    [members, teams, addTeam, reload, version],
  );

  return (
    <PeopleContext.Provider value={people}>{children}</PeopleContext.Provider>
  );
};

export function usePeople(): People {
  const people = useContext(PeopleContext);

  if (!people) {
    throw new Error("usePeople needs a PeopleProvider above it.");
  }

  return people;
}

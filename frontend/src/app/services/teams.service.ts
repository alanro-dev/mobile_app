import { Injectable } from '@angular/core';

export const TEAM_SIZE = 3;
export const MAX_TEAMS = 20;
export const MAX_TEAM_NAME_LENGTH = 24;

export interface Team {
  id: string;
  name: string;
  /** Agent keys (see agent-key.ts), 1 to TEAM_SIZE entries. */
  members: string[];
  updatedAt: number;
}

/**
 * Saved squads, kept per device in localStorage and scoped by game UID so two
 * accounts on one device don't share teams. Teams reference agents by their
 * stable key, so they keep working after every profile refresh.
 */
@Injectable({ providedIn: 'root' })
export class TeamsService {
  private storageKey(scope: string): string {
    return `zzz.teams.${scope || 'default'}`;
  }

  load(scope: string): Team[] {
    try {
      const raw = localStorage.getItem(this.storageKey(scope));
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(this.isValidTeam).map((t) => ({
        id: t.id,
        name: t.name.slice(0, MAX_TEAM_NAME_LENGTH),
        members: t.members.slice(0, TEAM_SIZE),
        updatedAt: t.updatedAt,
      }));
    } catch {
      return [];
    }
  }

  save(scope: string, teams: Team[]): void {
    try {
      localStorage.setItem(this.storageKey(scope), JSON.stringify(teams.slice(0, MAX_TEAMS)));
    } catch {
      // Storage unavailable (private mode / quota): teams just won't persist.
    }
  }

  newId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  private isValidTeam(value: unknown): value is Team {
    const t = value as Partial<Team> | null;
    return (
      !!t &&
      typeof t.id === 'string' &&
      typeof t.name === 'string' &&
      Array.isArray(t.members) &&
      t.members.length > 0 &&
      t.members.every((m) => typeof m === 'string') &&
      typeof t.updatedAt === 'number'
    );
  }
}

import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

import { environment } from '../../environments/environment';

export interface DiffSnapshotMeta {
  snapshotId: string;
  fetchedAt: string;
  interknotLevel: number | null;
  nickname: string | null;
}

export interface ProgressionChange {
  field: 'level' | 'promotion' | 'mindscape' | 'coreSkill';
  from: number;
  to: number;
}

export interface SkillChange {
  type: string;
  from: number | null;
  to: number | null;
}

export interface WeaponBrief {
  weaponId: number;
  name: string;
  level: number;
  phase: number;
  modification: number;
}

export interface WeaponChange {
  change: 'equipped' | 'removed' | 'swapped' | 'upgraded';
  from: WeaponBrief | null;
  to: WeaponBrief | null;
}

export interface DiscStatBrief {
  name: string;
  value: number;
  isPercent: boolean;
}

export interface DiscBrief {
  setName: string | null;
  level: number;
  mainStat: DiscStatBrief | null;
}

export interface SubstatChange {
  name: string;
  isPercent: boolean;
  change: 'new' | 'rolled';
  fromRolls: number | null;
  toRolls: number;
  fromValue: number | null;
  toValue: number;
}

export interface DiscChange {
  slot: number;
  change: 'equipped' | 'removed' | 'swapped' | 'upgraded';
  from: DiscBrief | null;
  to: DiscBrief | null;
  substats?: SubstatChange[];
}

export interface StatChange {
  key: string;
  label: string;
  isPercent: boolean;
  from: number;
  to: number;
  delta: number;
}

export interface AgentChange {
  agentId: number;
  name: string;
  iconUrl: string | null;
  level: number;
  status: 'new' | 'removed' | 'changed';
  progression: ProgressionChange[];
  skills: SkillChange[];
  weapon: WeaponChange | null;
  discs: DiscChange[];
  stats: StatChange[];
  changeCount: number;
}

export interface SnapshotDiff {
  hasPrevious: boolean;
  from: DiffSnapshotMeta | null;
  to: DiffSnapshotMeta;
  summary: { changedAgents: number; newAgents: number; removedAgents: number; totalChanges: number };
  account: {
    interknotLevel: { from: number | null; to: number | null } | null;
    nickname: { from: string | null; to: string | null } | null;
  };
  agents: AgentChange[];
}

@Injectable({ providedIn: 'root' })
export class ZzzDiffService {
  constructor(private http: HttpClient) {}

  /**
   * GET /api/profile/diff — what changed between two snapshots.
   * With no options: the latest snapshot versus the one before it.
   */
  getDiff(options: { from?: string; to?: string } = {}): Observable<SnapshotDiff> {
    let params = new HttpParams();
    if (options.from) params = params.set('from', options.from);
    if (options.to) params = params.set('to', options.to);

    return this.http
      .get<SnapshotDiff>(`${environment.apiUrl}/profile/diff`, { params })
      .pipe(
        catchError((err) =>
          throwError(() => new Error(err?.error?.message ?? 'Could not load what changed.'))
        )
      );
  }
}

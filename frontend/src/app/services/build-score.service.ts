import { Injectable } from '@angular/core';

import { AgentSummary } from './zzz-profile.service';
import { agentKey } from './agent-key';
import { AgentBuildScore, ProfileId, defaultProfileFor, isProfileId, scoreBuild } from './build-score';

/**
 * Remembers which scoring profile the user picked for each agent (per device,
 * scoped by game UID). Agents with no choice use a default based on specialty.
 */
@Injectable({ providedIn: 'root' })
export class BuildScoreService {
  private cache = new Map<string, Record<string, ProfileId>>();

  private storageKey(scope: string): string {
    return `zzz.buildProfiles.${scope || 'default'}`;
  }

  private choices(scope: string): Record<string, ProfileId> {
    const cached = this.cache.get(scope);
    if (cached) return cached;

    let result: Record<string, ProfileId> = {};
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(this.storageKey(scope)) ?? '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (isProfileId(value)) result[key] = value; // drop anything unrecognised
        }
      }
    } catch {
      result = {};
    }
    this.cache.set(scope, result);
    return result;
  }

  profileFor(scope: string, agent: AgentSummary): ProfileId {
    return this.choices(scope)[agentKey(agent)] ?? defaultProfileFor(agent.specialty);
  }

  setProfile(scope: string, agent: AgentSummary, profileId: ProfileId): void {
    const choices = this.choices(scope);
    if (profileId === defaultProfileFor(agent.specialty)) delete choices[agentKey(agent)];
    else choices[agentKey(agent)] = profileId;

    try {
      localStorage.setItem(this.storageKey(scope), JSON.stringify(choices));
    } catch {
      // Storage unavailable: the choice just won't persist.
    }
  }

  /** Score an agent's gear using their saved (or default) profile. */
  scoreAgent(scope: string, agent: AgentSummary): AgentBuildScore {
    return scoreBuild((agent.discs ?? []) as never, this.profileFor(scope, agent));
  }
}

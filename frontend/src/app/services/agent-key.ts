import { AgentSummary } from './zzz-profile.service';

/**
 * Stable identity for an agent across refreshes. `snapshotId` changes with
 * every snapshot, so pins and saved teams use the agent id instead (falling
 * back to the name if an older payload has no id).
 */
export function agentKey(agent: AgentSummary): string {
  const id = (agent as unknown as { agentId?: number }).agentId;
  return id !== undefined && id !== null ? String(id) : agent.name;
}

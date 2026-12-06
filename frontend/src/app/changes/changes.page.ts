import { ChangeDetectionStrategy, ChangeDetectorRef, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { IonContent, IonFooter, IonIcon, IonSpinner, ViewWillEnter } from '@ionic/angular';

import { AppTabBarComponent } from '../app-tab-bar/app-tab-bar.component';
import { HistorySnapshot, ZzzHistoryService } from '../services/zzz-history.service';
import {
  AgentChange,
  DiscChange,
  DiscStatBrief,
  SnapshotDiff,
  StatChange,
  WeaponBrief,
  WeaponChange,
  ZzzDiffService,
} from '../services/zzz-diff.service';
import { ZzzProfileService } from '../services/zzz-profile.service';

type Trend = 'up' | 'down' | 'neutral';

interface ChangeRow {
  text: string;
  /** Secondary lines under the row (e.g. which substats rolled). */
  details: string[];
  trend: Trend;
}

interface ChangeSection {
  title: string;
  rows: ChangeRow[];
}

export interface AgentChangeView {
  agentId: number;
  name: string;
  iconUrl: string | null;
  status: AgentChange['status'];
  statusLabel: string;
  subtitle: string;
  count: number;
  sections: ChangeSection[];
  expanded: boolean;
}

const PROGRESSION_LABELS: Record<string, string> = {
  level: 'Level',
  promotion: 'Promotion',
  mindscape: 'Mindscape',
  coreSkill: 'Core Skill enhancement',
};

const SKILL_LABELS: Record<string, string> = {
  basic: 'Basic Attack',
  special: 'Special Attack',
  dash: 'Dash',
  ultimate: 'Ultimate',
  core: 'Core Skill',
  assist: 'Assist',
};

const AUTO_EXPAND_LIMIT = 3;

@Component({
  selector: 'app-changes',
  templateUrl: './changes.page.html',
  styleUrls: ['./changes.page.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  imports: [AppTabBarComponent, IonFooter, CommonModule, IonContent, IonIcon, IonSpinner],
})
export class ChangesPage implements ViewWillEnter {
  diff: SnapshotDiff | null = null;
  loading = true;
  errorMessage = '';

  refreshing = false;
  refreshMessage = '';
  refreshFailed = false;

  /** Snapshot id to compare against; '' means "the previous one" (default). */
  compareFrom = '';
  compareOptions: { id: string; label: string }[] = [];

  // Precomputed (not getters) so nothing is rebuilt on every change-detection pass.
  agentViews: AgentChangeView[] = [];
  accountRows: ChangeRow[] = [];
  rangeLabel = '';

  constructor(
    private router: Router,
    private diffService: ZzzDiffService,
    private historyService: ZzzHistoryService,
    private profileService: ZzzProfileService,
    private changeDetector: ChangeDetectorRef
  ) {}

  ionViewWillEnter(): void {
    this.compareFrom = '';
    this.refreshMessage = '';
    this.load();
  }

  private load(): void {
    this.loading = true;
    this.errorMessage = '';
    this.changeDetector.detectChanges();

    this.diffService.getDiff(this.compareFrom ? { from: this.compareFrom } : {}).subscribe({
      next: (diff) => {
        this.loading = false;
        this.diff = diff;
        this.buildViews();
        this.changeDetector.detectChanges();
        this.loadCompareOptions();
      },
      error: (err: Error) => {
        this.loading = false;
        this.diff = null;
        this.agentViews = [];
        this.accountRows = [];
        this.errorMessage = err.message;
        this.changeDetector.detectChanges();
      },
    });
  }

  /** The "compare with" list is a convenience: if it fails, the diff itself still works. */
  private loadCompareOptions(): void {
    if (!this.diff) return;
    const latest = this.diff.to.snapshotId;

    this.historyService.getHistory(50).subscribe({
      next: (history) => {
        const older = [...history.snapshots].reverse().filter((s: HistorySnapshot) => s.snapshotId !== latest);
        this.compareOptions = older.map((s: HistorySnapshot) => ({ id: s.snapshotId, label: this.formatDate(s.fetchedAt) }));
        this.changeDetector.detectChanges();
      },
      error: () => {
        this.compareOptions = [];
        this.changeDetector.detectChanges();
      },
    });
  }

  // ── Actions ─────────────────────────────────────────────────────────────────

  onCompareChange(value: string): void {
    this.compareFrom = value;
    this.load();
  }

  /** Fetch fresh data from the game, then show what that refresh changed. */
  refreshNow(): void {
    if (this.refreshing) return;
    this.refreshing = true;
    this.refreshMessage = '';
    this.refreshFailed = false;
    this.changeDetector.detectChanges();

    this.profileService.refreshProfile().subscribe({
      next: () => {
        this.refreshing = false;
        this.compareFrom = '';
        this.refreshMessage = 'Profile refreshed.';
        this.load();
      },
      error: (err: Error) => {
        this.refreshing = false;
        this.refreshFailed = true;
        this.refreshMessage = err.message; // e.g. the 2-minute cooldown message
        this.changeDetector.detectChanges();
      },
    });
  }

  toggle(view: AgentChangeView): void {
    view.expanded = !view.expanded;
    this.changeDetector.detectChanges();
  }

  goBack(): void {
    this.router.navigate(['/hub']);
  }

  // ── View model ──────────────────────────────────────────────────────────────

  private buildViews(): void {
    const diff = this.diff;
    this.agentViews = [];
    this.accountRows = [];
    this.rangeLabel = '';
    if (!diff) return;

    if (diff.from) {
      this.rangeLabel = `${this.formatDate(diff.from.fetchedAt)} → ${this.formatDate(diff.to.fetchedAt)}`;
    }

    if (diff.account.interknotLevel) {
      const { from, to } = diff.account.interknotLevel;
      this.accountRows.push({
        text: `Interknot level: ${from ?? '–'} → ${to ?? '–'}`,
        details: [],
        trend: (to ?? 0) > (from ?? 0) ? 'up' : 'down',
      });
    }
    if (diff.account.nickname) {
      this.accountRows.push({
        text: `Nickname: ${diff.account.nickname.from ?? '–'} → ${diff.account.nickname.to ?? '–'}`,
        details: [],
        trend: 'neutral',
      });
    }

    this.agentViews = diff.agents.map((agent, index) => this.buildAgentView(agent, index));
  }

  private buildAgentView(agent: AgentChange, index: number): AgentChangeView {
    const sections: ChangeSection[] = [];

    if (agent.progression.length) {
      sections.push({
        title: 'Progression',
        rows: agent.progression.map((p) => ({
          text: `${PROGRESSION_LABELS[p.field] ?? p.field}: ${p.from} → ${p.to}`,
          details: [],
          trend: this.trendOf(p.to - p.from),
        })),
      });
    }

    if (agent.skills.length) {
      sections.push({
        title: 'Skills',
        rows: agent.skills.map((s) => ({
          text: `${SKILL_LABELS[s.type] ?? s.type}: Lv. ${s.from ?? '–'} → ${s.to ?? '–'}`,
          details: [],
          trend: this.trendOf((s.to ?? 0) - (s.from ?? 0)),
        })),
      });
    }

    if (agent.weapon) {
      sections.push({ title: 'W-Engine', rows: [this.weaponRow(agent.weapon)] });
    }

    if (agent.discs.length) {
      sections.push({ title: 'Drive Discs', rows: agent.discs.map((d) => this.discRow(d)) });
    }

    if (agent.stats.length) {
      sections.push({ title: 'Stats', rows: agent.stats.map((s) => this.statRow(s)) });
    }

    const statusLabel = agent.status === 'new' ? 'New' : agent.status === 'removed' ? 'Removed' : 'Changed';
    const subtitle =
      agent.status === 'new'
        ? `Joined your roster · Lv. ${agent.level}`
        : agent.status === 'removed'
          ? 'No longer on your roster'
          : `${agent.changeCount} change${agent.changeCount === 1 ? '' : 's'}`;

    return {
      agentId: agent.agentId,
      name: agent.name,
      iconUrl: agent.iconUrl,
      status: agent.status,
      statusLabel,
      subtitle,
      count: agent.changeCount,
      sections,
      expanded: index < AUTO_EXPAND_LIMIT && sections.length > 0,
    };
  }

  private weaponRow(change: WeaponChange): ChangeRow {
    const from = change.from;
    const to = change.to;

    switch (change.change) {
      case 'equipped':
        return { text: `Equipped ${to?.name}`, details: [this.weaponLine(to)], trend: 'up' };
      case 'removed':
        return { text: `Removed ${from?.name}`, details: [], trend: 'down' };
      case 'swapped':
        return { text: `${from?.name} → ${to?.name}`, details: [this.weaponLine(to)], trend: 'neutral' };
      default: {
        const parts: string[] = [];
        if (from && to) {
          if (from.level !== to.level) parts.push(`Lv. ${from.level} → ${to.level}`);
          if (from.phase !== to.phase) parts.push(`Phase ${from.phase} → ${to.phase}`);
          if (from.modification !== to.modification) parts.push(`Mod ${from.modification} → ${to.modification}`);
        }
        return { text: `${to?.name} upgraded`, details: parts.length ? [parts.join(' · ')] : [], trend: 'up' };
      }
    }
  }

  private weaponLine(w: WeaponBrief | null): string {
    return w ? `Lv. ${w.level} · Phase ${w.phase} · Mod ${w.modification}` : '';
  }

  private discRow(change: DiscChange): ChangeRow {
    const { slot, from, to } = change;
    const setName = (d: typeof from) => d?.setName ?? 'Drive Disc';

    switch (change.change) {
      case 'equipped':
        return {
          text: `Slot ${slot}: equipped ${setName(to)} +${to?.level}`,
          details: to?.mainStat ? [`Main stat: ${this.statLine(to.mainStat)}`] : [],
          trend: 'up',
        };
      case 'removed':
        return { text: `Slot ${slot}: removed ${setName(from)} +${from?.level}`, details: [], trend: 'down' };
      case 'swapped': {
        const details: string[] = [];
        if (from?.mainStat && to?.mainStat) {
          details.push(
            from.mainStat.name === to.mainStat.name
              ? `Main stat: ${this.statLine(to.mainStat)}`
              : `Main stat: ${from.mainStat.name} → ${to.mainStat.name}`
          );
        }
        return {
          text: `Slot ${slot}: ${setName(from)} +${from?.level} → ${setName(to)} +${to?.level}`,
          details,
          trend: 'neutral',
        };
      }
      default: {
        const details = (change.substats ?? []).map((s) =>
          s.change === 'new'
            ? `New substat: ${s.name} ${this.formatValue(s.toValue, s.isPercent)}`
            : `${s.name}: ${s.fromRolls} → ${s.toRolls} rolls (${this.formatValue(s.fromValue ?? 0, s.isPercent)} → ${this.formatValue(s.toValue, s.isPercent)})`
        );
        const levelUp = from && to && from.level !== to.level;
        return {
          text: levelUp
            ? `Slot ${slot} · ${setName(to)}: +${from?.level} → +${to?.level}`
            : `Slot ${slot} · ${setName(to)}: substats rolled`,
          details,
          trend: 'up',
        };
      }
    }
  }

  private statRow(change: StatChange): ChangeRow {
    const sign = change.delta > 0 ? '+' : '−';
    const magnitude = Math.abs(change.delta);
    const delta = change.isPercent
      ? `${sign}${(magnitude * 100).toFixed(1)} pts`
      : `${sign}${this.formatNumber(magnitude, change.key)}`;

    return {
      text: `${change.label}: ${this.formatValue(change.from, change.isPercent, change.key)} → ${this.formatValue(change.to, change.isPercent, change.key)}`,
      details: [delta],
      trend: this.trendOf(change.delta),
    };
  }

  // ── Formatting ──────────────────────────────────────────────────────────────

  private statLine(stat: DiscStatBrief): string {
    return `${stat.name} ${this.formatValue(stat.value, stat.isPercent)}`;
  }

  private trendOf(delta: number): Trend {
    return delta > 0 ? 'up' : delta < 0 ? 'down' : 'neutral';
  }

  private formatNumber(value: number, key = ''): string {
    return key === 'energyRegen' ? value.toFixed(2) : Math.round(value).toLocaleString();
  }

  private formatValue(value: number, isPercent: boolean, key = ''): string {
    return isPercent ? `${(value * 100).toFixed(1)}%` : this.formatNumber(value, key);
  }

  private formatDate(iso: string): string {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }
}

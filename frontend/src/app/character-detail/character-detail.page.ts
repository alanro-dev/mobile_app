import { ChangeDetectionStrategy, ChangeDetectorRef, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IonContent, IonFooter, IonIcon, IonSpinner, ViewWillEnter } from '@ionic/angular';
import { AppTabBarComponent } from '../app-tab-bar/app-tab-bar.component';
import { BuildCardPreviewComponent } from '../build-card/build-card-preview.component';

import { AgentSkill, AgentSummary, ZzzProfileService } from '../services/zzz-profile.service';
import { BuildScoreService } from '../services/build-score.service';
import { AgentBuildScore, BUILD_PROFILES, DiscScore, ProfileId, getProfile } from '../services/build-score';

type TabId = 'overview' | 'skills' | 'gear';

interface StatRow {
  label: string;
  value: string;
}

const SKILL_LABELS: Record<string, string> = {
  basic: 'Basic Attack',
  special: 'Special Attack',
  dash: 'Dash',
  ultimate: 'Ultimate',
  core: 'Core Skill',
  assist: 'Assist',
};

// Order matches the game's own stat panel roughly. `percent: true` stats are
// stored as decimal fractions (0.074 = 7.4%) and formatted accordingly.
const STAT_DISPLAY: { key: keyof AgentSummary['stats']; label: string; percent: boolean }[] = [
  { key: 'hp', label: 'HP', percent: false },
  { key: 'atk', label: 'ATK', percent: false },
  { key: 'def', label: 'DEF', percent: false },
  { key: 'impact', label: 'Impact', percent: false },
  { key: 'critRate', label: 'CRIT Rate', percent: true },
  { key: 'critDmg', label: 'CRIT DMG', percent: true },
  { key: 'attributeDmgBonus', label: 'DMG Bonus', percent: true },
  { key: 'anomalyMastery', label: 'Anomaly Mastery', percent: false },
  { key: 'anomalyProficiency', label: 'Anomaly Proficiency', percent: false },
  { key: 'penRatio', label: 'PEN Ratio', percent: true },
  { key: 'penFlat', label: 'PEN', percent: false },
  { key: 'energyRegen', label: 'Energy Regen', percent: false },
];

@Component({
  selector: 'app-character-detail',
  templateUrl: './character-detail.page.html',
  styleUrls: ['./character-detail.page.scss', './character-detail.page.extra.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  imports: [AppTabBarComponent, BuildCardPreviewComponent, IonFooter, CommonModule, FormsModule, IonContent, IonIcon, IonSpinner],
})
export class CharacterDetailPage implements ViewWillEnter {
  agent: AgentSummary | null = null;
  loading = true;
  errorMessage = '';
  activeTab: TabId = 'overview';

  // Build card (image export)
  showBuildCard = false;
  playerName: string | null = null;
  uid: string | null = null;

  // Build score (estimated disc quality)
  readonly buildProfiles = BUILD_PROFILES;
  profileId: ProfileId = 'crit';
  buildScore: AgentBuildScore | null = null;
  private discScoreBySlot = new Map<number, DiscScore>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private profileService: ZzzProfileService,
    private scores: BuildScoreService,
    private changeDetector: ChangeDetectorRef
  ) {}

  ionViewWillEnter(): void {
    this.load();
  }

  private load(): void {
    const snapshotId = this.route.snapshot.paramMap.get('id');
    this.loading = true;
    this.errorMessage = '';
    this.changeDetector.detectChanges();

    // The backend is the source of truth every load (same as the roster
    // page) — this also means the detail page works correctly on a direct
    // refresh, not just when navigated to from the roster.
    this.profileService.getProfile().subscribe({
      next: (profile) => {
        this.loading = false;
        this.playerName = profile.nickname ?? null;
        this.uid = profile.uid ?? null;
        const found = profile.agents.find((a) => a.snapshotId === snapshotId);
        if (!found) {
          this.errorMessage = 'This agent could not be found in your latest profile snapshot.';
        } else {
          this.agent = found;
          this.profileId = this.scores.profileFor(this.uid ?? '', found);
          this.computeScore();
        }
        this.changeDetector.detectChanges();
      },
      error: (err: Error) => {
        this.loading = false;
        this.errorMessage = err.message;
        this.changeDetector.detectChanges();
      },
    });
  }

  setTab(tab: TabId): void {
    this.activeTab = tab;
    this.changeDetector.detectChanges();
  }

  // ── Build score ─────────────────────────────────────────────────────────────

  selectProfile(id: ProfileId): void {
    if (!this.agent) return;
    this.profileId = id;
    this.scores.setProfile(this.uid ?? '', this.agent, id);
    this.computeScore();
    this.changeDetector.detectChanges();
  }

  private computeScore(): void {
    if (!this.agent || !this.agent.discs || this.agent.discs.length === 0) {
      this.buildScore = null;
      this.discScoreBySlot = new Map();
      return;
    }
    this.buildScore = this.scores.scoreAgent(this.uid ?? '', this.agent);
    this.discScoreBySlot = new Map(this.buildScore.discs.map((d) => [d.slot, d]));
  }

  get profileDescription(): string {
    return getProfile(this.profileId).description;
  }

  discScoreFor(slot: number): DiscScore | null {
    return this.discScoreBySlot.get(slot) ?? null;
  }

  /** 'core' | 'minor' | 'wasted' for the i-th substat of the disc in `slot`. */
  subTier(slot: number, index: number): string {
    return this.discScoreBySlot.get(slot)?.substats[index]?.tier ?? 'minor';
  }

  /** Compact score for the build card image. */
  get cardScore(): { value: number; grade: string } | null {
    return this.buildScore ? { value: this.buildScore.score, grade: this.buildScore.grade } : null;
  }

  openBuildCard(): void {
    this.showBuildCard = true;
    this.changeDetector.detectChanges();
  }

  closeBuildCard(): void {
    this.showBuildCard = false;
    this.changeDetector.detectChanges();
  }

  goBack(): void {
    this.router.navigate(['/characters']);
  }

  get statRows(): StatRow[] {
    if (!this.agent) return [];
    return STAT_DISPLAY.map(({ key, label, percent }) => ({
      label,
      value: percent
        ? `${(this.agent!.stats[key] * 100).toFixed(1)}%`
        : Math.round(this.agent!.stats[key]).toLocaleString(),
    }));
  }

  skillLabel(skill: AgentSkill): string {
    return SKILL_LABELS[skill.type] ?? skill.type;
  }

  formatStatValue(value: number, isPercent: boolean): string {
    return isPercent ? `${(value * 100).toFixed(1)}%` : Math.round(value).toLocaleString();
  }
}

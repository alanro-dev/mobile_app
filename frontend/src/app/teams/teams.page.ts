import { ChangeDetectionStrategy, ChangeDetectorRef, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { IonContent, IonFooter, IonIcon, IonSpinner, ViewWillEnter } from '@ionic/angular';

import { AppTabBarComponent } from '../app-tab-bar/app-tab-bar.component';
import { agentKey } from '../services/agent-key';
import { MAX_TEAMS, MAX_TEAM_NAME_LENGTH, TEAM_SIZE, Team, TeamsService } from '../services/teams.service';
import { AgentSummary, ZzzProfileService } from '../services/zzz-profile.service';

interface TeamStatDef {
  key: string;
  label: string;
  percent: boolean;
  /** How the team value is combined: add the members up, or average them. */
  mode: 'sum' | 'avg';
  decimals?: number;
}

// Totals only make sense for additive stats; rates and ratios are averaged.
const TEAM_STATS: TeamStatDef[] = [
  { key: 'hp', label: 'HP', percent: false, mode: 'sum' },
  { key: 'atk', label: 'ATK', percent: false, mode: 'sum' },
  { key: 'def', label: 'DEF', percent: false, mode: 'sum' },
  { key: 'impact', label: 'Impact', percent: false, mode: 'sum' },
  { key: 'anomalyMastery', label: 'Anomaly Mastery', percent: false, mode: 'sum' },
  { key: 'anomalyProficiency', label: 'Anomaly Prof.', percent: false, mode: 'sum' },
  { key: 'penFlat', label: 'PEN', percent: false, mode: 'sum' },
  { key: 'critRate', label: 'CRIT Rate', percent: true, mode: 'avg' },
  { key: 'critDmg', label: 'CRIT DMG', percent: true, mode: 'avg' },
  { key: 'attributeDmgBonus', label: 'DMG Bonus', percent: true, mode: 'avg' },
  { key: 'penRatio', label: 'PEN Ratio', percent: true, mode: 'avg' },
  { key: 'energyRegen', label: 'Energy Regen', percent: false, mode: 'avg', decimals: 2 },
];

export interface TeamSlot {
  key: string | null;
  agent: AgentSummary | null; // null when empty or when the saved agent is no longer on the roster
}

export interface TeamStatRow {
  label: string;
  tag: 'Σ' | 'avg';
  cells: string[]; // one per slot
  total: string;
}

export interface TeamCard {
  team: Team;
  slots: TeamSlot[];
  avgLevel: string;
  specialties: string[];
  missing: number;
}

@Component({
  selector: 'app-teams',
  templateUrl: './teams.page.html',
  styleUrls: ['./teams.page.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  imports: [AppTabBarComponent, IonFooter, CommonModule, IonContent, IonIcon, IonSpinner],
})
export class TeamsPage implements ViewWillEnter {
  readonly teamSize = TEAM_SIZE;
  readonly maxTeams = MAX_TEAMS;
  readonly maxNameLength = MAX_TEAM_NAME_LENGTH;
  readonly slotIndexes = Array.from({ length: TEAM_SIZE }, (_, i) => i);

  agents: AgentSummary[] = [];
  uid = '';
  loading = true;
  errorMessage = '';

  teams: Team[] = [];
  teamCards: TeamCard[] = [];
  confirmDeleteId: string | null = null;

  // ── Editor ──────────────────────────────────────────────────────────────────
  editing = false;
  editingId: string | null = null; // null = a brand-new team
  draftName = '';
  draftMembers: (string | null)[] = this.emptyMembers();
  formError = '';

  // Derived from the draft (precomputed, not getters)
  slots: TeamSlot[] = [];
  statRows: TeamStatRow[] = [];
  avgLevel = '–';
  attributes: string[] = [];
  specialties: string[] = [];

  // Agent picker
  pickerSlot: number | null = null;
  pickerSearch = '';
  pickerAgents: AgentSummary[] = [];

  constructor(
    private router: Router,
    private profileService: ZzzProfileService,
    private teamsService: TeamsService,
    private changeDetector: ChangeDetectorRef
  ) {}

  ionViewWillEnter(): void {
    this.load();
  }

  private load(): void {
    this.loading = true;
    this.errorMessage = '';
    this.changeDetector.detectChanges();

    this.profileService.getProfile().subscribe({
      next: (profile) => {
        this.loading = false;
        this.agents = profile.agents ?? [];
        this.uid = profile.uid ?? '';
        this.teams = this.teamsService.load(this.uid);
        this.buildCards();
        if (this.editing) this.refreshDraft(); // roster may have changed under an open editor
        this.changeDetector.detectChanges();
      },
      error: (err: Error) => {
        this.loading = false;
        this.errorMessage = err.message;
        this.changeDetector.detectChanges();
      },
    });
  }

  goBack(): void {
    this.router.navigate(['/hub']);
  }

  // ── List ────────────────────────────────────────────────────────────────────

  get canCreate(): boolean {
    return this.teams.length < MAX_TEAMS && this.agents.length > 0;
  }

  newTeam(): void {
    if (!this.canCreate) return;
    this.editing = true;
    this.editingId = null;
    this.draftName = `Team ${this.teams.length + 1}`;
    this.draftMembers = this.emptyMembers();
    this.formError = '';
    this.closePicker();
    this.refreshDraft();
    this.changeDetector.detectChanges();
  }

  editTeam(team: Team): void {
    this.editing = true;
    this.editingId = team.id;
    this.draftName = team.name;
    this.draftMembers = this.emptyMembers();
    team.members.slice(0, TEAM_SIZE).forEach((key, i) => (this.draftMembers[i] = key));
    this.formError = '';
    this.confirmDeleteId = null;
    this.closePicker();
    this.refreshDraft();
    this.changeDetector.detectChanges();
  }

  /** Two taps to delete: the first arms the button, the second removes the team. */
  deleteTeam(team: Team, event: Event): void {
    event.stopPropagation();
    if (this.confirmDeleteId !== team.id) {
      this.confirmDeleteId = team.id;
    } else {
      this.teams = this.teams.filter((t) => t.id !== team.id);
      this.teamsService.save(this.uid, this.teams);
      this.confirmDeleteId = null;
      this.buildCards();
    }
    this.changeDetector.detectChanges();
  }

  private buildCards(): void {
    this.teamCards = this.teams.map((team) => {
      const slots = this.resolveSlots(team.members);
      const present = slots.map((s) => s.agent).filter((a): a is AgentSummary => !!a);
      return {
        team,
        slots,
        avgLevel: present.length ? String(Math.round(present.reduce((s, a) => s + a.level, 0) / present.length)) : '–',
        specialties: this.unique(present.map((a) => a.specialty)),
        missing: slots.filter((s) => s.key && !s.agent).length,
      };
    });
  }

  // ── Editor ──────────────────────────────────────────────────────────────────

  cancelEdit(): void {
    this.editing = false;
    this.editingId = null;
    this.closePicker();
    this.changeDetector.detectChanges();
  }

  onNameInput(value: string): void {
    this.draftName = value.slice(0, MAX_TEAM_NAME_LENGTH);
    this.formError = '';
  }

  saveTeam(): void {
    const members = this.draftMembers.filter((m): m is string => !!m);
    if (members.length === 0) {
      this.formError = 'Add at least one agent to save this team.';
      this.changeDetector.detectChanges();
      return;
    }
    if (this.editingId === null && this.teams.length >= MAX_TEAMS) {
      this.formError = `You can save up to ${MAX_TEAMS} teams.`;
      this.changeDetector.detectChanges();
      return;
    }

    const name = this.draftName.trim() || `Team ${this.teams.length + (this.editingId ? 0 : 1)}`;
    const saved: Team = {
      id: this.editingId ?? this.teamsService.newId(),
      name: name.slice(0, MAX_TEAM_NAME_LENGTH),
      members,
      updatedAt: Date.now(),
    };

    this.teams = this.editingId
      ? this.teams.map((t) => (t.id === saved.id ? saved : t))
      : [saved, ...this.teams];
    this.teamsService.save(this.uid, this.teams);

    this.editing = false;
    this.editingId = null;
    this.closePicker();
    this.buildCards();
    this.changeDetector.detectChanges();
  }

  // ── Picker ──────────────────────────────────────────────────────────────────

  openPicker(slot: number): void {
    this.pickerSlot = slot;
    this.pickerSearch = '';
    this.buildPicker();
    this.changeDetector.detectChanges();
  }

  closePicker(): void {
    this.pickerSlot = null;
    this.pickerSearch = '';
    this.pickerAgents = [];
  }

  onPickerSearch(value: string): void {
    this.pickerSearch = value;
    this.buildPicker();
    this.changeDetector.detectChanges();
  }

  pickAgent(agent: AgentSummary): void {
    if (this.pickerSlot === null) return;
    this.draftMembers[this.pickerSlot] = agentKey(agent);
    this.formError = '';
    this.closePicker();
    this.refreshDraft();
    this.changeDetector.detectChanges();
  }

  clearSlot(slot: number, event: Event): void {
    event.stopPropagation();
    this.draftMembers[slot] = null;
    if (this.pickerSlot === slot) this.closePicker();
    this.refreshDraft();
    this.changeDetector.detectChanges();
  }

  private buildPicker(): void {
    const term = this.pickerSearch.trim().toLowerCase();
    const used = new Set(this.draftMembers.filter((m): m is string => !!m));
    // The agent currently in the slot being edited stays selectable.
    const current = this.pickerSlot !== null ? this.draftMembers[this.pickerSlot] : null;

    this.pickerAgents = this.agents
      .filter((a) => {
        const key = agentKey(a);
        if (used.has(key) && key !== current) return false;
        return !term || a.name.toLowerCase().includes(term);
      })
      .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
  }

  // ── Derived draft data ──────────────────────────────────────────────────────

  private refreshDraft(): void {
    this.slots = this.resolveSlots(this.draftMembers);
    const present = this.slots.map((s) => s.agent).filter((a): a is AgentSummary => !!a);

    this.avgLevel = present.length ? String(Math.round(present.reduce((s, a) => s + a.level, 0) / present.length)) : '–';
    this.attributes = this.unique(present.map((a) => a.attribute));
    this.specialties = this.unique(present.map((a) => a.specialty));
    this.statRows = this.buildStatRows(present);
  }

  private resolveSlots(keys: (string | null)[]): TeamSlot[] {
    const byKey = new Map(this.agents.map((a) => [agentKey(a), a]));
    return Array.from({ length: TEAM_SIZE }, (_, i) => {
      const key = keys[i] ?? null;
      return { key, agent: key ? byKey.get(key) ?? null : null };
    });
  }

  private buildStatRows(present: AgentSummary[]): TeamStatRow[] {
    const format = (value: number, def: TeamStatDef): string => {
      if (def.percent) return `${(value * 100).toFixed(1)}%`;
      return def.decimals ? value.toFixed(def.decimals) : Math.round(value).toLocaleString();
    };

    return TEAM_STATS.map((def) => {
      const values = this.slots.map((s) =>
        s.agent ? (s.agent.stats as unknown as Record<string, number>)[def.key] : null
      );
      const nums = values.filter((v): v is number => v !== null && v !== undefined);
      const total = nums.reduce((s, v) => s + v, 0);

      return {
        label: def.label,
        tag: def.mode === 'sum' ? 'Σ' : 'avg',
        cells: values.map((v) => (v === null || v === undefined ? '–' : format(v, def))),
        total: present.length === 0 ? '–' : format(def.mode === 'sum' ? total : total / nums.length, def),
      } as TeamStatRow;
    });
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private emptyMembers(): (string | null)[] {
    return Array.from({ length: TEAM_SIZE }, () => null);
  }

  private unique(values: (string | null)[]): string[] {
    return [...new Set(values.filter((v): v is string => !!v))];
  }

  shortName(agent: AgentSummary | null): string {
    return agent ? agent.name : '';
  }
}

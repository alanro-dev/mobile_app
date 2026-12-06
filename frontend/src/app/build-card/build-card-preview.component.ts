import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonIcon, IonSpinner } from '@ionic/angular';

import { BuildCardOptions, BuildCardService } from '../services/build-card.service';
import {
  ACCENT_PRESETS,
  CARD_THEMES,
  CardSections,
  CardStyle,
  CardTheme,
  SECTION_OPTIONS,
  StatsMode,
  defaultAccent,
  normalizeHex,
  sanitizeCardStyle,
} from '../services/card-style';
import { AgentSummary } from '../services/zzz-profile.service';

/**
 * Full-page overlay that renders an agent's build card and lets the user save
 * it as a PNG (download) or send it through the system share sheet.
 *
 * Place it as a sibling of <ion-content> inside a page:
 *   <app-build-card-preview *ngIf="open" [agent]="agent" [playerName]="name" [uid]="uid"
 *     (closed)="open = false"></app-build-card-preview>
 */
@Component({
  selector: 'app-build-card-preview',
  templateUrl: './build-card-preview.component.html',
  styleUrls: ['./build-card-preview.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  imports: [CommonModule, IonIcon, IonSpinner],
})
export class BuildCardPreviewComponent implements OnInit, OnDestroy {
  @Input() agent!: AgentSummary;
  @Input() playerName: string | null = null;
  @Input() uid: string | null = null;
  /** Estimated build score; when set, the card can print it (on by default). */
  @Input() score: { value: number; grade: string } | null = null;
  @Output() closed = new EventEmitter<void>();

  imageUrl: string | null = null;
  rendering = true;
  errorMessage = '';
  canShare = false;

  // Privacy: the player's name is on by default, the UID is opt-in.
  showPlayer = true;
  showUid = false;
  showScore = true;

  // Appearance (theme, accent, sections). Remembered on this device.
  readonly themes = CARD_THEMES;
  readonly accentPresets = ACCENT_PRESETS;
  readonly sectionOptions = SECTION_OPTIONS;
  style: CardStyle = sanitizeCardStyle(null);
  showStyle = false;

  private blob: Blob | null = null;
  private renderToken = 0;
  private renderTimer: ReturnType<typeof setTimeout> | null = null;
  private static readonly STYLE_KEY = 'zzz.cardStyle';

  constructor(
    private cards: BuildCardService,
    private changeDetector: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.canShare = this.supportsFileShare();
    this.style = this.loadStyle();
    void this.render();
  }

  ngOnDestroy(): void {
    this.renderToken++; // ignore any render still in flight
    if (this.renderTimer) clearTimeout(this.renderTimer);
    this.revoke();
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }

  onBackdropClick(event: Event): void {
    if (event.target === event.currentTarget) this.close();
  }

  onToggle(option: 'player' | 'uid' | 'score', event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    if (option === 'player') this.showPlayer = checked;
    else if (option === 'uid') this.showUid = checked;
    else this.showScore = checked;
    void this.render();
  }

  async render(): Promise<void> {
    const token = ++this.renderToken;
    this.rendering = true;
    this.errorMessage = '';
    this.changeDetector.detectChanges();

    const options: BuildCardOptions = {
      playerName: this.playerName,
      uid: this.uid,
      showPlayer: this.showPlayer,
      showUid: this.showUid,
      score: this.showScore ? this.score : null,
      style: this.style,
    };

    try {
      const blob = await this.cards.render(this.agent, options);
      if (token !== this.renderToken) return; // a newer render (or destroy) superseded this one
      this.revoke();
      this.blob = blob;
      this.imageUrl = URL.createObjectURL(blob);
    } catch (err) {
      if (token !== this.renderToken) return;
      this.errorMessage = err instanceof Error ? err.message : 'Could not create the build card.';
    } finally {
      if (token === this.renderToken) {
        this.rendering = false;
        this.changeDetector.detectChanges();
      }
    }
  }

  // ── Appearance ──────────────────────────────────────────────────────────────

  /** Colour shown in the custom-colour input: the chosen accent, or the theme's own. */
  get accentValue(): string {
    return this.style.accent ?? defaultAccent(this.style.theme);
  }

  setTheme(theme: CardTheme): void {
    this.applyStyle({ ...this.style, theme });
  }

  /** null = back to the theme's own accent. */
  setAccent(hex: string | null): void {
    this.applyStyle({ ...this.style, accent: hex });
  }

  /** Fires continuously while the colour picker is dragged, so rendering is debounced. */
  onCustomAccent(event: Event): void {
    const hex = normalizeHex((event.target as HTMLInputElement).value);
    if (hex) this.applyStyle({ ...this.style, accent: hex }, 200);
  }

  toggleSection(key: keyof CardSections): void {
    this.applyStyle({ ...this.style, sections: { ...this.style.sections, [key]: !this.style.sections[key] } });
  }

  setStatsMode(mode: StatsMode): void {
    this.applyStyle({ ...this.style, statsMode: mode });
  }

  resetStyle(): void {
    this.applyStyle(sanitizeCardStyle(null));
  }

  toggleStylePanel(): void {
    this.showStyle = !this.showStyle;
    this.changeDetector.detectChanges();
  }

  private applyStyle(next: CardStyle, delayMs = 0): void {
    this.style = sanitizeCardStyle(next);
    this.saveStyle();
    this.changeDetector.detectChanges();

    if (this.renderTimer) clearTimeout(this.renderTimer);
    if (delayMs > 0) {
      this.renderTimer = setTimeout(() => void this.render(), delayMs);
    } else {
      void this.render();
    }
  }

  private loadStyle(): CardStyle {
    try {
      return sanitizeCardStyle(JSON.parse(localStorage.getItem(BuildCardPreviewComponent.STYLE_KEY) ?? 'null'));
    } catch {
      return sanitizeCardStyle(null);
    }
  }

  private saveStyle(): void {
    try {
      localStorage.setItem(BuildCardPreviewComponent.STYLE_KEY, JSON.stringify(this.style));
    } catch {
      // Storage unavailable: the style just won't be remembered.
    }
  }

  download(): void {
    if (!this.imageUrl) return;
    const link = document.createElement('a');
    link.href = this.imageUrl;
    link.download = this.cards.fileName(this.agent);
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async share(): Promise<void> {
    if (!this.blob) return;
    const file = new File([this.blob], this.cards.fileName(this.agent), { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${this.agent.name} build` });
      }
    } catch (err) {
      // Closing the share sheet rejects with AbortError — not an error for the user.
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        this.errorMessage = 'Sharing failed. You can still download the image.';
        this.changeDetector.detectChanges();
      }
    }
  }

  private supportsFileShare(): boolean {
    try {
      const probe = new File([''], 'probe.png', { type: 'image/png' });
      return typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [probe] });
    } catch {
      return false;
    }
  }

  private revoke(): void {
    if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
    this.imageUrl = null;
    this.blob = null;
  }
}

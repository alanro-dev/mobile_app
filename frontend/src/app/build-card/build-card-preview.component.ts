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
  @Output() closed = new EventEmitter<void>();

  imageUrl: string | null = null;
  rendering = true;
  errorMessage = '';
  canShare = false;

  // Privacy: the player's name is on by default, the UID is opt-in.
  showPlayer = true;
  showUid = false;

  private blob: Blob | null = null;
  private renderToken = 0;

  constructor(
    private cards: BuildCardService,
    private changeDetector: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.canShare = this.supportsFileShare();
    void this.render();
  }

  ngOnDestroy(): void {
    this.renderToken++; // ignore any render still in flight
    this.revoke();
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }

  onBackdropClick(event: Event): void {
    if (event.target === event.currentTarget) this.close();
  }

  onToggle(option: 'player' | 'uid', event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    if (option === 'player') this.showPlayer = checked;
    else this.showUid = checked;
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

import React from 'react';
import { Headphones, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react';
import type { PodcastEpisodeView, PodcastView } from '../../shared/types.ts';
import { ResilientImage } from './Avatar.tsx';

export interface ActivePodcastTrack {
  podcast: PodcastView;
  episode: PodcastEpisodeView;
}

interface PodcastMiniPlayerProps {
  track: ActivePodcastTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onSkip: (deltaSeconds: number) => void;
  onOpenPodcasts: () => void;
  onClose: () => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const PodcastMiniPlayer: React.FC<PodcastMiniPlayerProps> = ({
  track,
  isPlaying,
  currentTime,
  duration,
  onTogglePlay,
  onSeek,
  onSkip,
  onOpenPodcasts,
  onClose,
}) => {
  if (!track) return null;

  const effectiveDuration = Math.max(duration || track.episode.durationSeconds || 1, 1);
  const clampedTime = Math.min(effectiveDuration, Math.max(0, currentTime));
  const pct = Math.min(100, Math.round((clampedTime / effectiveDuration) * 100));

  return (
    <aside
      aria-label="Minimized podcast player"
      className="fixed bottom-16 lg:bottom-0 left-0 right-0 z-30 bg-neutral-950 text-white border-t border-neutral-800 shadow-xl"
    >
      {/* Slim interactive progress track across top edge */}
      <div className="relative h-1 w-full bg-neutral-800">
        <div
          className="absolute inset-y-0 left-0 bg-emerald-500 transition-[width] duration-150"
          style={{ width: `${pct}%` }}
        />
        <input
          type="range"
          min={0}
          max={effectiveDuration}
          value={clampedTime}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Seek podcast timeline"
          className="absolute inset-0 w-full h-3 -top-1 opacity-0 cursor-pointer"
        />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onOpenPodcasts}
          className="min-w-0 flex items-center gap-3 text-left group flex-1"
        >
          <ResilientImage
            src={track.podcast.coverUrl}
            alt={track.podcast.title}
            className="w-11 h-11 rounded-lg object-cover border border-neutral-700 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate group-hover:text-emerald-400 transition-colors">
              {track.episode.title}
            </p>
            <p className="text-[11px] text-neutral-400 truncate flex items-center gap-1.5">
              <Headphones className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="truncate">
                {track.podcast.title} · {track.podcast.creator.displayName}
              </span>
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <span className="hidden sm:inline text-[11px] text-neutral-400 tabular-nums mr-1">
            {formatClock(clampedTime)} / {formatClock(effectiveDuration)}
          </span>

          <button
            type="button"
            onClick={() => onSkip(-15)}
            className="hidden sm:inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-neutral-300 hover:text-white hover:bg-neutral-800 transition-colors"
            aria-label="Rewind 15 seconds"
            title="Rewind 15s"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-emerald-500 hover:bg-emerald-400 text-neutral-950 transition-colors"
            aria-label={isPlaying ? 'Pause podcast' : 'Play podcast'}
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => onSkip(15)}
            className="hidden sm:inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-neutral-300 hover:text-white hover:bg-neutral-800 transition-colors"
            aria-label="Forward 15 seconds"
            title="Forward 15s"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
            aria-label="Dismiss mini player"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};

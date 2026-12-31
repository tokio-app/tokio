import { Profile } from "@/common/schemas";
import {
  ChatEvent,
  MusicInfo,
  TOKIO_EVENTS,
  TokioEventMap,
} from "@/common/types";
import { formatError, TaskQueue } from "@/common/util";
import {
  sameHandle,
  startsWithCommand,
  startsWithTrigger,
  viewerKey,
} from "@/helper/chat";
import { hasPermission } from "@/helper/permissions";
import Logger from "@/logger";
import { ProviderService } from "@/services/shared";
import {
  ConnectionResponse,
  ConnectOptions,
  MusicProvider,
  MusicQueue,
} from "./common";
import { Spotify, YouTubeMusic } from "./providers";

interface SongRequest {
  query: string;
  // The viewer's viewerKey, or the host's handle for MCP's requests
  by: string;
  // One request per viewer, and no song twice
  unique: boolean;
  // Gives the cooldown back
  refund: () => void;
}

export class MusicService extends ProviderService<MusicProvider> {
  private _queue: TaskQueue;
  private _music_queue: MusicQueue;
  private _onPlaybackError?: (error: unknown) => void;
  private _onSongChange: ((songs: MusicInfo[]) => void)[] = [];
  // When the last command was taken, for the cooldown
  private _lastCommand = -Infinity;
  // Bumped by clearHandler, so a request still searching then plays nothing
  private _run = 0;
  // The viewers with a request waiting to be searched or searching
  private _requesting = new Set<string>();
  private _youtube = new YouTubeMusic();
  constructor() {
    super();
    this._queue = new TaskQueue();
    this._music_queue = new MusicQueue({
      onError: (error) => this._onPlaybackError?.(error),
      onStart: (songs) => this._onSongChange.forEach((fn) => fn(songs)),
      // What's left of the song while the player plays it, after an ad
      // too. Paused, it can't tell when the song ends. Times are in ms.
      remaining: async (song) => {
        const sent = performance.now();
        const status = await this._current.provider.playerStatus();
        if (!status) return null;
        if (status.track !== song.track && status.title !== song.title) {
          return 0;
        }
        if (!status.playing) return null;
        // The player read its time about halfway through the request
        const age = (performance.now() - sent) / 2;
        return Math.max(0, status.duration - status.time - age);
      },
    });
    this.addProvider("YouTube", this._youtube, true);
    this.addProvider("Spotify", new Spotify());
  }

  public override setLogFile(logFile: string): void {
    super.setLogFile(logFile);
    this._providerPool.forEach((provider) => provider.setLogFile(logFile));
  }

  // The extra folder, where YouTube's ad blocker saves its lists
  public setAdBlockFolder(folder: string) {
    this._youtube.adBlocker.folder = folder;
  }

  // Downloads YouTube's ad blocker's lists that expired before a connect
  // needs them, without building it: the connect does. A failure comes back
  // when YouTube connects, which tries again.
  public prepareAdBlocker() {
    this._youtube.adBlocker.update();
  }

  public connect(options?: ConnectOptions): Promise<ConnectionResponse> {
    return this._current.provider.connect(options);
  }

  public disconnect() {
    this.clearHandler();
    this._current.provider.disconnect();
  }

  public isActive() {
    return this._current.provider.isActive();
  }

  /** The connected player's name. */
  public player() {
    return this.isActive() ? this._current.name : undefined;
  }

  public on<K extends TOKIO_EVENTS>(
    event: K,
    listener: (data: TokioEventMap[K]) => void,
  ): void {
    this._current.provider.on(event, listener);
    this._music_queue.on(event, listener);
  }

  public off<K extends TOKIO_EVENTS>(
    event: K,
    listener: (data: TokioEventMap[K]) => void,
  ): void {
    this._current.provider.off(event, listener);
    this._music_queue.off(event, listener);
  }

  // The queue as overlays get it with MUSIC_CHANGE
  public songs(): MusicInfo[] {
    return this._music_queue.getSongs();
  }

  // Called when a requested track can't be played. The listener logs it.
  public onPlaybackError(listener: (error: unknown) => void) {
    this._onPlaybackError = listener;
  }

  // Called once when a song starts, unlike MUSIC_CHANGE, which also comes
  // when the queue changes.
  public onSongChange(listener: (songs: MusicInfo[]) => void) {
    this._onSongChange.push(listener);
  }

  public clearHandler() {
    this._run++;
    this._requesting.clear();
    this._queue.stop();
    this._music_queue.clear();
  }

  /**
   * Skips whatever plays, for the live controls: a request that waits plays,
   * else the player's own Next. Behind the song searches, as !next is, with
   * no cooldown or permissions. False when not connected or the queue is full.
   */
  public skip(): boolean {
    if (!this.isActive()) return false;
    const from = this._music_queue.playing();
    return this._queue.enqueue(async () => {
      // Another song started meanwhile
      if (this._music_queue.playing() !== from) return;
      if (this._music_queue.hasNext()) {
        await this._music_queue.triggerNext(from);
        return;
      }
      try {
        await this._current.provider.next();
      } catch (error) {
        Logger.warn(
          `<Music> Unable to skip the song -- ${formatError(error)}`,
          this._logFile,
        );
        return;
      }
      // Undefined would end a request that started meanwhile
      if (from) await this._music_queue.endCurrent(from);
    });
  }

  /**
   * Searches `query` and queues it, for the host (MCP): behind the song
   * searches, with no cooldown, permissions or one-per-viewer. False when not
   * connected, or the search queue or the song queue is full.
   */
  public request(query: string, by: string): boolean {
    if (!this.isActive() || !query.trim()) return false;
    // play() would drop it
    if (this._music_queue.full()) return false;
    return this._queue.enqueue(() =>
      this._request({ query, by, unique: false, refund: () => {} }),
    );
  }

  // Takes every waiting request for the song out, whoever asked, as the host.
  // False when there was none; behind a song search it can't tell yet.
  public revoke(query: string): boolean {
    if (!this.isActive()) return false;
    // With nothing ahead of it, the task runs before enqueue returns
    let done = true;
    const taken = this._queue.enqueue(() => {
      done = this._music_queue.revoke(query);
    });
    return taken && done;
  }

  // Plays the song before the one playing again, as the host's !last does.
  // False when there's none, as revoke tells it.
  public previous(): boolean {
    if (!this.isActive()) return false;
    let done = true;
    const taken = this._queue.enqueue(() => {
      done = this._music_queue.hasPrevious();
      return this._music_queue.triggerPrevious();
    });
    return taken && done;
  }

  // The host is the handle of the LIVE's account
  public handle(chat: ChatEvent, settings: Profile["music"], host = "") {
    const match = this._match(settings, chat);
    if (!match) return;
    const { control, args } = match;
    const { controls } = settings;
    // Without a song they do nothing, so they don't take the cooldown
    if ((control === controls.play || control === controls.revoke) && !args) {
      return;
    }
    const { handle } = chat.user;
    const by = viewerKey(chat.user);
    const unique = settings.protection.one_per_viewer;
    if (
      control === controls.play &&
      unique &&
      (this._requesting.has(by) || this._music_queue.waits(by))
    ) {
      return;
    }
    // Viewers only skip their own song and revoke their own requests
    const limited =
      settings.protection.limit_controls &&
      !chat.user.moderator &&
      !sameHandle(handle, host);
    if (
      limited &&
      (control === controls.last ||
        (control === controls.next && this._music_queue.playing()?.by !== by))
    ) {
      return;
    }
    // One command per cooldown, whoever sends it
    const previous = this._lastCommand;
    const taken = performance.now();
    if (taken - previous < settings.protection.cooldown * 1000) return;
    this._lastCommand = taken;

    this._queue.setQueueOptions({
      maxQueueLength: settings.protection.queue_length,
    });

    this._music_queue.setMaxSize(settings.protection.queue_length);

    if (control === controls.play) {
      // A duplicate, or a request the full queue drops, gives the cooldown
      // back, unless another command took it since
      const refund = () => {
        if (this._lastCommand === taken) this._lastCommand = previous;
      };
      const added = this._queue.enqueue(() =>
        this._request({ query: args, by, unique, refund }),
      );
      if (!added) refund();
      else this._requesting.add(by);
    } else if (control === controls.next) {
      // With nothing playing, there's nothing this Next was meant for
      const from = this._music_queue.playing();
      this._queue.enqueue(() => from && this._music_queue.triggerNext(from));
    } else if (control === controls.last) {
      this._queue.enqueue(() => this._music_queue.triggerPrevious());
    } else if (control === controls.revoke) {
      this._queue.enqueue(() => {
        this._music_queue.revoke(args, limited ? by : undefined);
      });
    }
  }

  // A song request that can't be found or started is reported like a song
  // that couldn't be played, unless clearHandler came meanwhile.
  private async _request(request: SongRequest, run = this._run) {
    try {
      await this.play(request, run);
    } catch (error) {
      if (run === this._run) this._onPlaybackError?.(error);
    } finally {
      if (run === this._run) this._requesting.delete(request.by);
    }
  }

  // Searches first, so a request that finds nothing never reads the player
  private async play({ query, by, unique, refund }: SongRequest, run: number) {
    // It would be dropped, so it isn't searched
    if (this._music_queue.full()) {
      refund();
      return;
    }
    const info = await this._current.provider.searchSong(query);
    if (info === null || run !== this._run) return;
    if (unique && this._music_queue.has(info.track)) {
      refund();
      return;
    }

    if (!this._music_queue.getQueueState().isPlaying) {
      const current = await this._current.provider.playerStatus();
      if (run !== this._run) return;
      // The player's own song isn't in the queue yet, so has() missed it
      if (unique && current?.playing && current.track === info.track) {
        refund();
        return;
      }
      if (current && current.playing) {
        this._music_queue.addCurrentlyPlaying(
          current.title,
          current,
          current.time,
          () => this._current.provider.play(current),
        );
      }
    }

    this._music_queue.enqueue(
      query,
      info,
      () => this._current.provider.play(info),
      by,
    );
  }

  // The control a chat calls, with its command in any case and width, alone
  // or followed by a space and the args, cut where the command ends as
  // typed. Empty commands call nothing. Null when the control is off or the
  // viewer may not use it.
  private _match(settings: Profile["music"], chat: ChatEvent) {
    const { content } = chat.comment;
    const control = Object.values(settings.controls).find(({ command }) =>
      startsWithCommand(content, command),
    );
    if (!control?.enabled) return null;
    if (!hasPermission(settings.permissions, chat.user)) return null;

    return {
      control,
      args: content
        .slice(startsWithTrigger(content, control.command.trim()))
        .trim(),
    };
  }
}

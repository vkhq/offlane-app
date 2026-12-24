import { useContext, useEffect, useRef } from 'react';

import { parseValues } from 'offlane-core/shared/tools';
import type {
  JobStatus,
  QualityPreset,
  SessionStatus,
} from 'offlane-core/shared/types';
import {
  ClearButton,
  FlowLink,
  FlowNode,
  FlowNotice,
  GoButton,
  LinkField,
  OptionsBar,
  RotateCw,
  StartAfreshContext,
  StepsFollow,
  type ToolPageProps,
  ToolLayout,
  addActivity,
  invalidLink,
  toLink,
  summarizeOptions,
  useSession,
  isDownloadGone,
  downloadsNow,
  noteDownloads,
  useDownloads,
  useCanvas,
  useTabRequest,
  useTabState,
  useSavesTo,
  useEngineOffers,
} from '../../ui';
import { DownloadResults, FfmpegRow } from './DownloadList';
import { type Found, FoundCard, keepThumbnail, thumbnailOf } from './FoundCard';
import { optionsFor } from 'offlane-core/tools/video/download-video/options';
import { type SignInNeed, SignInPrompt, signInNeed } from './SignInPrompt';

const input = {
  kind: 'link',
  label: 'Video URL',
  placeholder: 'https://',
} as const;

/**
 * A link and how to save it, as a workflow. The link is looked up first;
 * only then are its options shown, built from what the lookup found, so
 * every choice is one the link can honour. Downloading adds the video, or
 * every playlist item, to the queue, and its progress follows below, then
 * the tools the file can go on to.
 */
export default function DownloadVideoPage({ tool }: ToolPageProps) {
  const [link, setLink] = useTabState('link', '');
  const [notice, setNotice] = useTabState('notice', '');
  /** Set when the site only shows the link to signed-in people. */
  const [signIn, setSignIn] = useTabState<SignInNeed | null>(
    'view:sign-in',
    null,
  );
  /** The last lookup's result, for the link as it stands. */
  const [found, setFound] = useTabState<Found | null>('found', null);
  const [saved, setSaved] = useTabState<Record<string, unknown>>('values', {});
  /** The downloads this workflow started. */
  const [own, setOwn] = useTabState<string[]>('jobs', []);
  /** A playlist's videos left out of the download, by their place: every
   *  one is ticked to begin with. */
  const [unticked, setUnticked] = useTabState<number[]>('unticked', []);
  /** The found video's thumbnail, inlined, kept so a saved session shows it. */
  const [thumbnail, setThumbnail] = useTabState<string | null>(
    'thumbnail',
    null,
  );
  /** While a link is being looked up or queued. */
  const [busy, ask] = useTabRequest('link');
  const started = own.length > 0;
  const ownJobs = useDownloads().filter((job) => own.includes(job.id));
  // How each download stands, for History; one not yet heard of has only
  // just started.
  // A download removed from the list is no longer this workflow's: it
  // drops out of the workflow and of how its session stands.
  const kept = own.filter((id) => !isDownloadGone(id));
  useEffect(() => {
    if (kept.length !== own.length) setOwn(kept);
  });
  const runs = downloadStatuses(own);
  const finished =
    started &&
    ownJobs.length > 0 &&
    ownJobs.every((job) => job.status === 'completed');

  const chosen = found && choicesFor(found, saved);
  const lookup = chosen && chosen.lookup;
  const values = chosen && chosen.values;
  // Where the downloads will be saved, said by the button before they
  // start: a download is no tool's run, so the core answers as for a link.
  const savesTo = useSavesTo(
    null,
    found ? { files: [], links: [found.url] } : null,
  );

  // A session opened from History brings its thumbnail back to the card.
  if (found && thumbnail && !thumbnailOf(found)) {
    keepThumbnail({ ...found, thumbnailImage: thumbnail });
  }

  // Saved to History from the moment a link is found, and kept up to date
  // as its options are chosen and it is downloaded.
  const session = useSession(
    tool.id,
    (held) => {
      const found = held<Found | null>('found', null);
      if (!found) return null;
      const { lookup, values } = choicesFor(found, held('values', {}));
      const own = held<string[]>('jobs', []);
      return {
        title: found.title || found.url,
        summary: [
          found.kind === 'playlist' ? 'Playlist' : null,
          ...summarizeOptions(lookup.options, values),
        ]
          .filter(Boolean)
          .join(' · '),
        thumbnail: thumbnailOf(found) ?? held<string | null>('thumbnail', null),
        duration:
          found.kind === 'video' && !found.isLive ? found.duration : null,
        // The downloaded file's own shape, once there is one; till then
        // what the site said.
        aspect:
          downloadsNow().find((job) => own.includes(job.id) && job.aspect)
            ?.aspect ?? (found.kind === 'video' ? found.aspectRatio : null),
        jobs: downloadStatuses(own),
        doing: 'Downloading',
        done: 'Downloaded',
        playlist: found.kind === 'playlist' ? found.entries.length : null,
      };
    },
    Object.values(runs).join(),
  );

  /** Fills in a copied link and looks it up at once. */
  const paste = async () => {
    const text = (await navigator.clipboard.readText().catch(() => '')).trim();
    if (!text) return setNotice('There’s no link to paste.');
    setLink(text);
    await lookUp(text);
  };

  const engineOffers = useEngineOffers(tool.id);

  const startAfresh = useContext(StartAfreshContext);
  const startOver = () => {
    session.reset();
    startAfresh?.();
  };

  // Once found, the canvas glides so the options show whole beneath the
  // card, after the links have grown to their length.
  const options = useRef<HTMLElement>(null);
  const canvas = useCanvas();
  const showOptions = () =>
    setTimeout(() => {
      if (options.current) canvas?.reveal(options.current, 'nearest');
    }, 200);

  const lookUp = async (value = link) => {
    const url = toLink(value);
    if (!url) return setNotice(invalidLink);
    const asked = ask();
    setNotice('');
    try {
      const answer = await window.downloader.probe(url);
      // Looked up again meanwhile: only the later answer counts.
      if (!asked.latest()) return;
      if (!answer.ok) {
        // A site that wants a sign-in gets the offer to use the browser's.
        const need = signInNeed(answer.error, url);
        setSignIn(need);
        if (!need) setNotice(answer.error.message);
        return;
      }
      const result = answer.result;
      setSignIn(null);
      if (result.kind === 'playlist' && result.entries.length === 0) {
        setNotice('This playlist has no videos that can be downloaded.');
        return;
      }
      setFound(keepThumbnail(result));
      setUnticked([]);
      setThumbnail(result.thumbnailImage);
      session.record();
      showOptions();
    } catch (error) {
      if (!asked.latest()) return;
      setSignIn(null);
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      asked.done();
    }
  };

  // Opened from the launcher's copied-link row: looked up once, as it first
  // shows. The mark is taken off before, so coming back to the tab, or to
  // the session from History, never looks it up again.
  const [start, setStart] = useTabState('start', false);
  const begun = useRef(false);
  useEffect(() => {
    if (!start || begun.current) return;
    begun.current = true;
    setStart(false);
    if (link.trim() && !found) void lookUp(link);
  });

  const enqueue = async () => {
    if (!found || !lookup || !values || busy) return;
    // Best, or "Best available" when there is nothing to choose, has no
    // height of its own.
    const height = lookup.heights[String(values.quality)];
    const quality: QualityPreset = lookup.audio
      ? 'audio'
      : height
        ? `${height}`
        : 'best';
    // A playlist's English subtitles; one video's chosen tracks, by code.
    const subtitles = values.subtitles === true;
    const subtitleTrack = lookup.subtitleTracks[String(values.subtitleTrack)];
    const audioLanguage = lookup.audioTracks[String(values.audioTrack)];
    // What was found once this page had gone from its tab has no session yet:
    // its downloads are in History all the same.
    session.record();
    const asked = ask();
    setNotice('');
    try {
      const requests =
        found.kind === 'playlist'
          ? found.entries
              .filter((_, index) => !unticked.includes(index))
              .map((entry) => ({
                url: entry.url,
                quality,
                subtitles,
                title: entry.title,
                thumbnail: entry.thumbnail ?? undefined,
                duration: entry.duration ?? undefined,
              }))
          : [
              {
                url: found.url,
                quality,
                subtitles,
                ...(subtitleTrack && {
                  subtitleLanguage: subtitleTrack.code,
                  subtitleAuto: subtitleTrack.auto,
                }),
                // The original is saved beside another choice, to switch to.
                ...(audioLanguage && {
                  audioLanguage,
                  originalLanguage: lookup.originalLanguage,
                }),
                probeToken: found.probeToken,
              },
            ];
      const jobs = await window.downloader.enqueue(requests);
      noteDownloads(jobs);
      addActivity(tool.id, [{ name: found.url, kind: 'link' }]);
      setOwn(jobs.map((job) => job.id));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      asked.done();
    }
  };

  // A playlist's: how many of its videos are ticked.
  const chosenCount =
    found?.kind === 'playlist'
      ? found.entries.length -
        unticked.filter((index) => index < found.entries.length).length
      : 1;
  const action =
    found?.kind === 'playlist'
      ? `Download ${chosenCount} Video${chosenCount === 1 ? '' : 's'}`
      : 'Download';

  const restart = (
    <GoButton label="Start Over" icon={RotateCw} onClick={startOver} />
  );

  return (
    <ToolLayout tool={tool}>
      <StepsFollow results={own.length} />
      {/* The round button at the bar's end looks the link up; once it is
          found, it starts over instead. Until it has downloaded, the link
          stays editable: a different one starts a new workflow, leaving
          any download under way to finish. Once downloaded it is fixed;
          Start Over begins another. */}
      <FlowNode>
        <LinkField
          input={input}
          value={link}
          readOnly={finished}
          compact
          onChange={(value) => {
            // A different link is a new session, from its own lookup on,
            // with none of the choices made for the last one.
            session.renew({
              link: value,
              thumbnail: null,
              found: null,
              values: {},
              unticked: [],
              notice: '',
              'view:sign-in': null,
              'view:asked:link': null,
              jobs: [],
            });
          }}
          onSubmit={() => {
            // Return downloads once looked up, and only once.
            if (!started) void (found ? enqueue() : lookUp());
          }}
          trailing={
            found ? (
              restart
            ) : (
              <>
                {link ? (
                  <ClearButton onClick={startOver} />
                ) : (
                  // Empty: one press pastes a copied link and looks it up.
                  <button
                    type="button"
                    onClick={() => void paste()}
                    className="h-8 shrink-0 rounded-full bg-well px-3 text-[13px] font-medium text-ink-soft"
                  >
                    Paste
                  </button>
                )}
                <GoButton label="Look Up" disabled={!link.trim() || busy} />
              </>
            )
          }
        />
        {!found && <FlowNotice>{notice}</FlowNotice>}
        {!found && !busy && !notice && !signIn && (
          // What it takes, quietly, until there is something to show.
          <p className="pt-1 text-center text-[12px] text-ink-faint">
            Works with YouTube, Instagram, TikTok, X, Vimeo and 1,800+ more
            sites
          </p>
        )}
        {!found && signIn && (
          <SignInPrompt need={signIn} onRetry={() => lookUp()} />
        )}
      </FlowNode>

      {/* One link from looking up to found, so the half drawn while looking
          up stays, and only the half down to the card grows in after. */}
      {found && lookup && values ? (
        <FlowLink
          label={found.kind === 'playlist' ? 'Playlist found' : 'Video found'}
          tone="success"
        />
      ) : (
        busy && <FlowLink label="Looking up…" tone="busy" pending />
      )}

      {found && lookup && values && (
        <>
          <FoundCard
            found={found}
            selection={{
              ticked: (index) => !unticked.includes(index),
              toggle: (index) =>
                setUnticked((current) =>
                  current.includes(index)
                    ? current.filter((other) => other !== index)
                    : [...current, index],
                ),
              // Fixed once the downloads have started.
              locked: started,
            }}
          />
          {/* Once started, and after it has finished, the options stay as
              a record of what was chosen, between the video and its
              downloads, as on the other tools. */}
          <FlowLink label="Download Options" tone="info" />
          <FlowNode ref={options}>
            <OptionsBar
              options={lookup.options}
              values={values}
              onChange={(key, value) =>
                setSaved((current) => ({ ...current, [key]: value }))
              }
              action={action}
              // Nothing ticked: nothing to download.
              busy={busy || chosenCount === 0}
              disabled={started}
              onRun={() => void enqueue()}
              savesTo={savesTo}
              engineOffers={engineOffers}
            />
            {!started && <FfmpegRow />}
            <FlowNotice>{notice}</FlowNotice>
          </FlowNode>
        </>
      )}

      <DownloadResults
        ids={own}
        thumbnail={found ? thumbnailOf(found) : undefined}
      />
    </ToolLayout>
  );
}

/** The choices `found` offers, and what is chosen of them. Built in two
 *  steps: the Download choice decides which other choices there are.
 *  parseValues drops a saved choice this link does not offer. */
function choicesFor(found: Found, saved: Record<string, unknown>) {
  const download = String(
    parseValues(optionsFor(found, 'Video').options, saved).download,
  );
  const lookup = optionsFor(found, download);
  return { lookup, values: parseValues(lookup.options, saved) };
}

/** How each of the downloads `ids` still listed stands, for History; one
 *  not yet heard of has only just started. */
function downloadStatuses(ids: string[]): Record<string, SessionStatus> {
  return Object.fromEntries(
    ids
      .filter((id) => !isDownloadGone(id))
      .map((id) => {
        const job = downloadsNow().find((candidate) => candidate.id === id);
        return [id, job ? sessionStatusOf(job.status) : 'running'];
      }),
  );
}

/** A download's status, as History shows its session. */
function sessionStatusOf(status: JobStatus): SessionStatus {
  if (status === 'completed') return 'done';
  if (status === 'canceled') return 'cancelled';
  if (status === 'paused' || status === 'failed') return status;
  return 'running';
}

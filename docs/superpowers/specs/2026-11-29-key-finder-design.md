# Key Finder — Design Spec

## Intent

On a song's page the player taps a button, sings a bit of the song, and the app
works out which key they are singing in and transposes the chords to it, so the
chords on screen match their voice.

## Goals / non-goals

- Goal: one tap, sing ~10 seconds, chords land in the sung key.
- Goal: works unaccompanied, including when the singer is not at concert pitch.
- Non-goal: listening to recordings or instruments (voice only, one note at a time).
- Non-goal: saving the result. It sets the existing transpose value, which is
  per-visit, exactly like the `+ / −` buttons.
- Anti-goal: silently transposing on a weak guess. Too little singing gives a
  "didn't hear enough" message and changes nothing.

## Approaches

- **A. Match against the song's own scale (picked by the user).** The song's key
  and mode are known (`song.originalKey`, else `detectKey` on its chords). The
  sung melody is that scale moved by 0–11 semitones: 12 candidates only.
  Reliable with little audio; never confuses relative major/minor. Depends on
  the song's key being right (fixable in the סולם picker).
- **B. Guess among all 24 keys from the voice alone.** Independent of the stored
  key, but needs more singing and often lands on a neighbouring/relative key.
- **C. Match the first note.** Not possible: songs store chords and lyrics, not melody.

## Design

### `src/lib/key-finder.ts` (pure, unit-tested)

- `tuningOffset(midis: number[]): number` — the singer's offset from concert
  pitch in semitones (−0.5…0.5), by circular mean of the fractional parts.
- `pitchHistogram(midis: number[]): number[]` — 12 pitch-class weights (one per
  frame, so longer notes weigh more) after removing the tuning offset.
- `findSungKey(midis, songKey): { key: SongKey; shift: number; confidence: number } | null`
  — correlates the histogram with the Krumhansl–Kessler profile of the song's
  mode at all 12 tonics; `shift` is the signed move from the song's key
  (−6…+5, the shorter way round). Returns `null` when there is too little
  material (fewer than ~3 s of voiced frames or fewer than 4 distinct pitch
  classes) or the best fit does not stand out from the runner-up.

### `src/features/key-finder/useKeyFinder.ts`

Mic hook in the same shape as `useTuner` (getUserMedia → AnalyserNode → YIN from
`pitchfinder`, already a dependency). Keeps voiced frames (RMS above the tuner's
silence gate, 70–1000 Hz) as fractional MIDI numbers. Exposes
`{ isListening, seconds, error, start, stop }`; listening ends on `stop()` or
automatically after 10 s of voiced singing (30 s hard cap), then calls
`onDone(midis)`.

### UI (`SongViewPage`)

A mic button "מצא סולם" beside the transpose controls. While listening it turns
into a stop button with a progress hint ("שירו את השיר…"). On success it calls
`setTranspose(shift)`; the existing transpose display then shows the new key
and `+N`, and a short line says "זוהה סולם X". On failure: "לא שמעתי מספיק,
נסו שוב" and nothing changes. Mic refusal shows the chord finder's existing
error text.

## Left to the builder

Exact thresholds (voiced seconds, confidence margin), tuned against the tests;
button styling within the existing `Button` variants.

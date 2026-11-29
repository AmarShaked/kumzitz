# Key Finder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A mic button on the song page that listens to the player singing, finds the key they sing in, and sets the transpose to it.

**Architecture:** Pure key-matching in `src/lib/key-finder.ts` (sung pitches + the song's key → signed shift). A mic hook `useKeyFinder` (same shape as `useTuner`, YIN pitch tracking) collects pitches. `SongViewPage` wires a button to `setTranspose`.

**Tech Stack:** React 19, TypeScript, `pitchfinder` (YIN), vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-key-finder-design.md`

## Global Constraints

- No new dependencies.
- Result is not saved; it only calls the existing `setTranspose`.
- A weak or short recording changes nothing and shows "לא שמעתי מספיק, נסו שוב".
- Hebrew UI copy exactly as in the spec: "מצא סולם", "שירו את השיר…", "זוהה סולם X".

## Review Focus

- Singer not at concert pitch (e.g. 40 cents sharp throughout): still the right key. → Task 1 test.
- Song in a minor key: matched with the minor profile, shift relative to the minor tonic. → Task 1 test.
- Only one or two held notes: returns `null`, no transpose. → Task 1 test.
- Mic permission refused: error text shown, button returns to idle. → Task 2 (manual check).
- Leaving the page while listening: mic is released. → Task 2 (cleanup effect, manual check).

---

### Task 1: Key matching (`src/lib/key-finder.ts`)

**Files:**
- Create: `src/lib/key-finder.ts`, `src/lib/key-finder.test.ts`

**Interfaces:**
- Consumes: `SongKey`, `keyName` helpers from `src/lib/simplify.ts` (export `keyOf` there).
- Produces:
  - `freqToMidi(freq: number): number` (fractional, A4 = 69)
  - `tuningOffset(midis: number[]): number` (−0.5…0.5 semitones)
  - `pitchHistogram(midis: number[]): number[]` (12 weights, offset removed)
  - `findSungKey(midis: number[], songKey: SongKey, minFrames?: number): { key: SongKey; shift: number; confidence: number } | null`
  - `MIN_FRAMES` default threshold

- [ ] Step 1: failing tests — a C-major melody sung as written → shift 0; sung up 2 semitones → shift +2, key D; sung up 7 → shift −5; 40 cents sharp → same answer; A-minor song sung in D minor → shift +5, key Dm; two held notes → null; empty → null.
- [ ] Step 2: run `npx vitest run src/lib/key-finder.test.ts`, expect failures.
- [ ] Step 3: implement. Correlate the histogram (Pearson) with the Krumhansl–Kessler profile of the song's mode at 12 tonics; `shift = ((tonic − songTonic + 18) % 12) − 6`; null when frames < `minFrames`, fewer than 4 pitch classes carry ≥ 3% of the weight, or best − runner-up correlation < 0.05.
- [ ] Step 4: tests pass.
- [ ] Step 5: commit.

### Task 2: Mic hook (`src/features/key-finder/useKeyFinder.ts`)

**Interfaces:**
- Consumes: `freqToMidi` from Task 1.
- Produces: `useKeyFinder(onDone: (midis: number[]) => void): { isListening: boolean; progress: number; error: string | null; start(): Promise<void>; stop(): void }` — `progress` 0…1 of the 10 s voiced target; auto-finish at 10 s voiced or 30 s total; `stop()` also finishes and calls `onDone`; unmount releases the mic without calling `onDone`.

- [ ] Implement following `useTuner` (fftSize 4096, RMS gate 0.01, keep 70–1000 Hz), sampling on a 50 ms interval. Mic error text: "לא ניתן לגשת למיקרופון".
- [ ] `npm run build` passes. Commit.

### Task 3: Song page button

**Files:** Modify `src/features/songs/SongViewPage.tsx`.

- [ ] Add the "מצא סולם" button (Mic icon) after `TransposeControls`; while listening: destructive stop button + "שירו את השיר…" + progress. On done: `findSungKey(midis, parseKey(song.originalKey) ?? detectKey(allChords))` → `setTranspose(shift)` and message "זוהה סולם X", or the failure message.
- [ ] `npm test`, `npm run lint`, `npm run build` pass; check in the browser. Commit.

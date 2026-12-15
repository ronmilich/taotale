# 15 — TaoTale Q2 Feature 2: Vocabulary Practice & Spaced Repetition — Final Specification and Decision Register

**Checkpoint:** 4 — final (VP-01–VP-16)  
**Date:** 10 December 2026  
**Feature:** Q2 Feature 2 — Vocabulary Practice & Spaced Repetition  
**Status:** Product discovery COMPLETE — 16/16 decision areas, 324 numbered requirements and dispositions (100%). Implementation design and validation gates remain; no claim of implemented or tested functionality. Part I preserves the cumulative locked decision register; Part II consolidates the implementation contract and identifies remaining technical candidates and dependencies.

## Part I — Cumulative decision register

## 1. Purpose and decision governance

This document preserves the decisions from the interactive product discovery sessions. It is the working source of truth for approved Feature 2 requirements, alongside the existing TaoTale specifications. New explicit owner approvals take precedence over older proposals. A proposal, mockup, recommendation, sample count, or illustrative algorithm output is not an approved requirement. Do not change a major product or architecture decision without explicit owner approval. Record changes with decision ID, date, rationale and affected requirements; do not silently renumber or overwrite the decision history.

Discovery process:

1. Start with the owner's vision.
2. Challenge assumptions and evaluate alternatives.
3. Discuss and lock decisions individually.
4. Provide interactive UX prototypes where useful.
5. Record approved requirements, rejected alternatives and unresolved questions.
6. Reconcile with existing product and architecture specifications and the finalized Feature 1 contract.
7. After all decisions are approved, produce a comprehensive implementation-ready Markdown specification, including UX, data model, API, architecture, error states, migration and acceptance criteria.

Checkpoints: VP-01–04, VP-01–08, VP-01–12, VP-01–16. This combined final document supersedes Checkpoint 3. Earlier open-question annotations and technical-candidate labels in VP-01–12 are retained for provenance and refer to the time of those approvals; consult VP-13–16 and Part II for their current dispositions. Locked requirement rows remain unchanged. No further product discovery area is open.

## 2. Original owner vision

The following records the owner's vision from the initial Feature 2 session, preserving the substantive wording and intent. It is a discovery input; the locked decisions below govern where they refine or supersede it.

- **Purpose:** “I want to be able to go over the words that I am learning and test myself to be able to understand what I know and what I still need to go over.”
- **Experience:** Enter from the main menu (sidebar) or a button on the Vocabulary page. Open a dedicated practice page. At the end, show the percentage of successful/failed words and the hardest words to remember. Default to words with Learning status; allow selection by tag/Topic, specific Library items and other appropriate parameters.
- **Practice methods:** Flashcards, testing by word or meaning. Reveal the answer, choose one of four degrees of acquiring, then move to the next card.
- **Spaced repetition:** Track the date of practice, difficult and remembered words; forgotten or less well remembered words should appear more frequently.
- **Personal control:** To be decided collaboratively.
- **Learning effectiveness:** Determine how to measure whether the feature is genuinely helping the learner learn.
- **Differentiation:** The owner likes Pleco and Traverse. TaoTale should differentiate through the speed of progressing through practice. Comprehensive statistics should eventually appear in a future Dashboard.

The intended learning loop is read/listen → collect vocabulary → practice → retain → measure → continue learning with relevant texts. Practice should complement the reading-first product, not become a general-purpose language curriculum.

## 3. Locked decision register

### VP-01 — Product vision and objectives

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option B — Intelligent Vocabulary Retention System.

**Finalized vision:** TaoTale Vocabulary Practice is a fast, intelligent and personalized vocabulary retention system that enables learners to test their vocabulary knowledge, identify weaknesses, strengthen long-term memory through adaptive spaced repetition, and measure their learning progress while maintaining control over what they practice. The system complements TaoTale's reading and listening experience rather than becoming an independent language-learning platform.

| ID | Principle | Locked requirement |
|---|---|---|
| VP-01.1 | Speed first | Minimize the interaction overhead of practicing vocabulary. |
| VP-01.2 | Adaptive learning | Adapt future practice according to previous recall performance. |
| VP-01.3 | Personal autonomy | Allow the learner to control and override automated vocabulary selection. |
| VP-01.4 | Measurable progress | Measure retention, weaknesses and improvement over time. |
| VP-01.5 | Reading-first integration | Reuse existing vocabulary, Topics and Library item relationships. |
| VP-01.6 | Simplicity | Hide unnecessary scheduling complexity from the learner. |
| VP-01.7 | Future extensibility | Consider future Dashboard statistics without implementing the Dashboard itself. |

**Alternatives considered:** A — Flashcard Practice Tool (simpler but limited long-term learning intelligence); C — Comprehensive Language Training System (writing, listening, AI assessment and other training mechanisms, with significant scope expansion). B was selected. These tradeoffs are discovery rationale, not separately stated owner reasons.

**Checkpoint 1 open questions:** Algorithm, assessment/scoring model, detailed workflows and architecture. Assessment and algorithm are now resolved by VP-06/07; detailed workflows, statistical metrics and technical architecture remain open. Learning activity is not the same as learning outcome; delayed recall and first-attempt performance are promising measures, but metric definitions remain open. Self-assessment is not objective proficiency measurement.

### VP-02 — Practice philosophy and review workflows

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option B — Dual Practice Workflows.

| ID | Decision | Locked requirement |
|---|---|---|
| VP-02.1 | Daily Review | System-driven vocabulary selection based on spaced repetition and recall history. |
| VP-02.2 | Custom Practice | User-driven vocabulary selection, independent of scheduled review eligibility. |
| VP-02.3 | Personal autonomy | The scheduler must not prevent the user from practicing selected vocabulary. |
| VP-02.4 | Shared experience | Both workflows use the same flashcard interactions, recall assessment and session results experience. |
| VP-02.5 | Quick start | Daily Review must not require repeated configuration before starting a session. |
| VP-02.6 | Dedicated workspace | Vocabulary Practice is accessible through the sidebar and the Vocabulary page. |
| VP-02.7 | Unified vocabulary | Both workflows operate on existing TaoTale vocabulary entries rather than maintaining separate vocabulary collections. |

**Rationale discussed:** Daily maintenance, preparation for a specific text and targeted weakness improvement are different learner needs. Two entry workflows support these needs without duplicating the flashcard experience. Daily Review prioritizes scheduled work; Custom Practice preserves personal control.

**Alternatives considered:** A — Scheduler-first (only scheduled eligible cards, even with user filters); C — Unified configurable practice (one filter-driven workflow, with more daily configuration burden). B was selected.

**Checkpoint 1 open questions:** Whether custom reviews affect SRS, introduction of unpracticed vocabulary, prioritization, eligibility and detailed navigation handoff. VP-08 resolves scheduling impact, introduction, priority and scheduled eligibility; VP-10 resolves status eligibility and VP-11 resolves basic metadata eligibility and navigation-only handoff. Exact validation and lifecycle mechanics remain open. Selection autonomy is filter-based, not manual selection of individual words (VP-11). A shared experience does not yet lock physical modules, API routes or storage design.

### VP-03 — Practice directions and memory independence

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option B — Independent Memory States. Mixed Practice explicitly included in the initial release.

| ID | Decision | Locked requirement |
|---|---|---|
| VP-03.1 | Recognition | Word → Meaning. |
| VP-03.2 | Active Recall | Meaning → Word. |
| VP-03.3 | Mixed Practice | Both directions are supported within one session from the initial release. |
| VP-03.4 | Memory independence | Each vocabulary entry has two independent logical memory states and review schedules. |
| VP-03.5 | Update isolation | A review updates only the practiced direction. |
| VP-03.6 | Vocabulary identity | Practice does not duplicate vocabulary entries. |
| VP-03.7 | Counting semantics | Distinguish vocabulary entries, practice cards and review attempts. |
| VP-03.8 | Historical data | Preserve direction-specific review history for future statistics. |
| VP-03.9 | Multilingual support | Practice is language-independent and respects existing language-specific vocabulary metadata. |

**Rationale discussed:** Recognizing 财政 when reading and retrieving 财政 from “public finance” are related but distinct abilities. A successful recognition review must not postpone active-recall practice by silently changing its memory state. Directly observed performance is preferred to unvalidated knowledge-transfer estimates. Meaning-to-word flashcards do not establish productive fluency in context.

**Conceptual terms:** A vocabulary entry is an existing word/phrase; a practice card is that entry in one direction; a review attempt/event is one recall attempt followed by a rating; a memory state is direction-specific accumulated scheduling information. Mixed is a session configuration, not a third memory state. These are logical distinctions, not approved physical tables.

**Counting example:** If 3 Recognition cards and 3 Active Recall cards are due, with 2 shared vocabulary entries, Mixed has 6 cards across 4 distinct entries. Never conflate card and unique-word counts.

**Alternatives considered:** A — Unified Memory State; C — Independent Memory States with Knowledge Transfer (partial updates to the untested direction). B was selected. No cross-direction knowledge transfer in the initial model.

**Outside initial model:** Listening recognition, handwriting, contextual recall, pronunciation assessment.

**Checkpoint 1 open questions:** Scheduling algorithm, physical data model, precise mixed-direction ordering. VP-07 selects FSRS-6 subject to technical validation, and VP-08 approves best-effort spacing of three intervening cards. Physical data model and exact ordering implementation remain open. Memory strength labels and numerical estimates in prototypes are illustrative only.

### VP-04 — Vocabulary selection and filtering

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option A — Essential Filters, plus Minimum Number of Previous Failures.  
**Explicit owner rationale:** “There should not be too much filters. This will overwhelm the user”. This overrides the earlier recommendation for Progressive Filtering.

| ID | Decision | Locked requirement |
|---|---|---|
| VP-04.1 | Essential Filters | Keep vocabulary selection compact and intuitive. |
| VP-04.2 | Default status | Learning. |
| VP-04.3 | Status filter | Learning, Acquired or All. |
| VP-04.4 | Topic filter | Support multiple Topics. |
| VP-04.5 | Library item filter | Support multiple Library items using existing vocabulary references. |
| VP-04.6 | Previous failures | Optional minimum number of previous failures. Disabled by default. |
| VP-04.7 | Direction awareness | Failure filtering applies to the selected practice direction. |
| VP-04.8 | Filter logic | OR within Topic and Library groups; AND between groups. |
| VP-04.9 | Deduplication | Overlapping associations must not duplicate practice cards. |
| VP-04.10 | Selection count | Display matching vocabulary and eligible card counts. |
| VP-04.11 | Language isolation | Practice vocabulary from one learning language at a time. |
| VP-04.12 | Daily Review | No mandatory manual vocabulary filtering. |

**Approved filter surface:** Four filters for Custom Practice: status, Topics, Library items, minimum previous failures. “Topic” is TaoTale's existing domain term for the owner's tags. Multiple Topics mean any selected Topic; multiple Library items mean any selected source relationship. Different filter groups combine with AND. Empty optional groups mean no restriction from that group; the minimum-failures filter defaults to off. Use the active learning language. A matching word linked to two selected sources must not produce duplicate cards in the same direction. In Mixed, direction-aware failure filtering must respect the independent state of each candidate direction.

**Alternatives considered:** B — Progressive Filtering (common plus expandable advanced filters and manual selection); C — Advanced Filtering Workspace (comprehensive query-like interface). Both were not selected. Do not import their additional requirements into VP-04.

**Excluded initial filter capabilities:** Search by word/reading/meaning; date added or last-practiced date ranges; estimated retention thresholds; saved presets; advanced practice-history filters (Never Practiced, Previously Practiced, Difficult, Due for Review); manual word-by-word selection in the practice filter interface; advanced Boolean conditions and proficiency metadata filters. The previous-failure threshold is the explicit exception to the simplified filter package.

**Resolved after Checkpoint 2:** VP-09 defines previous failures as failed initial attempts only, direction-specific, with a positive whole-number threshold and blank disabling the filter. VP-10 establishes Selective Maintenance. VP-11 requires usable word and nonblank meaning, optional reading, filter-only Custom Practice and navigation-only Vocabulary entry. No selected IDs or Vocabulary queries/filters are transferred. The Learning default remains. Detailed metadata validation and lifecycle mechanics remain open.

### VP-05 — Session configuration and limits

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option B — Flexible card-based sessions, with 100 cards added, estimated duration excluded and large-session warning excluded. Default 30 cards, Recognition, remember per language and workflow. No additional requirements.

| ID | Decision | Locked requirement or disposition |
|---|---|---|
| VP-05.1 | Session model | Flexible card-based sessions. |
| VP-05.2 | Session sizes | 10, 30, 50, 100 and All. |
| VP-05.3 | Default size | 30 cards when no remembered preference exists. |
| VP-05.4 | Default direction | Recognition when no remembered preference exists. |
| VP-05.5 | Counting semantics | Session size counts initial practice cards, not unique words or repeated attempts. |
| VP-05.6 | Direction support | Recognition, Active Recall and Mixed Practice in both workflows. |
| VP-05.7 | Insufficient cards | Automatically reduce session size to available eligible cards. |
| VP-05.8 | Empty sessions | Prevent starting an empty session. |
| VP-05.9 | Daily limits | No hard daily practice limit. |
| VP-05.10 | Multiple sessions | Allow multiple sessions per day. |
| VP-05.11 | Preferences | Remember direction and size independently per language and workflow. |
| VP-05.12 | Filter persistence | Reset Custom Practice filters when opening independently. |
| VP-05.13 | Duration estimation | Excluded (supersedes original proposed inclusion). |
| VP-05.14 | Continuous review | Allow continuing Daily Review directly from session results when eligible cards remain. |
| VP-05.15 | Additional session models | Defer time-limited sessions and arbitrary custom sizes. |

**Explicit exclusion:** Large-session warnings are not part of the initial release. Do not add one merely because All is selected. The 100-card preset is an addition to the original proposal, not a separate session model.

**Rationale discussed:** A few presets provide flexibility without adding time-based completion complexity. Remembering direction and size reduces friction while resetting Custom Practice filters avoids stale Topic or source selections. Excluding estimates and warnings keeps setup compact. These are design rationales, not additional owner-stated reasons.

**Alternatives not selected:** Fixed-size-only sessions, card-plus-time sessions and arbitrary numeric sizes. Estimated duration and the proposed non-blocking large-session warning were explicitly excluded by the owner.

**Interpretation and examples:** 30 eligible entries in both directions produce 60 candidate cards; a 30-card Mixed session can span 15–30 distinct entries. If 50 cards are requested and only 31 eligible cards exist, plan 31 without changing the remembered preset. All means all eligible cards in the selected workflow/direction (as further defined by VP-08), not all entries regardless of eligibility. No daily practice limit does not preclude automatic new-card admission limits. VP-09 permits bounded repeats up to 100% of the initial card count. Daily Review retains the VP-02 quick-start requirement.

**Still open:** Detailed eligibility validation, preferences persistence, bounded retrieval/batching and physical session snapshot mechanics. VP-09–11 resolve repetition, status/metadata eligibility and UX behavior; VP-12 resolves logical interruption/recovery and snapshot continuity. No particular storage mechanism or API is approved here.

### VP-06 — Four-degree recall assessment

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option A — Recall success and difficulty; Again, Hard, Good, Easy; Hard is successful recall; partial recall succeeds if the essential answer was independently recalled. No additional requirements.

| ID | Decision | Locked requirement |
|---|---|---|
| VP-06.1 | Assessment model | Four-degree self-assessment of recall performance and difficulty. |
| VP-06.2 | Rating labels | Again, Hard, Good, Easy. |
| VP-06.3 | Again | Incorrect, absent or insufficient independent recall. |
| VP-06.4 | Hard | Correct recall requiring significant effort. |
| VP-06.5 | Good | Correct recall requiring normal effort. |
| VP-06.6 | Easy | Correct and nearly effortless recall. |
| VP-06.7 | Successful recall | Hard, Good and Easy. |
| VP-06.8 | Failed recall | Again only. |
| VP-06.9 | Partial knowledge | Successful if the essential answer was independently recalled. |
| VP-06.10 | Assessment interaction | Reveal the answer before submitting a rating. |
| VP-06.11 | Shared semantics | Identical assessment semantics across languages, practice directions and workflows. |
| VP-06.12 | Assessment method | Manual self-assessment; no mandatory typing, automated grading or AI evaluation. |
| VP-06.13 | Historical granularity | Preserve the original four-degree rating for every recorded review attempt. |
| VP-06.14 | Status independence | A rating is not itself a change to Learning or Acquired status. |
| VP-06.15 | Scheduling independence | Define recall assessment independently of the scheduling algorithm and its intervals. |

**Rationale discussed:** Rate the present independent recall attempt, not overall mastery, confidence or familiarity after reveal. Distinguish effortful success from failure. Exact wording is not required if the essential meaning/answer is recalled; vague associations or recognition only after revealing the answer are failures. For example, recalling the essential meaning of 饥荒 as a food shortage may qualify as success; merely knowing it relates to food does not. Such examples illustrate self-assessment, not an automated grading rubric.

**Alternatives not selected:** B — degrees of knowledge (Forgotten/Partially remembered/Remembered/Mastered); C — subjective confidence. No fifth partial-recall rating, mandatory written answer, response-time-based grading or pronunciation assessment in the initial assessment model.

**Consequences:** Only Again qualifies as a failed recall for VP-04's minimum-previous-failures filter. Hard still conveys difficulty and must not be collapsed into Good. Preserve full rating history, direction-specific. Example: 6 Again, 9 Hard, 12 Good, 3 Easy across 30 single attempts gives 24 successes (80%) and 6 failures (20%). Earlier prototypes that counted only Good/Easy as successes are superseded. VP-09 resolves retry accounting and first vs repeated attempt metrics; VP-11 adds correction semantics. Detailed results presentation, difficult-card ranking, longitudinal denominators and statistics remain open under VP-13/14. A successful attempt does not establish mastery or objective proficiency.

### VP-07 — Spaced repetition algorithm

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option C — FSRS; FSRS-6, fixed 90% desired retention, defer parameter optimization, prefer existing validated Go library, hide scheduling intervals on rating buttons. No additional requirements.

| ID | Decision | Locked requirement |
|---|---|---|
| VP-07.1 | Scheduling algorithm | Adopt FSRS. |
| VP-07.2 | Algorithm version | FSRS-6 as the initial implementation candidate, subject to technical validation. |
| VP-07.3 | Memory model | Maintain algorithm-specific memory states and estimate time-dependent recall probability. |
| VP-07.4 | Memory independence | Independent scheduling for Recognition and Active Recall. |
| VP-07.5 | Rating integration | Preserve the four approved assessment ratings and their semantics. |
| VP-07.6 | Desired retention | 90%. |
| VP-07.7 | Retention configuration | Fixed target; no user-facing configuration. |
| VP-07.8 | Initial parameters | Use the selected FSRS version's published default parameters. |
| VP-07.9 | Adaptive scheduling | Calculate future review timing using memory state, elapsed time and qualifying ratings. |
| VP-07.10 | Parameter optimization | Defer personalized parameter training. |
| VP-07.11 | Parameter editing | Exclude manual editing of model coefficients. |
| VP-07.12 | Backend authority | Go backend owns authoritative scheduling calculations. |
| VP-07.13 | Implementation approach | Prefer a validated existing Go library over rewriting FSRS. |
| VP-07.14 | Versioning | Preserve algorithm and parameter-set identity for controlled future upgrades. |
| VP-07.15 | Review history | Preserve sufficient history for future evaluation, optimization and controlled state reconstruction. |
| VP-07.16 | Rating UI | Hide scheduling intervals on rating buttons. |
| VP-07.17 | Local execution | No external service, AI provider or internet connection required for scheduling. |
| VP-07.18 | Scheduling separation | Separate memory calculations from session selection, prioritization and repetition policies. |

**Rationale discussed:** FSRS models difficulty, stability and time-dependent retrievability; it is compatible with the four approved ratings. Prefer established scheduling mathematics to developing a proprietary learning model. Card-level adaptation is included from the first review; training model coefficients on personal history is a separate deferred capability. A 90% target is a model target, not a guarantee of retention or proficiency. Hide intervals on ratings to avoid encouraging choices based on desired next review rather than actual recall.

**Alternatives not selected:** Leitner, SM-2, proprietary algorithm; FSRS-7 as the first candidate; configurable retention presets or numeric controls; personalized parameter training in the first release; rewriting FSRS as the preferred approach; next-review intervals on rating buttons. Do not silently adopt a different algorithm version if validation fails.

**Technical boundary and candidate:** Evaluate `open-spaced-repetition/go-fsrs` (https://github.com/open-spaced-repetition/go-fsrs) first. This is a candidate, not an approved exact module path/version or a verified dependency. VP-15 must validate licensing, FSRS-6/default parameter parity, supported early/same-day review behavior, deterministic tests, numerical outputs, integration and history replay/versioning. No library execution, numerical parity test, benchmark or learner-outcome validation was performed in discovery. The existing Go/Gin monolith and local PostgreSQL remain authoritative; no external scheduling service or new runtime is required. Do not import Anki's full scheduling workflow by implication.

**Still open:** Validate same-session FSRS updates (every effective rated attempt is included under VP-09, with correction under VP-11), timestamp and calendar policies, interval rounding, maximum intervals, fuzzing or library-specific scheduling behavior, persistence, transactions, and exact package/version. Library learning steps may not override VP-09 limits. VP-11 excludes scheduling intervals and memory estimates from the flashcard interaction; transparency elsewhere remains open. Later parameter optimization must be separately approved and validated.

### VP-08 — Scheduling and prioritization policies

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option B — Adaptive review with controlled introduction; 10 new cards per language per day, fixed; lowest retrievability priority; Custom Practice contributes to SRS (Option B); adaptive Mixed distribution; three intervening cards between opposite directions when feasible. No additional requirements.

| ID | Decision | Locked requirement |
|---|---|---|
| VP-08.1 | Review philosophy | Adaptive review with controlled new-card introduction. |
| VP-08.2 | Due eligibility | Scheduled cards become eligible when their review time arrives. |
| VP-08.3 | Future cards | Exclude not-yet-due cards from automatic Daily Review selection. |
| VP-08.4 | New-card definition | Direction-specific card with no previously recorded rating. |
| VP-08.5 | New-card allowance | Up to 10 new cards introduced automatically per day. |
| VP-08.6 | Allowance scope | Per learning language, shared across directions and workflows. |
| VP-08.7 | Daily reset | Reset each local calendar day. Unused allowance does not accumulate. |
| VP-08.8 | Introduction accounting | Count first recorded ratings, not card selection or answer revelation. |
| VP-08.9 | Configuration | Fixed allowance; no user-facing setting. |
| VP-08.10 | Scheduled priority | Scheduled cards take priority over new cards in Daily Review. |
| VP-08.11 | Scheduled ordering | Lowest estimated retrievability first, followed by earliest due time and stable identity. |
| VP-08.12 | New-card ordering | Oldest vocabulary creation date first, with deterministic tie-breaking. |
| VP-08.13 | Custom autonomy | Custom Practice bypasses scheduled eligibility and introduction limits. |
| VP-08.14 | Custom accounting | New cards first rated in Custom Practice count toward the daily introduction allowance. |
| VP-08.15 | Custom scheduling | Qualifying Custom Practice ratings update the same FSRS memory states as Daily Review. |
| VP-08.16 | Custom ordering | Matching due cards first, then new cards, then not-yet-due cards, using the respective ordering rules. |
| VP-08.17 | Mixed distribution | Adaptive selection without a mandatory direction ratio. |
| VP-08.18 | Mixed ordering | At least three intervening cards between opposite directions of the same vocabulary entry, when feasible. |
| VP-08.19 | Ordering fallback | Do not remove cards or impose artificial waiting periods when separation is impossible. |
| VP-08.20 | Backlog recovery | Ordinary Daily Review without a separate recovery mode or automatic rescheduling. |
| VP-08.21 | Daily completion | Continue while eligible cards remain; otherwise display an appropriate completed state. |
| VP-08.22 | All semantics | All eligible cards under the selected workflow, direction and admission policy. |

**Operational interpretation:**

- New, due/overdue and not-yet-due are logical scheduling conditions, not approved physical enums or replacements for Learning/Acquired. A scheduled card is due when its due time is at or before the current time. A new Recognition card and a new Active Recall card for the same entry are two separate potential introductions.
- Daily Review prioritizes due/overdue cards, then fills remaining session capacity with new cards up to the remaining daily allowance. The allowance is based on first recorded ratings across both workflows and directions in the selected language. Remaining automatic allowance = max(0, 10 − new cards first rated today). A first rating of Again also counts as an introduction; no requirement for a successful first attempt. No restriction on how many scheduled cards may be reviewed per day.
- Custom Practice applies the VP-04 filters and selected direction, includes matching due cards first (lowest retrievability first), then matching new cards (oldest vocabulary first), then matching not-yet-due cards (lowest retrievability first). It may practice more than 10 new cards; those introductions consume the automatic allowance without restricting Custom Practice itself. Qualifying early reviews affect the same direction-specific FSRS state. No separate practice-only mode or optional SRS update toggle was selected.
- Selection pipeline: active language → vocabulary/card eligibility (VP-10 Selective Maintenance; VP-11 usable word and nonblank meaning, optional reading) → workflow and direction → due/admission policy or Custom filters → candidate priority → session-size cap → best-effort Mixed presentation ordering. The spacing pass must not remove cards from the selected set. Mixed makes both directions eligible; a session can contain unequal numbers or only one direction if selection dictates it.
- Backlogs use normal sessions. Do not silently reset states, push due dates forward or mark unpracticed cards completed. A caught-up state means no more eligible cards for the current Daily Review direction and policy at that time, not mastery; additional cards may become eligible later. Custom Practice remains available.

**Examples (illustrative):** 24 due cards, 150 new candidates, 4 introductions already today and a size of 30 yields 24 due + 6 new. With 50 due and size 30, select 30 due and no new. All selects every due card plus permitted new cards, not all unpracticed vocabulary. If 50 new cards are first rated through Custom Practice today, automatic new-card allowance is zero for that language today; due reviews are unaffected. Two languages have independent daily allowances. Three intervening cards between opposite directions is a best-effort anti-leakage heuristic; no artificial wait or exclusion if impossible.

**Alternatives not selected:** Strict scheduler (no new cards), unrestricted automatic introduction, configurable allowance, oldest-due-only or highest-difficulty-first prioritization, Custom Practice with no scheduling impact or optional impact, enforced 50/50 direction distribution, other spacing values, separate backlog mode. Lowest retrievability is a risk-based heuristic, not proven optimal; a sustained backlog can delay higher-retrievability reviews and new-card introduction. Ten cards and three intervening cards are product defaults, not empirically validated optima.

**Still open:** VP-09 resolves retry policy, FSRS integration and initial-failure accounting; VP-10 resolves Acquired eligibility; VP-11 resolves basic metadata eligibility and explicit Undo (including first-introduction accounting). VP-12 resolves logical session snapshot continuity, interruption/recovery, one unfinished session, edit/deletion policy and day rollover; VP-15/16 resolve precise admission concurrency, validation, timezone/DST, interval rounding and bounds, deterministic ordering implementation, persistence and acceptance tests. Do not use these technical questions to silently change the approved policy.

### VP-09 — In-session repetition of failed words

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option B — Bounded Adaptive Repetition; all 22 proposed requirements approved without modification.  
**Explicit approval:** “I approve VP-09 Option B and all 22 proposed requirements VP-09.1–VP-09.22. Lock the decision.”

| ID | Decision | Locked requirement |
|---|---|---|
| VP-09.1 | Repetition model | Adopt bounded adaptive in-session repetition. |
| VP-09.2 | Workflow consistency | Apply identical repetition policies to Daily Review and Custom Practice. |
| VP-09.3 | Repetition trigger | Only Again triggers same-session repetition. |
| VP-09.4 | Successful recall | Hard, Good and Easy terminate the current card's repetition cycle. |
| VP-09.5 | Direction independence | Repeat the failed practice direction, without automatically repeating or updating its opposite direction. |
| VP-09.6 | Repetition spacing | Target at least three intervening rated cards belonging to other vocabulary entries before repeating a failed card. |
| VP-09.7 | Spacing fallback | Allow shorter separation when necessary, but require at least one intervening card from another vocabulary entry. Otherwise, defer the retry without artificial waiting. Preserve VP-08's existing Mixed ordering fallback for initial cards. |
| VP-09.8 | Repetition priority | Interleave eligible first retries with initial cards. Prioritize first retries over second retries when feasible. Perform second retries only after initial-card coverage is complete. |
| VP-09.9 | Per-card limit | Permit a maximum of two additional attempts per practice card, for three total attempts within one session. |
| VP-09.10 | Session-wide limit | Cap additional attempts at 100% of the actual initial session size, including sessions configured as All. |
| VP-09.11 | Persistent failures | Stop repeating a card once its repetition limit is reached. Preserve its unresolved outcome and calculated future schedule. |
| VP-09.12 | FSRS integration | Incorporate every rated attempt into the corresponding FSRS-6 memory state, using validated elapsed-time and short-term review behavior. |
| VP-09.13 | Scheduling separation | Keep session repetition and FSRS scheduling separate. Prevent scheduler-generated learning steps from bypassing session limits. |
| VP-09.14 | Historical integrity | Preserve every original rating, its chronological order, practice direction, session association and initial/repeated attempt classification. Apply each rated event exactly once. |
| VP-09.15 | Session size and admission | Repeated attempts do not increase initial session size, count as additional new-card introductions or admit new initial cards into the current session. |
| VP-09.16 | Progress indicators | Measure primary session progress through rated initial cards. Track pending repetitions separately. |
| VP-09.17 | Session completion | Complete the session naturally when all initial cards have been rated and no further repetitions can or should be performed under the approved policy. Successful recall of every card is not mandatory. |
| VP-09.18 | Previous-failures filter | Count only failed initial attempts toward the direction-specific minimum previous failures filter. Preserve repeated failures separately in review history. |
| VP-09.19 | Filter threshold | Accept positive whole-number thresholds. A blank value disables the minimum previous failures filter, which remains disabled by default. |
| VP-09.20 | Performance measurements | Distinguish first-attempt recall, first-attempt failures, short-term recovery, final recall success and repetition workload. Never overwrite initial performance with later success. |
| VP-09.21 | Configuration simplicity | Keep repetition triggers, spacing and limits fixed initially. Do not introduce additional user-facing repetition settings. |
| VP-09.22 | Status independence | Repeated failures or successful retries do not automatically change Learning/Acquired status, suspend vocabulary or reset its memory history. |

**Rationale and operational interpretation:** Assessment measures independent recall; bounded reinforcement provides opportunities to recover forgotten cards without making a session indefinite. Only Again triggers retry; Hard is successful recall. Count spacing in intervening rated cards from different vocabulary entries, not wall-clock waiting; exposure to the opposite direction of the same entry restarts that entry's gap. Aim for three, fall back to at least one if needed, otherwise defer. The initial-card Mixed spacing fallback remains distinct: do not drop selected initial cards or artificially wait. First retries may interleave with initial cards; second retries wait until all initial cards are rated. With actual initial size N, at most N repeated attempts and 2N total effective rated attempts; per direction-specific card at most three attempts total. Limits are product heuristics, not empirically validated optima. Persistent failure is not a suspension, status change, automatic reset or forced next-day review; preserve the calculated future schedule. Custom Practice remains available. The new-card allowance counts first effective ratings, not retries. Every effective rating, including same-session retries, contributes to the shared FSRS state in order, subject to validation of the chosen library's short-term behavior. VP-11 later authorizes explicit correction of an accidental rating, with auditable original history and reversal of its effective consequences; do not interpret exactly-once as applying superseded ratings to the effective memory state.

**Measurement interpretation:** First-attempt success = successful initial cards / rated initial cards; first-attempt failure = Again initial cards / rated initial cards. Recovery = initially failed cards subsequently rated successfully / initially failed cards (not applicable when none failed). Final recall success = cards whose latest effective rating succeeds / rated initial cards. Repetition workload counts rated retries. These are in-session measures, not long-term retention. Example: 30 initial cards, 24 initially successful (80%), six initially failed (20%), five recovered (83.3% of failures), 29 finally successful (96.7%), one unresolved. Previous-failure filtering counts Again on initial attempts only, independently per direction and per session; multiple sessions can contribute separate failures even on the same day. Repeated failures remain in history but do not increment this filter. Corrected events follow VP-11. Detailed presentation, rounding, zero-denominator behavior beyond recovery, difficult-card ranking and longitudinal reporting remain VP-13/14 work.

**Alternatives not selected / excluded:** A — Assessment only; C — Repeat until successful; D — Separate correction phase; E — owner-defined alternative not selected. No automatic Hard retries, unlimited retries, mandatory timers, configurable retry policies, automatic suspension, resetting memory, first-attempt-only or final-attempt-only FSRS updates, or counting retry failures individually toward the previous-failures filter. No separate correction-phase settings.

**Still open:** Exact deterministic queue implementation, FSRS-6 same-day numerical validation, elapsed-time and calendar details, physical persistence, idempotency and acceptance tests (VP-15/16). VP-12 resolves logical interruption/recovery and durable effective-rating policy. No actual FSRS execution or validated library dependency established.

### VP-10 — Learning / Acquired status integration

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option C — Selective Maintenance with Fully Manual Status Management.  
**Owner modification:** “No need for status management assistance”. Initial selection of assistance Option B was refined to fully manual management; VP-10.16 and VP-10.17 revised; other 16 requirements unchanged.  
**Explicit approval:** “I approve VP-10 Option C — Selective Maintenance with Fully Manual Status Management, including all 18 refined requirements VP-10.1–VP-10.18. Lock the decision.”

| ID | Decision | Locked requirement |
|---|---|---|
| VP-10.1 | Status model | Retain the existing manual, reversible Learning and Acquired vocabulary statuses. |
| VP-10.2 | Semantic independence | Vocabulary status represents the learner's assessment and learning intention, not an algorithmically verified mastery level. |
| VP-10.3 | Learning introduction | Never-rated Learning cards are eligible for automatic introduction under the approved daily allowance. |
| VP-10.4 | Acquired introduction | Never-rated Acquired cards are excluded from automatic Daily Review introduction. |
| VP-10.5 | Scheduled maintenance | Previously practiced cards from both Learning and Acquired vocabulary are eligible for Daily Review when due. |
| VP-10.6 | Future reviews | Not-yet-due cards remain excluded from automatic Daily Review, regardless of vocabulary status. |
| VP-10.7 | Direction independence | Apply status-related introduction eligibility independently to each practice direction's review history. |
| VP-10.8 | Scheduling priority | Preserve the approved retrievability-based priority for eligible due cards without additional Learning or Acquired priority weights. |
| VP-10.9 | Custom Practice autonomy | Preserve Learning, Acquired and All filters, with Learning as the default. Status does not prohibit deliberate practice of otherwise matching, eligible vocabulary. |
| VP-10.10 | Custom introduction | A never-rated Acquired card deliberately rated through Custom Practice enters the normal scheduling system and counts toward the approved daily introduction accounting. |
| VP-10.11 | Transition integrity | Manual status changes preserve both memory states, existing schedules, review history, previous failures and introduction history. They do not constitute review events. |
| VP-10.12 | Future selection | Apply confirmed status changes to subsequent practice selection using the current vocabulary status. |
| VP-10.13 | Active sessions | Do not automatically remove already selected cards solely because their vocabulary status changes during an active session. |
| VP-10.14 | Recall failures | Apply the same assessment, repetition and FSRS policies to both statuses. No special penalties, retention targets or repetition limits. |
| VP-10.15 | Manual control | Do not automatically promote Learning to Acquired or demote Acquired to Learning based on recall ratings or memory estimates. |
| VP-10.16 | Status assistance — revised | Exclude practice-specific status-management assistance, algorithm-generated status-change recommendations and mastery-based status suggestions from the initial release. |
| VP-10.17 | Status management — revised | Preserve existing manual status-management controls in Vocabulary and Reader. Do not introduce dedicated status-management controls or workflows into Vocabulary Practice or session results. Preserve recall statistics independently of status management. |
| VP-10.18 | Simplicity | Do not introduce additional vocabulary statuses, status-specific scheduling settings, maintenance quotas or Acquired-review configuration in the initial release. |

**Eligibility matrix (subject to metadata, language, direction and applicable selection rules):**

| Condition | Learning in Daily Review | Acquired in Daily Review |
|---|---|---|
| Never rated | Eligible within remaining daily allowance | Excluded |
| Due/overdue | Eligible | Eligible |
| Not yet due | Excluded | Excluded |
| Custom Practice | Eligible within selected filters | Eligible within selected filters |

**Rationale and operational interpretation:** Manual status represents the learner's goals, not an objective mastery threshold. Recognition may already be practiced while Active Recall is new. For an Acquired entry in that condition, only its due Recognition card is automatically eligible; a deliberate first Active Recall rating in Custom Practice can introduce the other direction into the shared SRS. Learning → Acquired preserves previously practiced schedules but excludes never-rated directions from future automatic introduction; Acquired → Learning makes never-rated directions eligible within allowance. No synthetic ratings, reset or introduction-count change on status transition. Forgetting Acquired vocabulary invokes the ordinary Again/repetition/FSRS policies, not demotion. Already selected cards remain in the active session if status alone changes. Existing Vocabulary and Reader controls remain; recall evidence and results remain useful for learning measurements, not status-management assistance. The Vocabulary domain owns manual status; Practice reads it for eligibility without changing it. No physical schema or service boundary is approved by this logical model.

**Alternatives not selected / excluded:** A — Learning-only Daily Review; B — All vocabulary automatically introduced; D — Configurable maintenance; Learning-first priority and reserved maintenance capacity; evidence-assisted manual status management (owner rejected); intelligent recommendations, automatic promotion/demotion, mastery thresholds for status changes, additional statuses, maintenance quotas, status-specific settings, practice-specific status controls. Acquired is not an opt-out from existing due reviews. Backlogs may delay introductions; multiple Daily sessions and Custom Practice remain available. Actual long-term maintenance burden is unvalidated.

**Still open:** VP-12 resolves logical concurrency, snapshot continuity and vocabulary change policy. Exact concurrent mutation handling, validation, persistence/transactions and Feature 1 import reconciliation remain VP-15/16.

### VP-11 — Practice session UX and keyboard shortcuts

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Interaction Option B — Focused Rapid Recall; Vocabulary handoff Option A — Navigation Only; filter-based Custom Practice; single-level Undo; no flip animations.  
**Owner modifications:** “You cannot select specific words to practice. Only by filters for custom learning. No need for flip animations for revealing the answer”. Seven requirements revised (VP-11.2, .6–.9, .16, .29); remaining 23 unchanged.  
**Explicit approval:** “Approve this, update the md file, and give a message for new chat to continue” in response to the final refined VP-11 package.

#### Navigation and session configuration

| ID | Decision | Locked requirement |
|---|---|---|
| VP-11.1 | Interaction philosophy | Adopt Focused Rapid Recall as the shared practice experience for both workflows. |
| VP-11.2 | Entry points — revised | Provide a dedicated Practice workspace through the sidebar and a navigation-only entry point from Vocabulary. |
| VP-11.3 | Daily Review quick start | Allow starting Daily Review in one action using remembered configuration. Make direction and size editable directly on the Practice landing page. |
| VP-11.4 | Daily Review summary | Display due-card and eligible-new-card counts. Distinguish no eligible reviews from no usable vocabulary. |
| VP-11.5 | Custom configuration | Present only the four approved filters, direction and session-size controls. Preserve the existing preference and filter-reset policies. |
| VP-11.6 | Individual selection — revised | Exclude explicit selection of individual vocabulary entries or manually selected groups of entries for practice. |
| VP-11.7 | Vocabulary handoff — revised | Do not transfer selected vocabulary IDs, search queries, matching-query results or active Vocabulary filters into Practice. |
| VP-11.8 | Selection scope — revised | Custom Practice selects vocabulary exclusively through its approved filters, direction and session configuration. No inherited vocabulary scopes or manual card-selection workflows. |
| VP-11.9 | Initialization — revised | Apply the standard Custom Practice initialization policy regardless of navigation entry point. Default to Learning, reset filters and preserve remembered direction and session size per language and workflow. |
| VP-11.10 | Selection feedback | Display matching entry counts, eligible card counts and actual planned initial session size as applicable. Prevent empty-session starts. |

#### Active practice and flashcard presentation

| ID | Decision | Locked requirement |
|---|---|---|
| VP-11.11 | Focused layout | Use a distraction-minimized active practice layout, pinned to the session's language. Hide unrelated navigation and language switching. Retain a visible End Session action governed by VP-12. |
| VP-11.12 | Prompt presentation | Recognition displays the saved word before reveal. Active Recall displays the saved meaning before reveal. Clearly identify the current direction. |
| VP-11.13 | Answer presentation | Reveal the corresponding answer and optional saved reading. Hide reading and other answer-bearing information before reveal. |
| VP-11.14 | Metadata eligibility | Require a usable word and nonblank meaning for both practice directions. Missing reading does not exclude a card. Communicate metadata-related exclusions without modifying the underlying vocabulary. |
| VP-11.15 | Information minimalism | Exclude notes, Topics, source references, memory estimates, scheduling intervals and status-management controls from the initial flashcard interaction. |
| VP-11.16 | Reveal interaction — revised | Reveal the answer immediately through one deliberate action, without card-flip animations or an enforced transition delay. Do not permit rating an unrevealed card. |
| VP-11.17 | Rating controls | Present Again, Hard, Good and Easy in a consistent order, with accessible labels and no predicted review intervals. |
| VP-11.18 | Automatic advancement | Automatically advance following confirmed acceptance of a rating. Do not require an additional Next action or per-card confirmation. |
| VP-11.19 | Pending and failed ratings | Prevent duplicate or conflicting submissions while an attempt is pending. Preserve the revealed answer and provide explicit recovery if acceptance fails or remains uncertain. |

#### Keyboard interaction and correction

| ID | Decision | Locked requirement |
|---|---|---|
| VP-11.20 | Default shortcuts | Support Space for reveal, 1–4 for the respective ratings and U for Undo. Make shortcut hints discoverable alongside the controls. |
| VP-11.21 | Shortcut safety | Scope single-key shortcuts to the focused practice interaction surface. Preserve native keyboard navigation and control activation. Suppress accidental submissions during IME composition, repeated key events, text selection, editing and unrelated overlays. |
| VP-11.22 | Explicit assessment | Space does not submit a default rating from the practice surface after revelation. Each rating requires deliberate selection. |
| VP-11.23 | Single-level Undo | Allow correction of the latest effective rating before revealing the next answer. Allow correction of the final rating from immediate session results before leaving or starting another session. |
| VP-11.24 | Correction consistency | Undo restores the previous card to its revealed state and reverses all effective consequences of the corrected rating, including memory, schedule, queue, retry budget, introduction accounting, progress and statistics. |
| VP-11.25 | Correction history | Preserve the original rating as auditable correction history. Treat the corrected rating as the effective assessment of the same recall attempt, not an additional independent test. |

#### Progress, accessibility and speed

| ID | Decision | Locked requirement |
|---|---|---|
| VP-11.26 | Progress presentation | Display rated initial cards against the original session size. Show pending retries separately and identify repeated attempts. |
| VP-11.27 | Assessment neutrality | Exclude live success percentages, streak rewards and other performance indicators that could influence rating choices. Preserve performance data for results and future statistics. |
| VP-11.28 | Responsive accessibility | Support desktop and tablet-sized layouts, pointer and touch interaction, keyboard-only practice, readable language-specific typography, focus visibility, accessible announcements and existing light/dark themes. |
| VP-11.29 | Motion and responsiveness — revised | Exclude decorative flashcard-flip animations and mandatory transition delays during revelation and advancement. Maintain stable control positions, immediate presentation updates and reduced-motion compatibility. Any other visual feedback must be non-blocking. |
| VP-11.30 | Scope and simplicity | Defer customizable shortcuts, advanced flashcard information panels, new practice modes, word-level speech features and unrelated settings. Reuse the existing application and UI-library architecture. |

**Rationale and operational interpretation:** Two deliberate actions per rated attempt (reveal and rate), versus three if explicit Next is required; illustrative 33.3% action reduction, not measured study-time savings. Daily Review quick start uses remembered configuration; Custom Practice uses only status, Topics, Library items and previous-failure threshold plus direction and size. Navigation-only does not affect existing bulk Vocabulary management. No per-entry IDs, search, inherited scopes, or special handoff filter defaults. Recognition presents word → meaning; Active Recall meaning → word; saved reading only after reveal and only if available. No automatic generation of missing metadata. Focused active session is not necessarily browser fullscreen. Existing Quiet Study theme, responsive desktop/tablet interaction and language-aware typography apply. Space reveals, 1 Again, 2 Hard, 3 Good, 4 Easy, U Undo. Space on already-revealed focused practice surface does not rate; native Space/Enter activation on intentionally focused controls remains accessible. Preserve native Tab/Shift+Tab and focus management, prevent repeat/IME/overlay/editing conflicts. No mandatory animation or extra Next. Confirmed acceptance before advancing is preferred over speculative optimistic writes; pending/uncertain rating needs explicit recovery. Reveal of already loaded content should not require a server round trip (design rationale; not an approved latency guarantee).

**Undo interpretation:** Latest effective rating only, before next reveal, or final rating in immediate results before leaving or starting another session. Undo restores the prior revealed attempt, not a fresh independent test, and reverses the effective scheduling/queue/admission/progress/statistical effects; preserve original rating and correction lineage for audit. No retroactive edit of earlier ratings. Undo may reverse coverage, retry budget or first-rating admission. Corrected ratings, not both old and new values, contribute to effective FSRS state and metrics. This refines the historical integrity and exactly-once requirements of VP-09 without erasing history. VP-12 locks atomic correction, preserving the allowed window across interruption and rejecting conflicting writes; exact implementation remains VP-15. No event-sourcing or storage pattern selected. Progress shows rated initial cards / planned size; retries tracked separately; no live recall scores. Final rating Undo is part of immediate results UX, not a general review-history editor.

**Alternatives not selected / excluded:** A — Traditional flashcards with Next; C — Information-rich workspace; B — compatible filter transfer and C — Exact Scope Handoff (owner selected navigation only); explicit word/group selection, inherited query or scope, special initialization, Space-as-Good, letter/spatial rating layouts, global shortcuts, no Undo and unlimited correction, mandatory flip animations, pre-reveal reading hints, live scores/streaks, mandatory typing/automatic grading, status controls, customizable shortcuts (deferred), detailed memory panels (deferred), word-level audio/pronunciation and phone-specific layouts (outside initial scope). No numerical latency guarantee. No actual production UX, queue, persistence or browser/accessibility verification performed.

**Still open:** VP-12 resolves End Session, pause/resume, reload, navigation, failed/unknown write recovery, single unfinished session, Undo recovery, edits/deletions and corrected-attempt timing policy. VP-13 resolves results, VP-14 statistics, VP-15 exact persistence and technical design, VP-16 edge cases/acceptance.

### VP-12 — Session lifecycle, interruption and recovery

**Status:** LOCKED — 10 December 2026  
**Owner selection:** Option B — Persistent Resumable Sessions; all 30 proposed requirements approved without modification.  
**Explicit approval:** “I approve VP-12 Option B — Persistent Resumable Sessions and all 30 proposed requirements VP-12.1–VP-12.30. Lock the decision and produce the complete cumulative Checkpoint 3 Markdown register covering VP-01–VP-12. Do not proceed to VP-13 yet.” The owner subsequently instructed: “After approval, do not give me summary, just continue to the next VP”. This changes the handoff workflow, not the approved requirements.

| ID | Decision | Locked requirement |
|---|---|---|
| VP-12.1 | Lifecycle model | Adopt persistent, resumable practice sessions. |
| VP-12.2 | Session states | Distinguish Active, Interrupted, Completed and Ended Early. |
| VP-12.3 | Session creation | Create a durable, nonempty session on explicit Start. Prevent duplicate starts. |
| VP-12.4 | Natural completion | Preserve VP-09.17 completion criteria. |
| VP-12.5 | Manual termination | Allow permanently ending an unfinished session and viewing partial results. |
| VP-12.6 | Exit interaction | Offer Save & Exit, End Session & View Results, and Continue Practice. |
| VP-12.7 | Resume | Restore unfinished sessions without reselecting cards. |
| VP-12.8 | Automatic recovery | Preserve sessions across refreshes, tab closure, navigation, application and backend restarts. |
| VP-12.9 | Expiration | No automatic expiration or forced same-day completion. |
| VP-12.10 | Configuration persistence | Preserve the session's language, workflow, filters, direction and initial size independently of setup preferences. |
| VP-12.11 | Queue persistence | Preserve selected cards, ordering, repetition queues, spacing history and consumed repetition budgets. |
| VP-12.12 | Attempt restoration | Restore the current attempt, including its revealed/unrevealed state when the underlying content is unchanged. |
| VP-12.13 | Unrated attempts | Revelation without rating does not produce a review, FSRS update or introduction. |
| VP-12.14 | Rating durability | Persist each accepted rating immediately, independently of session completion. |
| VP-12.15 | Atomic consistency | Commit effective review, FSRS state, queue, progress and introduction accounting consistently as one operation. |
| VP-12.16 | Duplicate prevention | Apply each effective rating exactly once, including retries and repeated requests. |
| VP-12.17 | Confirmed advancement | Advance only after authoritative rating confirmation, preserving VP-11. |
| VP-12.18 | Failed submissions | Preserve the revealed attempt and provide explicit retry after confirmed failure. |
| VP-12.19 | Uncertain submissions | Recover the original submission before allowing another conflicting mutation. |
| VP-12.20 | Offline behavior | No silent offline rating queue or fabricated successful writes. |
| VP-12.21 | Session concurrency | Allow only one unfinished practice session across languages and workflows. |
| VP-12.22 | Tab concurrency | Allow explicit session takeover; reject stale and conflicting mutations from previous tabs. |
| VP-12.23 | Undo recovery | Preserve the single-level Undo window across interruption and refresh, without reopening an expired correction window. |
| VP-12.24 | Final-rating Undo | Permit eligible correction from immediate results, including after refresh. Restore the revealed attempt and reopen the session. Explicitly leaving results closes this window. |
| VP-12.25 | Correction consistency | Atomically reverse effective consequences and preserve audit lineage. A corrected rating retains the original recall attempt's time for scheduling and introduction accounting. |
| VP-12.26 | Language isolation | Hide language switching during active practice. Permit switching outside it without modifying the unfinished session. |
| VP-12.27 | Nonessential metadata changes | Status, Topics, references, notes and optional reading changes do not remove selected cards. |
| VP-12.28 | Invalidated cards | Exclude remaining attempts affected by word/meaning edits or deletion. Preserve confirmed history, record exclusions separately and do not backfill. If initial coverage becomes incomplete, finalize as Ended Early when no eligible work remains. |
| VP-12.29 | Partial results | Include confirmed effective ratings in results and learning history regardless of session completion. Exclude untested cards from recall-rate denominators. |
| VP-12.30 | Day rollover | Preserve the selected queue across calendar days. Attribute first introductions to the actual first effective rating day, without resetting repetition limits or adding new cards. |

**Rationale and operational interpretation:** A session organizes learning activity; completion is not the condition for saving it. Active and Interrupted are unfinished; Completed and Ended Early are terminal outcomes, subject to the approved eligible final-rating Undo. Pending/failed/uncertain mutations are interaction substates, not additional practice session types or approved physical database enums. Save & Exit leaves a resumable session; End Session & View Results permanently ends unfinished work; Continue Practice returns to the current interaction. Restore the same selection, effective queue and progress rather than re-running Daily Review or Custom filters. Returning on a later day does not add cards or replenish retry budgets. A new session requires resuming or explicitly ending the existing unfinished one first. Multiple sequential sessions remain allowed. Session configuration is distinct from remembered setup preferences (VP-05). No automatic session expiry. A browser closure or lost HTTP response is not evidence that a rating failed or succeeded. Recover the original immutable intent; reconcile confirmed versus uncommitted outcomes before conflicting writes. The original tab must lose mutation authority after an explicit takeover; resolve any preceding uncertain mutation first. No silent offline writes. Confirmed effective reviews survive interruption and early termination.

**Correction and changes:** Preserve VP-11.23–25: latest effective rating only, before next reveal or eligible immediate final results; preserve the window across interruption, but not after it has closed. Restore the previously revealed attempt rather than create another independent recall test. Keep original rating and correction lineage, reverse effective scheduling, introduction, progress, queue, retry and statistical effects consistently. Starting another session closes final correction eligibility under VP-11. Status-only and other listed nonessential metadata changes do not remove cards; word/meaning edits and deletion invalidate affected remaining attempts without backfill, a fabricated failure, or silent reset of confirmed history. If initial coverage is incomplete and no eligible work remains, end early. Keep the original initial-size denominator for progress under VP-11.26; excluded and unrated cards are not recall failures. Partial results count effective rated initial cards in recall-rate denominators (VP-09.20). The detailed results design remains VP-13.

**Illustrative example:** 18 of 30 initial cards rated, 14 successful and four Again: first-attempt success is 14/18 = 77.8%, not 14/30. Twelve untested cards do not contribute failures. A timed-out response after a successful commit must not create a second effective rating or memory update when recovered. These examples do not establish rounding, layout, a particular recovery implementation or performance measurements.

**Alternatives not selected / excluded:** A — Disposable sessions (no resume); C — Multiple concurrent resumable sessions (greater conflict and correction complexity). No parallel unfinished sessions even across languages, no automatic expiry or same-day completion requirement, no reselecting/backfilling on resume, no session-end batch-only persistence, no blind duplicate rating, no silent offline queue, no automatic failure for skipped/unrated cards, no reopening expired correction windows.

**Technical candidates, not approved architecture:** PostgreSQL atomic transactions, durable idempotency/replay identity, session versions or mutation-authority fencing and durable session/correction checkpoints. The exact physical representation, endpoints, conflict and recovery protocol, storage of reveal boundaries without delaying immediate revelation, review history retention after vocabulary deletion, and integration with the finalized Feature 1 import contract remain VP-15 work. No real FSRS, database or browser recovery testing performed.

**Remaining edge questions (not new requirements):** Resolve precise concurrent mutation ordering, recovery after a crash during reveal/Undo/end/takeover, stale vocabulary content/version validation, deleted-entry history representation, and the handling of eligible second retries where initial coverage is incomplete because of exclusions (reconcile VP-09.8 with VP-12.28 without changing either approved requirement). Clarify empty/partial-result presentation, exclusion counts and the scope of final correction for early-ended results under VP-13; exact calendar/DST boundaries, persistence, migrations, technical contracts and failure injection tests under VP-15/16. Do not silently change approved policies.

### VP-13 — Session results and difficult words

**Status:** LOCKED — 10 December 2026 (discovery; technical gates remain where stated).
**Owner selection:** Option B — Actionable Learning Summary; all 24 requirements approved unchanged.
**Explicit approval:** “I approve VP-13 Option B — Actionable Learning Summary and all 24 proposed requirements VP-13.1–VP-13.24. Lock the decision and continue directly to VP-14 without an approval summary.”

| ID | Locked requirement |
|---|---|
| VP-13.1 | Adopt the Actionable Learning Summary results experience. |
| VP-13.2 | Automatically display results after natural completion or confirmed manual termination. |
| VP-13.3 | Clearly distinguish Completed and Ended Early outcomes. |
| VP-13.4 | Display session language, workflow and practice direction. |
| VP-13.5 | Display rated initial cards against the original session size. |
| VP-13.6 | Make first-attempt success the primary performance metric. |
| VP-13.7 | Display first-attempt successful and failed counts and percentages. |
| VP-13.8 | Display the four-rating distribution of effective initial attempts. |
| VP-13.9 | Display short-term recovery among initially failed cards. |
| VP-13.10 | Display final recall success separately from first-attempt success. |
| VP-13.11 | Display additional repetition attempts and total rated attempts. |
| VP-13.12 | Report untested and excluded initial cards separately from recall failures. |
| VP-13.13 | Display unavailable percentages as N/A when their denominator is zero. |
| VP-13.14 | Include unresolved, recovered and initially Hard-rated cards in the difficult-card list. |
| VP-13.15 | Rank difficult cards by classification, Again count, Hard count and stable identity, in that order. |
| VP-13.16 | Display each difficult card's word, optional reading, meaning, direction and outcome. |
| VP-13.17 | Initially display up to five difficult cards, with the ability to expand the complete list. |
| VP-13.18 | Preserve direction-specific card identity in Mixed Practice results. |
| VP-13.19 | Calculate results exclusively from effective ratings; reflect eligible Undo corrections consistently. |
| VP-13.20 | Preserve eligible final-rating Undo from immediate results under VP-11 and VP-12. |
| VP-13.21 | Allow direct continuation of Daily Review when eligible cards remain, opening a new session. |
| VP-13.22 | Allow returning to Practice or opening standard Custom Practice configuration. |
| VP-13.23 | Exclude direct difficult-card group selection, status-management assistance and gamification. |
| VP-13.24 | Keep longitudinal statistics, retention trends and Dashboard analytics outside session results. |

**Rationale and interpretation:** A compact actionable summary beats both an activity-only summary and a comprehensive dashboard. First-attempt success is the primary metric; Hard succeeds. Recovery = initially failed cards subsequently successful / initially failed cards; final recall = latest successful / rated initial cards. Untested/excluded cards are not failures. Difficulty classes in priority order: latest Again (unresolved); initially Again and later successful (recovered); initially Hard (effortful). Within a class sort Again count descending, Hard count descending, stable card identity. Show distinct directions, even for the same vocabulary entry. Show at most five initially (the earlier prototype's three was illustrative). The results contain effective history, not correction audit entries. Continue Daily Review recomputes current eligibility; Custom Practice uses ordinary filter-only setup. Final-rating Undo respects its previously approved window; no history editor.

**Alternatives not selected / excluded:** A — Minimal Summary; C — Comprehensive Analytics; direct difficult-card group selection, status-management controls, XP/streaks/achievements/mastery scores. Prototype counts and charts were illustrative; no UI or calculation tests performed.

### VP-14 — Learning statistics and Dashboard integration

**Status:** LOCKED — 10 December 2026 (discovery; technical gates remain where stated).
**Owner selection:** Option B — Learning Intelligence Foundation; all 26 requirements approved unchanged.
**Explicit approval:** “I approve VP-14 Option B — Learning Intelligence Foundation and all 26 proposed requirements VP-14.1–VP-14.26. Lock the decision and continue directly to VP-15 without an approval summary.”

| ID | Locked requirement |
|---|---|
| VP-14.1 | Adopt the Learning Intelligence Foundation approach. |
| VP-14.2 | Distinguish learning effectiveness from practice activity. |
| VP-14.3 | Preserve language-specific statistical isolation. |
| VP-14.4 | Preserve independent Recognition and Active Recall statistics; support combined aggregation without creating a third memory state. |
| VP-14.5 | Measure first-attempt success and failure across sessions. |
| VP-14.6 | Make scheduled delayed recall the primary longitudinal retention metric. |
| VP-14.7 | Require at least 24 hours since the preceding effective review for delayed recall. |
| VP-14.8 | Include only previously practiced cards rated on initial attempts while due at the time of review in scheduled delayed recall. |
| VP-14.9 | Preserve separate measurement of new-card recall, early reviews and shorter-interval reviews. |
| VP-14.10 | Preserve recall interval evidence to support future interval-based analysis. |
| VP-14.11 | Measure short-term recovery, final recall and repetition workload separately from delayed retention. |
| VP-14.12 | Support historical recall and failure trends over configurable reporting periods. |
| VP-14.13 | Calculate aggregate recall rates from total successful and eligible rated attempts, not unweighted session percentages. |
| VP-14.14 | Preserve sample counts and represent zero-denominator metrics as N/A. |
| VP-14.15 | Measure practice activity through rated initial cards, total attempts, unique practiced cards, session outcomes and days with effective reviews. |
| VP-14.16 | Measure vocabulary coverage through previously practiced and never-rated directions of currently usable vocabulary entries. |
| VP-14.17 | Measure current due, overdue, future-scheduled and never-rated card counts, respecting approved scheduling eligibility. |
| VP-14.18 | Preserve daily new-card introduction statistics under VP-08 accounting rules. |
| VP-14.19 | Preserve direction-specific historical failure counts and rating distributions for identifying difficult vocabulary. |
| VP-14.20 | Include effective reviews from completed, unfinished and early-ended sessions. |
| VP-14.21 | Reflect Undo and rating corrections consistently across all statistical calculations. |
| VP-14.22 | Preserve valid historical learning evidence independently of subsequent vocabulary edits, status changes or deletions. |
| VP-14.23 | Clearly distinguish FSRS retrievability estimates, desired retention and observed recall measurements. |
| VP-14.24 | Preserve sufficient historical review context for future statistical reconstruction without applying current scheduling conditions retroactively. |
| VP-14.25 | Exclude mastery scoring, proficiency certification, automatic status recommendations, gamification and unreliable practice-duration metrics. |
| VP-14.26 | Prepare reusable statistical capabilities for the future Dashboard without implementing its UI or introducing a separate analytics workspace in Feature 2. |

**Rationale and interpretation:** Scheduled delayed recall is initial, previously practiced, due-at-review recall with at least 24 elapsed hours since the previous effective review. This may include eligible Custom Practice attempts; early Custom Practice and shorter intervals are measured separately. Short-term recovery is not long-term retention. Aggregate by sums of successes and sample counts, not by averaging percentages. Maintain context at review time rather than recomputing eligibility from current metadata. Current coverage/workload exclude deleted or unusable entries; valid historical evidence survives. Desired retention (90%) is a model target, not a measurement or guarantee. Self-assessment, selection bias and different intervals limit interpretation; no causal claims or proficiency certification.

**Alternatives not selected / excluded:** A — Activity Tracking; C — Advanced Learning Analytics. No comprehensive Dashboard UI, analytics workspace, predictive mastery score, automated learning/status recommendations, gamification or unreliable time tracking. Future Dashboard prototype with 7/30/90 days, direction controls and interval bins 1–6, 7–29, 30+ days is illustrative, not a locked layout or required filter set.

### VP-15 — Technical architecture and data model

**Status:** LOCKED — 10 December 2026 (discovery; technical gates remain where stated).
**Owner selection:** Option B — Transactional Practice Engine, refined to five tables and bounded mutation receipts with durable duplicate protection. All 36 requirements approved with the owner modification below.
**Explicit approval:** “Yes, simplify the six-table model by combining attempts and review events while preserving correction history, and using bounded mutation-record retention with durable duplicate protection.

and approve after that”

| ID | Locked requirement |
|---|---|
| VP-15.1 | Adopt the transactional domain model with auditable review history. |
| VP-15.2 | Extend the existing Go modular monolith and local PostgreSQL architecture. |
| VP-15.3 | Separate selection, repetition, FSRS, session lifecycle and statistical responsibilities. |
| VP-15.4 | Reuse existing vocabulary identity, ownership, language and metadata relationships. |
| VP-15.5 | Adopt the simplified five-table relational practice model: practice_cards, practice_sessions, practice_session_cards, review_events and practice_mutations. Combine attempts and review events; no separate practice_attempts table. |
| VP-15.6 | Create persistent direction-specific memory states lazily upon first effective rating. |
| VP-15.7 | Enforce uniqueness of memory state per vocabulary entry and direction. |
| VP-15.8 | Evaluate `go-fsrs/v4` as the preferred FSRS-6 implementation dependency. |
| VP-15.9 | Isolate FSRS behind a deterministic Go adapter with validated inputs and outputs. |
| VP-15.10 | Require reference numerical parity and dependency validation before pinning the implementation version. |
| VP-15.11 | Use published FSRS-6 default parameters and fixed 90% desired retention. |
| VP-15.12 | Enable validated short-term memory updates for every effective rated attempt. |
| VP-15.13 | Disable interval fuzzing and prevent library learning steps from overriding VP-09. |
| VP-15.14 | Use deterministic whole-day future intervals bounded to 1–36,500 days, subject to reference validation. |
| VP-15.15 | Persist algorithm, parameter-set and scheduling-policy versions. |
| VP-15.16 | Store UTC timestamps and use a DST-aware local calendar for daily introduction accounting. |
| VP-15.17 | Separate FSRS elapsed-time calculations from calendar-day accounting and VP-14 reporting intervals. |
| VP-15.18 | Persist stable session, card and attempt identities; represent the attempt in the combined review-event model (and retain current unrated attempt identity in durable session state). |
| VP-15.19 | Store historical rating context, including preceding due time, elapsed interval, attempt type and content snapshots. |
| VP-15.20 | Preserve original and corrected ratings within the combined review record's auditable correction history, with at most one effective rating per attempt. |
| VP-15.21 | Commit rating, FSRS state, queue, progress, introduction accounting and replay outcome atomically. |
| VP-15.22 | Persist a single-level pre-rating Undo checkpoint for atomic correction. |
| VP-15.23 | Durably enforce the reveal-based Undo boundary and final-results correction window. |
| VP-15.24 | Use bounded-retention durable idempotency records with request-intent verification and safe replay; durable mutation identities and version/admission guards prevent stale requests from reapplying after receipts expire. Exact retention duration remains an implementation parameter. |
| VP-15.25 | Enforce one unfinished session per owner through database constraints and transactional admission. |
| VP-15.26 | Use session versions and controller tokens to reject stale or conflicting mutations. |
| VP-15.27 | Validate word/meaning revisions and apply approved edit/deletion exclusions without backfilling cards. |
| VP-15.28 | Preserve historical evidence after vocabulary deletion without scheduling deleted entries. |
| VP-15.29 | Use the existing design-first REST/OpenAPI architecture and proposed practice operation inventory. |
| VP-15.30 | Return sufficient confirmed state after mutations to avoid redundant per-card API requests. |
| VP-15.31 | Preserve client-local configuration preferences and server-authoritative session state as distinct concerns. |
| VP-15.32 | Support All sessions through bounded retrieval and efficient queue persistence without imposing a hidden card limit. |
| VP-15.33 | Use indexed, set-based queries and effective review history for statistical calculations. |
| VP-15.34 | Introduce forward SQL migrations and include practice data in existing backup/restore procedures. |
| VP-15.35 | Preserve existing vocabulary without synthetic reviews or inferred memory states during migration. |
| VP-15.36 | Reconcile the finalized Feature 1 import contract before implementation sign-off. |

**Owner modification:** VP-15.5, .18, .20 and .24 are revised in place with stable IDs. The original six-table proposal is historical and not to be implemented. A review record represents a stable recall attempt and its correction revisions; a current unrated attempt may be represented in the session without creating a review record or memory state. Temporary receipts cannot be the only duplicate defense. See Part II for durable start identity, version fences and correction design candidates. Five new primary tables is the approved model; additive existing-table fields/indexes may be required. The exact retention duration, data types and OpenAPI shapes are implementation details.

**Rationale and alternatives not selected:** A — Simple CRUD/current state only; C — Full Event Sourcing/CQRS; separate practice_attempts table and indefinite retention of every mutation receipt (superseded by owner). No additional infrastructure, separate analytics DB or duplicate vocabulary collection. Store current memory plus history; Undo restores a bounded pre-rating checkpoint rather than replaying all history. FSRS candidate version path is not yet pinned or numerically verified; library claims are not release evidence. Whole-day intervals, 36,500-day cap, fuzz off, short-term updates and no library learning steps are approved subject to numerical validation. Server-authoritative durable reveal incurs a local round trip; no artificial animation delay, benchmark it. Use UTC instants and explicit local day basis. The exact Feature 1 spec remains unavailable; owner later explicitly required imported vocabulary integration (VP-16.33).

### VP-16 — Quality, testing and acceptance criteria

**Status:** LOCKED — 10 December 2026 (discovery; technical gates remain where stated).
**Owner selection:** Option B — Risk-Driven Quality Assurance; all 32 proposed requirements approved, plus explicit batch-import integration (VP-16.33).
**Explicit approval:** “Make sure that when I am adding batch of vocabulary via JSON (new feature) it will be added to the repetition cycle. Other than that I am approving. Create the final md document.”

| ID | Locked requirement |
|---|---|
| VP-16.1 | Adopt risk-driven quality assurance. |
| VP-16.2 | Maintain acceptance-test traceability to all approved requirements. |
| VP-16.3 | Validate FSRS-6 calculations against trusted reference vectors. |
| VP-16.4 | Validate default parameters, retention target, same-day reviews, early reviews and interval bounds. |
| VP-16.5 | Verify independent Recognition and Active Recall memory states. |
| VP-16.6 | Test Daily Review eligibility, prioritization and Selective Maintenance. |
| VP-16.7 | Test Custom Practice filters, deduplication and direction-specific failure thresholds. |
| VP-16.8 | Verify daily introduction accounting across languages, workflows, directions, Undo and calendar boundaries. |
| VP-16.9 | Test every approved repetition trigger, spacing rule, fallback and repetition limit. |
| VP-16.10 | Test natural completion, early termination and empty-session prevention. |
| VP-16.11 | Verify persistence across browser refreshes, tab closure and backend restarts. |
| VP-16.12 | Test rating transaction atomicity through injected failures. |
| VP-16.13 | Verify exactly-once effective rating application and unknown-result recovery. |
| VP-16.14 | Verify durable duplicate protection after temporary mutation records expire. |
| VP-16.15 | Verify single-session enforcement and concurrent-tab takeover protection. |
| VP-16.16 | Test single-level Undo, correction history and final-rating correction. |
| VP-16.17 | Verify Undo restores memory, scheduling, progress, repetition budgets and introduction accounting. |
| VP-16.18 | Verify the simplified five-table model preserves all required recall and correction evidence. |
| VP-16.19 | Test vocabulary edits, deletion, recreation and manual status transitions. |
| VP-16.20 | Verify session results, difficult-card ranking and partial-session denominators. |
| VP-16.21 | Validate delayed recall, coverage, workload and historical statistical calculations. |
| VP-16.22 | Verify statistics exclude superseded ratings and distinguish unavailable data from zero. |
| VP-16.23 | Test keyboard shortcuts, IME handling, focus management and accidental-submission prevention. |
| VP-16.24 | Validate desktop/tablet layouts, light/dark themes and applicable accessibility requirements. |
| VP-16.25 | Benchmark reveal, rating, Undo, recovery, selection and session creation against proposed performance targets. |
| VP-16.26 | Test large vocabulary collections, historical datasets and All sessions without hidden truncation. |
| VP-16.27 | Target at least 80% line and 75% branch coverage of testable business-domain code, with complete critical-invariant scenario coverage. |
| VP-16.28 | Verify forward migrations, existing vocabulary preservation and backup/restore of practice data. |
| VP-16.29 | Verify REST API conformance, typed errors and generated client compatibility. |
| VP-16.30 | Reconcile and test integration with the finalized Feature 1 Vocabulary Import contract. |
| VP-16.31 | Block release on failed critical invariants, unvalidated FSRS behavior or unresolved data-integrity defects. |
| VP-16.32 | Produce a release acceptance report with actual test results, benchmarks and remaining limitations. |
| VP-16.33 | Include successfully batch-imported JSON vocabulary in the same repetition lifecycle as manually created vocabulary, respecting existing language, metadata, status, admission, direction, session-snapshot and history-preservation policies. Verify end-to-end import-to-practice behavior. |

**Owner addition:** VP-16.33 is a new numbered requirement (not a renumbering). New imported entries enter the same logical Recognition/Active Recall candidate pool immediately after successful commit, without a separate deck, manual enrollment or synthetic review. Eligible never-rated Learning directions join future Daily Review under the existing 10-card/language/day allowance; Custom Practice can deliberately introduce matching entries regardless of allowance. Never-rated Acquired directions remain excluded from automatic introduction per VP-10 and may enter via Custom Practice. No new initial cards inserted into an existing session. Existing entries retain their memory states and history; import metadata updates use the same invalidation rules as ordinary edits. Failed/uncommitted entries are not eligible. Import does not consume allowance until the first effective rating in each direction. The owner did not authorize changing import JSON syntax, conflict resolution or transaction semantics, or overriding VP-08/10/12.

**Alternatives not selected:** A — Basic Functional Testing; C — Exhaustive Testing. Use layered risk-driven tests, with real PostgreSQL, FSRS reference fixtures, browser and API conformance, fault injection, benchmarks and release evidence. The simulator showed expected outcomes, not tests that ran. Performance targets adopted as benchmark targets under VP-16.25: p95 reveal ≤100 ms; rating+advance and Undo ≤200 ms; recovery and standard creation ≤500 ms; preview ≤400 ms; All creation ≤2 s on reference local dataset of 10,000 words, up to 20,000 logical directions and 1 million historical review records. Reference environment and methodology must be recorded. Exact dependency, Feature 1 source, and implementation validation remain gates.

## 4. Decision tracker

| ID | Decision area | Status | Outcome / remaining work |
|---|---|---|---|
| VP-01 | Product vision and objectives | LOCKED | Intelligent Vocabulary Retention System |
| VP-02 | Practice philosophy and review workflows | LOCKED | Daily Review + Custom Practice |
| VP-03 | Practice directions and memory independence | LOCKED | Independent states + Mixed Practice |
| VP-04 | Vocabulary selection and filtering | LOCKED | Essential Filters + minimum previous failures |
| VP-05 | Session configuration and limits | LOCKED | Flexible presets 10/30/50/100/All; no estimate or large-session warning |
| VP-06 | Four-degree recall assessment | LOCKED | Again/Hard/Good/Easy; Hard succeeds; essential answer policy |
| VP-07 | Spaced repetition algorithm | LOCKED | FSRS-6 candidate, 90% fixed, default coefficients, local Go |
| VP-08 | Scheduling and prioritization policies | LOCKED | 10 new cards/language/day, retrievability priority, shared SRS, adaptive Mixed |
| VP-09 | In-session repetition of failed words | LOCKED | Again only, bounded adaptive repetition, max 2 retries/card and N/session, all effective ratings, initial-only failures |
| VP-10 | Learning / Acquired status integration | LOCKED | Selective Maintenance; fully manual status management, no practice status assistance |
| VP-11 | Practice session UX and keyboard shortcuts | LOCKED | Focused Rapid Recall; navigation only; filters only; single-level Undo; no flip animations |
| VP-12 | Session lifecycle, interruption and recovery | LOCKED | Persistent Resumable Sessions; one unfinished globally; durable ratings, recovery, Undo and partial results |
| VP-13 | Session results and difficult words | LOCKED | Actionable Learning Summary |
| VP-14 | Learning statistics and Dashboard integration | LOCKED | Learning Intelligence Foundation |
| VP-15 | Persistence, API and technical architecture | LOCKED | Transactional Practice Engine; five tables; bounded receipts and durable duplicate protection |
| VP-16 | Edge cases and acceptance criteria | LOCKED | Risk-driven QA; JSON batch import integration |

**Counts:** 16 locked; 324 numbered requirements and dispositions (7 + 7 + 9 + 12 + 15 + 15 + 18 + 22 + 22 + 18 + 30 + 30 + 24 + 26 + 36 + 33). Checkpoint 4 complete. 100% discovery decisions, not implementation progress.

## 5. Decision history and superseded proposal archive

| Date | Decision | Owner approval / change | Affected requirements |
|---|---|---|---|
| 10 December 2026 | VP-01–04 | Checkpoint 1: four locked decisions, 35 requirements. | VP-01.1–7, VP-02.1–7, VP-03.1–9, VP-04.1–12 |
| 10 December 2026 | VP-05 | Option B; add 100; exclude estimated duration and proposed large-session warning; approve other package items unchanged. | VP-05.1–15; changed VP-05.2 and VP-05.13, warning rejected (unnumbered proposal) |
| 10 December 2026 | VP-06 | Option A; approve all 15 requirements; Hard is success, essential answer suffices. | VP-06.1–15; resolves failure semantics for VP-04.6–7 |
| 10 December 2026 | VP-07 | Option C; approve all 18 requirements with FSRS-6, 90% fixed, defer optimization, prefer library and hide intervals. | VP-07.1–18; resolves algorithm and scheduling authority |
| 10 December 2026 | VP-08 | Option B; approve all 22 requirements with fixed 10, retrievability, Custom contributes to SRS, adaptive Mixed and three intervening cards. | VP-08.1–22; refines VP-02, VP-03 and VP-05 eligibility, counts and ordering |
| 10 December 2026 | VP-09 | Option B; all 22 approved without modifications. | VP-09.1–22; resolves repetition, effective review events and failure accounting |
| 10 December 2026 | VP-10 | Option C; owner rejected status-management assistance, refined to fully manual; all 18 refined requirements approved. | VP-10.1–18; revised .16 and .17 |
| 10 December 2026 | VP-11 | Option B; handoff A, single Undo; owner excluded explicit word selection and flip animations; all 30 refined requirements approved in response to final approval package. Interim register requested. | VP-11.1–30; revised .2, .6–.9, .16, .29 |
| 10 December 2026 | VP-12 | Option B — Persistent Resumable Sessions; all 30 requirements approved without changes. Complete Checkpoint 3 requested. Subsequent owner instruction: continue to the next VP without an approval summary. | VP-12.1–30; resolves lifecycle, interruption, recovery, concurrency, edit/deletion policy and correction continuity |
| 10 December 2026 | VP-13 | Option B; all 24 approved unchanged. | VP-13.1–24 |
| 10 December 2026 | VP-14 | Option B; all 26 approved unchanged. | VP-14.1–26 |
| 10 December 2026 | VP-15 | Option B; owner requested combining attempts/reviews and bounded receipts with durable duplicate protection, then approved. | VP-15.1–36; revised .5, .18, .20, .24 |
| 10 December 2026 | VP-16 | Option B; approved all 32 proposals with explicit JSON batch-import integration addition. | VP-16.1–33; .33 is new owner requirement |

### Historical VP-05 proposal from Checkpoint 1 — SUPERSEDED

The material below is preserved for traceability only. It is not normative; the locked VP-05 section above takes precedence. In particular, the old size set, duration estimate and any pending decision wording below must not be used as current requirements.

**Question:** How much control should the learner have over session scope?

| Option | Description | Tradeoff |
|---|---|---|
| A | Fixed-size sessions | Simple, but restrictive for short or long sessions. |
| B (recommended) | Flexible card-based sessions | Small preset choices, predictable initial workload, low friction. |
| C | Card-based and time-based sessions | More flexibility, more configuration and complex completion rules. |
| D | Alternative approach | Owner-defined. |

#### Historical proposed package if B is selected

| ID | Proposed requirement — not approved |
|---|---|
| VP-05.1 | Flexible card-based sessions. |
| VP-05.2 | Session size options: 10, 30, 50 and All. |
| VP-05.3 | Initial default session size: 30 cards. |
| VP-05.4 | Initial default practice direction: Recognition. |
| VP-05.5 | Session size measures initial practice cards, not unique words or repeated attempts. |
| VP-05.6 | Both workflows support all three approved practice directions. |
| VP-05.7 | Automatically reduce session size when insufficient eligible cards exist. |
| VP-05.8 | Prevent starting an empty session. |
| VP-05.9 | No hard daily practice limit. |
| VP-05.10 | Allow multiple sessions per day. |
| VP-05.11 | Remember direction and session size per language and workflow. |
| VP-05.12 | Reset Custom Practice filters when opening independently. |
| VP-05.13 | Display estimated practice duration. |
| VP-05.14 | Allow continuing Daily Review directly from session results when eligible cards remain. |
| VP-05.15 | Defer time-limited sessions and arbitrary custom session sizes. |

**Examples, not approved defaults:** 30 eligible entries in both directions means 60 candidate cards in Mixed. A session limited to 30 cards spans 15–30 distinct entries when sufficient cards exist. If only 31 cards are eligible and 50 are selected, plan 31 cards. Duration estimates illustrated 6–12 seconds per card, excluding repetition; no measured speed, duration guarantee or estimation algorithm has been established. Repeated attempts may exceed initial session size if VP-09 later permits them. “All” means all eligible direction-specific cards under the proposal; practical bounds and safe pagination/batching remain to be evaluated.

**Preference proposal:** Remember only direction and session size independently by language and workflow, not stale Custom Practice filters for independently opened sessions. Persistence mechanism remains open.

**Historical decision response template (not for reuse):**

```text
VP-05 decision: Option A / B / C / D (specify)
Default session size: 10 / 30 / 50 / All (or alternative)
Default practice direction: Recognition / Active Recall / Mixed Practice
Remember configuration: Yes, per language and workflow / No
Estimated duration: Include / Exclude
Additional requirements: (optional)
Refine and lock this decision, then continue to VP-06.
```

**Questions open at Checkpoint 1 (historical):** New-card admission limits, priority, opposite-direction ordering, failed-card repetition, interruption recovery, eligibility for incomplete vocabulary, and preference persistence mechanism. See the locked decisions and current open questions for their updated dispositions.

### Historical VP-10 changed proposals — SUPERSEDED

Original recommendation combined Selective Maintenance with evidence-assisted manual status management. Owner explicitly rejected the latter (“No need for status management assistance”). Only the following proposed rows changed; the other 16 rows were approved as proposed. Preserve these original rows for traceability, not implementation.

| ID | Original proposed requirement — superseded |
|---|---|
| VP-10.16 | Defer algorithm-generated status-change recommendations from the initial release. |
| VP-10.17 | Preserve existing explicit status controls and provide recall evidence that can inform manual decisions. Do not introduce a mandatory status-management step into flashcard practice. Practice-specific control placement remains a UX decision. |

### Historical VP-11 changed proposals — SUPERSEDED

Original recommendation combined Focused Rapid Recall, Exact Scope Handoff and single-level Undo. Owner selected Navigation Only, filter-only Custom Practice and no flip animations. These original rows are historical and non-normative; the 23 unchanged rows are preserved verbatim in the locked section.

| ID | Original proposed requirement — superseded |
|---|---|
| VP-11.2 | Provide a dedicated Practice workspace through the sidebar and contextual entry points from Vocabulary. |
| VP-11.6 | Support opening Custom Practice for explicitly selected Vocabulary entry IDs. |
| VP-11.7 | Support opening Custom Practice for all entries matching the current Vocabulary query, independently of pagination. |
| VP-11.8 | Display inherited scope explicitly. Additional filters narrow that scope. Allow deliberately clearing it to return to ordinary Custom Practice. An inherited search does not become an additional standalone Practice filter. |
| VP-11.9 | Independently opened Custom Practice defaults to Learning. Explicit selected-entry handoff initializes status to All; matching-query handoff preserves the source status restriction within its scope. |
| VP-11.16 | Reveal the answer through one deliberate action. Do not permit rating an unrevealed card. |
| VP-11.29 | Avoid card-flip animations, mandatory animation delays and unnecessary interaction steps. Maintain stable control positions and honor reduced-motion preferences. |

Original handoff prototypes and examples included selected IDs, all-query matches beyond pagination, an inherited search scope and special All status default. These are explicitly rejected; do not reuse them as requirements. Earlier interaction mockups showing handoff are superseded only in that respect. Existing Vocabulary bulk management remains unaffected.

### Historical VP-15 changed proposals — SUPERSEDED

The owner requested the five-table model after asking about row growth. The following original six-table requirements are retained only for traceability. The other 32 requirements were approved unchanged.

| ID | Original proposal — superseded |
|---|---|
| VP-15.5 | Adopt the proposed six-table relational practice model. |
| VP-15.18 | Persist stable session, card and attempt identities. |
| VP-15.20 | Preserve original and corrected review events with at most one effective rating per attempt. |
| VP-15.24 | Use durable idempotency records with request-intent verification and safe replay. |

The rejected sixth table was `practice_attempts`. The revised `review_events` combines rated attempt identity and rating revision history. Durable duplicate protection is not removed when temporary receipt bodies expire.

## 6. Existing TaoTale architecture and integration constraints

The supplied November 2026 project specifications form the existing design baseline, not proof of live implementation. The original MVP explicitly deferred Vocabulary Practice/SRS; this Q2 discovery is an intentional post-MVP extension, not a retroactive assertion that practice was part of the MVP. Do not expand unrelated scope.

| Existing boundary | Feature 2 implication | Reference |
|---|---|---|
| Personal, local-first, single persisted internal User; no auth/billing; loopback default | No new account, hosted service or multi-tenant architecture implied. Resolve owner server-side. | 01 §§1–2; 02 TT-001–004; 04 §1; 11 §§1,6 |
| Simplified Mandarin and Korean, extensible language catalog, English UI | Isolate review selection/history by learning language; do not hardcode Mandarin-only fields. | 01 §§1–2; 02 TT-006–007; 05 §§1–3 |
| Vocabulary identity `(user_id, language_code, normalized_word_key)` | Reuse existing vocabulary IDs and uniqueness; no duplicate entry for opposite practice direction. | 05 §§2–3; 10 §2 |
| Optional reading/reading system, user-entered meanings | No universal pinyin requirement; VP-11 requires a usable word and nonblank meaning; reading optional. VP-12 locks active-session edit/deletion behavior; exact validation and physical history retention remain open. | 05 §3; 09 §§6–7 |
| Manual reversible Learning/Acquired | VP-10 confirms fully manual status, Selective Maintenance and no practice-specific status-management assistance. Scheduler estimates do not change manual status. | 01 §1.3; 02 TT-017; 05 §3; 09 §6 |
| User-global Topics; same-language VocabularyReference joins, manual and verified auto provenance | Filter by existing associations; no morphology inference or new deck tagging system. Do not count duplicate joins as cards. | 05 §§2–3; 09 §7 |
| SolidJS + strict TypeScript + Vite + Solid Router; thin routes, feature modules; native reactive primitives | Reuse client architecture; no unrelated state framework or runtime dependency without justification. | 03 §§1–5 |
| Independent SolidJS npm UI package, Quiet Study consumer theme; no direct Kobalte or Tailwind | Generic accessible controls from public UI APIs; practice-specific domain UX belongs to TaoTale. Desktop/tablet-sized layouts, keyboard/focus/touch/zoom. | 03 §§1–2; 08 §§1–6; 09 §1; 02 TT-019,028–031 |
| Go/Gin modular monolith, pgx/v5 + sqlc, local PostgreSQL, reviewed migrations | Extend existing backend and DB; no new service, ORM or broker; FSRS-6 and preference for a validated Go library are approved, exact dependency not yet selected. | 04 §§1–4; 05 §1 |
| Design-first REST JSON `/api/v1`, OpenAPI 3.1, generated TS, UUIDs, camelCase JSON/snake_case SQL, `timestamptz` | Design and approve new practice contracts in VP-15; do not claim proposed endpoints already exist. | 04 §4; 05 §1; 10 §§1–2,7 |
| Confirmed mutations, typed failures, explicit unknown-result recovery, no silent write queue | VP-12 locks effective-rating durability and recovery semantics; exact idempotency/version mechanism remains open. | 09 §2; 10 §§1,5 |
| Durable local DB and media, paired tested backup/restore | Include new review data in migration and restore coverage. | 11 §7; 12 §§2,4–5 |
| Dashboard and unrelated AI/word-level speech/mobile features deferred | Preserve history needed for future Dashboard without implementing Dashboard or unrelated functionality. | 01 §1.4; 02 TT-013; 13 §5 |

### Feature 1 — Vocabulary Import via JSON

The owner states Feature 1 is finalized. Its exact Markdown was not available among the supplied project documents or located through the available file search. VP-16.33 explicitly requires successfully imported vocabulary to enter the normal repetition lifecycle. See Part II §11 for the binding integration behavior and the unresolved import-contract verification gate. Do not invent its JSON schema, update/merge behavior, duplicate handling, partial-success rules or batch transaction scope. Existing vocabulary identity and effective memory/history must be preserved; no practice-specific import pipeline or synthetic rating.

## 7. Current remaining implementation gates

The product choices are locked; the following are technical validation or reconciliation work, not invitations to reopen the decisions:

- Validate FSRS-6 dependency, licensing, published defaults, short-term numerical behavior, reference parity and interval calculation; pin exact version only after evidence.
- Author canonical OpenAPI 3.1 and physical reviewed SQL/sqlc queries based on Part II. Validate atomic locking, durable start identity, expired-receipt behavior, reveal, correction and external vocabulary mutations.
- Choose concrete mutation receipt retention, cleanup and supported local timezone configuration; validate DST, clock regression and backup/restore.
- Obtain Feature 1's actual finalized spec and reconcile identity, merge/conflict, validation and transaction rules; run import-to-practice acceptance.
- Validate large All sessions and real local interaction performance, accessibility and release gates. No tests were run during discovery.

## 8. Prototype inventory and limitations

Interactive prototypes were presented inline in the discovery conversation. They are not shipped application code and this checkpoint preserves their intended concepts rather than executable copies.

| Decision | Prototype | What to retain / what is not binding |
|---|---|---|
| VP-01 | Learning loop, illustrative retention charts and future Dashboard | Product direction and measurable progress principles; sample data, strength scores and chart metrics unapproved. |
| VP-02 | Daily Review / Custom Practice landing page and configurable session preview | Two workflows and shared practice locked; VP-05 now locks session sizes; specific layout and sample counts remain illustrative. |
| VP-03 | Five Chinese sample cards with direction switch, reveal, ratings and independent progress | Independent memory directions locked; VP-06 locks labels/semantics and VP-08 locks best-effort spacing; sample schedule values and exact card layout not binding. |
| VP-04 | Progressive filter prototype (12 vocabulary entries) | Superseded by owner's Essential Filters choice; do not implement the rejected advanced filters. |
| VP-04 revised | Compact status, Topics, Library and previous-failures controls | Four filter categories locked. Example threshold dropdown 0–4 and Recognition-only sample counts not binding. |
| VP-05 | Session configuration prototype and revised 10/30/50/100/All controls | Revised sizes, defaults and preferences locked. Old estimate and warning concepts excluded. Counts/layout illustrative; no real session created. |
| VP-06 | Six sample Chinese flashcards, direction switch, reveal and four ratings, example results | Rating semantics and reveal-before-rating locked; VP-11 now locks core flashcard interaction, auto-advance and keyboard; detailed results layout remains open. No real history or schedule updated. |
| VP-07 | Forgetting-curve/retention simulator, memory-state examples, architecture concept and rating interval toggle | FSRS-6 candidate, 90% fixed and hidden intervals locked; curves illustrative, not full scheduler; architecture diagrams do not approve exact services, tables or APIs. |
| VP-08 | Daily Review admission simulator, priority comparison, Mixed distribution and spacing, completion/backlog concepts | Approved policies are in VP-08; simulator assumes one rated attempt per selected card and no immediate re-due. No actual FSRS execution or retry behavior; example counts, timelines and presentation not binding. |
| VP-09 | Repetition workload simulator, interactive queue/flashcards, failure threshold, metrics examples | Bounded Again-only policy and initial-failure threshold locked. Sample counts and queue implementation illustrative, not a validated FSRS integration. |
| VP-10 | Eligibility simulator, status transition demo, maintenance examples | Selective Maintenance locked. Earlier evidence-assisted status management prototype rejected; no status assistance/controls in Practice. Sample schedules and long-term collection growth illustrative. |
| VP-11 | Practice home/configuration and scope-handoff demo; Rapid Recall keyboard/queue/Undo demo; responsive mockups; refined filter-only setup and immediate reveal demo | Focused interaction, shortcuts, Undo and filter-only scope locked. Earlier handoff UI rejected. Demonstrations use local sample data, not production SolidJS components, persisted reviews, validated FSRS, or tested accessibility. Exact layout and performance measurements not binding. |
| VP-12 | Lifecycle state diagram, Save & Exit / End dialog and resume flow; rating-recovery simulator (success, confirmed failure, lost response with/without commit, refresh, final Undo); partial results example | Persistent Resumable Sessions and all 30 requirements locked. Sample counts, visual layout and simulator controls illustrative; no actual persistence, FSRS calculation, concurrency, crash recovery or browser validation. Technical mechanism and exact state representation remain open. |

| VP-13 | Actionable results prototype, completed/partial/no-rating variants | Primary first recall, recovery, final recall, difficult-card classification and actions locked; examples/layout illustrative. |
| VP-14 | Future Dashboard and coverage/workload prototype | Statistical definitions locked; future Dashboard layout and sample numbers not binding. |
| VP-15 | Architecture/data diagram, transaction simulator and row-growth simulator | Transaction model approved; six-table diagram superseded by five-table model, bounded receipts; no FSRS or DB tests. |
| VP-16 | Invariant simulator, priorities, readiness checklist | Expected results only; release evidence must come from executed tests. |

## 9. Final handoff

All discovery decisions VP-01–16 are approved. The original Checkpoint 3 and earlier files remain unchanged. Part II is the consolidated implementation design; exact unapproved wire/DDL details are marked candidates and must be verified before sign-off. No new product requirements should be inferred from examples. The Feature 1 contract remains a dependency, not an excuse to omit the approved batch-import-to-repetition behavior.

## Part II — Consolidated implementation specification

### 1. Implementation authority, scope and release gates

This part translates the locked register into a practical implementation design. The VP requirements in Part I are normative. Where exact schema columns, code layout, algorithms for queue tie-breaking, DTO fields, HTTP error names or performance methodology were not explicitly approved, the concrete designs below are **implementation candidates** to validate, not new product policy. Resolve contradictions against Part I; request owner approval if a resolution changes product behavior. No claims of current code, executed tests, or FSRS parity are made.

**Goal:** rapid vocabulary recall and adaptive retention as part of a reading-first application. One learning language per session, two independent card directions per existing vocabulary identity, same experience for both practice workflows, no additional vocabulary deck management. Learning/Acquired remains manually controlled in Vocabulary/Reader. Reuse the local one-owner application. No authentication, remote synchronization, cloud scheduler, new infrastructure, Dashboard UI, AI assessment, word-level audio, automatic promotion, gamification, or phone-specific UX in this feature.

**Prerequisites:** inspect actual existing migrations, Vocabulary domain mutations and Feature 1's finalized import contract; validate FSRS-6 candidate before pinning it; lock physical SQL and OpenAPI contract before generating application code. These gates prevent unconditional implementation sign-off, not completion of product discovery.

### 2. Domain vocabulary and invariants (VP-02–10, 12, 15)

| Term | Definition |
|---|---|
| Vocabulary entry | Existing owned, language-scoped word/phrase identified by stable UUID. |
| Logical card | `(vocabularyEntryId, direction)` where direction is Recognition or Active Recall. Exists conceptually even before its first rating. |
| Memory state | Lazily persisted, independent algorithm-specific state of one direction with next due instant and version identity. Missing state means no effective rating history. |
| Session | Durable one-language configuration and fixed initial card selection; may include repeat attempts. |
| Session card | One logical card in that fixed selection, including exclusion, coverage and repeat state. |
| Attempt | One independent recall opportunity with stable UUID, direction and initial/first retry/second retry classification. Reveal alone does not count as review. |
| Review event | One rated attempt with immutable original rating, auditable corrections and at most one currently effective rating. No separate attempts table. |
| Introduction | First effective rating of a direction across both workflows. Not selection, reveal, import, or first successful recall. |
| Due card | Previously practiced usable current card with `dueAt <= now`. |
| Never-rated card | Direction with no effective review; may have audit-only history following Undo. |
| Effective history | Only currently effective assessments, in chronological order; excludes reversed/superseded rating revisions. |

Direction and rating enums (illustrative wire names): `RECOGNITION`, `ACTIVE_RECALL`; session direction additionally `MIXED`; `AGAIN`, `HARD`, `GOOD`, `EASY`. Again = only failure, others = success. Essential independently recalled answer suffices; rating remains manual. The backend must not infer correctness from timing, typed input, status or model estimates.

### 3. Workspace and UX contract (VP-02, 04–06, 11–13)

| View/state | Functional contract |
|---|---|
| Practice landing | Sidebar and Vocabulary navigation-only entry; active language; due/eligible-new counts and quick Daily Review start. Direction/size configurable on landing. Distinguish no usable vocabulary, no eligible cards, loading and read failure. |
| Custom setup | Status Learning by default; optional multi-Topics, multi-Library items, positive integer minimum previous failures (blank off). No text search, explicit selected words/groups or inherited Vocabulary filters. Show matching entries, eligible cards and actual planned size. |
| Configuration | Sizes 10/30/50/100/All, default 30; default Recognition. Remember size and direction independently by language and workflow; independently opened Custom resets filters. No duration estimate or large-session warning. |
| Unfinished session | Show language, workflow, original initial size, rated initial progress, pending retries; Resume or permanently End before another session starts. No expiry. |
| Focused practice | Hide unrelated navigation and language switching. Stable control placement, current direction, initial progress, retry indication, visible End Session. Prompt word for Recognition; saved meaning for Active Recall. No reading or answer-bearing details until reveal. |
| Reveal | One deliberate action, immediate content transition with no flip or enforced delay. Display corresponding answer and optional reading. Four ratings in fixed order; no interval prediction, scores or status-management controls. |
| Rating pending | Disable duplicate/conflicting actions; preserve revealed content. Advance only after authoritative confirmation; no additional Next action. |
| Confirmed failure | Keep revealed attempt and provide explicit retry. |
| Unknown result | Preserve original immutable mutation intent; recover before another conflicting mutation. Never falsely advance or silently queue offline writes. |
| End dialog | Save & Exit (resume later); End Session & View Results (terminal early end); Continue Practice. Reconcile pending mutation before ending. |
| Results | Automatically open after natural completion or confirmed manual end. Outcome, language, workflow, direction, initial progress, first-recall metrics, repetition outcomes and difficult list. Undo only within approved window. |

Keyboard: scoped Space reveals; 1–4 rate Again/Hard/Good/Easy; U Undo. Space after reveal on the practice surface does not rate. Native focused-control activation remains accessible. Suppress shortcuts during IME composition, repeated key events, selection, editing and unrelated overlays. Preserve focus visibility, Tab/Shift+Tab, accessible names, announcements and reduced motion. Use existing npm UI package public APIs; no Tailwind or direct Kobalte imports. Maintain readable language-appropriate typography in desktop/tablet, light/dark and 200% zoom contexts. Design system owns generic primitives; application owns the practice interaction and state.

### 4. Selection, admission and ordering (VP-03–05, 08, 10–12)

Authoritative selection is server-side. Use one consistent `now` and owner/language scope for the query and initial ordering. A usable word and nonblank meaning are required; reading is optional. Reuse existing domain validators and normalization, do not invent translations or edit the entry. Topic and Library filters OR within each group, AND between groups; empty optional group unrestricted. Failure threshold filters per direction by the number of **effective initial Again** ratings; not retry failures. Deduplicate entries and card directions before counting. For Mixed, matching-entry count is distinct entries and card count is eligible directions.

| Condition | Daily Review Learning | Daily Review Acquired | Custom Practice |
|---|---|---|---|
| Never rated | Within automatic remaining allowance | Excluded from automatic introduction | If matching filters |
| Previously practiced, due | Included | Included | If matching filters |
| Previously practiced, future due | Excluded | Excluded | If matching filters |
| Invalid word/meaning or wrong language | Excluded | Excluded | Excluded |

Daily allowance = `max(0, 10 - firstEffectiveIntroductionsTodayForLanguage)` across workflows/directions. Custom may exceed 10; all its first ratings count. Scope by local calendar date; unused allowance does not carry. Selection of new Daily cards is capped at remaining allowance and actual initial capacity; only ratings consume it. Use existing session on recovery; no reselection. One unfinished session prevents ordinary competing admission. Record actual first-effective-review day when a session crosses midnight. A newly started session reflects current counts after prior effective ratings and corrections.

Selection pipeline:

```text
resolve owner and supported language
read usable vocabulary with current manual status and references
expand into logical directions requested (Mixed = both)
join current independent memory state and effective initial-failure counts
apply workflow eligibility and optional Custom filters
rank due cards first: retrievability ASC, due instant ASC, stable identity ASC
Daily: fill remaining initial slots with eligible new Learning directions,
       oldest vocabulary creation time then stable identity, limited by allowance
Custom: due -> new (oldest first) -> future (lowest retrievability first)
apply requested initial size (All = all eligible under current policy)
apply best-effort initial Mixed spacing without dropping selected cards
persist fixed ordered selection and actual initial size, or reject empty start
```

Preview is advisory: start recomputes and validates against current authoritative data. For deterministic Mixed ordering, a candidate is a stable priority walk selecting the first permissible card that achieves three intervening initial cards of separation when possible, then best-effort fallback. Verify spacing and no loss of selected scope; exact ordering/tie implementation is a technical candidate, not a guaranteed globally optimal permutation. Interleaving repetitions subsequently respects the stricter VP-09 repeat spacing rules. No mandatory direction ratio.

### 5. FSRS adapter and time policy (VP-07–09, 14, 15)

| Setting | Approved policy / gate |
|---|---|
| Model | FSRS-6 initial candidate; validated existing Go dependency preferred. Candidate: `open-spaced-repetition/go-fsrs/v4`; exact module/tag and license to verify. |
| Retention | Fixed 0.90; published FSRS-6 default parameter set; no user setting or optimization. |
| Memory updates | Every effective rated attempt, including early Custom and short-term repeats, in original attempt order; no cross-direction transfer. |
| Short-term | Enable and validate reference behavior. No scheduler-generated learning/relearning queue or steps. |
| Interval | Deterministic whole-day future interval, 1–36,500 days, reference-validation gate; fuzz disabled. |
| Persistence | Algorithm version, parameter-set identity, scheduling policy version, effective timestamps and enough before/after state/history to reconstruct. |
| Time | UTC instants in `timestamptz`; distinct local IANA timezone calendar for daily allowance and reporting. |

Adapter responsibilities (Go signatures illustrative):

```go
type Scheduler interface {
    Review(before *MemoryState, rating Rating, at time.Time) (ScheduleResult, error)
    Retrievability(state MemoryState, at time.Time) (float64, error)
}
```

The adapter validates rating, chronology, finite numerical input/output, positive valid stability/difficulty as required by reference implementation, interval and version compatibility. `before == nil` means first effective review. Do not pass negative elapsed time after clock rollback; report a recoverable clock/state error. Capture one server-authoritative original recall/rating instant per attempt; a corrected assessment uses that original instant, not the correction timestamp. Keep revision audit time separately. Reference validation must establish elapsed-day truncation (proposed whole elapsed 24-hour periods), short-term behavior, interval rounding and due-time construction. Do not substitute a calendar-day difference for a model elapsed-duration input or for the 24-hour VP-14 eligibility check. Persist local introduction date and timezone basis for historical reproducibility. Day reset uses local midnight (DST-aware), not a fixed UTC offset or rolling 24 hours. Exact installation timezone selection and timezone-change handling are implementation details to verify; do not retroactively reinterpret recorded introduction days. If FSRS-6 parity fails, block release and resolve explicitly rather than silently changing algorithm or intervals.

### 6. Repetition engine (VP-09, 11–12)

Initial size `N` is immutable; maximum `N` extra rated attempts per session and two per logical card. Initial attempts plus effective retries cannot exceed `2N`. Only Again creates retry demand; Hard/Good/Easy stop that card's repeat cycle. Same entry opposite direction is not valid spacing. Track chronological rated-attempt sequence and last exposure to each vocabulary entry. Opposite-direction exposure resets its gap. Aim for at least three intervening rated cards of other entries; if necessary, permit at least one; if none, defer without timers or synthetic attempts. First retries interleave with initial work and take precedence over second retries when feasible; second retries require all initial cards rated. Do not increase original selection or introduce cards during a session. Maintain pending/deferred/exhausted states without treating unperformed attempts as failures.

Candidate deterministic dispatcher (implementation details subject to fixture verification):

```text
remove invalidated remaining attempts per VP-12.28; do not backfill
if no remaining repetition budget, do not dispatch more retries
consider pending first retries in stable queue order, then second retries
  (second only if all initial cards rated)
prefer an eligible retry with target spacing of 3; otherwise take next initial card
if no initial work or fully spaced eligible retry, consider minimum-spacing fallback
if none eligible, mark remaining nonperformable retry demand deferred
if no more work can/should be performed:
  COMPLETED if all original initial cards rated, otherwise ENDED_EARLY
```

Prefer first retries over second when feasible even in fallback; use explicit fixtures to prevent starvation, immediate same-entry repetitions or ordering changes after reload. If initial coverage is impossible because a card was excluded, do not relax VP-09.8 for second retries; terminate as Ended Early once allowable work is exhausted. No separate correction phase or retry settings. Again at final allowed attempt is unresolved; preserve FSRS result, no forced extra scheduling, reset or status change.

### 7. Session state machine and mutation semantics (VP-11–12, 15)

Persist `ACTIVE`, `INTERRUPTED`, `COMPLETED`, `ENDED_EARLY` as logical states (physical labels candidate). A browser disappearing cannot be relied on to persist an interrupt; any durable unfinished state is recoverable. Pending/error/unknown are client substates, not new terminal statuses. On recovery use authoritative persisted state, not a blind client cursor. Current attempt identity and phase (`PROMPT`/`REVEALED`), session version, controller authority, queue order and Undo eligibility must survive restart.

| From | Operation | To / effect |
|---|---|---|
| Setup | Start confirmed, nonempty, no unfinished session | Active, fixed selection and current prompt |
| Active prompt | Reveal | Active revealed, preceding Undo window durably closed |
| Active revealed | Rate confirmed | Next prompt, or natural terminal results; latest rating Undo window opens where eligible |
| Active | Save & Exit | Interrupted, same current attempt and queue |
| Active/Interrupted | Refresh/close/restart | Durable state unchanged or recoverable interrupted presentation |
| Interrupted | Resume | Active, original state; no new selection |
| Active/Interrupted | End confirmed | Ended Early, all effective history retained |
| Active before next reveal / eligible immediate final results | Undo confirmed | Restore preceding revealed attempt; terminal completion may reopen |
| Terminal results | Leave results or start another session | Close final Undo window; never reopen on history visit |
| Unfinished | Takeover confirmed | New controller fences previous one; reconcile prior uncertain mutation |

Browser Back and in-app navigation follow the explicit lifecycle. No assumption that tab-close handlers reliably execute. Explicit results exit is durable; reload of immediate results restores still-eligible Undo. New session admission closes prior final-results Undo atomically so reopening cannot create two unfinished sessions. Explicit early end is permanent; do not expose a correction path that silently reopens manually terminated unfinished work. Where final-rating correction of early-ended results is ambiguous, preserve VP-11/12 eligibility conditions and require product clarification before enabling a behavior that would conflict with permanent End. Do not reopen expired windows. Theme and optional reading changes do not reset attempt state.

### 8. Persistence model — five new primary tables (VP-15, owner revision)

Use local PostgreSQL, UUIDs, reviewed forward migrations, `pgx/v5`, sqlc, snake_case SQL. No separate `practice_attempts` table and no separate Dashboard database. Below is a logical schema with candidate column names; actual DDL and indexes must be reviewed, not generated blindly. Existing vocabulary identity remains authoritative. Any additive content-revision field is an implementation detail and must not affect ordinary vocabulary uniqueness/status semantics.

| Table | Candidate fields | Important invariants |
|---|---|---|
| `practice_cards` | `id`, `vocabulary_entry_id`, owner/language (direct or reachable), `direction`, `stability`, `difficulty`, `last_review_at`, `due_at`, algorithm/parameter/policy identity, memory version | Unique `(vocabulary_entry_id,direction)`; valid current vocabulary association; created only on first effective rating; remove if Undo restores never-rated state; no persisted memory for unseen directions. |
| `practice_sessions` | stable `id`, owner, `language_code`, workflow, direction config, requested size, filter snapshot, actual `initial_size`, status, version, controller token/generation, current attempt ID/card/phase, next sequence, queue/counters, Undo checkpoint/window, created/ended timestamps | Partial unique unfinished index by owner; monotonic mutation version never rolled back by Undo; one open correction window; config/initial size fixed. Start identity remains durable after completion. |
| `practice_session_cards` | session ID, stable logical vocabulary UUID (historical), direction, initial ordinal, current content identity/snapshot, first/latest effective rating reference or derived state, retry state/count, last exposure sequence, exclusion reason | Unique `(session_id,vocabulary_identity,direction)` and ordinal. Retain original scope and separate excluded/unrated counts; do not require a current practice_cards row. |
| `review_events` | stable attempt UUID PK, session/card identity, order and attempt kind, language/direction, historical content snapshot, original recall time/local day, previous effective review time and due time, due-at-review flag or equivalent context, introduction context, original rating, current effective rating nullable, ordered correction revisions, before/after memory state and version identity | One row per ever-rated attempt; at most one effective rating, no replacement attempt on correction. Preserve original rating and every correction with timestamps and mutation lineage. Retain on vocabulary deletion. Reveal alone creates no review. Effective statistics only. |
| `practice_mutations` | owner, idempotency key, operation, target, canonical intent hash, outcome/response reference, created/expiry timestamps | Temporary receipt, unique scoped key, bounded retention; same key+intent safe replay; same key+different intent conflict. Durable domain constraints and version fences remain after cleanup. |

Historical session card and review rows keep the immutable vocabulary identity value even when the current vocabulary FK is absent (candidate: nullable live FK plus non-null historical UUID, or historical UUID without live FK). Avoid cascade deletion of history; use explicit service transaction to remove live scheduling state and invalidate outstanding attempts. Never reattach historical deleted-entry reviews to a newly created word with a different UUID. Snapshot word, meaning and optional reading as presented for rated attempts; do not unnecessarily duplicate notes/Topics/audio. Keep durable current attempt ID/phase in `practice_sessions` before first rating. A revoked event remains for audit with `effective_rating = NULL`; original rating and revision list are preserved. Candidate correction list is validated append-only JSONB inside the combined row; maintain effective scalar columns for indexed queries. This is not full event sourcing.

Logical relationships:

```text
vocabulary_entries 1 --- 0..2 practice_cards (live memory only)
practice_sessions 1 --- N practice_session_cards (selected logical directions)
practice_session_cards 1 --- 0..N review_events (ever-rated attempts)
practice_sessions 1 --- 0..N practice_mutations (bounded receipts; start may target client-issued session ID)
```

Suggested indexes: current memory owner/language/due; unique vocabulary+direction; session owner/status partial uniqueness; session card ordinal and retry state; review effective history by owner/language/time, logical card/direction/time, session/card and attempt order; effective initial Again counts; introduction dates; temporary receipt expiry. Use set-based selection/count queries, inspect query plans and measure before adding denormalized projections. Avoid duplicated competing statistical authorities. Index names and exact columns remain SQL design candidates.

**Row growth:** Adding/importing a genuinely new vocabulary entry creates one existing-domain vocabulary row plus any ordinary associations. No practice rows at creation/import, and no synthetic reviews. One first effective rating creates one live memory state if missing and one combined review event; a session contributes one session row plus one session-card row per selected logical card. Subsequent independent attempts create one combined event each; corrections update existing attempt's audit list rather than introduce another independent test. Receipts grow only within their configured retention window; durable review/session identity remains. No hidden cap on All sessions.

### 9. Atomic updates, Undo and expired receipt recovery (VP-12, 15)

Use one short PostgreSQL transaction for each accepted mutation, including rating, correction, session creation and related vocabulary invalidations. No external calls in a transaction. Keep locking order consistent across Practice and Vocabulary/import mutations; select owner/session coordination row or equivalent lock, session and affected vocabulary/memory rows in deterministic order. A stale version/invalid controller/content conflict returns typed error and authoritative recovery path, never silently overwrites.

Rating transaction (candidate sequence):

1. Resolve owner, validate request and receipt intent; replay a known matching result without mutation (return current-state reconciliation information as necessary, not stale next-card state as current truth).
2. Acquire coordination locks; verify session ID, unfinished state, expected version, controller fence, current attempt identity and revealed phase; validate live vocabulary content revision. Recheck existing attempt/effective event to prevent duplicate application.
3. Capture original effective instant (reuse it on re-rating an undone attempt), prior memory/previous review and due context. Calculate validated FSRS output. No client-provided schedule or rating timestamp as authority.
4. Create/update combined review row and lazy memory state. If first effective rating, record introduction day; calculate effective queue/progress/retry/failure accounting. Persist pre-rating Undo checkpoint or equivalent bounded delta.
5. Advance to next prompt or terminal result, update version, persist receipt and commit together. Return confirmed next state. On any failure roll back all writes. A lost response after commit is unknown, not failed.

Undo restores the prior memory or removes newly created memory if now never-rated, marks effective review null with audit revision, restores queue/progress and introduction/retry effects, and reopens the same revealed attempt with original time. Increment session version; **never restore version or controller token from the checkpoint**. Correction then appends revised rating to same event. Do not replay the entire historical collection or overwrite unrelated later metadata edits. Revalidate current vocabulary revision/deletion and eligibility before restoration/re-rating; do not resurrect deleted words or stale queue cards. If an external edit invalidates the correction target, conflict safely and reconcile per VP-12 without altering confirmed history; the exact conflict UI requires fixture validation and owner review if behavior would restrict an approved Undo window. Undo checkpoint stores only affected state and queue delta, not a second copy of all historical events. Store version/sequence independently from learning counters.

**Bounded mutation retention is not the correctness mechanism.** Keep a unique durable session start ID (candidate: client-generated UUID persisted with the session) so a delayed start cannot create a fresh session after original completion and receipt expiry. All subsequent writes have immutable target identity and expected monotonic version/controller epoch. Every successful write consumes the version; reject stale replays even after Undo or takeover. Stable attempt UUID and effective-event constraint additionally protect rating; re-rating is a new deliberate mutation at current version for same attempt, not replay of old rating. Durable start identity and version fences protect non-rating operations as well. Same-key retries within receipt retention return original outcome; after expiry, use authoritative session/attempt identity and version to report already applied, stale or unresolved. Never simply treat an expired receipt as permission to repeat a write; no exactly-once delivery claim. Do not purge identities still needed for deduplication. Candidate retention duration/cleanup budget must be selected and tested; unresolved outcomes reconcile even beyond receipt retention. For an uncertain start, recover by original durable session ID; for uncertain rate/Undo/end/reveal/takeover, reconcile through same key/intent and authoritative state/identity. Browser persists only minimal original unresolved request intent before submission, not an automatic offline queue. If intent is lost (storage failure), authoritative recovery and fencing must prevent blind repeats.

### 10. REST contract and client integration (VP-15.29–31)

Extend existing `/api/v1`, REST JSON, OpenAPI 3.1, generated TypeScript, owner resolved server-side, camelCase JSON, UUIDs, UTC ISO timestamps, sanitized typed errors and `X-Request-Id`. No endpoint accepts caller-selected owner. Follow existing same-origin/loopback security policy. Route and DTO names below are the approved operation inventory with illustrative field names; canonical YAML and SQL remain implementation deliverables.

| Method / relative path `/practice` | Request / response semantics |
|---|---|
| GET `/summary` | Language, direction; returns due and eligible new counts, remaining allowance, usable/matching conditions, unfinished session context if applicable. |
| POST `/preview` | Read-only Custom configuration; returns distinct entry/card counts and actual planned initial size. No session or write. |
| POST `/sessions` | Durable start ID + config; atomic admission and fixed selection; return current state. |
| GET `/sessions/current` | Unfinished session across languages for current owner, or none. Does not transfer mutation authority by itself. |
| GET `/sessions/:id` | Authoritative state and recovery context; read-only. |
| POST `/sessions/:id/reveal` | Attempt ID and version/controller; durable phase and prior Undo closure; return revealed state. |
| POST `/sessions/:id/rate` | Attempt ID, rating, version/controller; atomic accepted review and next state/results. |
| POST `/sessions/:id/undo` | Target latest attempt and version/controller; restore prior revealed attempt. |
| POST `/sessions/:id/pause` | Preserve durable unfinished state. |
| POST `/sessions/:id/resume` | Resume same session configuration and queue. |
| POST `/sessions/:id/end` | Confirm manual termination; preserve reviews, return partial result state. |
| POST `/sessions/:id/takeover` | Explicit transfer, conditional version and controller epoch; prevent old controller writes. |
| POST `/sessions/:id/close-results` | Close immediate final-rating Undo eligibility. |
| GET `/sessions/:id/results` | Confirmed aggregate effective results and difficult-card rows; paginate/batch complete list without truncation. |

All state-changing requests carry `Idempotency-Key`, except read-only preview is not a mutation. Session mutations use `expectedVersion` and `controllerToken` (opaque authority, not authentication). Start uses client-issued durable session UUID and initial admission validation. Takeover uses explicit conditional operation and newly issued controller token, not an assumption that the old token must be known. Illustrative rate:

```http
POST /api/v1/practice/sessions/{sessionId}/rate
Idempotency-Key: <uuid>
Content-Type: application/json
```

```json
{
  "attemptId": "<uuid>",
  "rating": "GOOD",
  "expectedVersion": 17,
  "controllerToken": "<uuid>"
}
```

Response sketch (illustrative, not exact OpenAPI):

```json
{
  "sessionId": "<uuid>",
  "version": 18,
  "status": "ACTIVE",
  "languageCode": "zh-CN",
  "workflow": "DAILY_REVIEW",
  "direction": "RECOGNITION",
  "progress": {"initialSize": 30, "ratedInitial": 13, "pendingRetries": 2, "ratedRetries": 1, "excludedInitial": 0},
  "currentAttempt": {"id": "<uuid>", "direction": "RECOGNITION", "kind": "INITIAL", "phase": "PROMPT", "prompt": "贵族"},
  "undoAvailable": true
}
```

Return next card state with confirmed rating, not redundant per-card fetch. Preload necessary answer content for rapid interaction, keep it hidden until deliberate reveal; server confirms durable reveal/Undo boundary and rating preconditions. Do not enforce animation or wait beyond required confirmation. Candidate response preloading and local reveal presentation must be tested for crash-safe Undo, accessible UI and approved speed targets. Keep content in bounded batches for All and avoid huge mutation payloads; do not change existing body limits silently. Revalidate selection preview on start. Session read/recovery may retry; mutation retries use same intent, never automatic offline queue.

| Candidate typed error | Suggested status / handling |
|---|---|
| `VALIDATION_ERROR`, unsupported direction/rating/filter/language | 400; field-level correction, preserve setup |
| `SESSION_NOT_FOUND` | 404; reload Practice landing |
| `NO_ELIGIBLE_CARDS`, `SESSION_ALREADY_EXISTS` | 409; refresh counts or resume/end existing session |
| `VERSION_CONFLICT`, `CONTROLLER_CONFLICT`, `ATTEMPT_CONFLICT` | 409; reconcile authoritative state; old tab read-only until explicit takeover |
| `REVEAL_REQUIRED`, `UNDO_NOT_AVAILABLE`, `INVALID_SESSION_STATE` | 409; restore permitted controls |
| `VOCABULARY_CHANGED` | 409; reconcile exclusions, no rating on stale content |
| `IDEMPOTENCY_KEY_REUSED` | 409; do not change original intent |
| `MUTATION_OUTCOME_UNCERTAIN` (client classification if no response) | Preserve exact request; recover before conflicting writes |
| `SERVICE_NOT_READY` / database unavailable | 503; no fake success; allow safe reads/recovery |
| Internal scheduling/clock validation error | Sanitized typed recoverable error; no partial update or model fallback |

Exact enum/HTTP mappings belong to canonical OpenAPI. No SQL, content snapshots, raw errors or secret data in logs. Preserve request IDs and metadata-only diagnostics.

Candidate implementation layout (align with existing 03/04, not an approved package tree): `backend/internal/practice` with pure selection/repetition/statistics functions, FSRS adapter, transactional service, sqlc queries and Gin handlers; `frontend/src/features/practice` with typed API, setup, focused session, results, recovery, client-local preference adapter; thin `routes/practice` composition. Keep generic controls in existing external UI library and avoid new global state framework. Route paths may be `/practice`, `/practice/session/:id`, `/practice/session/:id/results`; exact router syntax is a candidate. Use generated API DTOs, not database models, in frontend.

### 11. Vocabulary and JSON batch import integration (VP-10, 12, 15, 16.33)

**Binding owner requirement: every successfully imported vocabulary entry participates in the same repetition cycle as ordinary vocabulary.** No import-only vocabulary silo, special deck, enrollment button, post-import scheduling job, artificial review, or reset of existing memory. A committed imported word becomes a normal candidate for both independent directions through the existing Vocabulary identity and status rules. The first actual rating lazily creates that direction's FSRS memory state. The next due time is calculated normally and future due maintenance applies regardless of Learning/Acquired. Import itself neither consumes daily introduction capacity nor counts as practice activity.

| Event | Required practice effect |
|---|---|
| JSON import creates usable new Learning entry | Both directions become never-rated logical candidates in its language; Daily introduction subject to 10/day shared allowance and priority; matching Custom available immediately for a new session. |
| JSON import creates usable new Acquired entry | Neither never-rated direction automatically introduced; both eligible through matching Custom; once rated, normal due maintenance. |
| JSON import creates entry missing usable word or meaning (if Feature 1 permits) | Exclude until corrected; optional missing reading alone does not exclude. |
| JSON import links/merges an existing identity (if permitted) | Preserve existing memory, due dates, effective history, failure counts and first introduction evidence; no duplicate cards. |
| Import changes saved word/meaning of existing entry (if permitted) | Same as ordinary content edit: invalidate affected outstanding attempts, preserve effective historical evidence and memory history; no backfill. |
| Import changes notes, reading, references, Topics or status (if permitted) | Same ordinary mutation rules; existing selected cards stay unless word/meaning invalidated or entry deleted. Respect Feature 1 status-preservation rules once verified. |
| Failed/rejected/uncommitted batch entries | No new eligible practice data or synthetic history; existing data unchanged to extent prescribed by Feature 1 transaction contract. |
| Import while session is active/interrupted | Do not append new initial cards, reorder existing scope, reset retry budgets or change original size. Include newly imported words on subsequent selection. |
| Delete vocabulary | Remove live scheduling eligibility; invalidate remaining attempts; preserve historical review and session evidence. |
| Recreate deleted word with new UUID | Treat as a new entry; never attach deleted entry's memory based solely on matching spelling. |

Example (illustrative): import 100 valid new Chinese Learning words. There are 200 new logical direction candidates in Mixed, zero new persisted FSRS states, zero reviews and zero introductions at import commit. If no other new introductions occurred today, Daily Review may introduce up to 10 directions in total across those words **and other eligible new vocabulary**, after due reviews. If Custom Practice rates 30 new directions, all 30 receive ordinary FSRS scheduling and today's automatic remaining allowance becomes zero. Next day the allowance resets; previously practiced directions are eligible whenever due. No fixed quota for imported words and no automatic immediate insertion into a session.

Implementation: selection queries read the canonical committed Vocabulary tables, not a manually enrolled `practice_cards` collection. Refresh Practice summaries/previews after confirmed vocabulary or import mutation; Start revalidates even if the browser holds stale counts. Use shared domain mutation and content revision validation (transactional with import changes where applicable). Apply actual Feature 1 identity/dedup/merge rules and owner/language validation; do not create a second importer or assume its batch is wholly atomic or partially successful without the source. Preserve manual status controls and existing contract. Successful existing-entry metadata operations cannot accidentally overwrite current memory with default state.

**Unresolved integration gate:** the finalized Feature 1 JSON schema and conflict/duplicate/validation/transaction contract was not supplied or located. This specification defines the required *practice-side outcome*, not the import wire format or Feature 1's independent policies. Before implementation sign-off, obtain the finalized document, inspect real import service/migrations, verify whether updates are permitted, and map accepted operations to the table above. If a conflict with the approved product decisions appears, seek owner approval rather than changing either feature silently. Acceptance case AT-24 below is mandatory.

### 12. Results and statistical definitions (VP-09, 13–14)

Let `N` = original initial size, `I` = number of initial cards with an effective rating, `F` = count of effective initial Again, `S = I - F`, `R` = initially failed cards with subsequent effective successful rating in this session, `L` = initial cards whose latest effective rating succeeds, `X` = effective rated extra attempts. Define initial untested as never effectively rated and not excluded; excluded initial count for progress denominator decomposition is initially unrated excluded cards. A previously rated card whose later retry was excluded keeps its initial rating; report retry exclusions separately, not twice in initial totals.

| Metric | Formula / behavior |
|---|---|
| Initial progress | `I / N`; retain original size even if excluded. |
| First-attempt success | `S / I`; primary result. |
| First-attempt failure | `F / I`. |
| Initial rating distribution | Count and percentage per Again/Hard/Good/Easy, denominator `I`. |
| Short-term recovery | `R / F`; N/A when no initially failed cards. |
| Final recall success | `L / I`; different from delayed retention. |
| Repetition workload | `X`; total effective attempts `I + X`. |
| Untested and excluded | Separate counts, never classified as failed. |
| Difficult-card rank | Unresolved latest Again, then recovered initially Again, then initially Hard; descending effective Again count then Hard count, stable direction-specific identity last. |

Display all percentages with explicit sample count; N/A on zero denominator. Suggested display rounding: one decimal when needed, consistent across views. Show up to five difficult cards initially and allow expanding entire list; include saved historical word/meaning/optional reading, direction, outcome and count where appropriate. Keep initial ratings unchanged by successful retries. Undo reversals and corrections immediately update effective aggregates. Partial session results count actual effective attempts; unfinished sessions contribute to history too. Natural completion is not equivalent to 100% success. No new session for an explicit difficult-card ID list. Continue Daily Review recomputes eligibility and closes final correction window on confirmed new session creation. Back to Practice and ordinary Custom setup remain available.

Example: N=30, I=18, initial Again=4, S=14, R=2, L=16, X=4. First recall=77.8%, failed=22.2%, recovery=50%, final recall=88.9%, total attempts=22; remaining 12 are untested/excluded, not failures. For I=0, all recall percentages N/A (even though raw counts are zero).

Longitudinal metric basis: group by owner/language, direction or combined, reporting interval using persisted event time and a consistent timezone convention. Combined rate = sum of successes / sum of eligible attempts, never average of percentages. Use effective history only. Preserve historical entry identities even after deletion; current coverage uses only currently usable vocabulary. Review events must retain pre-review context, not reconstruct historic eligibility from today's due date or status.

| Metric | Eligible evidence |
|---|---|
| Scheduled delayed recall | Effective initial attempt; previous effective review exists; prior due instant <= original attempt instant; elapsed duration >=24 hours. Count successful/eligible. Include qualifying Custom; no short-term retries or new directions. |
| New-card recall | First effective review of a direction; separate from delayed retention. |
| Early recall | Previously practiced, prior due time after attempt; separate cohort. |
| Short-interval recall | Elapsed duration <24 hours; distinct evidence. Cohorts may overlap (e.g. early and short); do not sum as disjoint unless explicitly partitioned. |
| Interval distribution | Preserve exact elapsed duration for future grouping; sample counts per bin. |
| Initial success trend | Effective successful initial attempts / all effective initial attempts in range. |
| Activity | Initial attempts, all effective attempts, distinct logical cards, sessions/outcomes and days with effective reviews; count session outcomes with explicit time basis, not duplicated per attempt. |
| Vocabulary coverage | Count practiced vs never-rated directions across current usable entries; denominator current usable directions in scope. |
| Current workload | Due incl. overdue, overdue strictly before now (subset), future due, never rated; distinguish automatic eligible new subset and remaining allowance. |
| Introduction | First effective rating day per direction and language, across workflows, excluding reversed first events; Custom may exceed allowance. |
| Weakness evidence | Effective direction-specific initial Again count, four-rating distributions, prior failed/recovery history. |

No actual Dashboard, separate analytics workspace, mastery score, objective proficiency or automatic recommendations in Feature 2. FSRS model retrievability estimates and desired retention are not observed recall. Historical cohort composition and schedule choices affect rates; no causal proof from increasing recall rate alone. Defer duration analytics until active-time definition is approved.

### 13. Migration, operations and implementation order (VP-15–16)

1. Obtain actual Feature 1 import specification and inspect current Vocabulary identity/mutations, existing SQL migrations and app structure; define integration tests before changes.
2. Validate FSRS-6 reference vectors, Go dependency version/license, same-day/early behavior, interval bounds and version serialization; pin verified dependency. Build pure deterministic selection/repetition/statistics functions and fixtures.
3. Add five-table reviewed forward migrations, constraints, owner/language scope, historical retention and necessary content revision checks. Do not create synthetic practice states for existing vocabulary. Verify populated and empty migration/seed; preserve all UUIDs, manual statuses, associations and media. No destructive resets.
4. Implement atomic session/start/reveal/rate/undo/recovery flows and vocabulary/import invalidation with durable idempotency and fencing. Test on disposable PostgreSQL before integrating UI. Author canonical OpenAPI 3.1 and generate types; keep parity with actual handlers.
5. Build Practice landing, Custom setup, focused interaction, resume/end, results and accessible states. Integrate language preference and navigation without new UI frameworks or account requirements. Reuse existing components. Implement reusable statistical calculation capability without Dashboard UI.
6. Run acceptance suite, fault injection, benchmarks, browser accessibility and migration/backup restore. Verify import-to-practice flow with actual Feature 1 contract. Produce evidence-based release report and fix blockers before sign-off.

Local PostgreSQL durable volume and existing paired media/DB backup remain authoritative. New practice records are included in `pg_dump` and restore; test active sessions, review revisions, memory state, historical identities and receipt/fence behavior after restoration. Retention cleanup is bounded and deletes only eligible temporary receipts, not durable learning history or required duplicate-protection identity. Do not log full vocabulary, review snapshots, import content, secrets or local paths. No new runtime service, broker or external API. Use actual current repository and migrations for implementation; this file is not proof that they exist.

### 14. Acceptance test matrix (VP-16)

Every approved requirement has a traceability group below; test cases are proposed fixtures/expected outcomes, not executed results. Coverage targets do not substitute for critical-invariant tests. Test with real disposable PostgreSQL, deterministic scheduler fixtures, Gin/OpenAPI validation, SolidJS tests, Playwright and manual accessibility. Do not use real personal data in fixtures. For FSRS-specific acceptance use reference vectors rather than fabricated numeric results.

| ID | Scenario / expected result | Traceability |
|---|---|---|
| AT-01 | Both entry points open dedicated Practice; Daily starts with remembered direction/size, standard Custom filters only; no transferred selections, search, scope or special status default. No Dashboard/gamification/status assistance. | VP-01.1–7, VP-02.1–7, VP-04.1–5/12, VP-05.3–4/11–15, VP-10.15–18, VP-11.1–10/30, VP-16.2/6–7/23 |
| AT-02 | Same word in two languages and two directions; Mixed counts distinct entries/cards correctly; rate Recognition only, opposite memory and language untouched. | VP-03.1–9, VP-04.7/9–11, VP-07.3–5, VP-15.4/6–7, VP-16.5 |
| AT-03 | Topic and source OR/AND logic, duplicate joins dedup, positive integer minimum previous failures; blank off; only effective initial Again per direction; preview and Start revalidation. | VP-04.1–12, VP-09.18–19, VP-11.5–10/14, VP-16.7 |
| AT-04 | 10/30/50/100/All; default 30 Recognition; insufficient availability auto-reduces; empty rejects; sequential sessions unlimited; no estimate/large warning. | VP-05.1–15, VP-08.21–22, VP-12.3/21, VP-16.10/26 |
| AT-05 | Four ratings with essential-answer semantics; Hard succeeds and never repeats; no typed/AI grading; reveal mandatory, optional reading hidden until reveal, no intervals. | VP-06.1–15, VP-07.16, VP-09.3–4, VP-11.12–19, VP-16.3–4/23 |
| AT-06 | Verify FSRS-6 default vector parity, same-day/early and repeated attempts, bounds, fuzz off, fixed retention, no library steps, version identity and replay; invalid numeric/clock state fails safely. | VP-07.1–18, VP-09.12–14, VP-15.8–17/19, VP-16.3–5/31 |
| AT-07 | Daily due-before-new, retrievability order and stable ties; Learning new eligible, Acquired new excluded, practiced Acquired due included; future excluded; Custom due/new/future, early updates. | VP-08.1–4/10–13/15–17/20–22, VP-10.1–18, VP-16.6 |
| AT-08 | 24 due, allowance 6, size 30 => 24+6; Custom introduces 20 => auto remaining 0; first Again counts, no reveal/import count; direction/language and local-day/DST isolation; first-rating Undo restores allowance. | VP-08.5–9/14, VP-09.15, VP-12.13/25/30, VP-14.18, VP-15.16–17, VP-16.8/17 |
| AT-09 | Mixed selection keeps all cards and best-effort three intervening; impossible spacing retains initial cards; repeats require other-entry rated cards (target three, minimum one); opposite exposure resets gap. | VP-08.17–19, VP-09.1–8, VP-16.9 |
| AT-10 | Single-card Again naturally completes with unresolved outcome; all Again in large session respects max two retries/card and N/session; second retries only after initial coverage; no artificial waits or status changes. | VP-09.1–17/21–22, VP-10.14–15, VP-12.4/28, VP-16.9–10 |
| AT-11 | Refresh before/after reveal, close tab/browser, exit/resume next day and backend restart; configuration, fixed selection, current attempt/phase, retry spacing/counters and Undo eligibility restored; no expiry. | VP-12.1–13/21–24/26/30, VP-15.18/23/31, VP-16.11 |
| AT-12 | Fault injection at each rating transaction stage (before commit, DB failure); no partial event, memory, introduction, queue, progress or receipt; confirmed failure retains answer; lost response after commit recovers once. | VP-11.18–19, VP-12.14–20, VP-15.1/21/24, VP-16.12–13 |
| AT-13 | Double click, key repeat, same receipt replay, different body same key, stale versions, replay after Undo and expired receipt; duplicate Start after original completion cannot create second session; test all mutation types. | VP-12.3/16–22, VP-15.18/20/24–26, VP-16.13–15/18 |
| AT-14 | Concurrent Start across languages; one unfinished only; explicit tab takeover rejects previous controller and reconciles uncertain requests; final Undo cannot reopen while another session exists. | VP-12.21–26, VP-15.25–26, VP-16.15–16 |
| AT-15 | Undo first rating, retry, successful/failure outcomes, final rating and corrected re-rate; restore same revealed identity/time, memory including absent prior state, queue and counters; preserve revision history and monotonic version. No Undo after next reveal or results exit. | VP-11.23–25, VP-12.23–25, VP-13.19–20, VP-15.18–24, VP-16.16–18 |
| AT-16 | Status/notes/reading/Topics/references change: no removal. Word/meaning edit or deletion: invalid remaining attempts excluded, no stale rating, no backfill, history survives; recreation new identity. Race edit with rating/Undo. | VP-10.11–13, VP-11.14, VP-12.27–28, VP-14.22, VP-15.27–28, VP-16.19 |
| AT-17 | Completed vs early-ended vs zero-rating session; progress denominator original, recall denominator rated initial; excluded/unrated separate; correct four-rating distribution/recovery/final/extra attempts; no denominator-zero misleading 0%. | VP-09.16–20, VP-12.4–6/29, VP-13.1–13/19–20, VP-16.20/22 |
| AT-18 | Difficult classification/order with ties, separate Mixed directions, historical deleted word evidence; five initial then complete expandable list; continue Daily only if eligible, ordinary Custom and Back; no direct selected group. | VP-13.14–24, VP-11.6–8, VP-16.20 |
| AT-19 | Delayed recall exact 24h threshold, pre-review due equality, early/new/short/retry exclusions, weighted aggregation, date filtering and independent directions; effective events across all session states, Undo excludes revoked; correct coverage/workload/introduction. | VP-14.1–26, VP-15.17/19/33, VP-16.21–22 |
| AT-20 | Space reveal, 1–4 ratings, U eligible Undo; IME/repeat/selection/editing/overlay guards; native buttons, focus/announcements, no flip animation or live performance indicators; light/dark, desktop/tablet and zoom. | VP-01.1/6, VP-11.11–30, VP-16.23–24 |
| AT-21 | Reference dataset 10k words, 20k directions, 1m review records; All uses bounded retrieval, exact selection/no truncation, p95 performance table; explain query plans and resource measurements. | VP-05.2/7/9, VP-15.30/32–33, VP-16.25–27 |
| AT-22 | Five-table physical schema, lazy memory, combined event history, bounded receipt cleanup, no cascade history deletion; migrate populated DB preserving data, restore paired backup incl. current session/history/fences. | VP-15.1–7/15/18–28/34–35, VP-16.18/28 |
| AT-23 | Validate OpenAPI contract, typed errors, generated client, owner/language isolation, same-origin security, invalid DTOs, stale and unknown outcomes; no content/secret logging. | VP-15.2–3/29–31, VP-16.29, baseline 03–05/09–12 |
| AT-24 | Import JSON batch containing new valid Learning words, optional missing reading, Acquired and duplicates/updates as actually allowed by Feature 1. Verify new candidates appear without manual enrollment, no states/reviews/allowance consumption before rating; Daily respects allowance, Custom first-rating creates memory, due later enters maintenance; existing identity retains memory/history, failed import does not leak new candidates, active session unchanged. Test actual import validation/conflict/transaction behavior. | VP-08.4–15/22, VP-10.3–13, VP-12.10–15/27–30, VP-15.4/6/27–28/35–36, **VP-16.30/33** |
| AT-25 | Verify traceability ledger, coverage report, actual benchmark/test/restore evidence; no failed critical invariant, unvalidated FSRS or unresolved integrity defect passes release. | VP-16.1–4/25–32; all requirements |

Additional test design notes: use property tests for no duplicate selected logical cards, nonnegative counts, rating conservation, bounded retries, no opposite-direction memory change, and equivalent queue state across serialize/restore. Use deterministic fake clocks and real PostgreSQL concurrent transactions. Reconcile exact edge behavior in the reference fixtures before declaring pass. For status/metadata or import mutation races, the serialized commit order determines whether a rating was valid at commit time; historical events remain valid if committed before the change. Include real restart and lost response after commit, not only mocked HTTP errors. No actual test runs are represented in this document.

### 15. Performance and Definition of Done

Proposed benchmark targets approved through VP-16.25 as targets, not measured results:

| Operation | p95 target |
|---|---:|
| Answer reveal | ≤100 ms |
| Rating confirmation + visible next card | ≤200 ms |
| Undo | ≤200 ms |
| Session recovery | ≤500 ms |
| Standard session creation | ≤500 ms |
| Custom Practice preview | ≤400 ms |
| All session creation | ≤2 seconds |

Dataset: 10,000 vocabulary entries, up to 20,000 logical direction-specific cards, 1 million combined historical review records. Specify history density, active memory states, language split, filter cardinality and All eligible count, warm/cold caches, CPU/RAM/OS/DB/browser versions, measurement boundaries and sample size before measuring. Reuse baseline 12 reference environment (at least four logical CPUs and 8 GiB RAM as initial reference); select actual target hardware and record it. End-to-end user-visible timings for interaction targets include client/localhost DB round trip, not only handler latency. Separate SQL/API/browser profiling and report p50/p95, errors, query plans and memory. No hidden card limit to meet targets. Test representative desktop/tablet sizes and 200% zoom. Target ≥80% line and ≥75% branch coverage of testable business-domain code, plus every critical-invariant scenario regardless of percentages. Escalate failed targets or proposed policy changes rather than quietly rewriting approved targets.

Release checklist (all unchecked until evidence exists):

- [ ] FSRS-6 verified against trusted references; exact dependency pinned and license reviewed.
- [ ] Approved selection, introduction, direction independence and repetition fixtures pass.
- [ ] Real PostgreSQL transactional rating, Undo, receipt expiry, concurrent mutation, recovery and historical preservation tests pass.
- [ ] Feature 1 actual JSON import contract reconciled; AT-24 passes; batch words flow into ordinary repetition cycle.
- [ ] All session result and longitudinal metric tests pass with correction/deletion/zero-denominator cases.
- [ ] OpenAPI/DTO/client generation and typed errors conform; no unsupported architecture dependencies.
- [ ] Keyboard, IME, desktop/tablet, light/dark and accessibility checks pass.
- [ ] Benchmarks recorded against approved targets, with failures addressed or explicitly reviewed.
- [ ] Forward migration and fresh-volume paired restore verified with practice data and active sessions.
- [ ] Coverage, traceability, regression and actual release acceptance report completed.

### 16. Open technical parameters and verification boundaries

| Gate | Required disposition before implementation sign-off / release |
|---|---|
| Exact Feature 1 import specification | Obtain and reconcile; verify schema, duplicate identity, merge/status rules, partial success/atomicity. Do not invent. Owner-required import-to-repetition outcome is already locked. |
| FSRS implementation | Validate library path/version/license, reference defaults and numerical behavior, elapsed-time and rounding, short-term state and replay. Block release if unvalidated. |
| Physical SQL/OpenAPI | Produce canonical migrations, queries, constraints and YAML, test with actual project. Candidate fields above are not executable contracts. |
| Receipt retention | Choose duration and bounded cleanup; test stale writes/start replay after expiry, durable identity retention and restore behavior. |
| Timezone/clock | Choose explicit installation IANA zone and deterministic timezone-change policy without changing historical introduction accounting; test DST and backwards time. |
| Edge resolution | Verify immediate final-rating correction vs explicit permanent early end, and external edit/delete during eligible Undo. Preserve locked policies; owner approval required for any actual behavior change. |
| Performance and accessibility | Measure on actual reference environment; no performance or implementation claim from prototypes. |

### 17. Source and change-control notes

Sources: owner approvals in this discovery conversation; complete Checkpoint 3 register covering VP-01–12; original interim register; TaoTale numbered project documents 01–14 (existing baseline and source precedence). Later explicit owner modifications govern VP-15 simplified data model and VP-16.33 batch import. No external dependency was independently numerically validated and the finalized Feature 1 spec was not located. No code repository, database, OpenAPI or existing source document was modified by preparing this Markdown. This file combines Checkpoint 4 and the implementation design so future implementation can trace every approved requirement to its original decision and preserve rejected alternatives.

**Final discovery status: 16/16 approved; 324 numbered requirements and dispositions; 100% product discovery.** Implementation and release validation remain separate.
